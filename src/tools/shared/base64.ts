export interface BytesToBase64Options {
  readonly urlSafe?: boolean;
}

export interface Base64ToBytesOptions {
  readonly allowStandard?: boolean;
  readonly allowPadding?: boolean;
  readonly stripWhitespace?: boolean;
  readonly allowEmpty?: boolean;
}

const CHUNK_SIZE = 0x8000;

/**
 * Encode raw bytes as standard Base64 or URL-safe Base64URL (unpadded).
 * Uses 32,768-byte chunks for `String.fromCharCode` to avoid call-stack limits on large inputs.
 */
export function bytesToBase64(bytes: Uint8Array, options: BytesToBase64Options = {}): string {
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + CHUNK_SIZE)));
  }
  const encoded = btoa(chunks.join(""));
  if (!options.urlSafe) return encoded;
  return encoded.replaceAll("+", "-").replaceAll("/", "_").replaceAll(/=+$/g, "");
}

/**
 * Decode a Base64 or Base64URL string into raw bytes with explicit validation rules.
 * Returns `null` when the input violates the configured alphabet, padding, emptiness, or length rules.
 */
export function base64ToBytes(
  input: string,
  options: Base64ToBytesOptions = {},
): Uint8Array | null {
  const {
    allowStandard = true,
    allowPadding = true,
    stripWhitespace = false,
    allowEmpty = false,
  } = options;

  const prepared = stripWhitespace ? input.replaceAll(/\s+/g, "") : input;
  if (prepared.length === 0) {
    return allowEmpty ? new Uint8Array(0) : null;
  }

  const unpadded = allowPadding ? prepared.replaceAll(/=+$/g, "") : prepared;
  const validPattern = allowStandard ? /^[A-Za-z0-9+/_-]+$/ : /^[A-Za-z0-9_-]+$/;
  if (!validPattern.test(unpadded) || unpadded.length % 4 === 1) {
    return null;
  }

  const base64 = unpadded.replaceAll("-", "+").replaceAll("_", "/");
  const padLen = (4 - (base64.length % 4)) % 4;
  try {
    const binary = atob(base64 + "=".repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}
