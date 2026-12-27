import { base64ToBytes } from "../shared/base64";
import { base64UrlToBytes, type DecodedJwt } from "./engine";

export type VerifyStatus = "valid" | "invalid" | "unsupported" | "error";

export interface JwtVerifyResult {
  readonly status: VerifyStatus;
  readonly message: string;
}

export interface JwtVerifyOptions {
  readonly keyInput: string;
  readonly secretIsBase64: boolean;
}

export const MAX_VERIFY_KEY_CHARS = 32_768;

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

function pemToDer(pem: string): Uint8Array | null {
  const match = /-----BEGIN PUBLIC KEY-----([\s\S]+?)-----END PUBLIC KEY-----/.exec(pem);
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

/**
 * Verify a decoded JWT signature 100% locally in the browser using Web Crypto (`crypto.subtle`).
 * Supports HS256/384/512 (HMAC), RS256/384/512, PS256/384/512, and ES256/384/512 (PEM SPKI or JWK).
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
    return { status: "error", message: "Enter a secret or public key to verify the signature." };
  }
  if (rawKey.length > MAX_VERIFY_KEY_CHARS) {
    return {
      status: "error",
      message: "Secret or public key exceeds the 32 KB limit.",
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

    const rsaPkcsHash = RSA_PKCS_HASH[alg];
    const rsaPss = RSA_PSS_PARAMS[alg];
    const ecdsa = ECDSA_PARAMS[alg];

    let importAlg: RsaHashedImportParams | EcKeyImportParams;
    let verifyAlg: AlgorithmIdentifier | RsaPssParams | EcdsaParams;

    if (rsaPkcsHash) {
      importAlg = { name: "RSASSA-PKCS1-v1_5", hash: rsaPkcsHash };
      verifyAlg = "RSASSA-PKCS1-v1_5";
    } else if (rsaPss) {
      importAlg = { name: "RSA-PSS", hash: rsaPss.hash };
      verifyAlg = { name: "RSA-PSS", saltLength: rsaPss.saltLength };
    } else if (ecdsa) {
      importAlg = { name: "ECDSA", namedCurve: ecdsa.namedCurve };
      verifyAlg = { name: "ECDSA", hash: ecdsa.hash };
    } else {
      return {
        status: "unsupported",
        message: `Local Web Crypto verification does not support "${alg}" yet (supports HS/RS/PS/ES 256–512).`,
      };
    }

    let publicKey: CryptoKey;
    if (rawKey.startsWith("{")) {
      const jwk = JSON.parse(rawKey) as JsonWebKey;
      publicKey = await crypto.subtle.importKey("jwk", jwk, importAlg, false, ["verify"]);
    } else {
      const der = pemToDer(rawKey);
      if (!der) {
        return {
          status: "error",
          message:
            'Paste a SPKI PEM public key ("-----BEGIN PUBLIC KEY-----") or a public JWK JSON object.',
        };
      }
      publicKey = await crypto.subtle.importKey("spki", toArrayBuffer(der), importAlg, false, [
        "verify",
      ]);
    }

    const ok = await crypto.subtle.verify(verifyAlg, publicKey, signature, data);
    return ok
      ? { status: "valid", message: `Signature verified locally (${alg}).` }
      : { status: "invalid", message: `Invalid ${alg} signature for the provided public key.` };
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Could not import key or verify signature.";
    return { status: "error", message: `Verification error: ${detail}` };
  }
}
