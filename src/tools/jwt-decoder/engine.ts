import { base64ToBytes, bytesToBase64 } from "../shared/base64";

export type TimestampDisplayMode = "local" | "utc";

/** Sensible per-token limit (HTTP Authorization headers cap at 8–16 KB; 64 KB gives generous headroom). */
export const MAX_JWT_CHARS = 65_536;

export interface JwtNormalizedInput {
  readonly token: string;
  readonly strippedPrefix: string | null;
}

export interface JwtClaimSummary {
  readonly iss: string | null;
  readonly sub: string | null;
  readonly aud: readonly string[];
  readonly exp: number | null;
  readonly nbf: number | null;
  readonly iat: number | null;
  readonly jti: string | null;
  readonly scope: string | null;
}

export interface DecodedJwt {
  readonly kind: "valid";
  readonly token: string;
  readonly strippedPrefix: string | null;
  readonly headerRaw: string;
  readonly payloadRaw: string;
  readonly signatureRaw: string;
  readonly signingInput: string;
  readonly header: Record<string, unknown>;
  readonly payload: unknown;
  readonly headerJson: string;
  readonly payloadJson: string;
  readonly alg: string | null;
  readonly typ: string | null;
  readonly kid: string | null;
  readonly isUnsigned: boolean;
  readonly headerBytes: number;
  readonly payloadBytes: number;
  readonly signatureBytes: number;
  readonly claims: JwtClaimSummary;
}

export interface JwtDecodeError {
  readonly kind: "error";
  readonly code: "jwe" | "segments" | "header" | "payload" | "limit";
  readonly message: string;
  readonly strippedPrefix: string | null;
  readonly headerJson?: string;
}

export interface JwtEmpty {
  readonly kind: "empty";
}

export type JwtDecodeResult = JwtEmpty | DecodedJwt | JwtDecodeError;

export const SAMPLE_JWT_SECRET = "demo-secret-key-not-for-production";

export const SAMPLE_JWT =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCIsImtpZCI6ImRlbW8ta2V5LTIwMjYifQ.eyJpc3MiOiJodHRwczovL2F1dGguZXhhbXBsZS5jb20iLCJzdWIiOiJ1c2VyXzAxSkRFTU85SzNNMiIsImF1ZCI6WyJodHRwczovL2FwaS5leGFtcGxlLmNvbSJdLCJuYW1lIjoiQWxleCBSaXZlcmEiLCJyb2xlIjoiZW5naW5lZXIiLCJzY29wZSI6InJlYWQ6cHJvamVjdHMgd3JpdGU6ZGVwbG95bWVudHMiLCJpYXQiOjE3OTgzMzU2MDAsIm5iZiI6MTc5ODMzNTYwMCwiZXhwIjoxODkzNDU2MDAwfQ.V2lVkCplr7CthFlB12V6Xyb6SnDj5pehNYTZkLkxut8";

/**
 * Trim whitespace, optional surrounding quotes, and accidental `Authorization: Bearer ` prefixes.
 */
export function normalizeJwtInput(raw: string): JwtNormalizedInput {
  let token = raw.trim();
  let strippedPrefix: string | null = null;

  if (
    (token.startsWith('"') && token.endsWith('"')) ||
    (token.startsWith("'") && token.endsWith("'"))
  ) {
    token = token.slice(1, -1).trim();
  }

  const authMatch = /^(?:authorization\s*:\s*)?bearer\s+/i.exec(token);
  if (authMatch) {
    strippedPrefix = authMatch[0].trim();
    token = token.slice(authMatch[0].length).trim();
  }

  return { token, strippedPrefix };
}

/** Encode any JSON-serializable value into an unpadded base64url JWT segment. */
export function encodeBase64UrlJson(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return bytesToBase64(bytes, { urlSafe: true });
}

/** Parse and validate an edited JWT Header or Payload JSON string. */
export function parseJwtJsonSegment(
  raw: string,
  requireObject: boolean,
): { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "JSON cannot be empty." };
  }
  if (trimmed.length > MAX_JWT_CHARS) {
    return { ok: false, error: "Segment JSON exceeds the 64 KB size limit." };
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (requireObject && (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))) {
      return { ok: false, error: "JWT header must be a JSON object." };
    }
    return { ok: true, value: parsed };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Invalid JSON syntax.",
    };
  }
}

/** Decode a strict base64url string (with optional padding) into bytes. */
export function base64UrlToBytes(input: string): Uint8Array | null {
  return base64ToBytes(input, {
    allowStandard: false,
    allowPadding: true,
    stripWhitespace: false,
    allowEmpty: true,
  });
}

function decodeBase64UrlJson(segment: string): { value: unknown; bytes: number } | null {
  if (!segment) return null;
  const bytes = base64UrlToBytes(segment);
  if (!bytes) return null;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const value: unknown = JSON.parse(text);
    return { value, bytes: bytes.length };
  } catch {
    return null;
  }
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function extractClaims(payload: unknown): JwtClaimSummary {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return {
      iss: null,
      sub: null,
      aud: [],
      exp: null,
      nbf: null,
      iat: null,
      jti: null,
      scope: null,
    };
  }

  const obj = payload as Record<string, unknown>;
  const rawAud = obj.aud;
  const aud: string[] = [];
  if (typeof rawAud === "string" && rawAud.length > 0) {
    aud.push(rawAud);
  } else if (Array.isArray(rawAud)) {
    for (const item of rawAud) {
      if (typeof item === "string" && item.length > 0) aud.push(item);
    }
  }

  const rawScope = obj.scope ?? obj.scp;
  let scope: string | null = null;
  if (typeof rawScope === "string" && rawScope.trim().length > 0) {
    scope = rawScope.trim();
  } else if (Array.isArray(rawScope)) {
    const parts = rawScope.filter((s): s is string => typeof s === "string" && s.length > 0);
    if (parts.length > 0) scope = parts.join(" ");
  }

  return {
    iss: asString(obj.iss),
    sub: asString(obj.sub),
    aud,
    exp: asFiniteNumber(obj.exp),
    nbf: asFiniteNumber(obj.nbf),
    iat: asFiniteNumber(obj.iat),
    jti: asString(obj.jti),
    scope,
  };
}

