export const MAX_SPEC_BYTES = 5 * 1024 * 1024;
const MAX_REF_DEPTH = 32;
const MAX_POINTER_SEGMENTS = 128;
const MAX_SCHEMA_NODES = 2_000;
const MAX_SAMPLE_NODES = 2_000;
const MAX_TOTAL_MEDIA_CONTENTS = 2_000;
const MAX_TOTAL_PARAMETERS = 2_000;
const MAX_TOTAL_RESPONSES = 2_000;
const MAX_EXAMPLE_RESOLUTIONS = 2_000;
const MAX_REF_RESOLUTIONS = 4_000;
const MAX_SERIALIZED_SAMPLES = 500;
const MAX_TOTAL_SAMPLE_CHARS = 512_000;
const MAX_OPERATIONS = 1_000;
const MAX_GROUPED_CARDS = 1_500;
const MAX_GROUPED_CARD_WEIGHT = 10_000;
const MAX_TAGS_PER_OP = 20;
const MAX_OP_TAG_SCAN = 200;
const MAX_PARAMS_PER_OP = 100;
const MAX_RESPONSES_PER_OP = 50;
const MAX_MEDIA_TYPES = 10;
const MAX_SERVERS = 50;
const MAX_SERVER_VAR_DEFAULT_LENGTH = 512;
const MAX_SERVER_URL_LENGTH = 2_048;
const MAX_SECURITY_SCHEMES = 50;
const MAX_TAGS = 200;
const MAX_PATHS = 2_000;
const MAX_PATH_ITEM_KEY_SCAN = 64;
const MAX_PATH_LENGTH = 2_048;
const MAX_REQUIRED_KEYS = 200;
const MAX_SCHEMA_MERGE_KEYS = 200;
const MAX_CACHED_KEYS = 501;
const MAX_SUMMARY_CHARS = 512;
const MAX_DESCRIPTION_CHARS = 8_192;
const MAX_DIAGNOSTICS = 200;
const MAX_DIAG_KEY_LEN = 256;
const MAX_DIAG_FIELD_LEN = 512;
const MAX_CURL_LENGTH = 8_192;
const MAX_SAMPLE_JSON_CHARS = 24_000;

export const HTTP_METHODS = [
  "get",
  "post",
  "put",
  "patch",
  "delete",
  "head",
  "options",
  "trace",
] as const;

export type HttpMethod = (typeof HTTP_METHODS)[number];

const HTTP_METHOD_SET = new Set<string>(HTTP_METHODS);
const PATH_ITEM_METADATA_KEYS = new Set([
  "$ref",
  "summary",
  "description",
  "servers",
  "parameters",
]);
const FORBIDDEN_POINTER_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const OPENAPI_VERSION_RE = /^3\.\d+(?:\.\d+)?$/;
const OPENAPI_30_RE = /^3\.0(?:\.\d+)?$/;
const TEMPLATE_PARAM_RE = /\{([^{}/]+)\}/g;
const HEADER_TOKEN_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

const encoder = new TextEncoder();

export interface OpenApiDiagnostic {
  readonly severity: "error" | "warning";
  readonly path: string;
  readonly message: string;
}

export interface OpenApiServer {
  readonly url: string;
  readonly description: string | null;
}

export interface OpenApiSecurityScheme {
  readonly name: string;
  readonly type: string;
  readonly scheme: string | null;
  readonly bearerFormat: string | null;
  readonly headerName: string | null;
  readonly inLocation: string | null;
  readonly description: string | null;
}

export interface SchemaNode {
  readonly name: string | null;
  readonly typeLabel: string;
  readonly description: string | null;
  readonly required: boolean;
  readonly deprecated: boolean;
  readonly refName: string | null;
  readonly circular: boolean;
  readonly externalRef: string | null;
  readonly unresolvedRef: string | null;
  readonly enumValues: readonly string[];
  readonly defaultValue: string | null;
  readonly exampleValue: string | null;
  readonly properties: readonly SchemaNode[];
  readonly items: SchemaNode | null;
  readonly variants: readonly SchemaNode[];
  readonly variantKind: "allOf" | "oneOf" | "anyOf" | null;
  readonly truncated: boolean;
}

export interface OpenApiParameter {
  readonly name: string;
  readonly inLocation: string;
  readonly required: boolean;
  readonly deprecated: boolean;
  readonly description: string | null;
  readonly typeLabel: string;
  readonly enumValues: readonly string[];
  readonly exampleValue: string | null;
}

export interface OpenApiMediaContent {
  readonly mediaType: string;
  readonly schema: SchemaNode | null;
  readonly sampleJson: string | null;
}

export interface OpenApiRequestBody {
  readonly required: boolean;
  readonly description: string | null;
  readonly contents: readonly OpenApiMediaContent[];
}

export interface OpenApiResponse {
  readonly statusCode: string;
  readonly description: string;
  readonly contents: readonly OpenApiMediaContent[];
}

export interface OpenApiOperation {
  readonly id: string;
  readonly method: Uppercase<HttpMethod>;
  readonly path: string;
  readonly summary: string | null;
  readonly description: string | null;
  readonly operationId: string | null;
  readonly tags: readonly string[];
  readonly deprecated: boolean;
  readonly parameters: readonly OpenApiParameter[];
  readonly requestBody: OpenApiRequestBody | null;
  readonly responses: readonly OpenApiResponse[];
  readonly securityRequirements: readonly string[];
  readonly hasExplicitEmptySecurity: boolean;
}

export interface OpenApiTagGroup {
  readonly name: string;
  readonly description: string | null;
  readonly operations: readonly OpenApiOperation[];
}

export interface ParsedOpenApiDoc {
  readonly openapiVersion: string;
  readonly title: string;
  readonly version: string;
  readonly description: string | null;
  readonly servers: readonly OpenApiServer[];
  readonly securitySchemes: readonly OpenApiSecurityScheme[];
  readonly globalSecurity: readonly string[];
  readonly tags: readonly OpenApiTagGroup[];
  readonly operations: readonly OpenApiOperation[];
  readonly diagnostics: readonly OpenApiDiagnostic[];
  readonly diagnosticsTruncated: boolean;
  readonly operationsTruncated: boolean;
  readonly cardsTruncated: boolean;
  readonly byteSize: number;
  readonly schemaCount: number;
}

export type OpenApiParseResult =
  | { readonly ok: true; readonly doc: ParsedOpenApiDoc }
  | { readonly ok: false; readonly error: string };

interface NodeBudget {
  nodes: number;
  readonly limit: number;
}

interface ParseBudgets {
  readonly schema: NodeBudget;
  readonly sample: NodeBudget;
  schemaTruncated: boolean;
  mediaContents: number;
  mediaTruncated: boolean;
  parsedParameters: number;
  emittedParameters: number;
  parametersTruncated: boolean;
  totalResponses: number;
  responsesTruncated: boolean;
  exampleResolutions: number;
  refResolutions: number;
  refResolutionsTruncated: boolean;
  serializedSamples: number;
  serializedSampleChars: number;
}

interface ResolvedRefObject {
  readonly value: Record<string, unknown> | null;
  readonly circular: boolean;
}

interface CachedPointerLookup {
  readonly resolved: JsonPointerResolution;
  readonly display: string;
  readonly boundedRef: string | null;
}

interface FailureDiagnostic {
  readonly severity: "error" | "warning";
  readonly message: string;
  emitted: boolean;
}

interface ResolvedSchemaRef {
  readonly value: Record<string, unknown> | boolean | null;
  readonly refName: string | null;
  readonly circular: boolean;
  readonly externalRef: string | null;
  readonly unresolvedRef: string | null;
  readonly chainDepth: number;
  readonly traversedRefs: readonly string[];
  readonly failureDiagnostic?: FailureDiagnostic;
  readonly hitBudgetLimit?: boolean;
}

interface ParseCaches {
  readonly scalarPreviews: WeakMap<object, string | null>;
  readonly sampleJson: WeakMap<object, string | null>;
  readonly stringSamples: Map<string, string | null>;
  readonly requiredSets: WeakMap<object, ReadonlySet<string>>;
  readonly refObjects: WeakMap<object, ResolvedRefObject>;
  readonly schemaRefs: WeakMap<object, ResolvedSchemaRef>;
  readonly pointerResults: Map<string, CachedPointerLookup>;
  readonly objectKeys: WeakMap<object, readonly string[]>;
  readonly oversizedSamples: WeakSet<object>;
}

