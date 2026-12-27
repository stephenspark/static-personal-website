import { describe, expect, test } from "vitest";
import {
  base64UrlToBytes,
  decodeJwt,
  formatEpochTimestamp,
  formatRelativeDelta,
  MAX_JWT_CHARS,
  normalizeJwtInput,
  SAMPLE_JWT,
  SAMPLE_JWT_SECRET,
} from "../../src/tools/jwt-decoder/engine";
import { MAX_VERIFY_KEY_CHARS, verifyJwtSignature } from "../../src/tools/jwt-decoder/verify";

function bytesToBase64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

function encodeJsonBase64Url(obj: unknown): string {
  return Buffer.from(JSON.stringify(obj), "utf-8").toString("base64url");
}

describe("jwt-decoder engine", () => {
  test("normalizes quotes and Authorization/Bearer prefixes", () => {
    expect(normalizeJwtInput(`  "Authorization: Bearer ${SAMPLE_JWT}"  `)).toEqual({
      token: SAMPLE_JWT,
      strippedPrefix: "Authorization: Bearer",
    });

    expect(normalizeJwtInput(`bearer ${SAMPLE_JWT}`)).toEqual({
      token: SAMPLE_JWT,
      strippedPrefix: "bearer",
    });

    expect(normalizeJwtInput(SAMPLE_JWT)).toEqual({
      token: SAMPLE_JWT,
      strippedPrefix: null,
    });
  });

  test("decodes SAMPLE_JWT with structured header, payload, claims, and byte sizes", () => {
    const result = decodeJwt(`Authorization: Bearer ${SAMPLE_JWT}`);
    expect(result.kind).toBe("valid");
    if (result.kind !== "valid") return;

    expect(result.strippedPrefix).toBe("Authorization: Bearer");
    expect(result.alg).toBe("HS256");
    expect(result.typ).toBe("JWT");
    expect(result.kid).toBe("demo-key-2026");
    expect(result.isUnsigned).toBe(false);
    expect(result.claims).toMatchObject({
      iss: "https://auth.example.com",
      sub: "user_01JDEMO9K3M2",
      aud: ["https://api.example.com"],
      scope: "read:projects write:deployments",
      iat: 1798335600,
      nbf: 1798335600,
      exp: 1893456000,
    });
    expect(result.headerBytes).toBeGreaterThan(0);
    expect(result.payloadBytes).toBeGreaterThan(0);
    expect(result.signatureBytes).toBe(32);
  });

  test("flags unsigned tokens (alg: none or empty signature)", () => {
    const header = encodeJsonBase64Url({ alg: "none", typ: "JWT" });
    const payload = encodeJsonBase64Url({ sub: "anon", scp: ["read", "write"] });
    const result = decodeJwt(`${header}.${payload}.`);

    expect(result.kind).toBe("valid");
    if (result.kind !== "valid") return;

    expect(result.isUnsigned).toBe(true);
    expect(result.signatureBytes).toBe(0);
    expect(result.claims.scope).toBe("read write");
  });

  test("detects 5-segment encrypted JWE tokens and returns decoded protected header", () => {
    const jweHeader = encodeJsonBase64Url({ alg: "RSA-OAEP-256", enc: "A256GCM" });
    const result = decodeJwt(`${jweHeader}.ek.iv.ct.tag`);

    expect(result.kind).toBe("error");
    if (result.kind !== "error") return;

    expect(result.code).toBe("jwe");
    expect(result.headerJson).toContain("RSA-OAEP-256");
  });

  test("rejects malformed segments, invalid JSON, and invalid base64url", () => {
    expect(decodeJwt("   ")).toEqual({ kind: "empty" });
    expect(decodeJwt("only.two")).toMatchObject({ kind: "error", code: "segments" });
    expect(decodeJwt("!!!.e30.sig")).toMatchObject({ kind: "error", code: "header" });
    expect(decodeJwt(`${encodeJsonBase64Url([1, 2])}.e30.sig`)).toMatchObject({
      kind: "error",
      code: "header",
    });
    expect(decodeJwt(`${encodeJsonBase64Url({ alg: "HS256" })}.not_json!.sig`)).toMatchObject({
      kind: "error",
      code: "payload",
    });
    expect(decodeJwt(`${encodeJsonBase64Url({ alg: "HS256" })}.e30.bad+sig`)).toMatchObject({
      kind: "error",
      code: "segments",
    });
    expect(decodeJwt("a".repeat(MAX_JWT_CHARS + 1))).toMatchObject({
      kind: "error",
      code: "limit",
    });
    expect(base64UrlToBytes("a")).toBeNull();
  });

  test("formats relative deltas and UTC/local epoch timestamps", () => {
    const nowMs = 1_700_000_000_000;
    expect(formatRelativeDelta(1_700_000_000, nowMs)).toEqual({ state: "now", label: "just now" });
    expect(formatRelativeDelta(1_700_000_090, nowMs)).toEqual({
      state: "future",
      label: "in 1m 30s",
    });
    expect(formatRelativeDelta(1_699_992_800, nowMs)).toEqual({ state: "past", label: "2h ago" });
    expect(formatRelativeDelta(1_700_000_000 + 400 * 86_400, nowMs)).toEqual({
      state: "future",
      label: "in 1y 35d",
    });

    expect(formatEpochTimestamp(1_700_000_000, "utc")).toBe("2023-11-14 22:13:20 UTC");
    expect(formatEpochTimestamp(1_700_000_000, "local")).toContain("2023");
  });
});