/** Decode a JWT string into structured header, payload, claims, and byte metadata. */
export function decodeJwt(raw: string): JwtDecodeResult {
  if (raw.length > MAX_JWT_CHARS) {
    return {
      kind: "error",
      code: "limit",
      strippedPrefix: null,
      message: `Input exceeds the 64 KB JWT limit (${Math.round(raw.length / 1024)} KB). Paste a single JWT token.`,
    };
  }

  const { token, strippedPrefix } = normalizeJwtInput(raw);
  if (!token) return { kind: "empty" };

  const parts = token.split(".");
  if (parts.length === 5) {
    const jweHeader = decodeBase64UrlJson(parts[0] ?? "");
    return {
      kind: "error",
      code: "jwe",
      strippedPrefix,
      message:
        "This looks like an encrypted JWE (5 dot-separated segments). The payload is encrypted and cannot be decoded without the decryption key.",
      headerJson: jweHeader ? JSON.stringify(jweHeader.value, null, 2) : undefined,
    };
  }

  if (parts.length !== 3) {
    return {
      kind: "error",
      code: "segments",
      strippedPrefix,
      message: `Expected 3 dot-separated segments (header.payload.signature), found ${parts.length}.`,
    };
  }

  const [headerRaw = "", payloadRaw = "", signatureRaw = ""] = parts;
  const headerDecoded = decodeBase64UrlJson(headerRaw);
  if (
    !headerDecoded ||
    typeof headerDecoded.value !== "object" ||
    headerDecoded.value === null ||
    Array.isArray(headerDecoded.value)
  ) {
    return {
      kind: "error",
      code: "header",
      strippedPrefix,
      message: "Header segment is not valid base64url-encoded UTF-8 JSON object.",
    };
  }

  const payloadDecoded = decodeBase64UrlJson(payloadRaw);
  if (!payloadDecoded) {
    return {
      kind: "error",
      code: "payload",
      strippedPrefix,
      message: "Payload segment is not valid base64url-encoded UTF-8 JSON.",
    };
  }

  const sigBytes = signatureRaw ? base64UrlToBytes(signatureRaw) : new Uint8Array(0);
  if (signatureRaw && !sigBytes) {
    return {
      kind: "error",
      code: "segments",
      strippedPrefix,
      message: "Signature segment contains invalid base64url characters.",
    };
  }

  const headerObj = headerDecoded.value as Record<string, unknown>;
  const alg = asString(headerObj.alg);
  const typ = asString(headerObj.typ);
  const kid = asString(headerObj.kid);
  const isUnsigned = signatureRaw.length === 0 || (alg !== null && alg.toLowerCase() === "none");

  return {
    kind: "valid",
    token,
    strippedPrefix,
    headerRaw,
    payloadRaw,
    signatureRaw,
    signingInput: `${headerRaw}.${payloadRaw}`,
    header: headerObj,
    payload: payloadDecoded.value,
    headerJson: JSON.stringify(headerObj, null, 2),
    payloadJson: JSON.stringify(payloadDecoded.value, null, 2),
    alg,
    typ,
    kid,
    isUnsigned,
    headerBytes: headerDecoded.bytes,
    payloadBytes: payloadDecoded.bytes,
    signatureBytes: sigBytes ? sigBytes.length : 0,
    claims: extractClaims(payloadDecoded.value),
  };
}

export interface RelativeDelta {
  readonly state: "past" | "future" | "now";
  readonly label: string;
}

/** Format the relative delta between a JWT epoch second timestamp and `nowMs`. */
export function formatRelativeDelta(targetEpochSec: number, nowMs: number): RelativeDelta {
  const diffSec = Math.round(targetEpochSec - nowMs / 1000);
  if (Math.abs(diffSec) < 1) {
    return { state: "now", label: "just now" };
  }

  const abs = Math.abs(diffSec);
  const days = Math.floor(abs / 86_400);
  const hours = Math.floor((abs % 86_400) / 3_600);
  const minutes = Math.floor((abs % 3_600) / 60);
  const seconds = abs % 60;

  let span: string;
  if (days >= 365) {
    const years = Math.floor(days / 365);
    const remDays = days % 365;
    span = remDays > 0 ? `${years}y ${remDays}d` : `${years}y`;
  } else if (days > 0) {
    span = hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  } else if (hours > 0) {
    span = minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  } else if (minutes > 0) {
    span = seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  } else {
    span = `${seconds}s`;
  }

  return diffSec > 0
    ? { state: "future", label: `in ${span}` }
    : { state: "past", label: `${span} ago` };
}

/** Format a Unix epoch-seconds claim as either local time or UTC. */
export function formatEpochTimestamp(epochSec: number, mode: TimestampDisplayMode): string {
  const date = new Date(epochSec * 1000);
  if (!Number.isFinite(date.getTime())) return String(epochSec);

  if (mode === "utc") {
    return date.toISOString().replace("T", " ").replace(".000Z", " UTC");
  }

  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "short",
  }).format(date);
}
