export type DiffViewMode = "split" | "unified";
export type DiffInputFormat = "text" | "json" | "sql";

/** Sensible per-side guardrails to prevent browser tab freezes/OOM on multi-million-line pastes. */
export const MAX_DIFF_LINES = 200_000;
export const MAX_DIFF_CHARS = 10_000_000;

const MAX_MYERS_D = 1_024;
const MAX_GLOBAL_MYERS_STEPS = 1_500_000;
const MAX_INLINE_MODIFY_ROWS = 2_000;
const MAX_INLINE_LINE_CHARS = 2_000;

const BLOCKED_BINARY_PREFIXES = ["image/", "audio/", "video/", "font/"] as const;
const BLOCKED_BINARY_TYPES = new Set([
  "application/pdf",
  "application/zip",
  "application/gzip",
  "application/octet-stream",
  "application/x-executable",
]);

/** Validate a locally uploaded file before reading it into memory. */
export function validateDiffFile(fileSize: number, fileType: string): string | null {
  if (fileSize > MAX_DIFF_CHARS) {
    return `File exceeds the ${(MAX_DIFF_CHARS / 1_000_000).toFixed(0)} MB per-side limit (${(fileSize / 1_000_000).toFixed(1)} MB).`;
  }
  const normalizedType = fileType.toLowerCase();
  if (
    BLOCKED_BINARY_TYPES.has(normalizedType) ||
    BLOCKED_BINARY_PREFIXES.some((prefix) => normalizedType.startsWith(prefix))
  ) {
    return "Binary files cannot be compared as text. Choose a text, code, JSON, SQL, or config file.";
  }
  return null;
}

/** Reject binary payloads containing NUL bytes in their leading sample. */
export function isLikelyBinaryText(text: string): boolean {
  const sampleLen = Math.min(text.length, 8_192);
  for (let i = 0; i < sampleLen; i += 1) {
    if (text.charCodeAt(i) === 0) return true;
  }
  return false;
}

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
  readonly totalRows: number;
}

export interface DiffParseNotice {
  readonly leftError: string | null;
  readonly rightError: string | null;
}

export interface DiffLimitError {
  readonly side: "left" | "right";
  readonly message: string;
}

export interface DiffComputation {
  readonly kind: "ok";
  readonly rows: readonly DiffRow[];
  readonly stats: DiffStats;
  readonly parseNotice: DiffParseNotice;
}

export interface DiffTooLarge {
  readonly kind: "limit-exceeded";
  readonly error: DiffLimitError;
}

export type DiffResult = DiffComputation | DiffTooLarge;

export interface DiffOptions {
  readonly inputFormat: DiffInputFormat;
  readonly formatJson: boolean;
  readonly sortJsonKeys: boolean;
  readonly normalizeSql: boolean;
  readonly ignoreSqlComments: boolean;
  readonly ignoreWhitespace: boolean;
  readonly ignoreCase: boolean;
}

export const SAMPLE_DIFF_TEXT_LEFT = `# Staging environment config
APP_ENV=staging
API_TIMEOUT_MS=3000
LOG_LEVEL=debug
CACHE_TTL_SECONDS=60
FEATURE_NEW_CHECKOUT=false
ALLOWED_ORIGIN=https://staging.example.com`;

export const SAMPLE_DIFF_TEXT_RIGHT = `# Production environment config
APP_ENV=production
API_TIMEOUT_MS=5000
LOG_LEVEL=info
CACHE_TTL_SECONDS=300
FEATURE_NEW_CHECKOUT=true
FEATURE_FRAUD_GUARD=true
ALLOWED_ORIGIN=https://app.example.com`;

