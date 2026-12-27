import { base64ToBytes, bytesToBase64 } from "../shared/base64";
import { sanitizeBillState, type BillState } from "./engine";

/** Encode a BillState into a compact URL-safe token for hash-based sharing. */
export function encodeBillToHash(state: BillState): string {
  const json = JSON.stringify(state);
  const bytes = new TextEncoder().encode(json);
  return bytesToBase64(bytes, { urlSafe: true });
}

/** Decode a URL hash token back into a validated BillState, or null if malformed. */
export function decodeBillFromHash(token: string): BillState | null {
  if (!token || token.length > 32_000) return null;
  const bytes = base64ToBytes(token, {
    allowStandard: false,
    allowPadding: false,
    stripWhitespace: false,
    allowEmpty: false,
  });
  if (!bytes) return null;
  try {
    const json = new TextDecoder().decode(bytes);
    const parsed: unknown = JSON.parse(json);
    return sanitizeBillState(parsed);
  } catch {
    return null;
  }
}
