import { sanitizeBillState, type BillState } from "./bill-splitter";

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll(/=+$/g, "");
}

function base64UrlToBytes(encoded: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) return null;
  const padded = encoded.replaceAll("-", "+").replaceAll("_", "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  try {
    const binary = atob(padded + "=".repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

/** Encode a BillState into a compact URL-safe token for hash-based sharing. */
export function encodeBillToHash(state: BillState): string {
  const json = JSON.stringify(state);
  const bytes = new TextEncoder().encode(json);
  return bytesToBase64Url(bytes);
}

/** Decode a URL hash token back into a validated BillState, or null if malformed. */
export function decodeBillFromHash(token: string): BillState | null {
  if (!token || token.length > 32_000) return null;
  const bytes = base64UrlToBytes(token);
  if (!bytes) return null;
  try {
    const json = new TextDecoder().decode(bytes);
    const parsed: unknown = JSON.parse(json);
    return sanitizeBillState(parsed);
  } catch {
    return null;
  }
}