export const SAMPLE_DIFF_JSON_LEFT = JSON.stringify(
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

// Intentionally reordered keys + semantic edits so JSON key sorting shines
export const SAMPLE_DIFF_JSON_RIGHT = `{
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

export const SAMPLE_DIFF_SQL_LEFT = `-- Staging reporting query
select u.id, u.email, count(o.id) as order_count
from users u
left join orders o on o.user_id = u.id
where u.active = true and o.created_at >= '2026-01-01'
group by u.id, u.email
order by order_count desc
limit 50;`;

export const SAMPLE_DIFF_SQL_RIGHT = `/* Production reporting query */
SELECT u.id, u.email, COUNT(o.id) AS order_count, SUM(o.total_cents) AS total_spent
FROM users u
INNER JOIN orders o ON o.user_id = u.id
WHERE u.active = TRUE AND o.created_at >= '2026-01-01' AND o.status = 'paid'
GROUP BY u.id, u.email
HAVING COUNT(o.id) > 1
ORDER BY total_spent DESC
LIMIT 100;`;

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
    return message;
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

const SQL_KEYWORDS = new Set([
  "SELECT",
  "DISTINCT",
  "FROM",
  "WHERE",
  "AND",
  "OR",
  "NOT",
  "IN",
  "IS",
  "NULL",
  "TRUE",
  "FALSE",
  "AS",
  "ON",
  "USING",
  "JOIN",
  "INNER",
  "LEFT",
  "RIGHT",
  "FULL",
  "OUTER",
  "CROSS",
  "GROUP",
  "BY",
  "ORDER",
  "ASC",
  "DESC",
  "HAVING",
  "LIMIT",
  "OFFSET",
  "UNION",
  "ALL",
  "EXCEPT",
  "INTERSECT",
  "INSERT",
  "INTO",
  "VALUES",
  "UPDATE",
  "SET",
  "DELETE",
  "CREATE",
  "ALTER",
  "DROP",
  "TABLE",
  "INDEX",
  "VIEW",
  "WITH",
  "CASE",
  "WHEN",
  "THEN",
  "ELSE",
  "END",
  "BETWEEN",
  "LIKE",
  "ILIKE",
  "EXISTS",
  "COUNT",
  "SUM",
  "AVG",
  "MIN",
  "MAX",
  "COALESCE",
  "CAST",
  "OVER",
  "PARTITION",
  "RETURNING",
]);

const SQL_CLAUSE_BREAKS =
  /\s+\b(FROM|WHERE|INNER\s+JOIN|LEFT\s+(?:OUTER\s+)?JOIN|RIGHT\s+(?:OUTER\s+)?JOIN|FULL\s+(?:OUTER\s+)?JOIN|CROSS\s+JOIN|JOIN|GROUP\s+BY|HAVING|ORDER\s+BY|LIMIT|OFFSET|UNION(?:\s+ALL)?|SET|VALUES|RETURNING)\b/g;

/**
 * Strip `--` line comments and block comments while keeping single/double/backtick-quoted
 * literals intact.
 */
export function stripSqlComments(raw: string): string {
  let out = "";
  let i = 0;
  const len = raw.length;

  while (i < len) {
    const ch = raw[i];
    const next = raw[i + 1];

    // Preserve quoted strings & identifiers verbatim
    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < len) {
        const c = raw[i] ?? "";
        out += c;
        i += 1;
        if (c === quote) {
          if (raw[i] === quote) {
            out += quote;
            i += 1;
          } else {
            break;
          }
        }
      }
      continue;
    }

    if (ch === "-" && next === "-") {
      while (i < len && raw[i] !== "\n") i += 1;
      continue;
    }

    if (ch === "/" && next === "*") {
      i += 2;
      while (i < len && !(raw[i] === "*" && raw[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }

    out += ch ?? "";
    i += 1;
  }

  return out
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .join("\n");
}

/**
 * Normalize SQL for cleaner semantic diffs: uppercase keywords outside quoted literals,
 * collapse whitespace, and align major clauses onto consistent lines.
 */
export function formatSqlText(raw: string, stripComments = false): string {
  const base = stripComments ? stripSqlComments(raw) : raw;
  if (base.trim().length === 0) return "";

  // Tokenize into quoted strings, comments, words, and punctuation so literals stay untouched
  const tokens: string[] = [];
  let i = 0;
  const len = base.length;
  while (i < len) {
    const ch = base[i] ?? "";
    const next = base[i + 1] ?? "";

    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      let lit = ch;
      i += 1;
      while (i < len) {
        const c = base[i] ?? "";
        lit += c;
        i += 1;
        if (c === quote) {
          if (base[i] === quote) {
            lit += quote;
            i += 1;
          } else {
            break;
          }
        }
      }
      tokens.push(lit);
      continue;
    }

    if (ch === "-" && next === "-") {
      let comment = "";
      while (i < len && base[i] !== "\n") {
        comment += base[i] ?? "";
        i += 1;
      }
      tokens.push(`\n${comment.trim()}\n`);
      continue;
    }

    if (ch === "/" && next === "*") {
      let comment = "/*";
      i += 2;
      while (i < len && !(base[i] === "*" && base[i + 1] === "/")) {
        comment += base[i] ?? "";
        i += 1;
      }
      if (i < len) {
        comment += "*/";
        i += 2;
      }
      tokens.push(`\n${comment.trim()}\n`);
      continue;
    }

    if (/\s/.test(ch)) {
      while (i < len && /\s/.test(base[i] ?? "")) i += 1;
      tokens.push(" ");
      continue;
    }

    if (/[A-Za-z_]/.test(ch)) {
      let word = "";
      while (i < len && /[A-Za-z0-9_$]/.test(base[i] ?? "")) {
        word += base[i] ?? "";
        i += 1;
      }
      const upper = word.toUpperCase();
      tokens.push(SQL_KEYWORDS.has(upper) ? upper : word);
      continue;
    }

    tokens.push(ch);
    i += 1;
  }

  const joined = tokens
    .join("")
    .replaceAll(/[ \t]+/g, " ")
    .trim();
  const formatted = joined
    .replaceAll(SQL_CLAUSE_BREAKS, "\n$1")
    .replaceAll(/\s*;\s*/g, ";\n")
    .replaceAll(/\n{2,}/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join("\n");

  return formatted;
}

function splitLines(text: string): string[] {
  if (text.length === 0) return [];
  return text.replaceAll("\r\n", "\n").replaceAll("\r", "\n").split("\n");
}

function countLinesFast(text: string): number {
  if (text.length === 0) return 0;
  let count = 1;
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) count += 1;
  }
  return count;
}

function checkInputLimits(rawLeft: string, rawRight: string): DiffLimitError | null {
  if (rawLeft.length > MAX_DIFF_CHARS) {
    return {
      side: "left",
      message: `Original exceeds the ${(MAX_DIFF_CHARS / 1_000_000).toFixed(0)} MB per-side limit (${(rawLeft.length / 1_000_000).toFixed(1)} MB). Trim or split the input to compare locally.`,
    };
  }
  if (rawRight.length > MAX_DIFF_CHARS) {
    return {
      side: "right",
      message: `Modified exceeds the ${(MAX_DIFF_CHARS / 1_000_000).toFixed(0)} MB per-side limit (${(rawRight.length / 1_000_000).toFixed(1)} MB). Trim or split the input to compare locally.`,
    };
  }

  const leftLines = countLinesFast(rawLeft);
  if (leftLines > MAX_DIFF_LINES) {
    return {
      side: "left",
      message: `Original exceeds the ${MAX_DIFF_LINES.toLocaleString("en-US")}-line per-side limit (${leftLines.toLocaleString("en-US")} lines). Trim or split the file to compare locally.`,
    };
  }

  const rightLines = countLinesFast(rawRight);
  if (rightLines > MAX_DIFF_LINES) {
    return {
      side: "right",
      message: `Modified exceeds the ${MAX_DIFF_LINES.toLocaleString("en-US")}-line per-side limit (${rightLines.toLocaleString("en-US")} lines). Trim or split the file to compare locally.`,
    };
  }

  return null;
}

function normalizeForCompare(line: string, ignoreWhitespace: boolean, ignoreCase: boolean): string {
  let out = ignoreWhitespace ? line.trim().replaceAll(/\s+/g, " ") : line;
  if (ignoreCase) out = out.toLowerCase();
  return out;
}

type RawOp =
  | { readonly kind: "equal"; readonly leftIdx: number; readonly rightIdx: number }
  | { readonly kind: "del"; readonly leftIdx: number }
  | { readonly kind: "add"; readonly rightIdx: number };

/**
 * Longest Increasing Subsequence of matched `(leftIdx, rightIdx)` anchors in O(K log K),
 * used by Patience anchoring to slice massive 100k-line files into small independent hunks.
 */
function findUniqueAnchors(
  leftKeys: readonly string[],
  lStart: number,
  lEnd: number,
  rightKeys: readonly string[],
  rStart: number,
  rEnd: number,
): Array<{ leftIdx: number; rightIdx: number }> {
  const leftPos = new Map<string, number>();
  for (let i = lStart; i < lEnd; i += 1) {
    const key = leftKeys[i] ?? "";
    const prev = leftPos.get(key);
    if (prev === undefined) leftPos.set(key, i);
    else if (prev >= 0) leftPos.set(key, -1);
  }

  const rightPos = new Map<string, number>();
  for (let j = rStart; j < rEnd; j += 1) {
    const key = rightKeys[j] ?? "";
    const lIdx = leftPos.get(key);
    if (lIdx === undefined || lIdx < 0) continue;
    const prev = rightPos.get(key);
    if (prev === undefined) rightPos.set(key, j);
    else if (prev >= 0) rightPos.set(key, -1);
  }

  const pairs: Array<{ leftIdx: number; rightIdx: number }> = [];
  for (let i = lStart; i < lEnd; i += 1) {
    const key = leftKeys[i] ?? "";
    const lIdx = leftPos.get(key);
    if (lIdx !== i) continue;
    const rIdx = rightPos.get(key);
    if (rIdx !== undefined && rIdx >= 0) {
      pairs.push({ leftIdx: i, rightIdx: rIdx });
    }
  }

  if (pairs.length <= 1) return pairs;

  // Patience LIS on rightIdx
  const tails: number[] = [];
  const prevIdx = new Int32Array(pairs.length).fill(-1);

  for (let i = 0; i < pairs.length; i += 1) {
    const target = pairs[i]?.rightIdx ?? 0;
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const tailPairIdx = tails[mid] ?? 0;
      if ((pairs[tailPairIdx]?.rightIdx ?? 0) < target) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    if (lo > 0) prevIdx[i] = tails[lo - 1] ?? -1;
    tails[lo] = i;
  }

  const lis: Array<{ leftIdx: number; rightIdx: number }> = [];
  let cursor = tails.at(-1) ?? -1;
  while (cursor >= 0) {
    const pair = pairs[cursor];
    if (pair) lis.push(pair);
    cursor = prevIdx[cursor] ?? -1;
  }
  lis.reverse();
  return lis;
}

interface MyersWorkspace {
  readonly vForward: Int32Array;
  readonly vBackward: Int32Array;
  readonly offset: number;
  remainingSteps: number;
}

interface MiddleSnake {
  readonly startX: number;
  readonly startY: number;
  readonly endX: number;
  readonly endY: number;
  readonly editDist: number;
}

function createMyersWorkspace(): MyersWorkspace {
  const maxHalf = Math.ceil(MAX_MYERS_D / 2) + 2;
  const size = 2 * maxHalf + 1;
  return {
    vForward: new Int32Array(size),
    vBackward: new Int32Array(size),
    offset: maxHalf,
    remainingSteps: MAX_GLOBAL_MYERS_STEPS,
  };
}

/**
 * Find the middle snake in linear space O(D) using Myers' bidirectional search.
 * Shares two pre-allocated Int32Arrays across the entire diff and honors a global step budget
 * so pathological inputs with many large unanchored gaps never stall or allocate quadratic traces.
 */
function findMiddleSnake(
  leftKeys: readonly string[],
  lStart: number,
  n: number,
  rightKeys: readonly string[],
  rStart: number,
  m: number,
  ws: MyersWorkspace,
): MiddleSnake | null {
  const delta = n - m;
  const odd = (delta & 1) !== 0;
  const maxHalfD = Math.min(Math.ceil((n + m) / 2), Math.ceil(MAX_MYERS_D / 2));
  const { vForward, vBackward, offset } = ws;

  vForward[offset + 1] = 0;
  vBackward[offset + 1] = 0;

  for (let d = 0; d <= maxHalfD; d += 1) {
    if (ws.remainingSteps <= 0) return null;

    // Forward pass
    for (let k = -d; k <= d; k += 2) {
      ws.remainingSteps -= 1;
      let x: number;
      if (
        k === -d ||
        (k !== d && (vForward[offset + k - 1] ?? 0) < (vForward[offset + k + 1] ?? 0))
      ) {
        x = vForward[offset + k + 1] ?? 0;
      } else {
        x = (vForward[offset + k - 1] ?? 0) + 1;
      }
      let y = x - k;
      const startX = x;
      const startY = y;

      while (x < n && y < m && leftKeys[lStart + x] === rightKeys[rStart + y]) {
        x += 1;
        y += 1;
      }
      vForward[offset + k] = x;

      if (odd) {
        const rk = delta - k;
        if (rk >= -(d - 1) && rk <= d - 1 && x + (vBackward[offset + rk] ?? 0) >= n) {
          return { startX, startY, endX: x, endY: y, editDist: 2 * d - 1 };
        }
      }
    }

    if (ws.remainingSteps <= 0) return null;

    // Reverse pass (in reversed coordinates u = n - x, v = m - y, rk = u - v = delta - k)
    for (let rk = -d; rk <= d; rk += 2) {
      ws.remainingSteps -= 1;
      let u: number;
      if (
        rk === -d ||
        (rk !== d && (vBackward[offset + rk - 1] ?? 0) < (vBackward[offset + rk + 1] ?? 0))
      ) {
        u = vBackward[offset + rk + 1] ?? 0;
      } else {
        u = (vBackward[offset + rk - 1] ?? 0) + 1;
      }
      let v = u - rk;
      const endU = u;
      const endV = v;

      while (u < n && v < m && leftKeys[lStart + n - 1 - u] === rightKeys[rStart + m - 1 - v]) {
        u += 1;
        v += 1;
      }
      vBackward[offset + rk] = u;

      if (!odd) {
        const k = delta - rk;
        if (k >= -d && k <= d && (vForward[offset + k] ?? 0) + u >= n) {
          return {
            startX: n - u,
            startY: m - v,
            endX: n - endU,
            endY: m - endV,
            editDist: 2 * d,
          };
        }
      }
    }
  }

  return null;
}

/**
 * Linear-space Myers divide-and-conquer over `[lStart, lEnd)` vs `[rStart, rEnd)` with a global
 * work budget. Uses O(1) extra heap memory per gap and falls back cleanly to block replacement
 * when an unanchored gap exceeds the per-gap or global edit budget.
 */
function myersDiffRange(
  leftKeys: readonly string[],
  lStart: number,
  lEnd: number,
  rightKeys: readonly string[],
  rStart: number,
  rEnd: number,
  out: RawOp[],
  ws: MyersWorkspace,
): void {
  // Trim common prefix
  let ls = lStart;
  let rs = rStart;
  while (ls < lEnd && rs < rEnd && leftKeys[ls] === rightKeys[rs]) {
    out.push({ kind: "equal", leftIdx: ls, rightIdx: rs });
    ls += 1;
    rs += 1;
  }

  // Trim common suffix
  let le = lEnd;
  let re = rEnd;
  const suffixStart = le;
  while (le > ls && re > rs && leftKeys[le - 1] === rightKeys[re - 1]) {
    le -= 1;
    re -= 1;
  }
  const suffixLen = suffixStart - le;

  const n = le - ls;
  const m = re - rs;

  if (n === 0) {
    for (let j = rs; j < re; j += 1) out.push({ kind: "add", rightIdx: j });
  } else if (m === 0) {
    for (let i = ls; i < le; i += 1) out.push({ kind: "del", leftIdx: i });
  } else {
    const snake = findMiddleSnake(leftKeys, ls, n, rightKeys, rs, m, ws);
    if (!snake) {
      // Gap exceeded per-gap or global edit budget; emit clean block replacement in O(n + m)
      for (let i = ls; i < le; i += 1) out.push({ kind: "del", leftIdx: i });
      for (let j = rs; j < re; j += 1) out.push({ kind: "add", rightIdx: j });
    } else if (snake.editDist <= 1) {
      if (n > m) {
        let i = 0;
        while (i < m && leftKeys[ls + i] === rightKeys[rs + i]) {
          out.push({ kind: "equal", leftIdx: ls + i, rightIdx: rs + i });
          i += 1;
        }
        out.push({ kind: "del", leftIdx: ls + i });
        for (let k = i; k < m; k += 1) {
          out.push({ kind: "equal", leftIdx: ls + k + 1, rightIdx: rs + k });
        }
      } else {
        let j = 0;
        while (j < n && leftKeys[ls + j] === rightKeys[rs + j]) {
          out.push({ kind: "equal", leftIdx: ls + j, rightIdx: rs + j });
          j += 1;
        }
        out.push({ kind: "add", rightIdx: rs + j });
        for (let k = j; k < n; k += 1) {
          out.push({ kind: "equal", leftIdx: ls + k, rightIdx: rs + k + 1 });
        }
      }
    } else if (
      (snake.startX === 0 && snake.startY === 0 && snake.endX === 0 && snake.endY === 0) ||
      (snake.startX === n && snake.startY === m && snake.endX === n && snake.endY === m)
    ) {
      for (let i = ls; i < le; i += 1) out.push({ kind: "del", leftIdx: i });
      for (let j = rs; j < re; j += 1) out.push({ kind: "add", rightIdx: j });
    } else {
      myersDiffRange(leftKeys, ls, ls + snake.startX, rightKeys, rs, rs + snake.startY, out, ws);
      const snakeLen = snake.endX - snake.startX;
      for (let k = 0; k < snakeLen; k += 1) {
        out.push({
          kind: "equal",
          leftIdx: ls + snake.startX + k,
          rightIdx: rs + snake.startY + k,
        });
      }
      myersDiffRange(leftKeys, ls + snake.endX, le, rightKeys, rs + snake.endY, re, out, ws);
    }
  }

  for (let k = 0; k < suffixLen; k += 1) {
    out.push({ kind: "equal", leftIdx: le + k, rightIdx: re + k });
  }
}

/**
 * Recursive Patience + linear-space Myers diff over `[lStart, lEnd)` vs `[rStart, rEnd)`:
 * 1. Trims identical prefix/suffix in O(N)
 * 2. Splits huge ranges using Patience unique-line LIS anchors
 * 3. Solves each remaining gap in linear space with a shared global edit step budget
 */
function diffRange(
  leftKeys: readonly string[],
  lStart: number,
  lEnd: number,
  rightKeys: readonly string[],
  rStart: number,
  rEnd: number,
  out: RawOp[],
  ws: MyersWorkspace,
  anchorDepth: number,
): void {
  // Trim common prefix
  let ls = lStart;
  let rs = rStart;
  while (ls < lEnd && rs < rEnd && leftKeys[ls] === rightKeys[rs]) {
    out.push({ kind: "equal", leftIdx: ls, rightIdx: rs });
    ls += 1;
    rs += 1;
  }

  // Trim common suffix
  let le = lEnd;
  let re = rEnd;
  const suffixCountStart = le;
  while (le > ls && re > rs && leftKeys[le - 1] === rightKeys[re - 1]) {
    le -= 1;
    re -= 1;
  }
  const suffixLen = suffixCountStart - le;

  if (ls === le) {
    for (let j = rs; j < re; j += 1) out.push({ kind: "add", rightIdx: j });
  } else if (rs === re) {
    for (let i = ls; i < le; i += 1) out.push({ kind: "del", leftIdx: i });
  } else if (anchorDepth > 0 && le - ls + (re - rs) > 64) {
    const anchors = findUniqueAnchors(leftKeys, ls, le, rightKeys, rs, re);
    if (anchors.length > 0) {
      let curL = ls;
      let curR = rs;
      for (const anchor of anchors) {
        diffRange(
          leftKeys,
          curL,
          anchor.leftIdx,
          rightKeys,
          curR,
          anchor.rightIdx,
          out,
          ws,
          anchorDepth - 1,
        );
        out.push({ kind: "equal", leftIdx: anchor.leftIdx, rightIdx: anchor.rightIdx });
        curL = anchor.leftIdx + 1;
        curR = anchor.rightIdx + 1;
      }
      diffRange(leftKeys, curL, le, rightKeys, curR, re, out, ws, anchorDepth - 1);
    } else {
      myersDiffRange(leftKeys, ls, le, rightKeys, rs, re, out, ws);
    }
  } else {
    myersDiffRange(leftKeys, ls, le, rightKeys, rs, re, out, ws);
  }

  for (let k = 0; k < suffixLen; k += 1) {
    out.push({ kind: "equal", leftIdx: le + k, rightIdx: re + k });
  }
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
  if (leftLine.length > MAX_INLINE_LINE_CHARS || rightLine.length > MAX_INLINE_LINE_CHARS) {
    return {
      leftSegments: [{ kind: "del", text: leftLine }],
      rightSegments: [{ kind: "add", text: rightLine }],
    };
  }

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
 * Compute a complete diff between two inputs with guardrails, format-specific preprocessing
 * (Text / JSON / SQL), Patience+Myers line diff, and bounded inline token highlighting.
 */
export function computeDiff(rawLeft: string, rawRight: string, options: DiffOptions): DiffResult {
  const limitErr = checkInputLimits(rawLeft, rawRight);
  if (limitErr) {
    return { kind: "limit-exceeded", error: limitErr };
  }

  let leftText = rawLeft;
  let rightText = rawRight;
  let leftError: string | null = null;
  let rightError: string | null = null;

  if (options.inputFormat === "json" && options.formatJson) {
    const leftRes = tryFormatJsonText(rawLeft, options.sortJsonKeys);
    if (leftRes.ok) leftText = leftRes.text;
    else leftError = leftRes.error;

    const rightRes = tryFormatJsonText(rawRight, options.sortJsonKeys);
    if (rightRes.ok) rightText = rightRes.text;
    else rightError = rightRes.error;
  } else if (options.inputFormat === "sql") {
    if (options.normalizeSql) {
      leftText = formatSqlText(rawLeft, options.ignoreSqlComments);
      rightText = formatSqlText(rawRight, options.ignoreSqlComments);
    } else if (options.ignoreSqlComments) {
      leftText = stripSqlComments(rawLeft);
      rightText = stripSqlComments(rawRight);
    }
  }

  const leftLines = splitLines(leftText);
  const rightLines = splitLines(rightText);

  if (leftLines.length > MAX_DIFF_LINES) {
    return {
      kind: "limit-exceeded",
      error: {
        side: "left",
        message: `Formatted Original exceeds ${MAX_DIFF_LINES.toLocaleString("en-US")} lines (${leftLines.length.toLocaleString("en-US")} lines).`,
      },
    };
  }
  if (rightLines.length > MAX_DIFF_LINES) {
    return {
      kind: "limit-exceeded",
      error: {
        side: "right",
        message: `Formatted Modified exceeds ${MAX_DIFF_LINES.toLocaleString("en-US")} lines (${rightLines.length.toLocaleString("en-US")} lines).`,
      },
    };
  }

  const ignoreCase = options.inputFormat === "text" && options.ignoreCase;
  const needsKeyTransform = options.ignoreWhitespace || ignoreCase;
  const leftKeys = needsKeyTransform
    ? leftLines.map((l) => normalizeForCompare(l, options.ignoreWhitespace, ignoreCase))
    : leftLines;
  const rightKeys = needsKeyTransform
    ? rightLines.map((l) => normalizeForCompare(l, options.ignoreWhitespace, ignoreCase))
    : rightLines;

  const rawOps: RawOp[] = [];
  const ws = createMyersWorkspace();
  diffRange(leftKeys, 0, leftKeys.length, rightKeys, 0, rightKeys.length, rawOps, ws, 2);

  const rows: DiffRow[] = [];
  let added = 0;
  let removed = 0;
  let unchanged = 0;
  let inlineCount = 0;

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
      removed += 1;
      added += 1;

      if (inlineCount < MAX_INLINE_MODIFY_ROWS) {
        inlineCount += 1;
        const inline = computeInlineDiff(lText, rText);
        rows.push({
          kind: "modify",
          leftLine: lIdx + 1,
          rightLine: rIdx + 1,
          leftText: lText,
          rightText: rText,
          leftSegments: inline.leftSegments,
          rightSegments: inline.rightSegments,
        });
      } else {
        rows.push({
          kind: "modify",
          leftLine: lIdx + 1,
          rightLine: rIdx + 1,
          leftText: lText,
          rightText: rText,
        });
      }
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
    kind: "ok",
    rows,
    stats: {
      added,
      removed,
      unchanged,
      identical: added === 0 && removed === 0,
      totalRows: rows.length,
    },
    parseNotice: { leftError, rightError },
  };
}

export type DisplayEntry =
  | { readonly type: "row"; readonly row: DiffRow }
  | {
      readonly type: "collapsed";
      readonly hunkKey: string;
      readonly startIndex: number;
      readonly endIndex: number;
      readonly hiddenCount: number;
    };

/**
 * Collapse long unchanged regions to `contextLines` around each change when `collapseUnchanged`
 * is active, respecting individually expanded hunk keys.
 */
export function buildDisplayEntries(
  rows: readonly DiffRow[],
  collapseUnchanged: boolean,
  contextLines = 3,
  expandedHunks: ReadonlySet<string> = new Set(),
): readonly DisplayEntry[] {
  if (!collapseUnchanged) {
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
  let i = 0;
  while (i < rows.length) {
    if (visible[i]) {
      const row = rows[i];
      if (row) out.push({ type: "row", row });
      i += 1;
      continue;
    }

    const start = i;
    while (i < rows.length && !visible[i]) i += 1;
    const end = i;
    const hunkKey = `${start}-${end}`;

    if (expandedHunks.has(hunkKey)) {
      for (let k = start; k < end; k += 1) {
        const row = rows[k];
        if (row) out.push({ type: "row", row });
      }
    } else {
      out.push({
        type: "collapsed",
        hunkKey,
        startIndex: start,
        endIndex: end,
        hiddenCount: end - start,
      });
    }
  }
  return out;
}

export interface UnifiedLineItem {
  readonly type: "line" | "collapsed";
  readonly kind?: "equal" | "del" | "add";
  readonly leftLine?: number | null;
  readonly rightLine?: number | null;
  readonly text?: string;
  readonly segments?: readonly InlineSegment[];
  readonly hunkKey?: string;
  readonly hiddenCount?: number;
}

/** Flatten DisplayEntries into 1-row-per-item array for unified view & virtualization. */
export function buildUnifiedItems(entries: readonly DisplayEntry[]): readonly UnifiedLineItem[] {
  const items: UnifiedLineItem[] = [];
  for (const entry of entries) {
    if (entry.type === "collapsed") {
      items.push({
        type: "collapsed",
        hunkKey: entry.hunkKey,
        hiddenCount: entry.hiddenCount,
      });
      continue;
    }

    const { row } = entry;
    if (row.kind === "equal") {
      items.push({
        type: "line",
        kind: "equal",
        leftLine: row.leftLine,
        rightLine: row.rightLine,
        text: row.leftText ?? "",
      });
    } else if (row.kind === "del") {
      items.push({
        type: "line",
        kind: "del",
        leftLine: row.leftLine,
        rightLine: null,
        text: row.leftText ?? "",
      });
    } else if (row.kind === "add") {
      items.push({
        type: "line",
        kind: "add",
        leftLine: null,
        rightLine: row.rightLine,
        text: row.rightText ?? "",
      });
    } else {
      items.push({
        type: "line",
        kind: "del",
        leftLine: row.leftLine,
        rightLine: null,
        text: row.leftText ?? "",
        segments: row.leftSegments,
      });
      items.push({
        type: "line",
        kind: "add",
        leftLine: null,
        rightLine: row.rightLine,
        text: row.rightText ?? "",
        segments: row.rightSegments,
      });
    }
  }
  return items;
}

/** Return the display index of the first row of every contiguous change hunk in split entries. */
export function findChangeHunks(entries: readonly DisplayEntry[]): number[] {
  const hunks: number[] = [];
  let inChange = false;
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const isChanged = entry?.type === "row" && entry.row.kind !== "equal";
    if (isChanged && !inChange) {
      hunks.push(i);
      inChange = true;
    } else if (!isChanged) {
      inChange = false;
    }
  }
  return hunks;
}

/** Return the display index of the first row of every contiguous change hunk in unified items. */
export function findUnifiedChangeHunks(items: readonly UnifiedLineItem[]): number[] {
  const hunks: number[] = [];
  let inChange = false;
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const isChanged = item?.type === "line" && item.kind !== "equal";
    if (isChanged && !inChange) {
      hunks.push(i);
      inChange = true;
    } else if (!isChanged) {
      inChange = false;
    }
  }
  return hunks;
}

/** Serialize diff rows into a standard unified diff patch string for clipboard copy or download. */
export function toUnifiedPatch(
  rows: readonly DiffRow[],
  labels?: { readonly left?: string; readonly right?: string },
): string {
  const lines: string[] = [];
  if (labels) {
    lines.push(`--- a/${labels.left || "original"}`);
    lines.push(`+++ b/${labels.right || "modified"}`);
  }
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