describe("jwt-decoder Web Crypto verification", () => {
  test("verifies SAMPLE_JWT locally with HS256 secret (raw and base64) and rejects wrong secrets", async () => {
    const decoded = decodeJwt(SAMPLE_JWT);
    expect(decoded.kind).toBe("valid");
    if (decoded.kind !== "valid") return;

    const valid = await verifyJwtSignature(decoded, {
      keyInput: SAMPLE_JWT_SECRET,
      secretIsBase64: false,
    });
    expect(valid.status).toBe("valid");
    expect(valid.message).toContain("HS256");

    const validBase64 = await verifyJwtSignature(decoded, {
      keyInput: Buffer.from(SAMPLE_JWT_SECRET, "utf-8").toString("base64"),
      secretIsBase64: true,
    });
    expect(validBase64.status).toBe("valid");

    const wrong = await verifyJwtSignature(decoded, {
      keyInput: "wrong-secret",
      secretIsBase64: false,
    });
    expect(wrong.status).toBe("invalid");

    const oversizedKey = await verifyJwtSignature(decoded, {
      keyInput: "k".repeat(MAX_VERIFY_KEY_CHARS + 1),
      secretIsBase64: false,
    });
    expect(oversizedKey.status).toBe("error");
    expect(oversizedKey.message).toContain("32 KB");
  });

  test("rejects unsigned tokens and unsupported algorithms cleanly", async () => {
    const unsigned = decodeJwt(`${encodeJsonBase64Url({ alg: "none" })}.e30.`);
    expect(unsigned.kind).toBe("valid");
    if (unsigned.kind === "valid") {
      const res = await verifyJwtSignature(unsigned, { keyInput: "secret", secretIsBase64: false });
      expect(res.status).toBe("invalid");
    }

    const unsupported = decodeJwt(`${encodeJsonBase64Url({ alg: "EdDSA" })}.e30.AAAA`);
    expect(unsupported.kind).toBe("valid");
    if (unsupported.kind === "valid") {
      const res = await verifyJwtSignature(unsupported, {
        keyInput: "some-key",
        secretIsBase64: false,
      });
      expect(res.status).toBe("unsupported");
    }
  });

  test("verifies ES256 JWTs with JWK and SPKI PEM public keys", async () => {
    const keyPair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
      "sign",
      "verify",
    ]);

    const header = encodeJsonBase64Url({ alg: "ES256", typ: "JWT" });
    const payload = encodeJsonBase64Url({ sub: "ec-user", admin: true });
    const signingInput = `${header}.${payload}`;
    const sigBuf = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      keyPair.privateKey,
      new TextEncoder().encode(signingInput),
    );
    const token = `${signingInput}.${bytesToBase64Url(new Uint8Array(sigBuf))}`;

    const decoded = decodeJwt(token);
    expect(decoded.kind).toBe("valid");
    if (decoded.kind !== "valid") return;

    const jwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
    const jwkResult = await verifyJwtSignature(decoded, {
      keyInput: JSON.stringify(jwk),
      secretIsBase64: false,
    });
    expect(jwkResult.status).toBe("valid");

    const spki = await crypto.subtle.exportKey("spki", keyPair.publicKey);
    const pem = `-----BEGIN PUBLIC KEY-----\n${Buffer.from(spki).toString("base64")}\n-----END PUBLIC KEY-----`;
    const pemResult = await verifyJwtSignature(decoded, {
      keyInput: pem,
      secretIsBase64: false,
    });
    expect(pemResult.status).toBe("valid");
  });
});
