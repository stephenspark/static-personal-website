import { base64ToBytes, bytesToBase64 } from "../shared/base64";
import { base64UrlToBytes, encodeBase64UrlJson, MAX_JWT_CHARS, type DecodedJwt } from "./engine";

export type VerifyStatus = "valid" | "invalid" | "unsupported" | "error";

export interface JwtVerifyResult {
  readonly status: VerifyStatus;
  readonly message: string;
}

export interface JwtVerifyOptions {
  readonly keyInput: string;
  readonly secretIsBase64: boolean;
}

export interface JwtSignOptions {
  readonly header: Record<string, unknown>;
  readonly payload: unknown;
  readonly keyInput: string;
  readonly secretIsBase64?: boolean;
}

export type JwtSignResult =
  | { readonly ok: true; readonly token: string; readonly alg: string; readonly message: string }
  | { readonly ok: false; readonly message: string };

export interface GeneratedKeyPairResult {
  readonly privateJwk: string;
  readonly publicJwks: string;
  readonly kid: string;
}

export const MAX_VERIFY_KEY_CHARS = 65_536;
const MAX_JWKS_KEYS = 64;

type HashAlg = "SHA-256" | "SHA-384" | "SHA-512";

const HMAC_HASH: Record<string, HashAlg> = {
  HS256: "SHA-256",
  HS384: "SHA-384",
  HS512: "SHA-512",
};

const RSA_PKCS_HASH: Record<string, HashAlg> = {
  RS256: "SHA-256",
  RS384: "SHA-384",
  RS512: "SHA-512",
};

const RSA_PSS_PARAMS: Record<string, { hash: HashAlg; saltLength: number }> = {
  PS256: { hash: "SHA-256", saltLength: 32 },
  PS384: { hash: "SHA-384", saltLength: 48 },
  PS512: { hash: "SHA-512", saltLength: 64 },
};

const ECDSA_PARAMS: Record<string, { hash: HashAlg; namedCurve: string }> = {
  ES256: { hash: "SHA-256", namedCurve: "P-256" },
  ES384: { hash: "SHA-384", namedCurve: "P-384" },
  ES512: { hash: "SHA-512", namedCurve: "P-521" },
};

interface AsymmetricCryptoParams {
  readonly importAlg: RsaHashedImportParams | EcKeyImportParams;
  readonly signVerifyAlg: AlgorithmIdentifier | RsaPssParams | EcdsaParams;
  readonly expectedKty: "RSA" | "EC";
  readonly expectedCrv?: string;
}

function getAsymmetricParams(alg: string): AsymmetricCryptoParams | null {
  const rsaPkcsHash = RSA_PKCS_HASH[alg];
  if (rsaPkcsHash) {
    return {
      importAlg: { name: "RSASSA-PKCS1-v1_5", hash: rsaPkcsHash },
      signVerifyAlg: "RSASSA-PKCS1-v1_5",
      expectedKty: "RSA",
    };
  }
  const rsaPss = RSA_PSS_PARAMS[alg];
  if (rsaPss) {
    return {
      importAlg: { name: "RSA-PSS", hash: rsaPss.hash },
      signVerifyAlg: { name: "RSA-PSS", saltLength: rsaPss.saltLength },
      expectedKty: "RSA",
    };
  }
  const ecdsa = ECDSA_PARAMS[alg];
  if (ecdsa) {
    return {
      importAlg: { name: "ECDSA", namedCurve: ecdsa.namedCurve },
      signVerifyAlg: { name: "ECDSA", hash: ecdsa.hash },
      expectedKty: "EC",
      expectedCrv: ecdsa.namedCurve,
    };
  }
  return null;
}

