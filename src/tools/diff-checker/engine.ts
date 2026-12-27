export type DiffViewMode = "split" | "unified";

export interface InlineSegment {
  readonly kind: "equal" | "add" | "del";
  readonly text: string;
}

export interface DiffRow {
  readonly kind: "equal" | "add" | "del" | "modify";
  readonly leftLine: number | null;
  readonly rightLine: number | null;
  readonly leftText: string | null;
  readonly rightText: string | null;
  readonly leftSegments?: readonly InlineSegment[];
  readonly rightSegments?: readonly InlineSegment[];
}

export interface DiffStats {
  readonly added: number;
  readonly removed: number;
  readonly unchanged: number;
  readonly identical: boolean;
}

export interface DiffJsonNotice {
  readonly leftError: string | null;
  readonly rightError: string | null;
}

export interface DiffComputation {
  readonly rows: readonly DiffRow[];
  readonly stats: DiffStats;
  readonly jsonNotice: DiffJsonNotice;
  readonly leftFormatted: string;
  readonly rightFormatted: string;
}

export interface DiffOptions {
  readonly formatJson: boolean;
  readonly sortJsonKeys: boolean;
  readonly ignoreWhitespace: boolean;
}

export const SAMPLE_DIFF_LEFT = JSON.stringify(
  {
    service: "checkout-api",
    environment: "staging",
    replicas: 2,
    timeoutMs: 3000,
    features: {
      applePay: true,
      instantPayouts: false,
      retryBackoff: "linear",
    },
    allowedOrigins: ["https://staging.example.com", "https://admin.example.com"],
    logging: { level: "debug", sampleRate: 1.0 },
  },
  null,
  2,
);

// Intentionally reordered keys + semantic edits so toggling "Format & sort JSON" shines
export const SAMPLE_DIFF_RIGHT = `{
  "logging": {
    "sampleRate": 0.25,
    "level": "info"
  },
  "service": "checkout-api",
  "environment": "production",
  "replicas": 6,
  "timeoutMs": 3000,
  "features": {
    "retryBackoff": "exponential",
    "applePay": true,
    "instantPayouts": true,
    "fraudGuardV2": true
  },
  "allowedOrigins": [
    "https://app.example.com",
    "https://admin.example.com"
  ]
}`;

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value !== null && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      sorted[key] = sortKeysDeep(val);
    }
    return sorted;
  }
  return value;
}

function extractErrorLocation(raw: string, message: string): string {
  const lineCol = /line\s+(\d+)\s+column\s+(\d+)/i.exec(message);
  if (lineCol?.[1] && lineCol[2]) {
    return `${message}`;
  }
  const posMatch = /position\s+(\d+)/i.exec(message);
  if (posMatch?.[1]) {
    const offset = Math.min(raw.length, Math.max(0, Number(posMatch[1])));
    const lines = raw.slice(0, offset).split("\n");
    const col = (lines.at(-1)?.length ?? 0) + 1;
    return `Line ${lines.length}, col ${col}: ${message}`;
  }
  return message;
}

export function tryFormatJsonText(
  raw: string,
  sortKeys: boolean,
): { ok: true; text: string } | { ok: false; error: string } {
  if (raw.trim().length === 0) return { ok: true, text: "" };
  try {
    const parsed: unknown = JSON.parse(raw);
    const normalized = sortKeys ? sortKeysDeep(parsed) : parsed;
    return { ok: true, text: JSON.stringify(normalized, null, 2) };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Invalid JSON syntax.";
    return { ok: false, error: extractErrorLocation(raw, msg) };
  }
}

function splitLines(text: string): string[] {
  if (text.length === 0) return [];
  return text.replaceAll("\r\n", "\n").replaceAll("\r", "\n").split("\n");
}

function normalizeForCompare(line: string, ignoreWhitespace: boolean): string {
  return ignoreWhitespace ? line.trim().replaceAll(/\s+/g, " ") : line;
}

