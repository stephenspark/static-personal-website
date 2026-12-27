export type CodecTab = "inspect" | "url-codec" | "base64";
export type CodecDirection = "decode" | "encode";
export type UrlEncodeScope = "component" | "uri";

/** Sensible per-input limits to keep decoding/encoding instantaneous in the browser. */
export const MAX_INSPECT_URL_CHARS = 65_536; // 64 KB
export const MAX_QUERY_PARAMS = 500;
export const MAX_URL_CODEC_CHARS = 500_000; // 500 KB
export const MAX_BASE64_CHARS = 1_000_000; // 1 MB

export interface ParsedUrlParam {
  readonly key: string;
  readonly value: string;
}

export interface UrlInspectSuccess {
  readonly kind: "valid";
  readonly isQueryOnly: boolean;
  readonly protocol: string | null;
  readonly host: string | null;
  readonly pathname: string | null;
  readonly decodedPathname: string | null;
  readonly hash: string | null;
  readonly decodedFull: string;
  readonly params: readonly ParsedUrlParam[];
}

export interface UrlInspectError {
  readonly kind: "error";
  readonly message: string;
}

export interface UrlInspectEmpty {
  readonly kind: "empty";
}

export type UrlInspectResult = UrlInspectEmpty | UrlInspectSuccess | UrlInspectError;

export type CodecTransformResult =
  | { readonly kind: "empty" }
  | {
      readonly kind: "valid";
      readonly output: string;
      readonly inputBytes: number;
      readonly outputBytes: number;
    }
  | { readonly kind: "error"; readonly message: string };

export const SAMPLE_OAUTH_URL =
  "https://auth.example.com/oauth2/authorize?client_id=web_app_42&response_type=code&scope=openid%20profile%20email&redirect_uri=https%3A%2F%2Fapp.example.com%2Fcallback%3Fnext%3D%252Fdashboard&state=eyJyZXR1cm5UbyI6Ii9zZXR0aW5ncyJ9#section=login";

export const SAMPLE_URL_ENCODED =
  "https%3A%2F%2Fapi.example.com%2Fv1%2Fsearch%3Fq%3Dclean+energy%26region%3Dus-west-2";

export const SAMPLE_BASE64 =
  "eyJ1c2VyIjoiYWxleCIsInJvbGUiOiJlbmdpbmVlciIsIm5vdGUiOiJIZWxsbyDwn5GLIn0=";

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Inspect either a full URL (http/https/custom scheme) or a standalone query string (`?a=1&b=2` or `a=1&b=2`).
 */
export function inspectUrl(raw: string): UrlInspectResult {
  if (raw.length > MAX_INSPECT_URL_CHARS) {
    return {
      kind: "error",
      message: `URL exceeds the 64 KB inspector limit (${Math.round(raw.length / 1024)} KB).`,
    };
  }

  const trimmed = raw.trim();
  if (!trimmed) return { kind: "empty" };

  // Handle standalone query strings like `?foo=bar&baz=1` or `foo=bar&baz=1`
  const looksLikeFullUrl = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed);
  if (
    !looksLikeFullUrl &&
    (trimmed.startsWith("?") || (trimmed.includes("=") && !trimmed.includes(" ")))
  ) {
    const queryStr = trimmed.startsWith("?") ? trimmed.slice(1) : trimmed;
    const sp = new URLSearchParams(queryStr);
    const params: ParsedUrlParam[] = [];
    for (const [key, value] of sp.entries()) {
      if (params.length >= MAX_QUERY_PARAMS) {
        return {
          kind: "error",
          message: `Query string exceeds the ${MAX_QUERY_PARAMS}-parameter display limit.`,
        };
      }
      params.push({ key, value });
    }
    return {
      kind: "valid",
      isQueryOnly: true,
      protocol: null,
      host: null,
      pathname: null,
      decodedPathname: null,
      hash: null,
      decodedFull: safeDecodeURIComponent(trimmed.replaceAll("+", " ")),
      params,
    };
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return {
      kind: "error",
      message: "Enter a full URL (including https://) or a query string like ?foo=bar&baz=1.",
    };
  }

  const params: ParsedUrlParam[] = [];
  for (const [key, value] of url.searchParams.entries()) {
    if (params.length >= MAX_QUERY_PARAMS) {
      return {
        kind: "error",
        message: `URL exceeds the ${MAX_QUERY_PARAMS}-parameter display limit.`,
      };
    }
    params.push({ key, value });
  }

  const decodedPathname = safeDecodeURIComponent(url.pathname);
  const decodedHash = url.hash ? safeDecodeURIComponent(url.hash) : null;

  return {
    kind: "valid",
    isQueryOnly: false,
    protocol: url.protocol,
    host: url.host,
    pathname: url.pathname,
    decodedPathname,
    hash: decodedHash,
    decodedFull: safeDecodeURIComponent(url.href),
    params,
  };
}