interface DiagnosticCollector {
  list: OpenApiDiagnostic[];
  seen: Set<string>;
  truncated: boolean;
  add: (severity: "error" | "warning", path: string, message: string) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function getOwn(obj: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(obj, key) ? obj[key] : undefined;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asBoundedString(value: unknown, maxLen: number): string | null {
  if (typeof value !== "string" || value.length === 0) return null;
  if (value.length <= maxLen) return value;
  const suffix = maxLen >= 1024 ? "… (truncated)" : "…";
  return `${value.slice(0, maxLen - suffix.length)}${suffix}`;
}

function diagToken(value: string): string {
  return asBoundedString(value, MAX_DIAG_FIELD_LEN) ?? value;
}

export interface OperationRenderCost {
  readonly nodes: number;
  readonly rows: number;
  readonly chars: number;
  readonly sampleChars: number;
}

function accumulateSchemaCost(
  node: SchemaNode | null,
  acc: { schemaNodes: number; chars: number },
): void {
  if (!node) return;
  acc.schemaNodes += 1;
  acc.chars +=
    (node.name?.length ?? 0) +
    node.typeLabel.length +
    (node.description?.length ?? 0) +
    (node.refName?.length ?? 0) +
    (node.externalRef?.length ?? 0) +
    (node.unresolvedRef?.length ?? 0) +
    (node.defaultValue?.length ?? 0) +
    (node.exampleValue?.length ?? 0);
  for (const val of node.enumValues) acc.chars += val.length;
  for (const prop of node.properties) accumulateSchemaCost(prop, acc);
  accumulateSchemaCost(node.items, acc);
  for (const variant of node.variants) accumulateSchemaCost(variant, acc);
}

export function measureOperationRenderCost(op: OpenApiOperation): OperationRenderCost {
  const acc = { schemaNodes: 0, chars: 0 };
  acc.chars +=
    op.path.length +
    (op.summary?.length ?? 0) +
    (op.description?.length ?? 0) +
    (op.operationId?.length ?? 0);
  if (!op.hasExplicitEmptySecurity && op.securityRequirements.length > 0) {
    acc.chars += 6;
    for (const secName of op.securityRequirements) acc.chars += secName.length + 2;
  }
  let sampleChars = 0;
  let headerParamCount = 0;

  for (const param of op.parameters) {
    if (param.inLocation === "header") headerParamCount += 1;
    acc.chars +=
      param.name.length +
      param.inLocation.length +
      param.typeLabel.length +
      (param.description?.length ?? 0) +
      (param.exampleValue?.length ?? 0);
    for (const val of param.enumValues) acc.chars += val.length;
  }

  let firstReqSampleLen = 0;
  if (op.requestBody) {
    acc.chars += op.requestBody.description?.length ?? 0;
    for (const content of op.requestBody.contents) {
      if (content.sampleJson) {
        acc.chars += op.path.length * 2 + content.mediaType.length * 3 + op.method.length * 2 + 71;
        if (firstReqSampleLen === 0 && content.mediaType.toLowerCase().includes("json")) {
          firstReqSampleLen = content.sampleJson.length;
        }
        sampleChars += content.sampleJson.length;
      } else {
        acc.chars += content.mediaType.length;
      }
      accumulateSchemaCost(content.schema, acc);
    }
  }

  for (const resp of op.responses) {
    acc.chars += resp.statusCode.length + (resp.description?.length ?? 0);
    for (const content of resp.contents) {
      if (content.sampleJson) {
        acc.chars +=
          op.path.length * 2 +
          resp.statusCode.length * 2 +
          content.mediaType.length * 3 +
          op.method.length * 2 +
          65;
        sampleChars += content.sampleJson.length;
      } else {
        acc.chars += content.mediaType.length;
      }
      accumulateSchemaCost(content.schema, acc);
    }
  }

  const curlEstimate = Math.min(
    MAX_CURL_LENGTH,
    128 +
      op.path.length +
      headerParamCount * 48 +
      op.securityRequirements.length * 40 +
      firstReqSampleLen,
  );
  acc.chars += curlEstimate;

  const nodes = op.parameters.length + op.responses.length + acc.schemaNodes;
  const chars = acc.chars + sampleChars;
  // Worst-case JSON tokenizer density is ~2 chars/token (e.g., `[],` or unclosed string tokens).
  const rows = 1 + nodes + Math.ceil(sampleChars / 2);
  return { nodes, rows, chars, sampleChars };
}

function computeOperationWeight(op: OpenApiOperation): number {
  const cost = measureOperationRenderCost(op);
  const proseChars = cost.chars - cost.sampleChars;
  return Math.max(1, cost.nodes + Math.ceil(cost.sampleChars / 64) + Math.ceil(proseChars / 256));
}

function isAllowedCurlUrl(candidate: string): boolean {
  if (/^\/(?![/\\])/.test(candidate)) return true;
  if (!/^https?:\/\/(?![/\\])/i.test(candidate)) return false;
  const authority = /^https?:\/\/([^/?#]+)/i.exec(candidate)?.[1];
  if (
    !authority ||
    authority.includes("@") ||
    authority.includes("\\") ||
    authority.startsWith(":")
  ) {
    return false;
  }
  try {
    const parsed = new URL(candidate);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      parsed.hostname.length > 0 &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}

function takeOwnKeys(
  obj: Record<string, unknown>,
  limit: number,
  skip?: (key: string) => boolean,
  cache?: WeakMap<object, readonly string[]>,
): string[] {
  if (limit <= 0) return [];
  // Cache bounded own-key slices so repeated visits to dictionary-mode $ref-shared
  // objects do not re-trigger V8's full-object key enumeration on every access.
  if (cache && limit <= MAX_CACHED_KEYS) {
    let cached = cache.get(obj);
    if (!cached) {
      const collected: string[] = [];
      for (const key in obj) {
        if (!Object.hasOwn(obj, key)) continue;
        collected.push(key);
        if (collected.length >= MAX_CACHED_KEYS) break;
      }
      cached = collected;
      cache.set(obj, cached);
    }
    if (!skip) return cached.length <= limit ? [...cached] : cached.slice(0, limit);
    const filtered: string[] = [];
    for (const key of cached) {
      if (skip(key)) continue;
      filtered.push(key);
      if (filtered.length >= limit) break;
    }
    return filtered;
  }

  const out: string[] = [];
  for (const key in obj) {
    if (!Object.hasOwn(obj, key)) continue;
    if (skip?.(key)) continue;
    out.push(key);
    if (out.length >= limit) break;
  }
  return out;
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function validateSpecFile(file: {
  name: string;
  size: number;
  type: string;
}): string | null {
  if (file.size > MAX_SPEC_BYTES) {
    return `File is too large (${formatByteSize(file.size)}). Maximum supported spec size is 5 MB.`;
  }
  const lowerName = file.name.toLowerCase();
  const isJsonExt = lowerName.endsWith(".json");
  const isYamlExt = lowerName.endsWith(".yaml") || lowerName.endsWith(".yml");
  if (isYamlExt) {
    return "YAML files are not supported in this JSON-only viewer. Export or convert the spec to OpenAPI 3.0/3.1 JSON first.";
  }
  const isJsonMime =
    file.type === "" ||
    file.type === "application/json" ||
    file.type === "text/json" ||
    file.type === "text/plain";
  if (!isJsonExt && !isJsonMime) {
    return `Unsupported file type (${diagToken(file.type)}). Choose an OpenAPI .json file.`;
  }
  return null;
}

function createDiagnosticCollector(): DiagnosticCollector {
  const list: OpenApiDiagnostic[] = [];
  const seen = new Set<string>();
  const collector: DiagnosticCollector = {
    list,
    seen,
    truncated: false,
    add(severity, path, message) {
      if (list.length >= MAX_DIAGNOSTICS) {
        collector.truncated = true;
        return;
      }
      const boundedPath =
        path.length > MAX_DIAG_FIELD_LEN ? `${path.slice(0, MAX_DIAG_FIELD_LEN - 1)}…` : path;
      const boundedMessage =
        message.length > MAX_DIAG_FIELD_LEN
          ? `${message.slice(0, MAX_DIAG_FIELD_LEN - 1)}…`
          : message;
      const key = `${severity}|${boundedPath}|${boundedMessage}`.slice(0, MAX_DIAG_KEY_LEN);
      if (seen.has(key)) return;
      seen.add(key);
      list.push({ severity, path: boundedPath, message: boundedMessage });
    },
  };
  return collector;
}

function decodePointerToken(segment: string): string {
  let decoded = segment;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    // Keep original segment when not valid percent-encoding
  }
  return decoded.replace(/~1/g, "/").replace(/~0/g, "~");
}

function decodeDisplaySegment(segment: string): string {
  let candidate = segment;
  for (let attempt = 0; attempt <= 4; attempt += 1) {
    try {
      return decodeURIComponent(candidate).replace(/~1/g, "/").replace(/~0/g, "~");
    } catch {
      const trimmed = candidate.replace(/%[0-9a-fA-F]{0,2}$/, "");
      if (trimmed === candidate) break;
      candidate = trimmed;
    }
  }
  return segment.replace(/~1/g, "/").replace(/~0/g, "~");
}

function refDisplayName(ref: string): string {
  const idx = ref.lastIndexOf("/");
  const isWhole = idx < 0 || idx === ref.length - 1;
  const raw = isWhole ? ref : ref.slice(idx + 1);
  const wasSliced = !isWhole && raw.length > MAX_SUMMARY_CHARS * 4;
  let candidate = raw;
  if (wasSliced) {
    candidate = raw.slice(0, MAX_SUMMARY_CHARS * 4);
    const lastCode = candidate.charCodeAt(candidate.length - 1);
    if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
      candidate = candidate.slice(0, -1);
    }
  } else if (isWhole && raw.length > MAX_SUMMARY_CHARS * 4) {
    candidate = raw.slice(0, MAX_SUMMARY_CHARS * 4);
  }
  const decoded = isWhole
    ? candidate
    : wasSliced
      ? decodeDisplaySegment(candidate)
      : decodePointerToken(candidate);
  return asBoundedString(decoded, MAX_SUMMARY_CHARS) ?? decoded;
}

/**
 * Merge OpenAPI 3.1 sibling keywords on schema `$ref` objects with bounded key counts
 * so giant objects cannot amplify CPU via repeated shallow copies.
 */
function mergeSchemaSiblings(
  resolved: Record<string, unknown>,
  rawWithRef: Record<string, unknown>,
  keyCache: WeakMap<object, readonly string[]>,
): Record<string, unknown> {
  const skipMeta = (k: string): boolean => k === "$ref" || FORBIDDEN_POINTER_KEYS.has(k);
  const skipForbidden = (k: string): boolean => FORBIDDEN_POINTER_KEYS.has(k);
  const siblingKeys = takeOwnKeys(rawWithRef, MAX_SCHEMA_MERGE_KEYS, skipMeta, keyCache);
  if (siblingKeys.length === 0) return resolved;

  const merged: Record<string, unknown> = {};
  for (const key of takeOwnKeys(resolved, MAX_SCHEMA_MERGE_KEYS, skipForbidden, keyCache)) {
    merged[key] = resolved[key];
  }

  for (const key of siblingKeys) {
    const siblingVal = rawWithRef[key];
    const baseVal = getOwn(merged, key);
    if (key === "properties" && isRecord(baseVal) && isRecord(siblingVal)) {
      const mergedProps: Record<string, unknown> = {};
      for (const propKey of takeOwnKeys(baseVal, MAX_SCHEMA_MERGE_KEYS, skipForbidden, keyCache)) {
        mergedProps[propKey] = baseVal[propKey];
      }
      for (const propKey of takeOwnKeys(
        siblingVal,
        MAX_SCHEMA_MERGE_KEYS,
        skipForbidden,
        keyCache,
      )) {
        mergedProps[propKey] = siblingVal[propKey];
      }
      merged.properties = mergedProps;
    } else if (key === "required" && Array.isArray(baseVal) && Array.isArray(siblingVal)) {
      const combined = new Set<string>();
      for (const entry of baseVal.slice(0, MAX_REQUIRED_KEYS)) {
        if (typeof entry === "string") combined.add(entry);
      }
      for (const entry of siblingVal.slice(0, MAX_REQUIRED_KEYS)) {
        if (typeof entry === "string" && combined.size < MAX_REQUIRED_KEYS) combined.add(entry);
      }
      merged.required = Array.from(combined);
    } else {
      merged[key] = siblingVal;
    }
  }

  return merged;
}

export type JsonPointerResolution =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly reason: "external" | "forbidden" | "invalid" | "missing" };

/**
 * Safely resolve a local RFC 6901 JSON Pointer (`#/...`) inside the parsed OpenAPI document.
 * External refs are never fetched; prototype-pollution segments are rejected.
 */
export function resolveJsonPointer(root: unknown, ref: string): JsonPointerResolution {
  if (!ref.startsWith("#")) {
    return { ok: false, reason: "external" };
  }
  if (ref === "#") {
    return { ok: true, value: root };
  }
  if (!ref.startsWith("#/")) {
    return { ok: false, reason: "invalid" };
  }

  let start = 2;
  let segCount = 0;
  let current: unknown = root;

  while (start <= ref.length) {
    segCount += 1;
    if (segCount > MAX_POINTER_SEGMENTS) {
      return { ok: false, reason: "invalid" };
    }
    const slashIdx = ref.indexOf("/", start);
    const rawSegment = slashIdx < 0 ? ref.slice(start) : ref.slice(start, slashIdx);
    const segment = decodePointerToken(rawSegment);
    if (FORBIDDEN_POINTER_KEYS.has(segment)) {
      return { ok: false, reason: "forbidden" };
    }
    if (Array.isArray(current)) {
      if (!/^(?:0|[1-9]\d*)$/.test(segment)) return { ok: false, reason: "missing" };
      const idx = Number.parseInt(segment, 10);
      if (idx < 0 || idx >= current.length) return { ok: false, reason: "missing" };
      current = current[idx];
    } else if (isRecord(current)) {
      if (!Object.hasOwn(current, segment)) return { ok: false, reason: "missing" };
      current = current[segment];
    } else {
      return { ok: false, reason: "missing" };
    }
    if (slashIdx < 0) break;
    start = slashIdx + 1;
  }

  return { ok: true, value: current };
}

function resolveRefObject(
  root: Record<string, unknown>,
  raw: unknown,
  budgets: ParseBudgets,
  caches: ParseCaches,
  diagnostics: DiagnosticCollector,
  diagPath: string,
  seenRefs: ReadonlySet<string> = new Set(),
): ResolvedRefObject {
  if (!isRecord(raw)) {
    return { value: null, circular: false };
  }

  const ref = getOwn(raw, "$ref");
  if (typeof ref !== "string") {
    return { value: raw, circular: false };
  }

  // Intentionally caches first-occurrence failures (external/missing/non-object) too,
  // preserving the 200-item diagnostic budget and avoiding re-walking broken $ref chains.
  if (seenRefs.size === 0 && caches.refObjects.has(raw)) {
    return caches.refObjects.get(raw)!;
  }

  if (seenRefs.has(ref)) {
    return { value: null, circular: true };
  }

  let lookup = caches.pointerResults.get(ref);
  if (!lookup) {
    if (budgets.refResolutions >= MAX_REF_RESOLUTIONS) {
      if (!budgets.refResolutionsTruncated) {
        budgets.refResolutionsTruncated = true;
        diagnostics.add(
          "warning",
          diagPath,
          `$ref resolution limit (${MAX_REF_RESOLUTIONS}) reached; remaining references were skipped.`,
        );
      }
      return { value: null, circular: false };
    }
    budgets.refResolutions += 1;
    lookup = {
      resolved: resolveJsonPointer(root, ref),
      display: refDisplayName(ref),
      boundedRef: asBoundedString(ref, MAX_SUMMARY_CHARS),
    };
    caches.pointerResults.set(ref, lookup);
  }
  const resolved = lookup.resolved;
  if (!resolved.ok) {
    if (!diagnostics.truncated) {
      const safeRef = diagToken(ref);
      if (resolved.reason === "external") {
        diagnostics.add(
          "warning",
          diagPath,
          `External $ref "${safeRef}" is not fetched in offline viewer mode.`,
        );
      } else {
        diagnostics.add("error", diagPath, `Unresolved $ref "${safeRef}" (${resolved.reason}).`);
      }
    }
    const out: ResolvedRefObject = { value: null, circular: false };
    if (seenRefs.size === 0) caches.refObjects.set(raw, out);
    return out;
  }

  if (!isRecord(resolved.value)) {
    if (!diagnostics.truncated) {
      diagnostics.add("error", diagPath, `$ref "${diagToken(ref)}" did not resolve to an object.`);
    }
    const out: ResolvedRefObject = { value: null, circular: false };
    if (seenRefs.size === 0) caches.refObjects.set(raw, out);
    return out;
  }

  const nextRefs = new Set(seenRefs);
  nextRefs.add(ref);
  const nestedRef = getOwn(resolved.value, "$ref");
  if (typeof nestedRef === "string") {
    if (nextRefs.size >= MAX_REF_DEPTH) {
      if (!diagnostics.truncated) {
        diagnostics.add("warning", diagPath, `$ref chain exceeded max depth (${MAX_REF_DEPTH}).`);
      }
      return { value: null, circular: true };
    }
    const chained = caches.refObjects.has(resolved.value)
      ? caches.refObjects.get(resolved.value)!
      : resolveRefObject(root, resolved.value, budgets, caches, diagnostics, diagPath, nextRefs);
    if (
      !chained.circular &&
      !budgets.refResolutionsTruncated &&
      !caches.refObjects.has(resolved.value)
    ) {
      caches.refObjects.set(resolved.value, chained);
    }
    if (seenRefs.size === 0 && !chained.circular && !budgets.refResolutionsTruncated) {
      caches.refObjects.set(raw, chained);
    }
    return chained;
  }

  const out: ResolvedRefObject = { value: resolved.value, circular: false };
  caches.refObjects.set(raw, out);
  return out;
}

function canCacheSchemaRef(out: ResolvedSchemaRef): boolean {
  return !out.circular && !out.hitBudgetLimit;
}

function flushCachedSchemaDiagnostic(
  entry: ResolvedSchemaRef,
  emitDiagnostics: boolean,
  diagnostics: DiagnosticCollector,
  diagPath: string,
): void {
  if (emitDiagnostics && entry.failureDiagnostic && !entry.failureDiagnostic.emitted) {
    if (!diagnostics.truncated) {
      diagnostics.add(entry.failureDiagnostic.severity, diagPath, entry.failureDiagnostic.message);
    }
    entry.failureDiagnostic.emitted = true;
  }
}

function resolveSchemaRef(
  root: Record<string, unknown>,
  raw: Record<string, unknown>,
  budgets: ParseBudgets,
  caches: ParseCaches,
  diagnostics: DiagnosticCollector,
  diagPath: string,
  activeRefs: ReadonlySet<string>,
  remainingHops: number,
  emitDiagnostics: boolean,
): ResolvedSchemaRef {
  const ref = getOwn(raw, "$ref");
  if (typeof ref !== "string") {
    return {
      value: raw,
      refName: null,
      circular: false,
      externalRef: null,
      unresolvedRef: null,
      chainDepth: 0,
      traversedRefs: [],
    };
  }

  // Failed lookups (missing/external/non-object) cannot cycle, so reuse them even when
  // activeRefs.size > 0; non-failed lookups require activeRefs.size === 0 to stay cycle-exact.
  const cachedRaw = caches.schemaRefs.get(raw);
  if (cachedRaw && (cachedRaw.failureDiagnostic || activeRefs.size === 0)) {
    if (cachedRaw.chainDepth > remainingHops) {
      return {
        value: null,
        refName: cachedRaw.refName,
        circular: true,
        externalRef: null,
        unresolvedRef: null,
        chainDepth: cachedRaw.chainDepth,
        traversedRefs: cachedRaw.traversedRefs,
      };
    }
    flushCachedSchemaDiagnostic(cachedRaw, emitDiagnostics, diagnostics, diagPath);
    return cachedRaw;
  }

  let cachedPointer = caches.pointerResults.get(ref);
  if (!cachedPointer && budgets.refResolutions >= MAX_REF_RESOLUTIONS) {
    if (emitDiagnostics && !budgets.refResolutionsTruncated) {
      budgets.refResolutionsTruncated = true;
      diagnostics.add(
        "warning",
        diagPath,
        `$ref resolution limit (${MAX_REF_RESOLUTIONS}) reached; remaining references were skipped.`,
      );
    }
    const cheapLabel = asBoundedString(ref, MAX_SUMMARY_CHARS);
    return {
      value: null,
      refName: cheapLabel,
      circular: false,
      externalRef: null,
      unresolvedRef: cheapLabel,
      chainDepth: 1,
      traversedRefs: [ref],
      hitBudgetLimit: true,
    };
  }

  const display = cachedPointer ? cachedPointer.display : refDisplayName(ref);
  const boundedRef = cachedPointer
    ? cachedPointer.boundedRef
    : asBoundedString(ref, MAX_SUMMARY_CHARS);
  if (activeRefs.has(ref) || remainingHops <= 0) {
    return {
      value: null,
      refName: display,
      circular: true,
      externalRef: null,
      unresolvedRef: null,
      chainDepth: 1,
      traversedRefs: [ref],
    };
  }

  if (!cachedPointer) {
    budgets.refResolutions += 1;
    cachedPointer = {
      resolved: resolveJsonPointer(root, ref),
      display,
      boundedRef,
    };
    caches.pointerResults.set(ref, cachedPointer);
  }
  const resolved = cachedPointer.resolved;
  if (!resolved.ok) {
    const safeRef = diagToken(ref);
    const failureDiagnostic: FailureDiagnostic =
      resolved.reason === "external"
        ? {
            severity: "warning",
            message: `External $ref "${safeRef}" is not fetched in offline viewer mode.`,
            emitted: emitDiagnostics,
          }
        : {
            severity: "error",
            message: `Unresolved $ref "${safeRef}" (${resolved.reason}).`,
            emitted: emitDiagnostics,
          };
    if (emitDiagnostics && !diagnostics.truncated) {
      diagnostics.add(failureDiagnostic.severity, diagPath, failureDiagnostic.message);
    }
    const out: ResolvedSchemaRef = {
      value: null,
      refName: display,
      circular: false,
      externalRef: resolved.reason === "external" ? boundedRef : null,
      unresolvedRef: resolved.reason === "external" ? null : boundedRef,
      chainDepth: 1,
      traversedRefs: [ref],
      failureDiagnostic,
    };
    if (canCacheSchemaRef(out)) {
      caches.schemaRefs.set(raw, out);
    }
    return out;
  }

  if (typeof resolved.value === "boolean") {
    const out: ResolvedSchemaRef = {
      value: resolved.value,
      refName: display,
      circular: false,
      externalRef: null,
      unresolvedRef: null,
      chainDepth: 1,
      traversedRefs: [ref],
    };
    if (activeRefs.size === 0) caches.schemaRefs.set(raw, out);
    return out;
  }

  if (!isRecord(resolved.value)) {
    const failureDiagnostic: FailureDiagnostic = {
      severity: "error",
      message: `$ref "${diagToken(ref)}" did not resolve to a schema object.`,
      emitted: emitDiagnostics,
    };
    if (emitDiagnostics && !diagnostics.truncated) {
      diagnostics.add(failureDiagnostic.severity, diagPath, failureDiagnostic.message);
    }
    const out: ResolvedSchemaRef = {
      value: null,
      refName: display,
      circular: false,
      externalRef: null,
      unresolvedRef: boundedRef,
      chainDepth: 1,
      traversedRefs: [ref],
      failureDiagnostic,
    };
    if (canCacheSchemaRef(out)) {
      caches.schemaRefs.set(raw, out);
    }
    return out;
  }

  const target = resolved.value;
  if (typeof getOwn(target, "$ref") === "string") {
    const cachedTarget = caches.schemaRefs.get(target);
    const cacheOverlapsActive =
      cachedTarget !== undefined &&
      activeRefs.size > 0 &&
      cachedTarget.traversedRefs.some((r) => activeRefs.has(r));
    let chained: ResolvedSchemaRef;
    if (cachedTarget && !cacheOverlapsActive) {
      if (cachedTarget.chainDepth > remainingHops - 1) {
        chained = {
          value: null,
          refName: cachedTarget.refName,
          circular: true,
          externalRef: null,
          unresolvedRef: null,
          chainDepth: cachedTarget.chainDepth,
          traversedRefs: cachedTarget.traversedRefs,
        };
      } else {
        flushCachedSchemaDiagnostic(cachedTarget, emitDiagnostics, diagnostics, diagPath);
        chained = cachedTarget;
      }
    } else if (cacheOverlapsActive) {
      chained = {
        value: null,
        refName: cachedTarget.refName,
        circular: true,
        externalRef: null,
        unresolvedRef: null,
        chainDepth: cachedTarget.chainDepth,
        traversedRefs: cachedTarget.traversedRefs,
      };
    } else {
      const nextRefs = new Set(activeRefs);
      nextRefs.add(ref);
      chained = resolveSchemaRef(
        root,
        target,
        budgets,
        caches,
        diagnostics,
        diagPath,
        nextRefs,
        remainingHops - 1,
        emitDiagnostics,
      );
      if (canCacheSchemaRef(chained)) {
        caches.schemaRefs.set(target, chained);
      }
    }
    const traversedRefs = [ref, ...chained.traversedRefs];
    if (typeof chained.value === "boolean" || chained.value === null) {
      const out: ResolvedSchemaRef = {
        ...chained,
        refName: chained.refName ?? display,
        chainDepth: chained.chainDepth + 1,
        traversedRefs,
      };
      if ((out.failureDiagnostic || activeRefs.size === 0) && canCacheSchemaRef(out)) {
        caches.schemaRefs.set(raw, out);
      }
      return out;
    }
    const merged = mergeSchemaSiblings(chained.value, raw, caches.objectKeys);
    const out: ResolvedSchemaRef = {
      value: merged,
      refName: display,
      circular: false,
      externalRef: null,
      unresolvedRef: null,
      chainDepth: chained.chainDepth + 1,
      traversedRefs,
    };
    if (activeRefs.size === 0 && canCacheSchemaRef(out)) {
      caches.schemaRefs.set(raw, out);
    }
    return out;
  }

  const out: ResolvedSchemaRef = {
    value: mergeSchemaSiblings(target, raw, caches.objectKeys),
    refName: display,
    circular: false,
    externalRef: null,
    unresolvedRef: null,
    chainDepth: 1,
    traversedRefs: [ref],
  };
  if (activeRefs.size === 0) caches.schemaRefs.set(raw, out);
  return out;
}

function summarizeTypeLabel(schema: Record<string, unknown>, refName: string | null): string {
  const rawType = getOwn(schema, "type");
  const format = asBoundedString(getOwn(schema, "format"), MAX_SUMMARY_CHARS);
  const boundedRefName = refName ? (asBoundedString(refName, MAX_SUMMARY_CHARS) ?? refName) : null;
  const nullable = getOwn(schema, "nullable") === true;
  let base: string;

  if (typeof rawType === "string") {
    base = asBoundedString(rawType, MAX_SUMMARY_CHARS) ?? rawType;
  } else if (Array.isArray(rawType)) {
    const types: string[] = [];
    for (const item of rawType.slice(0, 16)) {
      if (typeof item === "string") {
        types.push(asBoundedString(item, 64) ?? item);
      }
    }
    base = types.length > 0 ? types.join(" | ") : "any";
  } else if (getOwn(schema, "properties")) {
    base = "object";
  } else if (getOwn(schema, "items")) {
    base = "array";
  } else if (getOwn(schema, "allOf")) {
    base = "allOf";
  } else if (getOwn(schema, "oneOf")) {
    base = "oneOf";
  } else if (getOwn(schema, "anyOf")) {
    base = "anyOf";
  } else if (boundedRefName) {
    base = boundedRefName;
  } else {
    base = "any";
  }

  if (format && base !== format) base = `${base} (${format})`;
  if (boundedRefName && base !== boundedRefName) base = `${base} · ${boundedRefName}`;
  if (nullable && !base.includes("null")) base = `${base} | null`;
  return asBoundedString(base, MAX_SUMMARY_CHARS) ?? "any";
}

function estimateJsonStringChars(str: string, limit: number): number {
  let len = 2;
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code < 0x20) {
      len += code === 8 || code === 9 || code === 10 || code === 12 || code === 13 ? 2 : 6;
    } else if (code === 34 || code === 92) {
      len += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < str.length ? str.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        len += 2;
        i += 1;
      } else {
        len += 6;
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      len += 6;
    } else {
      len += 1;
    }
    if (len > limit) return -1;
  }
  return len > limit ? -1 : len;
}

/**
 * Cycle-safe memoized expanded JSON size check accounting for DAG fan-out,
 * JSON control/quote/surrogate escaping, pretty-print indentation, and dictionary-mode key caching.
 */
function isValueWithinSize(
  value: unknown,
  maxChars: number,
  maxNodes = 400,
  keyCache?: WeakMap<object, readonly string[]>,
  oversizedSet?: WeakSet<object>,
): boolean {
  let nodes = 0;
  const visiting = new Set<object>();
  const sizeCache = new Map<object, { baseSize: number; entries: number }>();

  const measure = (
    current: unknown,
    depth: number,
    limit: number,
  ): { baseSize: number; entries: number } | null => {
    nodes += 1;
    if (nodes > maxNodes || depth > 64 || limit < 0) return null;

    if (current === null || current === undefined) {
      return limit < 4 ? null : { baseSize: 4, entries: 0 };
    }
    if (typeof current === "string") {
      const len = estimateJsonStringChars(current, limit);
      return len < 0 ? null : { baseSize: len, entries: 0 };
    }
    if (typeof current === "number" || typeof current === "boolean") {
      const len = String(current).length;
      return len > limit ? null : { baseSize: len, entries: 0 };
    }
    if (typeof current !== "object") return { baseSize: 0, entries: 0 };

    if (oversizedSet?.has(current)) return null;
    if (visiting.has(current)) return { baseSize: 0, entries: 0 };
    const cached = sizeCache.get(current);
    if (cached !== undefined) {
      const adjusted = cached.baseSize + cached.entries * (depth * 2);
      return adjusted > limit ? null : cached;
    }

    visiting.add(current);
    let baseSize = 2;
    let entries = 0;
    const indentPerEntry = depth * 2;

    if (Array.isArray(current)) {
      if (baseSize > limit) {
        visiting.delete(current);
        return null;
      }
      if (current.length > maxNodes) {
        oversizedSet?.add(current);
        visiting.delete(current);
        return null;
      }
      for (const item of current) {
        const closingIndent = entries === 0 ? indentPerEntry : 0;
        const totalSoFar = baseSize + entries * indentPerEntry;
        const remaining = limit - totalSoFar - 4 - indentPerEntry - closingIndent;
        if (remaining < 0) {
          visiting.delete(current);
          return null;
        }
        const child = measure(item, depth + 1, remaining);
        if (!child) {
          if (typeof item === "string" && estimateJsonStringChars(item, maxChars) < 0) {
            oversizedSet?.add(current);
          }
          visiting.delete(current);
          return null;
        }
        if (entries === 0) entries = 1;
        baseSize += child.baseSize + 2 * child.entries + 4;
        entries += child.entries + 1;
      }
    } else {
      if (baseSize > limit) {
        visiting.delete(current);
        return null;
      }
      const record = current as Record<string, unknown>;
      const keys = takeOwnKeys(record, maxNodes + 1, undefined, keyCache);
      if (keys.length > maxNodes) {
        oversizedSet?.add(current);
        visiting.delete(current);
        return null;
      }
      for (const key of keys) {
        const closingIndent = entries === 0 ? indentPerEntry : 0;
        const totalSoFar = baseSize + entries * indentPerEntry;
        const keyLimit = limit - totalSoFar - 6 - indentPerEntry - closingIndent;
        if (keyLimit < 0) {
          visiting.delete(current);
          return null;
        }
        const keySize = estimateJsonStringChars(key, keyLimit);
        if (keySize < 0) {
          if (estimateJsonStringChars(key, maxChars) < 0) {
            oversizedSet?.add(current);
          }
          visiting.delete(current);
          return null;
        }
        const entryBase = keySize + 6;
        const remaining = limit - totalSoFar - entryBase - indentPerEntry - closingIndent;
        if (remaining < 0) {
          visiting.delete(current);
          return null;
        }
        const item = record[key];
        const child = measure(item, depth + 1, remaining);
        if (!child) {
          if (typeof item === "string" && estimateJsonStringChars(item, maxChars) < 0) {
            oversizedSet?.add(current);
          }
          visiting.delete(current);
          return null;
        }
        if (entries === 0) entries = 1;
        baseSize += entryBase + child.baseSize + 2 * child.entries;
        entries += child.entries + 1;
      }
    }

    visiting.delete(current);
    const result = { baseSize, entries };
    sizeCache.set(current, result);
    return result;
  };

  return measure(value, 0, maxChars) !== null;
}

function formatScalarPreview(
  value: unknown,
  cache: WeakMap<object, string | null>,
  keyCache?: WeakMap<object, readonly string[]>,
): string | null {
  if (value === undefined) return null;
  if (typeof value === "string") {
    return value.length > 120 ? `${value.slice(0, 117)}...` : value;
  }
  if (typeof value === "object" && value !== null) {
    if (cache.has(value)) return cache.get(value) ?? null;
    if (!isValueWithinSize(value, 2_000, 80, keyCache)) {
      const label = Array.isArray(value) ? "[...]" : "{...}";
      cache.set(value, label);
      return label;
    }
    try {
      const serialized = JSON.stringify(value);
      const preview = !serialized
        ? null
        : serialized.length > 120
          ? `${serialized.slice(0, 117)}...`
          : serialized;
      cache.set(value, preview);
      return preview;
    } catch {
      cache.set(value, null);
      return null;
    }
  }
  try {
    const serialized = JSON.stringify(value);
    if (!serialized) return null;
    return serialized.length > 120 ? `${serialized.slice(0, 117)}...` : serialized;
  } catch {
    return null;
  }
}

function extractSiblingAnnotations(
  schema: Record<string, unknown>,
  cache: WeakMap<object, string | null>,
  keyCache: WeakMap<object, readonly string[]>,
): {
  enumValues: string[];
  defaultValue: string | null;
  exampleValue: string | null;
} {
  const enumValues: string[] = [];
  const rawEnum = getOwn(schema, "enum");
  if (Array.isArray(rawEnum)) {
    for (const item of rawEnum.slice(0, 24)) {
      const preview = formatScalarPreview(item, cache, keyCache);
      if (preview !== null) enumValues.push(preview);
    }
  } else if (Object.hasOwn(schema, "const")) {
    const preview = formatScalarPreview(getOwn(schema, "const"), cache, keyCache);
    if (preview !== null) enumValues.push(preview);
  }

  const examples = getOwn(schema, "examples");
  const firstExample =
    getOwn(schema, "example") !== undefined
      ? getOwn(schema, "example")
      : Array.isArray(examples) && examples.length > 0
        ? examples[0]
        : undefined;

  return {
    enumValues,
    defaultValue: formatScalarPreview(getOwn(schema, "default"), cache, keyCache),
    exampleValue: formatScalarPreview(firstExample, cache, keyCache),
  };
}

function getRequiredSet(
  rawRequired: unknown,
  cache: WeakMap<object, ReadonlySet<string>>,
): ReadonlySet<string> {
  if (!Array.isArray(rawRequired)) return new Set();
  if (cache.has(rawRequired)) return cache.get(rawRequired)!;
  const set = new Set<string>();
  for (const key of rawRequired.slice(0, MAX_REQUIRED_KEYS)) {
    if (typeof key === "string") set.add(key);
  }
  cache.set(rawRequired, set);
  return set;
}

function makeTruncatedNode(name: string | null, required: boolean): SchemaNode {
  return {
    name,
    typeLabel: "truncated",
    description: null,
    required,
    deprecated: false,
    refName: null,
    circular: false,
    externalRef: null,
    unresolvedRef: null,
    enumValues: [],
    defaultValue: null,
    exampleValue: null,
    properties: [],
    items: null,
    variants: [],
    variantKind: null,
    truncated: true,
  };
}

function buildSchemaNode(
  root: Record<string, unknown>,
  rawSchema: unknown,
  name: string | null,
  required: boolean,
  depth: number,
  activeRefs: ReadonlySet<string>,
  budgets: ParseBudgets,
  caches: ParseCaches,
  diagnostics: DiagnosticCollector,
  diagPath: string,
): SchemaNode {
  const budget = budgets.schema;
  if (budget.nodes >= budget.limit) {
    return makeTruncatedNode(name, required);
  }
  budget.nodes += 1;

  if (!isRecord(rawSchema)) {
    return {
      name,
      typeLabel: rawSchema === true ? "any" : rawSchema === false ? "never" : "any",
      description: null,
      required,
      deprecated: false,
      refName: null,
      circular: false,
      externalRef: null,
      unresolvedRef: null,
      enumValues: [],
      defaultValue: null,
      exampleValue: null,
      properties: [],
      items: null,
      variants: [],
      variantKind: null,
      truncated: false,
    };
  }

  let nextActiveRefs = activeRefs;
  let refName: string | null = null;
  let schema: Record<string, unknown> = rawSchema;

  if (typeof getOwn(schema, "$ref") === "string") {
    const resolved = resolveSchemaRef(
      root,
      schema,
      budgets,
      caches,
      diagnostics,
      diagPath,
      nextActiveRefs,
      MAX_REF_DEPTH - depth,
      true,
    );
    refName = resolved.refName;
    if (
      resolved.externalRef ||
      resolved.unresolvedRef ||
      resolved.circular ||
      resolved.value === null
    ) {
      const labelBase = refName ?? "ref";
      return {
        name,
        typeLabel:
          asBoundedString(
            resolved.externalRef
              ? `${labelBase} (external)`
              : resolved.circular
                ? `${labelBase} (circular)`
                : `${labelBase} (unresolved)`,
            MAX_SUMMARY_CHARS,
          ) ?? "unresolved",
        description: asBoundedString(getOwn(schema, "description"), MAX_DESCRIPTION_CHARS),
        required,
        deprecated: getOwn(schema, "deprecated") === true,
        refName,
        circular: resolved.circular,
        externalRef: resolved.externalRef,
        unresolvedRef: resolved.unresolvedRef,
        enumValues: [],
        defaultValue: null,
        exampleValue: null,
        properties: [],
        items: null,
        variants: [],
        variantKind: null,
        truncated: false,
      };
    }

    if (typeof resolved.value === "boolean") {
      const annotations = extractSiblingAnnotations(
        schema,
        caches.scalarPreviews,
        caches.objectKeys,
      );
      return {
        name,
        typeLabel:
          asBoundedString(
            resolved.value ? `any · ${refName}` : `never · ${refName}`,
            MAX_SUMMARY_CHARS,
          ) ?? "any",
        description: asBoundedString(getOwn(schema, "description"), MAX_DESCRIPTION_CHARS),
        required,
        deprecated: getOwn(schema, "deprecated") === true,
        refName,
        circular: false,
        externalRef: null,
        unresolvedRef: null,
        ...annotations,
        properties: [],
        items: null,
        variants: [],
        variantKind: null,
        truncated: false,
      };
    }

    const copy = new Set(nextActiveRefs);
    for (const traversed of resolved.traversedRefs) copy.add(traversed);
    nextActiveRefs = copy;
    schema = resolved.value;
  }

  const requiredSet = getRequiredSet(getOwn(schema, "required"), caches.requiredSets);
  const annotations = extractSiblingAnnotations(schema, caches.scalarPreviews, caches.objectKeys);

  const baseDiag = diagPath.length > MAX_DIAG_FIELD_LEN ? diagToken(diagPath) : diagPath;
  const properties: SchemaNode[] = [];
  const rawProps = getOwn(schema, "properties");
  if (isRecord(rawProps) && depth < MAX_REF_DEPTH) {
    for (const propKey in rawProps) {
      if (!Object.hasOwn(rawProps, propKey)) continue;
      if (budget.nodes >= budget.limit) {
        properties.push(makeTruncatedNode(null, false));
        break;
      }
      properties.push(
        buildSchemaNode(
          root,
          rawProps[propKey],
          asBoundedString(propKey, MAX_SUMMARY_CHARS),
          requiredSet.has(propKey),
          depth + 1,
          nextActiveRefs,
          budgets,
          caches,
          diagnostics,
          diagnostics.truncated ? "" : `${baseDiag}.${diagToken(propKey)}`,
        ),
      );
    }
  }

  const rawItems = getOwn(schema, "items");
  const items =
    rawItems !== undefined && depth < MAX_REF_DEPTH
      ? buildSchemaNode(
          root,
          rawItems,
          null,
          false,
          depth + 1,
          nextActiveRefs,
          budgets,
          caches,
          diagnostics,
          diagnostics.truncated ? "" : `${baseDiag}[]`,
        )
      : null;

  let variantKind: "allOf" | "oneOf" | "anyOf" | null = null;
  const variants: SchemaNode[] = [];
  for (const kind of ["allOf", "oneOf", "anyOf"] as const) {
    const rawVariants = getOwn(schema, kind);
    if (Array.isArray(rawVariants) && rawVariants.length > 0 && depth < MAX_REF_DEPTH) {
      variantKind = kind;
      for (const [idx, variant] of rawVariants.entries()) {
        if (budget.nodes >= budget.limit) {
          variants.push(makeTruncatedNode(null, false));
          break;
        }
        variants.push(
          buildSchemaNode(
            root,
            variant,
            null,
            false,
            depth + 1,
            nextActiveRefs,
            budgets,
            caches,
            diagnostics,
            diagnostics.truncated ? "" : `${baseDiag}.${kind}[${idx}]`,
          ),
        );
      }
      break;
    }
  }

  return {
    name,
    typeLabel: summarizeTypeLabel(schema, refName),
    description: asBoundedString(getOwn(schema, "description"), MAX_DESCRIPTION_CHARS),
    required,
    deprecated: getOwn(schema, "deprecated") === true,
    refName,
    circular: false,
    externalRef: null,
    unresolvedRef: null,
    ...annotations,
    properties,
    items,
    variants,
    variantKind,
    truncated: false,
  };
}

function readSchemaLiteralExample(schema: Record<string, unknown>): {
  found: boolean;
  value: unknown;
} {
  if (Object.hasOwn(schema, "example")) return { found: true, value: getOwn(schema, "example") };
  const rawExamples = getOwn(schema, "examples");
  if (Array.isArray(rawExamples) && rawExamples.length > 0) {
    return { found: true, value: rawExamples[0] };
  }
  if (Object.hasOwn(schema, "const")) return { found: true, value: getOwn(schema, "const") };
  if (Object.hasOwn(schema, "default")) return { found: true, value: getOwn(schema, "default") };
  const rawEnum = getOwn(schema, "enum");
  if (Array.isArray(rawEnum) && rawEnum.length > 0) {
    return { found: true, value: rawEnum[0] };
  }
  return { found: false, value: undefined };
}

function synthesizeExampleValue(
  root: Record<string, unknown>,
  rawSchema: unknown,
  depth: number,
  activeRefs: ReadonlySet<string>,
  budgets: ParseBudgets,
  caches: ParseCaches,
  diagnostics: DiagnosticCollector,
  diagPath: string,
): unknown {
  const budget = budgets.sample;
  if (budget.nodes >= budget.limit || depth > 8) {
    return undefined;
  }
  budget.nodes += 1;

  if (!isRecord(rawSchema)) return undefined;

  let nextActiveRefs = activeRefs;
  let schema: Record<string, unknown> = rawSchema;

  if (typeof getOwn(schema, "$ref") === "string") {
    const rawRef = String(getOwn(schema, "$ref"));
    const resolved = resolveSchemaRef(
      root,
      schema,
      budgets,
      caches,
      diagnostics,
      diagPath,
      nextActiveRefs,
      MAX_REF_DEPTH - depth,
      false,
    );
    if (resolved.circular) {
      return `[Circular ${resolved.refName ?? refDisplayName(rawRef)}]`;
    }
    if (typeof resolved.value === "boolean") {
      const sibling = readSchemaLiteralExample(schema);
      return sibling.found ? sibling.value : undefined;
    }
    if (!resolved.value) return undefined;
    const copy = new Set(nextActiveRefs);
    for (const traversed of resolved.traversedRefs) copy.add(traversed);
    nextActiveRefs = copy;
    schema = resolved.value;
  }

  const literal = readSchemaLiteralExample(schema);
  if (literal.found) return literal.value;

  const keyCache = caches.objectKeys;
  const allOf = getOwn(schema, "allOf");
  if (Array.isArray(allOf) && allOf.length > 0) {
    const merged: Record<string, unknown> = {};
    let mergedCount = 0;
    const skipForbidden = (k: string): boolean => FORBIDDEN_POINTER_KEYS.has(k);
    for (const part of allOf) {
      if (budget.nodes >= budget.limit || mergedCount >= 32) break;
      const value = synthesizeExampleValue(
        root,
        part,
        depth + 1,
        nextActiveRefs,
        budgets,
        caches,
        diagnostics,
        diagPath,
      );
      if (isRecord(value)) {
        for (const key of takeOwnKeys(value, 32, skipForbidden, keyCache)) {
          if (!Object.hasOwn(merged, key)) {
            if (mergedCount >= 32) break;
            mergedCount += 1;
          }
          merged[key] = value[key];
        }
      }
    }
    const ownProps = getOwn(schema, "properties");
    if (isRecord(ownProps)) {
      for (const key of takeOwnKeys(ownProps, 32, skipForbidden, keyCache)) {
        if (budget.nodes >= budget.limit) break;
        const sample = synthesizeExampleValue(
          root,
          getOwn(ownProps, key),
          depth + 1,
          nextActiveRefs,
          budgets,
          caches,
          diagnostics,
          diagPath,
        );
        if (sample !== undefined) {
          if (!Object.hasOwn(merged, key) && mergedCount >= 32) break;
          if (!Object.hasOwn(merged, key)) mergedCount += 1;
          merged[key] = sample;
        }
      }
    }
    if (mergedCount > 0) return merged;
  }

  for (const combo of ["oneOf", "anyOf"] as const) {
    const branches = getOwn(schema, combo);
    if (Array.isArray(branches) && branches.length > 0) {
      return synthesizeExampleValue(
        root,
        branches[0],
        depth + 1,
        nextActiveRefs,
        budgets,
        caches,
        diagnostics,
        diagPath,
      );
    }
  }

  const rawType = getOwn(schema, "type");
  const resolvedType = Array.isArray(rawType)
    ? rawType.find((t): t is string => typeof t === "string" && t !== "null")
    : typeof rawType === "string"
      ? rawType
      : getOwn(schema, "properties")
        ? "object"
        : getOwn(schema, "items")
          ? "array"
          : undefined;

  if (resolvedType === "object") {
    const props = getOwn(schema, "properties");
    if (!isRecord(props)) return {};
    const out: Record<string, unknown> = {};
    for (const key of takeOwnKeys(props, 32, (k) => FORBIDDEN_POINTER_KEYS.has(k), keyCache)) {
      if (budget.nodes >= budget.limit) break;
      const sample = synthesizeExampleValue(
        root,
        getOwn(props, key),
        depth + 1,
        nextActiveRefs,
        budgets,
        caches,
        diagnostics,
        diagPath,
      );
      if (sample !== undefined) out[key] = sample;
    }
    return out;
  }

  if (resolvedType === "array") {
    const items = getOwn(schema, "items");
    const sampleItem = synthesizeExampleValue(
      root,
      items,
      depth + 1,
      nextActiveRefs,
      budgets,
      caches,
      diagnostics,
      diagPath,
    );
    return sampleItem === undefined ? [] : [sampleItem];
  }

  if (resolvedType === "string") {
    const fmt = asString(getOwn(schema, "format"));
    if (fmt === "date-time") return "2026-01-15T09:30:00Z";
    if (fmt === "date") return "2026-01-15";
    if (fmt === "uuid") return "00000000-0000-4000-8000-000000000000";
    if (fmt === "email") return "dev@example.com";
    if (fmt === "uri" || fmt === "url") return "https://example.com";
    return "string";
  }

  if (resolvedType === "integer") return 0;
  if (resolvedType === "number") return 0.5;
  if (resolvedType === "boolean") return true;
  if (resolvedType === "null") return null;

  return undefined;
}

function serializeSamplePayload(
  payload: unknown,
  budgets: ParseBudgets,
  caches: ParseCaches,
): string | null {
  const cache = caches.sampleJson;
  if (payload === undefined) return null;
  if (
    budgets.serializedSamples >= MAX_SERIALIZED_SAMPLES ||
    budgets.serializedSampleChars >= MAX_TOTAL_SAMPLE_CHARS
  ) {
    return null;
  }

  let formatted: string | null = null;
  if (typeof payload === "string") {
    const remainingChars = MAX_TOTAL_SAMPLE_CHARS - budgets.serializedSampleChars;
    if (Math.min(payload.length + 2, MAX_SAMPLE_JSON_CHARS + 16) > remainingChars) {
      return null;
    }
    if (caches.stringSamples.has(payload)) {
      formatted = caches.stringSamples.get(payload) ?? null;
    } else {
      const bounded =
        payload.length > MAX_SAMPLE_JSON_CHARS ? payload.slice(0, MAX_SAMPLE_JSON_CHARS) : payload;
      try {
        const json = JSON.stringify(bounded, null, 2);
        if (json) {
          formatted =
            payload.length > MAX_SAMPLE_JSON_CHARS || json.length > MAX_SAMPLE_JSON_CHARS
              ? `${json.slice(0, MAX_SAMPLE_JSON_CHARS)}\n... (truncated)`
              : json;
        }
      } catch {
        formatted = null;
      }
      if (caches.stringSamples.size < MAX_SERIALIZED_SAMPLES && payload.length <= 64_000) {
        caches.stringSamples.set(payload, formatted);
      }
    }
  } else if (typeof payload === "object" && payload !== null) {
    if (cache.has(payload)) {
      formatted = cache.get(payload) ?? null;
    } else if (
      !isValueWithinSize(
        payload,
        MAX_SAMPLE_JSON_CHARS * 2,
        500,
        caches.objectKeys,
        caches.oversizedSamples,
      )
    ) {
      cache.set(payload, null);
      return null;
    } else {
      try {
        const json = JSON.stringify(payload, null, 2);
        formatted = !json
          ? null
          : json.length > MAX_SAMPLE_JSON_CHARS
            ? `${json.slice(0, MAX_SAMPLE_JSON_CHARS)}\n... (truncated)`
            : json;
        cache.set(payload, formatted);
      } catch {
        cache.set(payload, null);
        return null;
      }
    }
  } else {
    try {
      const json = JSON.stringify(payload, null, 2);
      if (json) {
        formatted =
          json.length > MAX_SAMPLE_JSON_CHARS
            ? `${json.slice(0, MAX_SAMPLE_JSON_CHARS)}\n... (truncated)`
            : json;
      }
    } catch {
      formatted = null;
    }
  }

  if (formatted !== null) {
    if (budgets.serializedSampleChars + formatted.length > MAX_TOTAL_SAMPLE_CHARS) {
      return null;
    }
    budgets.serializedSamples += 1;
    budgets.serializedSampleChars += formatted.length;
  }
  return formatted;
}

function formatSampleJson(
  root: Record<string, unknown>,
  rawMedia: Record<string, unknown>,
  budgets: ParseBudgets,
  caches: ParseCaches,
  diagnostics: DiagnosticCollector,
  diagPath: string,
): string | null {
  let payload: unknown;
  if (Object.hasOwn(rawMedia, "example")) {
    payload = getOwn(rawMedia, "example");
  } else {
    const examplesObj = getOwn(rawMedia, "examples");
    if (isRecord(examplesObj) && budgets.exampleResolutions < MAX_EXAMPLE_RESOLUTIONS) {
      for (const exampleKey of takeOwnKeys(examplesObj, 10, undefined, caches.objectKeys)) {
        if (budgets.exampleResolutions >= MAX_EXAMPLE_RESOLUTIONS) break;
        budgets.exampleResolutions += 1;
        const resolved = resolveRefObject(
          root,
          getOwn(examplesObj, exampleKey),
          budgets,
          caches,
          diagnostics,
          diagnostics.truncated ? "" : `${diagPath}.examples.${diagToken(exampleKey)}`,
        );
        if (resolved.value && Object.hasOwn(resolved.value, "value")) {
          payload = getOwn(resolved.value, "value");
          break;
        }
      }
    }
  }

  if (payload === undefined && budgets.sample.nodes < budgets.sample.limit) {
    const rawSchema = getOwn(rawMedia, "schema");
    if (rawSchema !== undefined) {
      payload = synthesizeExampleValue(
        root,
        rawSchema,
        0,
        new Set(),
        budgets,
        caches,
        diagnostics,
        diagPath,
      );
    }
  }

  return serializeSamplePayload(payload, budgets, caches);
}

function parseMediaContents(
  root: Record<string, unknown>,
  rawContent: unknown,
  budgets: ParseBudgets,
  caches: ParseCaches,
  diagnostics: DiagnosticCollector,
  diagPath: string,
): OpenApiMediaContent[] {
  if (!isRecord(rawContent)) return [];
  if (budgets.mediaContents >= MAX_TOTAL_MEDIA_CONTENTS) {
    if (!budgets.mediaTruncated) {
      budgets.mediaTruncated = true;
      diagnostics.add(
        "warning",
        diagPath,
        `Media content limit (${MAX_TOTAL_MEDIA_CONTENTS}) reached; remaining media definitions were omitted.`,
      );
    }
    return [];
  }

  const contents: OpenApiMediaContent[] = [];
  for (const mediaType of takeOwnKeys(rawContent, MAX_MEDIA_TYPES, undefined, caches.objectKeys)) {
    if (budgets.mediaContents >= MAX_TOTAL_MEDIA_CONTENTS) {
      if (!budgets.mediaTruncated) {
        budgets.mediaTruncated = true;
        diagnostics.add(
          "warning",
          diagPath,
          `Media content limit (${MAX_TOTAL_MEDIA_CONTENTS}) reached; remaining media definitions were omitted.`,
        );
      }
      break;
    }
    budgets.mediaContents += 1;

    const rawMedia = getOwn(rawContent, mediaType);
    if (!isRecord(rawMedia)) continue;
    const rawSchema = getOwn(rawMedia, "schema");
    const safeMediaType = diagnostics.truncated ? "" : diagToken(mediaType);
    const mediaDiagPath = diagnostics.truncated ? "" : `${diagPath}.${safeMediaType}`;
    let schema: SchemaNode | null = null;
    if (rawSchema !== undefined) {
      if (budgets.schema.nodes < budgets.schema.limit) {
        schema = buildSchemaNode(
          root,
          rawSchema,
          null,
          false,
          0,
          new Set(),
          budgets,
          caches,
          diagnostics,
          mediaDiagPath,
        );
      } else if (!budgets.schemaTruncated) {
        budgets.schemaTruncated = true;
        diagnostics.add(
          "warning",
          diagPath,
          `Schema display node limit (${MAX_SCHEMA_NODES}) reached; remaining schemas were omitted.`,
        );
      }
    }
    const sampleJson = formatSampleJson(
      root,
      rawMedia,
      budgets,
      caches,
      diagnostics,
      mediaDiagPath,
    );
    contents.push({
      mediaType: asBoundedString(mediaType, MAX_SUMMARY_CHARS) ?? mediaType,
      schema,
      sampleJson,
    });
  }

  return contents;
}

function extractSecurityNames(
  rawSecurity: unknown,
  keyCache: WeakMap<object, readonly string[]>,
): string[] {
  if (!Array.isArray(rawSecurity)) return [];
  const names: string[] = [];
  const seen = new Set<string>();
  for (const entry of rawSecurity.slice(0, 20)) {
    if (!isRecord(entry)) continue;
    for (const key of takeOwnKeys(entry, 20, undefined, keyCache)) {
      if (!seen.has(key)) {
        seen.add(key);
        names.push(asBoundedString(key, MAX_SUMMARY_CHARS) ?? key);
      }
    }
  }
  return names;
}

function parseParameters(
  root: Record<string, unknown>,
  rawParams: unknown,
  budgets: ParseBudgets,
  caches: ParseCaches,
  diagnostics: DiagnosticCollector,
  diagPath: string,
): OpenApiParameter[] {
  if (!Array.isArray(rawParams)) return [];
  const parsed: OpenApiParameter[] = [];

  for (const [idx, rawParam] of rawParams.slice(0, MAX_PARAMS_PER_OP).entries()) {
    if (budgets.parsedParameters >= MAX_TOTAL_PARAMETERS) {
      if (!budgets.parametersTruncated) {
        budgets.parametersTruncated = true;
        diagnostics.add(
          "warning",
          diagPath,
          `Parameter limit (${MAX_TOTAL_PARAMETERS}) reached; remaining parameters were omitted.`,
        );
      }
      break;
    }
    budgets.parsedParameters += 1;

    const resolved = resolveRefObject(
      root,
      rawParam,
      budgets,
      caches,
      diagnostics,
      `${diagPath}[${idx}]`,
    );
    const param = resolved.value;
    if (!param) continue;
    const name = asBoundedString(getOwn(param, "name"), MAX_SUMMARY_CHARS);
    const inLocation = asBoundedString(getOwn(param, "in"), MAX_SUMMARY_CHARS);
    if (!name || !inLocation) {
      diagnostics.add("warning", `${diagPath}[${idx}]`, "Parameter is missing name or location.");
      continue;
    }

    const required = getOwn(param, "required") === true || inLocation === "path";
    if (inLocation === "path" && getOwn(param, "required") !== true) {
      diagnostics.add(
        "warning",
        `${diagPath}[${idx}]`,
        `Path parameter "${name}" should set "required": true.`,
      );
    }

    let typeLabel = "any";
    const enumValues: string[] = [];
    const rawSchema = getOwn(param, "schema");
    if (rawSchema !== undefined) {
      if (budgets.schema.nodes < budgets.schema.limit) {
        const node = buildSchemaNode(
          root,
          rawSchema,
          name,
          required,
          0,
          new Set(),
          budgets,
          caches,
          diagnostics,
          `${diagPath}[${idx}].schema`,
        );
        typeLabel = node.typeLabel;
        enumValues.push(...node.enumValues);
      } else {
        typeLabel = "truncated";
        if (!budgets.schemaTruncated) {
          budgets.schemaTruncated = true;
          diagnostics.add(
            "warning",
            `${diagPath}[${idx}].schema`,
            `Schema display node limit (${MAX_SCHEMA_NODES}) reached; remaining schemas were omitted.`,
          );
        }
      }
    }

    parsed.push({
      name,
      inLocation,
      required,
      deprecated: getOwn(param, "deprecated") === true,
      description: asBoundedString(getOwn(param, "description"), MAX_DESCRIPTION_CHARS),
      typeLabel,
      enumValues,
      exampleValue: formatScalarPreview(
        getOwn(param, "example"),
        caches.scalarPreviews,
        caches.objectKeys,
      ),
    });
  }

  return parsed;
}

function mergeParameters(
  pathParams: readonly OpenApiParameter[],
  opParams: readonly OpenApiParameter[],
): OpenApiParameter[] {
  const map = new Map<string, OpenApiParameter>();
  for (const p of pathParams) {
    map.set(`${p.inLocation}:${p.name}`, p);
  }
  for (const p of opParams) {
    map.set(`${p.inLocation}:${p.name}`, p);
  }
  return Array.from(map.values());
}

function stripControlChars(value: string): string {
  // oxlint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, "");
}

function substituteServerVariables(
  url: string,
  rawVariables: unknown,
  diagnostics: DiagnosticCollector,
  diagPath: string,
): string {
  if (!isRecord(rawVariables)) return url;
  if (url.length > MAX_SERVER_URL_LENGTH) {
    diagnostics.add(
      "warning",
      diagPath,
      `Server URL exceeded ${MAX_SERVER_URL_LENGTH} characters; left unexpanded.`,
    );
    return url;
  }

  let out = "";
  let lastIndex = 0;
  for (const match of url.matchAll(TEMPLATE_PARAM_RE)) {
    const start = match.index;
    const token = match[0];
    const varName = match[1] ?? "";
    const literalPart = url.slice(lastIndex, start);

    let replacement = token;
    if (!FORBIDDEN_POINTER_KEYS.has(varName)) {
      const varDef = getOwn(rawVariables, varName);
      if (isRecord(varDef)) {
        const defaultVal = getOwn(varDef, "default");
        if (typeof defaultVal === "string") {
          if (defaultVal.length > MAX_SERVER_VAR_DEFAULT_LENGTH) {
            diagnostics.add(
              "warning",
              diagPath,
              `Server variable "${varName}" default exceeded ${MAX_SERVER_VAR_DEFAULT_LENGTH} characters; left unexpanded.`,
            );
            return url;
          }
          replacement = stripControlChars(defaultVal);
        }
      }
    }

    if (out.length + literalPart.length + replacement.length > MAX_SERVER_URL_LENGTH) {
      diagnostics.add(
        "warning",
        diagPath,
        `Expanded server URL exceeded ${MAX_SERVER_URL_LENGTH} characters; left unexpanded.`,
      );
      return url;
    }

    out += literalPart + replacement;
    lastIndex = start + token.length;
  }

  const tail = url.slice(lastIndex);
  if (out.length + tail.length > MAX_SERVER_URL_LENGTH) {
    diagnostics.add(
      "warning",
      diagPath,
      `Expanded server URL exceeded ${MAX_SERVER_URL_LENGTH} characters; left unexpanded.`,
    );
    return url;
  }
  return out + tail;
}

/**
 * Parse and validate an OpenAPI 3.0 / 3.1 JSON document entirely offline in memory.
 */
export function parseOpenApiSpec(rawText: string): OpenApiParseResult {
  if (rawText.length > MAX_SPEC_BYTES) {
    return {
      ok: false,
      error: "Specification is too large (exceeds 5 MB). Maximum supported size is 5 MB.",
    };
  }

  const byteSize = encoder.encode(rawText).byteLength;
  if (byteSize === 0 || rawText.trim().length === 0) {
    return { ok: false, error: "Paste an OpenAPI 3.0 or 3.1 JSON specification or open a file." };
  }
  if (byteSize > MAX_SPEC_BYTES) {
    return {
      ok: false,
      error: `Specification is too large (${formatByteSize(byteSize)}). Maximum supported size is 5 MB.`,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Syntax error";
    return { ok: false, error: `Invalid JSON: ${detail}` };
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: "Root JSON value must be an OpenAPI object." };
  }

  if (typeof getOwn(parsed, "swagger") === "string") {
    const swaggerVersion = diagToken(String(getOwn(parsed, "swagger")));
    return {
      ok: false,
      error: `Swagger ${swaggerVersion} is not supported. This viewer supports OpenAPI 3.0 and 3.1 JSON specifications only.`,
    };
  }

  const rawOpenapiVersion = getOwn(parsed, "openapi");
  if (typeof rawOpenapiVersion !== "string") {
    return {
      ok: false,
      error:
        'Missing top-level "openapi" field (expected a version string like "3.0.3" or "3.1.0").',
    };
  }

  const diagnostics = createDiagnosticCollector();
  if (!OPENAPI_VERSION_RE.test(rawOpenapiVersion)) {
    diagnostics.add(
      "warning",
      "openapi",
      `Unrecognized OpenAPI version "${diagToken(rawOpenapiVersion)}" (expected 3.0.x or 3.1.x).`,
    );
  }

  const rawInfo = getOwn(parsed, "info");
  const info = isRecord(rawInfo) ? rawInfo : null;
  if (!info) {
    diagnostics.add("error", "info", 'Missing required "info" object.');
  }
  const title = info
    ? (asBoundedString(getOwn(info, "title"), MAX_SUMMARY_CHARS) ?? "Untitled API")
    : "Untitled API";
  const version = info
    ? (asBoundedString(getOwn(info, "version"), MAX_SUMMARY_CHARS) ?? "0.0.0")
    : "0.0.0";
  if (info && !asString(getOwn(info, "title"))) {
    diagnostics.add("error", "info.title", 'Missing required "info.title" string.');
  }
  if (info && !asString(getOwn(info, "version"))) {
    diagnostics.add("error", "info.version", 'Missing required "info.version" string.');
  }

  const servers: OpenApiServer[] = [];
  const rawServers = getOwn(parsed, "servers");
  if (Array.isArray(rawServers)) {
    for (const [idx, entry] of rawServers.slice(0, MAX_SERVERS).entries()) {
      if (!isRecord(entry)) continue;
      const rawUrl = asString(getOwn(entry, "url"));
      if (!rawUrl) {
        diagnostics.add("warning", `servers[${idx}]`, "Server entry is missing a url.");
        continue;
      }
      const rawSubstituted = substituteServerVariables(
        rawUrl,
        getOwn(entry, "variables"),
        diagnostics,
        `servers[${idx}]`,
      );
      let displayUrl = rawSubstituted;
      if (rawSubstituted.length > MAX_SERVER_URL_LENGTH) {
        if (!isRecord(getOwn(entry, "variables"))) {
          diagnostics.add(
            "warning",
            `servers[${idx}]`,
            `Server URL exceeded ${MAX_SERVER_URL_LENGTH} characters; truncated for display.`,
          );
        }
        displayUrl = asBoundedString(rawSubstituted, MAX_SERVER_URL_LENGTH) ?? rawSubstituted;
      }
      servers.push({
        url: displayUrl,
        description: asBoundedString(getOwn(entry, "description"), MAX_DESCRIPTION_CHARS),
      });
    }
  }

  const budgets: ParseBudgets = {
    schema: { nodes: 0, limit: MAX_SCHEMA_NODES },
    sample: { nodes: 0, limit: MAX_SAMPLE_NODES },
    schemaTruncated: false,
    mediaContents: 0,
    mediaTruncated: false,
    parsedParameters: 0,
    emittedParameters: 0,
    parametersTruncated: false,
    totalResponses: 0,
    responsesTruncated: false,
    exampleResolutions: 0,
    refResolutions: 0,
    refResolutionsTruncated: false,
    serializedSamples: 0,
    serializedSampleChars: 0,
  };
  const caches: ParseCaches = {
    scalarPreviews: new WeakMap(),
    sampleJson: new WeakMap(),
    stringSamples: new Map(),
    requiredSets: new WeakMap(),
    refObjects: new WeakMap(),
    schemaRefs: new WeakMap(),
    pointerResults: new Map(),
    objectKeys: new WeakMap(),
    oversizedSamples: new WeakSet(),
  };

  const securitySchemes: OpenApiSecurityScheme[] = [];
  const rawComponents = getOwn(parsed, "components");
  const components = isRecord(rawComponents) ? rawComponents : null;
  const rawWebhooks = getOwn(parsed, "webhooks");
  const webhooks = isRecord(rawWebhooks) ? rawWebhooks : null;
  const rawSchemas = components ? getOwn(components, "schemas") : undefined;
  const schemaCount = isRecord(rawSchemas) ? Object.keys(rawSchemas).length : 0;

  const rawSecuritySchemes = components ? getOwn(components, "securitySchemes") : undefined;
  if (isRecord(rawSecuritySchemes)) {
    for (const schemeName of takeOwnKeys(rawSecuritySchemes, MAX_SECURITY_SCHEMES)) {
      const resolved = resolveRefObject(
        parsed,
        getOwn(rawSecuritySchemes, schemeName),
        budgets,
        caches,
        diagnostics,
        diagnostics.truncated ? "" : `components.securitySchemes.${diagToken(schemeName)}`,
      );
      const scheme = resolved.value;
      if (!scheme) continue;
      securitySchemes.push({
        name: asBoundedString(schemeName, MAX_SUMMARY_CHARS) ?? schemeName,
        type: asBoundedString(getOwn(scheme, "type"), MAX_SUMMARY_CHARS) ?? "unknown",
        scheme: asBoundedString(getOwn(scheme, "scheme"), MAX_SUMMARY_CHARS),
        bearerFormat: asBoundedString(getOwn(scheme, "bearerFormat"), MAX_SUMMARY_CHARS),
        headerName: asBoundedString(getOwn(scheme, "name"), MAX_SUMMARY_CHARS),
        inLocation: asBoundedString(getOwn(scheme, "in"), MAX_SUMMARY_CHARS),
        description: asBoundedString(getOwn(scheme, "description"), MAX_DESCRIPTION_CHARS),
      });
    }
  }

  const globalSecurity = extractSecurityNames(getOwn(parsed, "security"), caches.objectKeys);

  const tagDescriptions = new Map<string, string | null>();
  const declaredTagOrder: string[] = [];
  const rawTags = getOwn(parsed, "tags");
  if (Array.isArray(rawTags)) {
    for (const rawTag of rawTags.slice(0, MAX_TAGS)) {
      if (!isRecord(rawTag)) continue;
      const name = asBoundedString(getOwn(rawTag, "name"), MAX_SUMMARY_CHARS);
      if (!name) continue;
      if (!tagDescriptions.has(name)) {
        declaredTagOrder.push(name);
      }
      tagDescriptions.set(
        name,
        asBoundedString(getOwn(rawTag, "description"), MAX_DESCRIPTION_CHARS),
      );
    }
  }

  const rawPaths = getOwn(parsed, "paths");
  const operations: OpenApiOperation[] = [];
  let operationsTruncated = false;
  let cardsTruncated = false;
  const seenOperationIds = new Set<string>();

  if (!isRecord(rawPaths)) {
    const isOas30 = OPENAPI_30_RE.test(rawOpenapiVersion);
    if (isOas30 || (!components && !webhooks)) {
      diagnostics.add("error", "paths", 'Missing required "paths" object.');
    }
  } else {
    const pathKeys = takeOwnKeys(rawPaths, MAX_PATHS + 1);
    if (pathKeys.length === 0) {
      diagnostics.add("warning", "paths", '"paths" object contains no endpoints.');
    } else if (pathKeys.length > MAX_PATHS) {
      diagnostics.add(
        "warning",
        "paths",
        `Paths limit (${MAX_PATHS}) reached; remaining paths were omitted.`,
      );
    }

    for (const pathKey of pathKeys.slice(0, MAX_PATHS)) {
      const diagPathKey = asBoundedString(pathKey, MAX_DIAG_FIELD_LEN) ?? pathKey;
      const rawPathItem = getOwn(rawPaths, pathKey);
      const resolvedPathItem = resolveRefObject(
        parsed,
        rawPathItem,
        budgets,
        caches,
        diagnostics,
        `paths.${diagPathKey}`,
      );
      const pathItem = resolvedPathItem.value;
      if (!pathItem) continue;

      // Probe lowercase HTTP methods directly in O(1), plus a bounded scan for mixed-case/invalid keys.
      const methodEntries: Array<{
        methodKey: string;
        lowerMethod: HttpMethod;
        rawOp: Record<string, unknown>;
      }> = [];
      const seenLowerMethods = new Set<string>();

      for (const method of HTTP_METHODS) {
        const rawOp = getOwn(pathItem, method);
        if (isRecord(rawOp)) {
          seenLowerMethods.add(method);
          methodEntries.push({ methodKey: method, lowerMethod: method, rawOp });
        }
      }

      for (const methodKey of takeOwnKeys(
        pathItem,
        MAX_PATH_ITEM_KEY_SCAN,
        undefined,
        caches.objectKeys,
      )) {
        const lowerMethod = methodKey.length <= 16 ? methodKey.toLowerCase() : "";
        if (PATH_ITEM_METADATA_KEYS.has(lowerMethod) || methodKey.startsWith("x-")) continue;

        if (!HTTP_METHOD_SET.has(lowerMethod)) {
          if (!diagnostics.truncated) {
            const safeMethodKey = diagToken(methodKey);
            diagnostics.add(
              "warning",
              `paths.${diagPathKey}.${safeMethodKey}`,
              `Ignored unrecognized HTTP method "${safeMethodKey}".`,
            );
          }
          continue;
        }

        if (seenLowerMethods.has(lowerMethod)) {
          if (methodKey !== lowerMethod && !diagnostics.truncated) {
            const safeMethodKey = diagToken(methodKey);
            diagnostics.add(
              "warning",
              `paths.${diagPathKey}.${safeMethodKey}`,
              `Ignored duplicate HTTP method "${safeMethodKey}" (collides with "${lowerMethod}").`,
            );
          }
          continue;
        }

        const rawOp = pathItem[methodKey];
        if (!isRecord(rawOp)) continue;
        seenLowerMethods.add(lowerMethod);
        methodEntries.push({
          methodKey,
          lowerMethod: lowerMethod as HttpMethod,
          rawOp,
        });
      }

      if (methodEntries.length === 0) continue;
      if (operations.length >= MAX_OPERATIONS) {
        operationsTruncated = true;
        break;
      }

      const rawSharedParams = getOwn(pathItem, "parameters");
      let sharedParams: OpenApiParameter[];
      if (budgets.emittedParameters >= MAX_TOTAL_PARAMETERS) {
        sharedParams = [];
        if (
          Array.isArray(rawSharedParams) &&
          rawSharedParams.length > 0 &&
          !budgets.parametersTruncated
        ) {
          budgets.parametersTruncated = true;
          diagnostics.add(
            "warning",
            `paths.${diagPathKey}.parameters`,
            `Parameter limit (${MAX_TOTAL_PARAMETERS}) reached; remaining parameters were omitted.`,
          );
        }
      } else {
        sharedParams = parseParameters(
          parsed,
          rawSharedParams,
          budgets,
          caches,
          diagnostics,
          `paths.${diagPathKey}.parameters`,
        );
      }

      for (const { lowerMethod, rawOp } of methodEntries) {
        if (operations.length >= MAX_OPERATIONS) {
          operationsTruncated = true;
          break;
        }

        const diagPath = `paths.${diagPathKey}.${lowerMethod}`;
        const rawOpParams = getOwn(rawOp, "parameters");
        let opParams: OpenApiParameter[];
        if (budgets.emittedParameters >= MAX_TOTAL_PARAMETERS) {
          opParams = [];
          if (
            Array.isArray(rawOpParams) &&
            rawOpParams.length > 0 &&
            !budgets.parametersTruncated
          ) {
            budgets.parametersTruncated = true;
            diagnostics.add(
              "warning",
              `${diagPath}.parameters`,
              `Parameter limit (${MAX_TOTAL_PARAMETERS}) reached; remaining parameters were omitted.`,
            );
          }
        } else {
          opParams = parseParameters(
            parsed,
            rawOpParams,
            budgets,
            caches,
            diagnostics,
            `${diagPath}.parameters`,
          );
        }
        const mergedParams = mergeParameters(sharedParams, opParams);
        const remainingParams = MAX_TOTAL_PARAMETERS - budgets.emittedParameters;
        let parameters: OpenApiParameter[];
        if (remainingParams <= 0) {
          parameters = [];
          if (mergedParams.length > 0 && !budgets.parametersTruncated) {
            budgets.parametersTruncated = true;
            diagnostics.add(
              "warning",
              `${diagPath}.parameters`,
              `Parameter limit (${MAX_TOTAL_PARAMETERS}) reached; remaining parameters were omitted.`,
            );
          }
        } else if (mergedParams.length > remainingParams) {
          parameters = mergedParams.slice(0, remainingParams);
          budgets.emittedParameters = MAX_TOTAL_PARAMETERS;
          if (!budgets.parametersTruncated) {
            budgets.parametersTruncated = true;
            diagnostics.add(
              "warning",
              `${diagPath}.parameters`,
              `Parameter limit (${MAX_TOTAL_PARAMETERS}) reached; remaining parameters were omitted.`,
            );
          }
        } else {
          parameters = mergedParams;
          budgets.emittedParameters += mergedParams.length;
        }

        if (
          !diagnostics.truncated &&
          !budgets.parametersTruncated &&
          pathKey.length <= MAX_PATH_LENGTH
        ) {
          const declaredPathParams = new Set(
            parameters.filter((p) => p.inLocation === "path").map((p) => p.name),
          );
          for (const match of pathKey.matchAll(TEMPLATE_PARAM_RE)) {
            const templateName = match[1];
            if (templateName && !declaredPathParams.has(templateName)) {
              diagnostics.add(
                "warning",
                diagPath,
                `Path template parameter "{${templateName}}" is missing from parameters.`,
              );
            }
          }
        }

        const operationId = asBoundedString(getOwn(rawOp, "operationId"), MAX_SUMMARY_CHARS);
        if (operationId) {
          if (seenOperationIds.has(operationId)) {
            diagnostics.add("warning", diagPath, `Duplicate operationId "${operationId}".`);
          } else {
            seenOperationIds.add(operationId);
          }
        }

        let requestBody: OpenApiRequestBody | null = null;
        const rawReqBody = getOwn(rawOp, "requestBody");
        if (rawReqBody !== undefined) {
          const resolvedBody = resolveRefObject(
            parsed,
            rawReqBody,
            budgets,
            caches,
            diagnostics,
            `${diagPath}.requestBody`,
          );
          if (resolvedBody.value) {
            requestBody = {
              required: getOwn(resolvedBody.value, "required") === true,
              description: asBoundedString(
                getOwn(resolvedBody.value, "description"),
                MAX_DESCRIPTION_CHARS,
              ),
              contents: parseMediaContents(
                parsed,
                getOwn(resolvedBody.value, "content"),
                budgets,
                caches,
                diagnostics,
                `${diagPath}.requestBody.content`,
              ),
            };
          }
        }

        const responses: OpenApiResponse[] = [];
        const rawResponses = getOwn(rawOp, "responses");
        if (isRecord(rawResponses)) {
          for (const statusCode of takeOwnKeys(
            rawResponses,
            MAX_RESPONSES_PER_OP,
            undefined,
            caches.objectKeys,
          )) {
            if (budgets.totalResponses >= MAX_TOTAL_RESPONSES) {
              if (!budgets.responsesTruncated) {
                budgets.responsesTruncated = true;
                diagnostics.add(
                  "warning",
                  `${diagPath}.responses`,
                  `Response limit (${MAX_TOTAL_RESPONSES}) reached; remaining responses were omitted.`,
                );
              }
              break;
            }
            budgets.totalResponses += 1;

            const safeStatusCode = diagnostics.truncated ? "" : diagToken(statusCode);
            const respDiagPath = diagnostics.truncated
              ? ""
              : `${diagPath}.responses.${safeStatusCode}`;
            const resolvedResp = resolveRefObject(
              parsed,
              getOwn(rawResponses, statusCode),
              budgets,
              caches,
              diagnostics,
              respDiagPath,
            );
            if (!resolvedResp.value) continue;
            responses.push({
              statusCode: asBoundedString(statusCode, MAX_SUMMARY_CHARS) ?? statusCode,
              description:
                asBoundedString(getOwn(resolvedResp.value, "description"), MAX_DESCRIPTION_CHARS) ??
                "",
              contents: parseMediaContents(
                parsed,
                getOwn(resolvedResp.value, "content"),
                budgets,
                caches,
                diagnostics,
                diagnostics.truncated ? "" : `${respDiagPath}.content`,
              ),
            });
          }
        }

        const rawOpTags = getOwn(rawOp, "tags");
        const uniqueTags: string[] = [];
        const seenTags = new Set<string>();
        if (Array.isArray(rawOpTags)) {
          for (const t of rawOpTags.slice(0, MAX_OP_TAG_SCAN)) {
            const boundedTag = asBoundedString(t, MAX_SUMMARY_CHARS);
            if (!boundedTag || seenTags.has(boundedTag)) continue;
            seenTags.add(boundedTag);
            uniqueTags.push(boundedTag);
            if (uniqueTags.length >= MAX_TAGS_PER_OP) break;
          }
        }
        const normalizedTags = uniqueTags.length > 0 ? uniqueTags : ["Default"];

        const hasExplicitSecurity = Object.hasOwn(rawOp, "security");
        const rawOpSecurity = getOwn(rawOp, "security");
        const hasExplicitEmptySecurity =
          hasExplicitSecurity && Array.isArray(rawOpSecurity) && rawOpSecurity.length === 0;
        const securityRequirements = hasExplicitSecurity
          ? extractSecurityNames(rawOpSecurity, caches.objectKeys)
          : globalSecurity;

        const methodUpper = lowerMethod.toUpperCase() as Uppercase<HttpMethod>;
        const boundedPath = asBoundedString(pathKey, MAX_PATH_LENGTH) ?? pathKey;
        const opIdSuffix = pathKey.length > MAX_PATH_LENGTH ? `#${operations.length}` : "";
        operations.push({
          id: `${lowerMethod}:${boundedPath}${opIdSuffix}`,
          method: methodUpper,
          path: boundedPath,
          summary: asBoundedString(getOwn(rawOp, "summary"), MAX_SUMMARY_CHARS),
          description: asBoundedString(getOwn(rawOp, "description"), MAX_DESCRIPTION_CHARS),
          operationId,
          tags: normalizedTags,
          deprecated: getOwn(rawOp, "deprecated") === true,
          parameters,
          requestBody,
          responses,
          securityRequirements,
          hasExplicitEmptySecurity,
        });
      }
      if (operationsTruncated) break;
    }
  }

  const groupMap = new Map<string, OpenApiOperation[]>();
  for (const tag of declaredTagOrder) {
    groupMap.set(tag, []);
  }

  let groupedCardCount = 0;
  let groupedCardWeight = 0;
  let fanoutTruncated = false;
  for (const op of operations) {
    const opWeight = computeOperationWeight(op);
    for (const [tagIdx, tag] of op.tags.entries()) {
      if (groupedCardCount >= MAX_GROUPED_CARDS) {
        cardsTruncated = true;
        break;
      }
      if (
        tagIdx > 0 &&
        (fanoutTruncated || groupedCardWeight + opWeight > MAX_GROUPED_CARD_WEIGHT)
      ) {
        cardsTruncated = true;
        if (!fanoutTruncated) {
          fanoutTruncated = true;
          diagnostics.add(
            "warning",
            "tags",
            `Tag fan-out display budget (${MAX_GROUPED_CARD_WEIGHT}) reached; duplicate cards across secondary tags were omitted.`,
          );
        }
        break;
      }
      let bucket = groupMap.get(tag);
      if (!bucket) {
        bucket = [];
        groupMap.set(tag, bucket);
      }
      bucket.push(op);
      groupedCardCount += 1;
      groupedCardWeight += opWeight;
    }
    if (cardsTruncated && groupedCardCount >= MAX_GROUPED_CARDS) break;
  }

  const tags: OpenApiTagGroup[] = [];
  for (const [name, ops] of groupMap.entries()) {
    if (ops.length === 0) continue;
    tags.push({
      name,
      description: tagDescriptions.get(name) ?? null,
      operations: ops,
    });
  }

  return {
    ok: true,
    doc: {
      openapiVersion: asBoundedString(rawOpenapiVersion, MAX_SUMMARY_CHARS) ?? rawOpenapiVersion,
      title,
      version,
      description: info
        ? asBoundedString(getOwn(info, "description"), MAX_DESCRIPTION_CHARS)
        : null,
      servers,
      securitySchemes,
      globalSecurity,
      tags,
      operations,
      diagnostics: diagnostics.list,
      diagnosticsTruncated: diagnostics.truncated,
      operationsTruncated,
      cardsTruncated,
      byteSize,
      schemaCount,
    },
  };
}

function shellQuote(value: string): string {
  return `'${stripControlChars(value).replace(/'/g, "'\\''")}'`;
}

/**
 * Generate a copyable POSIX-escaped curl command without making any network request.
 */
export function buildCurlSnippet(
  operation: OpenApiOperation,
  baseUrl: string,
  securitySchemes: readonly OpenApiSecurityScheme[],
): string {
  const trimmed = stripControlChars(baseUrl.trim() || "https://api.example.com");
  if (trimmed.length > MAX_SERVER_URL_LENGTH || trimmed.endsWith("… (truncated)")) {
    return "# Refused to generate curl command: server URL exceeds maximum supported length.";
  }
  if (operation.path.length > MAX_PATH_LENGTH || operation.path.endsWith("… (truncated)")) {
    return "# Refused to generate curl command: operation path exceeds maximum supported length.";
  }
  if (!isAllowedCurlUrl(trimmed)) {
    return "# Refused to generate curl command: server URL must use http://, https://, or a relative / path.";
  }
  const cleanBase = trimmed.replace(/\/+$/, "");

  const pathWithPlaceholders = stripControlChars(operation.path).replace(
    TEMPLATE_PARAM_RE,
    (_m, paramName: string) => `<${paramName}>`,
  );

  const requiredQuery = operation.parameters.filter((p) => p.inLocation === "query" && p.required);
  const queryParts = (
    requiredQuery.length > 0
      ? requiredQuery
      : operation.parameters.filter((p) => p.inLocation === "query").slice(0, 2)
  ).map((p) => {
    const cleanName = stripControlChars(p.name);
    return `${encodeURIComponent(cleanName)}=<${cleanName}>`;
  });

  const schemeByName = new Map(securitySchemes.map((s) => [s.name, s]));
  const authHeaders: string[] = [];
  if (!operation.hasExplicitEmptySecurity && operation.securityRequirements.length > 0) {
    const firstScheme = schemeByName.get(operation.securityRequirements[0] ?? "");
    if (firstScheme?.type === "http" && firstScheme.scheme?.toLowerCase() === "bearer") {
      authHeaders.push(`  -H ${shellQuote("Authorization: Bearer <token>")}`);
    } else if (firstScheme?.type === "apiKey") {
      const keyName = stripControlChars(firstScheme.headerName ?? "X-API-Key");
      if (firstScheme.inLocation === "query") {
        queryParts.push(`${encodeURIComponent(keyName)}=<api-key>`);
      } else if (firstScheme.inLocation === "cookie" && HEADER_TOKEN_RE.test(keyName)) {
        authHeaders.push(`  -H ${shellQuote(`Cookie: ${keyName}=<api-key>`)}`);
      } else if (firstScheme.inLocation !== "cookie" && HEADER_TOKEN_RE.test(keyName)) {
        authHeaders.push(`  -H ${shellQuote(`${keyName}: <api-key>`)}`);
      }
    } else if (firstScheme) {
      authHeaders.push(`  -H ${shellQuote("Authorization: <credentials>")}`);
    }
  }

  const queryString = queryParts.length > 0 ? `?${queryParts.join("&")}` : "";
  const url = `${cleanBase}${pathWithPlaceholders.startsWith("/") ? "" : "/"}${pathWithPlaceholders}${queryString}`;
  if (!isAllowedCurlUrl(url)) {
    return "# Refused to generate curl command: resolved URL must use http://, https://, or a relative / path.";
  }

  const lines: string[] = [];
  const methodFlag =
    operation.method === "GET"
      ? ""
      : operation.method === "HEAD"
        ? "-I "
        : `-X ${operation.method} `;
  lines.push(`curl ${methodFlag}--proto '=http,https' -- ${shellQuote(url)}`);
  lines.push(...authHeaders);

  for (const headerParam of operation.parameters.filter(
    (p) => p.inLocation === "header" && p.required,
  )) {
    const hdr = stripControlChars(headerParam.name);
    if (HEADER_TOKEN_RE.test(hdr)) {
      lines.push(`  -H ${shellQuote(`${hdr}: <${hdr}>`)}`);
    }
  }

  const jsonBody = operation.requestBody?.contents.find((c) =>
    c.mediaType.toLowerCase().includes("json"),
  );
  if (operation.method !== "HEAD" && operation.method !== "GET" && jsonBody) {
    lines.push(`  -H ${shellQuote(`Content-Type: ${stripControlChars(jsonBody.mediaType)}`)}`);
    if (jsonBody.sampleJson) {
      let compact = jsonBody.sampleJson;
      try {
        compact = JSON.stringify(JSON.parse(jsonBody.sampleJson));
      } catch {
        // Keep truncated sample text as-is
      }
      if (compact.length <= 2_000) {
        lines.push(`  --data-raw ${shellQuote(compact)}`);
      }
    }
  }

  // Drop trailing lines rather than slicing mid-quote if over MAX_CURL_LENGTH
  const kept: string[] = [];
  let length = 0;
  let truncated = false;
  for (const line of lines) {
    const extra = (kept.length === 0 ? 0 : 3) + line.length;
    if (kept.length > 0 && length + extra > MAX_CURL_LENGTH) {
      truncated = true;
      break;
    }
    kept.push(line);
    length += extra;
  }

  const joined = kept.join(" \\\n");
  if (joined.length > MAX_CURL_LENGTH) {
    return "# Refused to generate curl command: URL exceeds maximum display length.";
  }
  return truncated ? `${joined}\n# (remaining flags omitted due to length limit)` : joined;
}