type RawOp =
  | { readonly kind: "equal"; readonly leftIdx: number; readonly rightIdx: number }
  | { readonly kind: "del"; readonly leftIdx: number }
  | { readonly kind: "add"; readonly rightIdx: number };

const MAX_LCS_CELLS = 4_000_000;

/**
 * Compute line-level diff operations using prefix/suffix trimming + exact LCS DP
 * (with a linear fallback for huge multi-thousand-line dissimilar files).
 */
function diffLineIndices(
  leftKeys: readonly string[],
  rightKeys: readonly string[],
): readonly RawOp[] {
  const n = leftKeys.length;
  const m = rightKeys.length;

  let start = 0;
  while (start < n && start < m && leftKeys[start] === rightKeys[start]) {
    start += 1;
  }

  let endL = n - 1;
  let endR = m - 1;
  while (endL >= start && endR >= start && leftKeys[endL] === rightKeys[endR]) {
    endL -= 1;
    endR -= 1;
  }

  const ops: RawOp[] = [];
  for (let i = 0; i < start; i += 1) {
    ops.push({ kind: "equal", leftIdx: i, rightIdx: i });
  }

  const midN = endL - start + 1;
  const midM = endR - start + 1;

  if (midN === 0) {
    for (let j = start; j <= endR; j += 1) {
      ops.push({ kind: "add", rightIdx: j });
    }
  } else if (midM === 0) {
    for (let i = start; i <= endL; i += 1) {
      ops.push({ kind: "del", leftIdx: i });
    }
  } else if (midN * midM <= MAX_LCS_CELLS) {
    const cols = midM + 1;
    const dp = new Uint32Array((midN + 1) * cols);

    for (let i = midN - 1; i >= 0; i -= 1) {
      const lKey = leftKeys[start + i];
      const rowOffset = i * cols;
      const nextRowOffset = (i + 1) * cols;
      for (let j = midM - 1; j >= 0; j -= 1) {
        if (lKey === rightKeys[start + j]) {
          dp[rowOffset + j] = (dp[nextRowOffset + j + 1] ?? 0) + 1;
        } else {
          const down = dp[nextRowOffset + j] ?? 0;
          const right = dp[rowOffset + j + 1] ?? 0;
          dp[rowOffset + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < midN && j < midM) {
      if (leftKeys[start + i] === rightKeys[start + j]) {
        ops.push({ kind: "equal", leftIdx: start + i, rightIdx: start + j });
        i += 1;
        j += 1;
      } else if ((dp[(i + 1) * cols + j] ?? 0) >= (dp[i * cols + j + 1] ?? 0)) {
        ops.push({ kind: "del", leftIdx: start + i });
        i += 1;
      } else {
        ops.push({ kind: "add", rightIdx: start + j });
        j += 1;
      }
    }
    while (i < midN) {
      ops.push({ kind: "del", leftIdx: start + i });
      i += 1;
    }
    while (j < midM) {
      ops.push({ kind: "add", rightIdx: start + j });
      j += 1;
    }
  } else {
    // Graceful linear fallback for massive files with thousands of changed lines
    for (let i = start; i <= endL; i += 1) {
      ops.push({ kind: "del", leftIdx: i });
    }
    for (let j = start; j <= endR; j += 1) {
      ops.push({ kind: "add", rightIdx: j });
    }
  }

  for (let offset = 1; offset <= n - 1 - endL; offset += 1) {
    ops.push({ kind: "equal", leftIdx: endL + offset, rightIdx: endR + offset });
  }

  return ops;
}

function tokenizeLine(line: string): string[] {
  return line.match(/\s+|[A-Za-z0-9_]+|[^\sA-Za-z0-9_]/g) ?? [];
}

function mergeSegments(segments: InlineSegment[]): InlineSegment[] {
  const merged: InlineSegment[] = [];
  for (const seg of segments) {
    const prev = merged.at(-1);
    if (prev && prev.kind === seg.kind) {
      merged[merged.length - 1] = { kind: prev.kind, text: prev.text + seg.text };
    } else {
      merged.push(seg);
    }
  }
  return merged;
}

/** Highlight changed tokens between two paired modified lines. */
export function computeInlineDiff(
  leftLine: string,
  rightLine: string,
): { leftSegments: readonly InlineSegment[]; rightSegments: readonly InlineSegment[] } {
  const a = tokenizeLine(leftLine);
  const b = tokenizeLine(rightLine);

  if (a.length * b.length > 50_000) {
    return {
      leftSegments: [{ kind: "del", text: leftLine }],
      rightSegments: [{ kind: "add", text: rightLine }],
    };
  }

  const cols = b.length + 1;
  const dp = new Uint16Array((a.length + 1) * cols);

  for (let i = a.length - 1; i >= 0; i -= 1) {
    const row = i * cols;
    const next = (i + 1) * cols;
    for (let j = b.length - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        dp[row + j] = (dp[next + j + 1] ?? 0) + 1;
      } else {
        const down = dp[next + j] ?? 0;
        const right = dp[row + j + 1] ?? 0;
        dp[row + j] = down >= right ? down : right;
      }
    }
  }

  const leftSegs: InlineSegment[] = [];
  const rightSegs: InlineSegment[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      const tok = a[i] ?? "";
      leftSegs.push({ kind: "equal", text: tok });
      rightSegs.push({ kind: "equal", text: tok });
      i += 1;
      j += 1;
    } else if ((dp[(i + 1) * cols + j] ?? 0) >= (dp[i * cols + j + 1] ?? 0)) {
      leftSegs.push({ kind: "del", text: a[i] ?? "" });
      i += 1;
    } else {
      rightSegs.push({ kind: "add", text: b[j] ?? "" });
      j += 1;
    }
  }
  while (i < a.length) {
    leftSegs.push({ kind: "del", text: a[i] ?? "" });
    i += 1;
  }
  while (j < b.length) {
    rightSegs.push({ kind: "add", text: b[j] ?? "" });
    j += 1;
  }

  return {
    leftSegments: mergeSegments(leftSegs),
    rightSegments: mergeSegments(rightSegs),
  };
}

/**
 * Compute a complete diff between two texts with optional JSON pretty-print/key-sorting
 * and whitespace normalization.
 */
export function computeDiff(
  rawLeft: string,
  rawRight: string,
  options: DiffOptions,
): DiffComputation {
  let leftText = rawLeft;
  let rightText = rawRight;
  let leftError: string | null = null;
  let rightError: string | null = null;

  if (options.formatJson) {
    const leftRes = tryFormatJsonText(rawLeft, options.sortJsonKeys);
    if (leftRes.ok) {
      leftText = leftRes.text;
    } else {
      leftError = leftRes.error;
    }

    const rightRes = tryFormatJsonText(rawRight, options.sortJsonKeys);
    if (rightRes.ok) {
      rightText = rightRes.text;
    } else {
      rightError = rightRes.error;
    }
  }

  const leftLines = splitLines(leftText);
  const rightLines = splitLines(rightText);
  const leftKeys = leftLines.map((l) => normalizeForCompare(l, options.ignoreWhitespace));
  const rightKeys = rightLines.map((l) => normalizeForCompare(l, options.ignoreWhitespace));

  const rawOps = diffLineIndices(leftKeys, rightKeys);
  const rows: DiffRow[] = [];

  let added = 0;
  let removed = 0;
  let unchanged = 0;

  // Group adjacent del/add blocks so paired lines render side-by-side with inline token highlights
  let idx = 0;
  while (idx < rawOps.length) {
    const op = rawOps[idx];
    if (!op) break;

    if (op.kind === "equal") {
      unchanged += 1;
      rows.push({
        kind: "equal",
        leftLine: op.leftIdx + 1,
        rightLine: op.rightIdx + 1,
        leftText: leftLines[op.leftIdx] ?? "",
        rightText: rightLines[op.rightIdx] ?? "",
      });
      idx += 1;
      continue;
    }

    const delIndices: number[] = [];
    const addIndices: number[] = [];
    while (idx < rawOps.length) {
      const cur = rawOps[idx];
      if (!cur || cur.kind === "equal") break;
      if (cur.kind === "del") delIndices.push(cur.leftIdx);
      else addIndices.push(cur.rightIdx);
      idx += 1;
    }

    const pairCount = Math.min(delIndices.length, addIndices.length);
    for (let k = 0; k < pairCount; k += 1) {
      const lIdx = delIndices[k] ?? 0;
      const rIdx = addIndices[k] ?? 0;
      const lText = leftLines[lIdx] ?? "";
      const rText = rightLines[rIdx] ?? "";
      const inline = computeInlineDiff(lText, rText);
      removed += 1;
      added += 1;
      rows.push({
        kind: "modify",
        leftLine: lIdx + 1,
        rightLine: rIdx + 1,
        leftText: lText,
        rightText: rText,
        leftSegments: inline.leftSegments,
        rightSegments: inline.rightSegments,
      });
    }

    for (let k = pairCount; k < delIndices.length; k += 1) {
      const lIdx = delIndices[k] ?? 0;
      removed += 1;
      rows.push({
        kind: "del",
        leftLine: lIdx + 1,
        rightLine: null,
        leftText: leftLines[lIdx] ?? "",
        rightText: null,
      });
    }

    for (let k = pairCount; k < addIndices.length; k += 1) {
      const rIdx = addIndices[k] ?? 0;
      added += 1;
      rows.push({
        kind: "add",
        leftLine: null,
        rightLine: rIdx + 1,
        leftText: null,
        rightText: rightLines[rIdx] ?? "",
      });
    }
  }

  return {
    rows,
    stats: {
      added,
      removed,
      unchanged,
      identical: added === 0 && removed === 0,
    },
    jsonNotice: { leftError, rightError },
    leftFormatted: leftText,
    rightFormatted: rightText,
  };
}

export type DisplayEntry =
  | { readonly type: "row"; readonly row: DiffRow }
  | { readonly type: "collapsed"; readonly hiddenCount: number };

/** Collapse long unchanged regions to `contextLines` around each change when `changesOnly` is active. */
export function buildDisplayEntries(
  rows: readonly DiffRow[],
  changesOnly: boolean,
  contextLines = 3,
): readonly DisplayEntry[] {
  if (!changesOnly) {
    return rows.map((row) => ({ type: "row", row }));
  }

  const visible = new Uint8Array(rows.length);
  for (let i = 0; i < rows.length; i += 1) {
    if (rows[i]?.kind !== "equal") {
      const from = Math.max(0, i - contextLines);
      const to = Math.min(rows.length - 1, i + contextLines);
      for (let k = from; k <= to; k += 1) visible[k] = 1;
    }
  }

  const out: DisplayEntry[] = [];
  let hiddenRun = 0;
  for (let i = 0; i < rows.length; i += 1) {
    if (visible[i]) {
      if (hiddenRun > 0) {
        out.push({ type: "collapsed", hiddenCount: hiddenRun });
        hiddenRun = 0;
      }
      const row = rows[i];
      if (row) out.push({ type: "row", row });
    } else {
      hiddenRun += 1;
    }
  }
  if (hiddenRun > 0) {
    out.push({ type: "collapsed", hiddenCount: hiddenRun });
  }
  return out;
}

/** Serialize diff rows into a standard unified diff patch string for clipboard copy. */
export function toUnifiedPatch(rows: readonly DiffRow[]): string {
  const lines: string[] = [];
  for (const row of rows) {
    if (row.kind === "equal") {
      lines.push(`  ${row.leftText ?? ""}`);
    } else if (row.kind === "del") {
      lines.push(`- ${row.leftText ?? ""}`);
    } else if (row.kind === "add") {
      lines.push(`+ ${row.rightText ?? ""}`);
    } else {
      lines.push(`- ${row.leftText ?? ""}`);
      lines.push(`+ ${row.rightText ?? ""}`);
    }
  }
  return lines.join("\n");
}