/** Encode or decode URL strings cleanly using UTF-8 percent-encoding. */
export function transformUrlCodec(
  raw: string,
  options: { direction: CodecDirection; scope: UrlEncodeScope; plusAsSpace: boolean },
): CodecTransformResult {
  if (raw.length === 0) return { kind: "empty" };
  if (raw.length > MAX_URL_CODEC_CHARS) {
    return {
      kind: "error",
      message: `Input exceeds the 500 KB URL codec limit (${Math.round(raw.length / 1024)} KB).`,
    };
  }
  const encoder = new TextEncoder();

  try {
    let output: string;
    if (options.direction === "decode") {
      const prepared = options.plusAsSpace ? raw.replaceAll("+", " ") : raw;
      output = options.scope === "uri" ? decodeURI(prepared) : decodeURIComponent(prepared);
    } else {
      output = options.scope === "uri" ? encodeURI(raw) : encodeURIComponent(raw);
    }

    return {
      kind: "valid",
      output,
      inputBytes: encoder.encode(raw).length,
      outputBytes: encoder.encode(output).length,
    };
  } catch {
    return {
      kind: "error",
      message: "Malformed percent-encoding sequence (for example, an incomplete %XX escape).",
    };
  }
}

function bytesToBinaryChunked(bytes: Uint8Array): string {
  const chunks: string[] = [];
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
  }
  return chunks.join("");
}

/** Encode or decode full UTF-8 text as standard Base64 or URL-safe Base64URL. */
export function transformBase64(
  raw: string,
  options: { direction: CodecDirection; urlSafe: boolean },
): CodecTransformResult {
  if (raw.length === 0) return { kind: "empty" };
  if (raw.length > MAX_BASE64_CHARS) {
    return {
      kind: "error",
      message: `Input exceeds the 1 MB Base64 limit (${(raw.length / 1_000_000).toFixed(1)} MB).`,
    };
  }
  const encoder = new TextEncoder();

  if (options.direction === "encode") {
    const bytes = encoder.encode(raw);
    let output = btoa(bytesToBinaryChunked(bytes));
    if (options.urlSafe) {
      output = output.replaceAll("+", "-").replaceAll("/", "_").replaceAll(/=+$/g, "");
    }
    return {
      kind: "valid",
      output,
      inputBytes: bytes.length,
      outputBytes: encoder.encode(output).length,
    };
  }

  const cleaned = raw.trim().replaceAll(/\s+/g, "");
  if (!cleaned) return { kind: "empty" };
  const normalized = cleaned.replaceAll("-", "+").replaceAll("_", "/").replaceAll(/=+$/g, "");
  if (!/^[A-Za-z0-9+/]+$/.test(normalized) || normalized.length % 4 === 1) {
    return {
      kind: "error",
      message: "Input contains invalid Base64 / Base64URL characters or length.",
    };
  }

  const padLen = (4 - (normalized.length % 4)) % 4;
  try {
    const binary = atob(normalized + "=".repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const output = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return {
      kind: "valid",
      output,
      inputBytes: encoder.encode(raw).length,
      outputBytes: bytes.length,
    };
  } catch {
    return {
      kind: "error",
      message: "Decoded bytes are not valid UTF-8 text.",
    };
  }
}
