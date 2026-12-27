export type JsonIndentMode = "2" | "4" | "tab" | "minify";

export interface JsonStats {
  readonly rootType: string;
  readonly keyCount: number;
  readonly maxDepth: number;
  readonly inputBytes: number;
  readonly outputBytes: number;
  readonly canUnescape: boolean;
}

export interface JsonFormatSuccess {
  readonly kind: "valid";
  readonly value: unknown;
  readonly formatted: string;
  readonly stats: JsonStats;
}

export interface JsonFormatError {
  readonly kind: "error";
  readonly message: string;
  readonly line: number | null;
  readonly column: number | null;
}

export interface JsonFormatEmpty {
  readonly kind: "empty";
}

export type JsonFormatResult = JsonFormatEmpty | JsonFormatSuccess | JsonFormatError;

export const SAMPLE_JSON = JSON.stringify({
  service: "billing-api",
  environment: "staging",
  requestId: "req_01J9X4K2M8",
  latencyMs: 42.7,
  ok: true,
  metadata: null,
  items: [
    { sku: "plan_pro", seats: 5, unitPriceCents: 2900 },
    { sku: "addon_audit", seats: 1, unitPriceCents: 1500 },
  ],
});

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeysDeep);
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a.localeCompare(b),
    );
    const sorted: Record<string, unknown> = {};
    for (const [key, val] of entries) {
      sorted[key] = sortKeysDeep(val);
    }
    return sorted;
  }
  return value;
}

function inspectJsonStructure(value: unknown): {
  rootType: string;
  keyCount: number;
  maxDepth: number;
} {
  const rootType =
    value === null
      ? "null"
      : Array.isArray(value)
        ? `Array (${value.length})`
        : typeof value === "object"
          ? `Object (${Object.keys(value as Record<string, unknown>).length} keys)`
          : typeof value;

  let keyCount = 0;
  let maxDepth = 0;

  const walk = (node: unknown, depth: number): void => {
    if (depth > maxDepth) maxDepth = depth;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
    } else if (node !== null && typeof node === "object") {
      const entries = Object.entries(node as Record<string, unknown>);
      keyCount += entries.length;
      for (const [, child] of entries) walk(child, depth + 1);
    }
  };

  walk(value, 0);
  return { rootType, keyCount, maxDepth };
}

function extractLineColumn(
  raw: string,
  errorMessage: string,
): { line: number | null; column: number | null } {
  const lineColMatch = /line\s+(\d+)\s+column\s+(\d+)/i.exec(errorMessage);
  if (lineColMatch?.[1] && lineColMatch[2]) {
    return { line: Number(lineColMatch[1]), column: Number(lineColMatch[2]) };
  }

  const posMatch = /position\s+(\d+)/i.exec(errorMessage);
  if (posMatch?.[1]) {
    const offset = Math.min(raw.length, Math.max(0, Number(posMatch[1])));
    const before = raw.slice(0, offset);
    const lines = before.split("\n");
    const lastLine = lines.at(-1) ?? "";
    return { line: lines.length, column: lastLine.length + 1 };
  }

  return { line: null, column: null };
}

function isNestedJsonString(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return false;
  try {
    const inner: unknown = JSON.parse(trimmed);
    return typeof inner === "object" && inner !== null;
  } catch {
    return false;
  }
}

export function formatJsonInput(
  raw: string,
  options: { indent: JsonIndentMode; sortKeys: boolean },
): JsonFormatResult {
  if (raw.trim().length === 0) return { kind: "empty" };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid JSON syntax.";
    const { line, column } = extractLineColumn(raw, message);
    return { kind: "error", message, line, column };
  }

  const normalized = options.sortKeys ? sortKeysDeep(parsed) : parsed;
  const space =
    options.indent === "minify"
      ? undefined
      : options.indent === "tab"
        ? "\t"
        : Number(options.indent);
  const formatted = JSON.stringify(normalized, null, space);
  const { rootType, keyCount, maxDepth } = inspectJsonStructure(normalized);
  const encoder = new TextEncoder();

  return {
    kind: "valid",
    value: normalized,
    formatted,
    stats: {
      rootType,
      keyCount,
      maxDepth,
      inputBytes: encoder.encode(raw).length,
      outputBytes: encoder.encode(formatted).length,
      canUnescape: isNestedJsonString(parsed),
    },
  };
}

/**
 * Unwrap a JSON-encoded string literal (e.g. `"{\"a\":1}"` copied from logs) into raw JSON text.
 * Returns null if the input is not a JSON string containing valid JSON.
 */
export function unescapeJsonString(raw: string): string | null {
  try {
    const outer: unknown = JSON.parse(raw);
    if (typeof outer !== "string") return null;
    const inner: unknown = JSON.parse(outer);
    return JSON.stringify(inner, null, 2);
  } catch {
    return null;
  }
}