function pemBlockToDer(pem: string, label: "PUBLIC KEY" | "PRIVATE KEY"): Uint8Array | null {
  const pattern = new RegExp(`-----BEGIN ${label}-----([\\s\\S]+?)-----END ${label}-----`);
  const match = pattern.exec(pem);
  if (!match?.[1]) return null;
  return base64ToBytes(match[1], {
    allowStandard: true,
    allowPadding: true,
    stripWhitespace: true,
    allowEmpty: false,
  });
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function stripPrivateJwkFields(jwk: JsonWebKey & Record<string, unknown>): JsonWebKey {
  const clean: Record<string, unknown> = { ...jwk };
  // Web Crypto rejects verifying with a JWK that contains private key components ("d", "p", "q", ...)
  for (const privField of ["d", "p", "q", "dp", "dq", "qi", "oth"]) {
    delete clean[privField];
  }
  delete clean.key_ops;
  return clean as JsonWebKey;
}

interface JwksCandidate {
  readonly jwk: JsonWebKey & {
    kid?: string;
    use?: string;
    alg?: string;
    kty?: string;
    crv?: string;
  };
  readonly kid?: string;
}

function selectJwksCandidates(
  rawKeys: readonly unknown[],
  alg: string,
  expectedKty: "RSA" | "EC",
  expectedCrv: string | undefined,
  tokenKid: string | null,
): { readonly candidates: JwksCandidate[]; readonly kidMismatch: boolean } {
  const validKeys: JwksCandidate[] = [];
  const limit = Math.min(rawKeys.length, MAX_JWKS_KEYS);

  for (let i = 0; i < limit; i += 1) {
    const entry = rawKeys[i];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const jwk = entry as JwksCandidate["jwk"];
    if (jwk.use && jwk.use !== "sig") continue;
    if (jwk.kty && jwk.kty !== expectedKty) continue;
    if (expectedCrv && jwk.crv && jwk.crv !== expectedCrv) continue;
    if (jwk.alg && jwk.alg !== alg) continue;
    validKeys.push({ jwk, kid: typeof jwk.kid === "string" ? jwk.kid : undefined });
  }

  if (tokenKid) {
    const kidMatches = validKeys.filter((c) => c.kid === tokenKid);
    if (kidMatches.length > 0) {
      return { candidates: kidMatches, kidMismatch: false };
    }
    // If keys carry explicit `kid` attributes and none matched the token's `kid`, signal mismatch
    if (validKeys.some((c) => c.kid !== undefined)) {
      return { candidates: [], kidMismatch: true };
    }
  }

  return { candidates: validKeys, kidMismatch: false };
}

/**
 * Verify a decoded JWT signature 100% locally in the browser using Web Crypto (`crypto.subtle`).
 * Supports HS256/384/512 (HMAC), RS256/384/512, PS256/384/512, and ES256/384/512
 * via SPKI PEM public keys, single public JWK JSON, or JWKS key sets (`{ "keys": [...] }`).
 */
export async function verifyJwtSignature(
  decoded: DecodedJwt,
  options: JwtVerifyOptions,
): Promise<JwtVerifyResult> {
  if (typeof globalThis.crypto?.subtle === "undefined") {
    return {
      status: "error",
      message:
        "Web Crypto API is unavailable in this browser context (requires HTTPS or localhost).",
    };
  }

  const alg = decoded.alg ?? "";
  if (decoded.isUnsigned || !alg) {
    return {
      status: "invalid",
      message: "Token is unsigned (alg is missing or 'none').",
    };
  }

  const sigBytes = base64UrlToBytes(decoded.signatureRaw);
  if (!sigBytes || sigBytes.length === 0) {
    return { status: "invalid", message: "Signature segment is empty or malformed." };
  }

  const rawKey = options.keyInput.trim();
  if (!rawKey) {
    return { status: "error", message: "Enter a secret, public key, or JWKS to verify." };
  }
  if (rawKey.length > MAX_VERIFY_KEY_CHARS) {
    return {
      status: "error",
      message: "Secret, public key, or JWKS exceeds the 64 KB limit.",
    };
  }

  const data = toArrayBuffer(new TextEncoder().encode(decoded.signingInput));
  const signature = toArrayBuffer(sigBytes);

  try {
    const hmacHash = HMAC_HASH[alg];
    if (hmacHash) {
      const secretBytes = options.secretIsBase64
        ? base64ToBytes(rawKey, {
            allowStandard: true,
            allowPadding: true,
            stripWhitespace: true,
            allowEmpty: false,
          })
        : new TextEncoder().encode(rawKey);
      if (!secretBytes || secretBytes.length === 0) {
        return { status: "error", message: "Secret is not valid base64/base64url." };
      }
      const key = await crypto.subtle.importKey(
        "raw",
        toArrayBuffer(secretBytes),
        { name: "HMAC", hash: hmacHash },
        false,
        ["verify"],
      );
      const ok = await crypto.subtle.verify("HMAC", key, signature, data);
      return ok
        ? { status: "valid", message: `Signature verified locally (${alg}).` }
        : { status: "invalid", message: `Invalid ${alg} signature for the provided secret.` };
    }

    const asym = getAsymmetricParams(alg);
    if (!asym) {
      return {
        status: "unsupported",
        message: `Local Web Crypto verification does not support "${alg}" yet (supports HS/RS/PS/ES 256–512).`,
      };
    }

    if (rawKey.startsWith("{")) {
      const parsed = JSON.parse(rawKey) as Record<string, unknown>;

      // JWKS key set ({ "keys": [ ... ] })
      if (Array.isArray(parsed.keys)) {
        const rawKeys = parsed.keys as unknown[];
        if (rawKeys.length === 0) {
          return { status: "error", message: "JWKS key set contains no keys." };
        }
        const { candidates, kidMismatch } = selectJwksCandidates(
          rawKeys,
          alg,
          asym.expectedKty,
          asym.expectedCrv,
          decoded.kid,
        );
        if (kidMismatch && decoded.kid) {
          return {
            status: "invalid",
            message: `No compatible key in JWKS matched kid "${decoded.kid}" (${Math.min(rawKeys.length, MAX_JWKS_KEYS)} keys inspected).`,
          };
        }
        if (candidates.length === 0) {
          return {
            status: "error",
            message: `No compatible ${alg} signing key found in the provided JWKS.`,
          };
        }

        let tried = 0;
        for (const candidate of candidates) {
          try {
            const publicKey = await crypto.subtle.importKey(
              "jwk",
              stripPrivateJwkFields(candidate.jwk as JsonWebKey & Record<string, unknown>),
              asym.importAlg,
              false,
              ["verify"],
            );
            tried += 1;
            const ok = await crypto.subtle.verify(asym.signVerifyAlg, publicKey, signature, data);
            if (ok) {
              const kidSuffix = candidate.kid ? ` · kid: ${candidate.kid}` : "";
              return {
                status: "valid",
                message: `Signature verified locally via JWKS (${alg}${kidSuffix}).`,
              };
            }
          } catch {
            // Skip malformed individual JWKS entries and continue checking other keys
          }
        }

        return {
          status: "invalid",
          message: `Invalid ${alg} signature across ${tried} matching JWKS ${tried === 1 ? "key" : "keys"}.`,
        };
      }

      const publicKey = await crypto.subtle.importKey(
        "jwk",
        stripPrivateJwkFields(parsed as JsonWebKey & Record<string, unknown>),
        asym.importAlg,
        false,
        ["verify"],
      );
      const ok = await crypto.subtle.verify(asym.signVerifyAlg, publicKey, signature, data);
      return ok
        ? { status: "valid", message: `Signature verified locally (${alg}).` }
        : { status: "invalid", message: `Invalid ${alg} signature for the provided JWK.` };
    }

    const der = pemBlockToDer(rawKey, "PUBLIC KEY");
    if (!der) {
      return {
        status: "error",
        message:
          'Paste a SPKI PEM public key ("-----BEGIN PUBLIC KEY-----"), a public JWK, or a JWKS JSON object.',
      };
    }
    const publicKey = await crypto.subtle.importKey(
      "spki",
      toArrayBuffer(der),
      asym.importAlg,
      false,
      ["verify"],
    );
    const ok = await crypto.subtle.verify(asym.signVerifyAlg, publicKey, signature, data);
    return ok
      ? { status: "valid", message: `Signature verified locally (${alg}).` }
      : { status: "invalid", message: `Invalid ${alg} signature for the provided public key.` };
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Could not import key or verify signature.";
    return { status: "error", message: `Verification error: ${detail}` };
  }
}

/**
 * Encode and sign a JWT 100% locally in the browser using Web Crypto (`crypto.subtle.sign`).
 * Supports `HS256/384/512`, `RS256/384/512`, `PS256/384/512`, `ES256/384/512` (PKCS#8 PEM or private JWK), and `none`.
 */
export async function signJwt(options: JwtSignOptions): Promise<JwtSignResult> {
  if (typeof globalThis.crypto?.subtle === "undefined") {
    return {
      ok: false,
      message:
        "Web Crypto API is unavailable in this browser context (requires HTTPS or localhost).",
    };
  }

  const rawAlg = typeof options.header.alg === "string" ? options.header.alg.trim() : "";
  const alg = rawAlg || "HS256";
  const normalizedHeader: Record<string, unknown> = { ...options.header, alg };

  const headerRaw = encodeBase64UrlJson(normalizedHeader);
  const payloadRaw = encodeBase64UrlJson(options.payload);
  const signingInput = `${headerRaw}.${payloadRaw}`;

  if (signingInput.length > MAX_JWT_CHARS) {
    return { ok: false, message: "Encoded JWT exceeds the 64 KB size limit." };
  }

  if (alg.toLowerCase() === "none") {
    return {
      ok: true,
      token: `${signingInput}.`,
      alg: "none",
      message: "Encoded unsigned JWT (alg: none) — do not use for authentication.",
    };
  }

  const rawKey = options.keyInput.trim();
  if (!rawKey) {
    return {
      ok: false,
      message: alg.startsWith("HS")
        ? `Enter an HMAC secret to sign with ${alg}.`
        : `Paste a PKCS#8 PEM private key or private JWK (or generate a test key pair) to sign with ${alg}.`,
    };
  }
  if (rawKey.length > MAX_VERIFY_KEY_CHARS) {
    return { ok: false, message: "Signing key exceeds the 64 KB limit." };
  }

  const data = toArrayBuffer(new TextEncoder().encode(signingInput));

  try {
    const hmacHash = HMAC_HASH[alg];
    if (hmacHash) {
      const secretBytes = options.secretIsBase64
        ? base64ToBytes(rawKey, {
            allowStandard: true,
            allowPadding: true,
            stripWhitespace: true,
            allowEmpty: false,
          })
        : new TextEncoder().encode(rawKey);
      if (!secretBytes || secretBytes.length === 0) {
        return { ok: false, message: "HMAC secret is not valid base64/base64url." };
      }
      const key = await crypto.subtle.importKey(
        "raw",
        toArrayBuffer(secretBytes),
        { name: "HMAC", hash: hmacHash },
        false,
        ["sign"],
      );
      const sigBuf = await crypto.subtle.sign("HMAC", key, data);
      const sigRaw = bytesToBase64(new Uint8Array(sigBuf), { urlSafe: true });
      return {
        ok: true,
        token: `${signingInput}.${sigRaw}`,
        alg,
        message: `Re-signed locally with ${alg}.`,
      };
    }

    const asym = getAsymmetricParams(alg);
    if (!asym) {
      return {
        ok: false,
        message: `Local Web Crypto signing does not support "${alg}" (supports HS/RS/PS/ES 256–512 and none).`,
      };
    }

    let privateKey: CryptoKey;
    if (rawKey.startsWith("{")) {
      const jwk = JSON.parse(rawKey) as JsonWebKey & Record<string, unknown>;
      if (typeof jwk.d !== "string" || jwk.d.length === 0) {
        return {
          ok: false,
          message: 'Private JWK must include the private key parameter ("d") to sign tokens.',
        };
      }
      const cleanJwk: Record<string, unknown> = { ...jwk };
      delete cleanJwk.key_ops;
      privateKey = await crypto.subtle.importKey(
        "jwk",
        cleanJwk as JsonWebKey,
        asym.importAlg,
        false,
        ["sign"],
      );
    } else {
      const der = pemBlockToDer(rawKey, "PRIVATE KEY");
      if (!der) {
        return {
          ok: false,
          message:
            'Paste a PKCS#8 PEM private key ("-----BEGIN PRIVATE KEY-----") or a private JWK JSON object.',
        };
      }
      privateKey = await crypto.subtle.importKey(
        "pkcs8",
        toArrayBuffer(der),
        asym.importAlg,
        false,
        ["sign"],
      );
    }

    const sigBuf = await crypto.subtle.sign(asym.signVerifyAlg, privateKey, data);
    const sigRaw = bytesToBase64(new Uint8Array(sigBuf), { urlSafe: true });
    return {
      ok: true,
      token: `${signingInput}.${sigRaw}`,
      alg,
      message: `Re-signed locally with ${alg}.`,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Could not import signing key.";
    return { ok: false, message: `Signing error: ${detail}` };
  }
}

/** Generate an ephemeral in-memory asymmetric key pair (private JWK + matching public JWKS) for local testing. */
export async function generateEphemeralKeyPair(alg: string): Promise<GeneratedKeyPairResult> {
  if (typeof globalThis.crypto?.subtle === "undefined") {
    throw new Error("Web Crypto API is unavailable in this browser context.");
  }

  let genParams: RsaHashedKeyGenParams | EcKeyGenParams;
  const rsaPkcsHash = RSA_PKCS_HASH[alg];
  const rsaPss = RSA_PSS_PARAMS[alg];
  const ecdsa = ECDSA_PARAMS[alg];

  if (rsaPkcsHash) {
    genParams = {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: rsaPkcsHash,
    };
  } else if (rsaPss) {
    genParams = {
      name: "RSA-PSS",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: rsaPss.hash,
    };
  } else if (ecdsa) {
    genParams = {
      name: "ECDSA",
      namedCurve: ecdsa.namedCurve,
    };
  } else {
    throw new Error(`Key pair generation requires an RS/PS/ES algorithm (got "${alg}").`);
  }

  const pair = await crypto.subtle.generateKey(genParams, true, ["sign", "verify"]);
  const randBytes = new Uint8Array(4);
  crypto.getRandomValues(randBytes);
  const kid = `local-${alg.toLowerCase()}-${Array.from(randBytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;

  const rawPriv = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const rawPub = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const privJwk = { ...rawPriv, kid, use: "sig", alg };
  const pubJwk = { ...rawPub, kid, use: "sig", alg };

  return {
    privateJwk: JSON.stringify(privJwk, null, 2),
    publicJwks: JSON.stringify({ keys: [pubJwk] }, null, 2),
    kid,
  };
}
