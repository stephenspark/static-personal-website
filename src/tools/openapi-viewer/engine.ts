export const MAX_SPEC_BYTES = 5 * 1024 * 1024;
const MAX_REF_DEPTH = 32;
const MAX_SCHEMA_NODES = 2_000;
const MAX_OPERATIONS = 1_000;
const MAX_DIAGNOSTICS = 200;
const MAX_CURL_LENGTH = 8_192;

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
const TEMPLATE_PARAM_RE = /\{([^}/]+)\}/g;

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
  readonly byteSize: number;
  readonly schemaCount: number;
}

export type OpenApiParseResult =
  | { readonly ok: true; readonly doc: ParsedOpenApiDoc }
  | { readonly ok: false; readonly error: string };

interface NodeBudget {
  nodes: number;
  truncated: boolean;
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

function formatByteSize(bytes: number): string {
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
    return `Unsupported file type (${file.type || file.name}). Choose an OpenAPI .json file.`;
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
      const key = `${severity}|${path}|${message}`;
      if (seen.has(key)) return;
      seen.add(key);
      if (list.length >= MAX_DIAGNOSTICS) {
        collector.truncated = true;
        return;
      }
      list.push({ severity, path, message });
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

function refDisplayName(ref: string): string {
  const idx = ref.lastIndexOf("/");
  if (idx < 0 || idx === ref.length - 1) return ref;
  return decodePointerToken(ref.slice(idx + 1));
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

  const segments = ref.slice(2).split("/").map(decodePointerToken);
  let current: unknown = root;

  for (const segment of segments) {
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
  }

  return { ok: true, value: current };
}

function resolveRefObject(
  root: Record<string, unknown>,
  raw: unknown,
  diagnostics: DiagnosticCollector,
  diagPath: string,
  seenRefs: ReadonlySet<string> = new Set(),
): {
  value: Record<string, unknown> | null;
  refName: string | null;
  circular: boolean;
  externalRef: string | null;
  unresolvedRef: string | null;
} {
  if (!isRecord(raw)) {
    return { value: null, refName: null, circular: false, externalRef: null, unresolvedRef: null };
  }

  const ref = getOwn(raw, "$ref");
  if (typeof ref !== "string") {
    return { value: raw, refName: null, circular: false, externalRef: null, unresolvedRef: null };
  }

  const display = refDisplayName(ref);
  if (seenRefs.has(ref)) {
    return {
      value: null,
      refName: display,
      circular: true,
      externalRef: null,
      unresolvedRef: null,
    };
  }

  const resolved = resolveJsonPointer(root, ref);
  if (!resolved.ok) {
    if (resolved.reason === "external") {
      diagnostics.add(
        "warning",
        diagPath,
        `External $ref "${ref}" is not fetched in offline viewer mode.`,
      );
      return {
        value: null,
        refName: display,
        circular: false,
        externalRef: ref,
        unresolvedRef: null,
      };
    }
    diagnostics.add("error", diagPath, `Unresolved $ref "${ref}" (${resolved.reason}).`);
    return {
      value: null,
      refName: display,
      circular: false,
      externalRef: null,
      unresolvedRef: ref,
    };
  }

  if (!isRecord(resolved.value)) {
    diagnostics.add("error", diagPath, `$ref "${ref}" did not resolve to an object.`);
    return {
      value: null,
      refName: display,
      circular: false,
      externalRef: null,
      unresolvedRef: ref,
    };
  }

  const nextRefs = new Set(seenRefs);
  nextRefs.add(ref);
  const nestedRef = getOwn(resolved.value, "$ref");
  if (typeof nestedRef === "string") {
    if (nextRefs.size >= MAX_REF_DEPTH) {
      diagnostics.add("warning", diagPath, `$ref chain exceeded max depth (${MAX_REF_DEPTH}).`);
      return {
        value: null,
        refName: display,
        circular: true,
        externalRef: null,
        unresolvedRef: null,
      };
    }
    const chained = resolveRefObject(root, resolved.value, diagnostics, diagPath, nextRefs);
    return { ...chained, refName: chained.refName ?? display };
  }

  return {
    value: resolved.value,
    refName: display,
    circular: false,
    externalRef: null,
    unresolvedRef: null,
  };
}

function summarizeTypeLabel(schema: Record<string, unknown>, refName: string | null): string {
  const rawType = getOwn(schema, "type");
  const format = asString(getOwn(schema, "format"));
  const nullable = getOwn(schema, "nullable") === true;
  let base: string;

  if (typeof rawType === "string") {
    base = rawType;
  } else if (Array.isArray(rawType)) {
    const types = rawType.filter((t): t is string => typeof t === "string");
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
  } else if (refName) {
    base = refName;
  } else {
    base = "any";
  }

  if (format && base !== format) base = `${base} (${format})`;
  if (refName && base !== refName) base = `${base} · ${refName}`;
  if (nullable && !base.includes("null")) base = `${base} | null`;
  return base;
}

function formatScalarPreview(value: unknown): string | null {
  if (value === undefined) return null;
  if (typeof value === "string") {
    return value.length > 120 ? `${value.slice(0, 117)}...` : value;
  }
  try {
    const serialized = JSON.stringify(value);
    if (!serialized) return null;
    return serialized.length > 120 ? `${serialized.slice(0, 117)}...` : serialized;
  } catch {
    return null;
  }
}

function buildSchemaNode(
  root: Record<string, unknown>,
  rawSchema: unknown,
  name: string | null,
  required: boolean,
  depth: number,
  activeRefs: ReadonlySet<string>,
  budget: NodeBudget,
  diagnostics: DiagnosticCollector,
  diagPath: string,
): SchemaNode {
  if (budget.nodes >= MAX_SCHEMA_NODES) {
    budget.truncated = true;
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
  let schema = rawSchema;
  const rawRef = getOwn(rawSchema, "$ref");

  if (typeof rawRef === "string") {
    refName = refDisplayName(rawRef);
    if (activeRefs.has(rawRef) || depth >= MAX_REF_DEPTH) {
      return {
        name,
        typeLabel: `${refName} (circular)`,
        description: asString(getOwn(rawSchema, "description")),
        required,
        deprecated: getOwn(rawSchema, "deprecated") === true,
        refName,
        circular: true,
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

    const resolved = resolveRefObject(root, rawSchema, diagnostics, diagPath, activeRefs);
    if (resolved.externalRef || resolved.unresolvedRef || resolved.circular || !resolved.value) {
      return {
        name,
        typeLabel: resolved.externalRef
          ? `${refName} (external)`
          : resolved.circular
            ? `${refName} (circular)`
            : `${refName} (unresolved)`,
        description: asString(getOwn(rawSchema, "description")),
        required,
        deprecated: getOwn(rawSchema, "deprecated") === true,
        refName: resolved.refName ?? refName,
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
    schema = resolved.value;
    refName = resolved.refName ?? refName;
    const copy = new Set(activeRefs);
    copy.add(rawRef);
    nextActiveRefs = copy;
  }

  const requiredSet = new Set<string>();
  const rawRequired = getOwn(schema, "required");
  if (Array.isArray(rawRequired)) {
    for (const key of rawRequired) {
      if (typeof key === "string") requiredSet.add(key);
    }
  }

  const enumValues: string[] = [];
  const rawEnum = getOwn(schema, "enum");
  if (Array.isArray(rawEnum)) {
    for (const item of rawEnum.slice(0, 24)) {
      const preview = formatScalarPreview(item);
      if (preview !== null) enumValues.push(preview);
    }
  } else if (Object.hasOwn(schema, "const")) {
    const preview = formatScalarPreview(getOwn(schema, "const"));
    if (preview !== null) enumValues.push(preview);
  }

  const properties: SchemaNode[] = [];
  const rawProps = getOwn(schema, "properties");
  if (isRecord(rawProps) && depth < MAX_REF_DEPTH) {
    for (const propKey of Object.keys(rawProps)) {
      if (budget.nodes >= MAX_SCHEMA_NODES) {
        budget.truncated = true;
        break;
      }
      properties.push(
        buildSchemaNode(
          root,
          getOwn(rawProps, propKey),
          propKey,
          requiredSet.has(propKey),
          depth + 1,
          nextActiveRefs,
          budget,
          diagnostics,
          `${diagPath}.${propKey}`,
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
          budget,
          diagnostics,
          `${diagPath}[]`,
        )
      : null;

  let variantKind: "allOf" | "oneOf" | "anyOf" | null = null;
  const variants: SchemaNode[] = [];
  for (const kind of ["allOf", "oneOf", "anyOf"] as const) {
    const rawVariants = getOwn(schema, kind);
    if (Array.isArray(rawVariants) && rawVariants.length > 0 && depth < MAX_REF_DEPTH) {
      variantKind = kind;
      for (const [idx, variant] of rawVariants.entries()) {
        if (budget.nodes >= MAX_SCHEMA_NODES) {
          budget.truncated = true;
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
            budget,
            diagnostics,
            `${diagPath}.${kind}[${idx}]`,
          ),
        );
      }
      break;
    }
  }

  const examples = getOwn(schema, "examples");
  const firstExample =
    getOwn(schema, "example") !== undefined
      ? getOwn(schema, "example")
      : Array.isArray(examples) && examples.length > 0
        ? examples[0]
        : undefined;

  return {
    name,
    typeLabel: summarizeTypeLabel(schema, refName),
    description: asString(getOwn(schema, "description")),
    required,
    deprecated: getOwn(schema, "deprecated") === true,
    refName,
    circular: false,
    externalRef: null,
    unresolvedRef: null,
    enumValues,
    defaultValue: formatScalarPreview(getOwn(schema, "default")),
    exampleValue: formatScalarPreview(firstExample),
    properties,
    items,
    variants,
    variantKind,
    truncated: budget.truncated,
  };
}

function synthesizeExampleValue(
  root: Record<string, unknown>,
  rawSchema: unknown,
  depth: number,
  activeRefs: ReadonlySet<string>,
  budget: NodeBudget,
): unknown {
  if (budget.nodes >= 250 || depth > 8) return undefined;
  budget.nodes += 1;

  if (!isRecord(rawSchema)) return undefined;

  let nextActiveRefs = activeRefs;
  let schema = rawSchema;
  const rawRef = getOwn(rawSchema, "$ref");
  if (typeof rawRef === "string") {
    if (activeRefs.has(rawRef)) return `[Circular ${refDisplayName(rawRef)}]`;
    const resolved = resolveJsonPointer(root, rawRef);
    if (!resolved.ok || !isRecord(resolved.value)) return undefined;
    const copy = new Set(activeRefs);
    copy.add(rawRef);
    nextActiveRefs = copy;
    schema = resolved.value;
  }

  if (Object.hasOwn(schema, "example")) return getOwn(schema, "example");
  const rawExamples = getOwn(schema, "examples");
  if (Array.isArray(rawExamples) && rawExamples.length > 0) return rawExamples[0];
  if (Object.hasOwn(schema, "const")) return getOwn(schema, "const");
  if (Object.hasOwn(schema, "default")) return getOwn(schema, "default");

  const rawEnum = getOwn(schema, "enum");
  if (Array.isArray(rawEnum) && rawEnum.length > 0) return rawEnum[0];

  const allOf = getOwn(schema, "allOf");
  if (Array.isArray(allOf) && allOf.length > 0) {
    const merged: Record<string, unknown> = {};
    for (const part of allOf) {
      const value = synthesizeExampleValue(root, part, depth + 1, nextActiveRefs, budget);
      if (isRecord(value)) {
        for (const key of Object.keys(value)) {
          if (!FORBIDDEN_POINTER_KEYS.has(key)) merged[key] = value[key];
        }
      }
    }
    if (Object.keys(merged).length > 0) return merged;
  }

  for (const combo of ["oneOf", "anyOf"] as const) {
    const branches = getOwn(schema, combo);
    if (Array.isArray(branches) && branches.length > 0) {
      return synthesizeExampleValue(root, branches[0], depth + 1, nextActiveRefs, budget);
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
    for (const key of Object.keys(props).slice(0, 32)) {
      if (FORBIDDEN_POINTER_KEYS.has(key)) continue;
      const sample = synthesizeExampleValue(
        root,
        getOwn(props, key),
        depth + 1,
        nextActiveRefs,
        budget,
      );
      if (sample !== undefined) out[key] = sample;
    }
    return out;
  }

  if (resolvedType === "array") {
    const items = getOwn(schema, "items");
    const sampleItem = synthesizeExampleValue(root, items, depth + 1, nextActiveRefs, budget);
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

function formatSampleJson(
  root: Record<string, unknown>,
  rawMedia: Record<string, unknown>,
): string | null {
  let payload: unknown;
  if (Object.hasOwn(rawMedia, "example")) {
    payload = getOwn(rawMedia, "example");
  } else {
    const examplesObj = getOwn(rawMedia, "examples");
    if (isRecord(examplesObj)) {
      const firstKey = Object.keys(examplesObj)[0];
      const firstEntry = firstKey ? getOwn(examplesObj, firstKey) : undefined;
      if (isRecord(firstEntry) && Object.hasOwn(firstEntry, "value")) {
        payload = getOwn(firstEntry, "value");
      }
    }
  }

  if (payload === undefined) {
    const rawSchema = getOwn(rawMedia, "schema");
    if (rawSchema !== undefined) {
      payload = synthesizeExampleValue(root, rawSchema, 0, new Set(), {
        nodes: 0,
        truncated: false,
      });
    }
  }

  if (payload === undefined) return null;
  try {
    const json = JSON.stringify(payload, null, 2);
    if (!json) return null;
    return json.length > 24_000 ? `${json.slice(0, 24_000)}\n... (truncated)` : json;
  } catch {
    return null;
  }
}

function parseMediaContents(
  root: Record<string, unknown>,
  rawContent: unknown,
  diagnostics: DiagnosticCollector,
  diagPath: string,
): OpenApiMediaContent[] {
  if (!isRecord(rawContent)) return [];
  const contents: OpenApiMediaContent[] = [];

  for (const mediaType of Object.keys(rawContent)) {
    const rawMedia = getOwn(rawContent, mediaType);
    if (!isRecord(rawMedia)) continue;
    const rawSchema = getOwn(rawMedia, "schema");
    const schema =
      rawSchema !== undefined
        ? buildSchemaNode(
            root,
            rawSchema,
            null,
            false,
            0,
            new Set(),
            { nodes: 0, truncated: false },
            diagnostics,
            `${diagPath}.${mediaType}`,
          )
        : null;
    const sampleJson = formatSampleJson(root, rawMedia);
    contents.push({ mediaType, schema, sampleJson });
  }

  return contents;
}

function extractSecurityNames(rawSecurity: unknown): string[] {
  if (!Array.isArray(rawSecurity)) return [];
  const names: string[] = [];
  const seen = new Set<string>();
  for (const entry of rawSecurity) {
    if (!isRecord(entry)) continue;
    for (const key of Object.keys(entry)) {
      if (!seen.has(key)) {
        seen.add(key);
        names.push(key);
      }
    }
  }
  return names;
}

function parseParameters(
  root: Record<string, unknown>,
  rawParams: unknown,
  diagnostics: DiagnosticCollector,
  diagPath: string,
): OpenApiParameter[] {
  if (!Array.isArray(rawParams)) return [];
  const parsed: OpenApiParameter[] = [];

  for (const [idx, rawParam] of rawParams.entries()) {
    const resolved = resolveRefObject(root, rawParam, diagnostics, `${diagPath}[${idx}]`);
    const param = resolved.value;
    if (!param) continue;
    const name = asString(getOwn(param, "name"));
    const inLocation = asString(getOwn(param, "in"));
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
      const node = buildSchemaNode(
        root,
        rawSchema,
        name,
        required,
        0,
        new Set(),
        { nodes: 0, truncated: false },
        diagnostics,
        `${diagPath}[${idx}].schema`,
      );
      typeLabel = node.typeLabel;
      enumValues.push(...node.enumValues);
    }

    parsed.push({
      name,
      inLocation,
      required,
      deprecated: getOwn(param, "deprecated") === true,
      description: asString(getOwn(param, "description")),
      typeLabel,
      enumValues,
      exampleValue: formatScalarPreview(getOwn(param, "example")),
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

/**
 * Parse and validate an OpenAPI 3.0 / 3.1 JSON document entirely offline in memory.
 */
export function parseOpenApiSpec(rawText: string): OpenApiParseResult {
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
    const swaggerVersion = String(getOwn(parsed, "swagger"));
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
      `Unrecognized OpenAPI version "${rawOpenapiVersion}" (expected 3.0.x or 3.1.x).`,
    );
  }

  const rawInfo = getOwn(parsed, "info");
  const info = isRecord(rawInfo) ? rawInfo : null;
  if (!info) {
    diagnostics.add("error", "info", 'Missing required "info" object.');
  }
  const title = info ? (asString(getOwn(info, "title")) ?? "Untitled API") : "Untitled API";
  const version = info ? (asString(getOwn(info, "version")) ?? "0.0.0") : "0.0.0";
  if (info && !asString(getOwn(info, "title"))) {
    diagnostics.add("error", "info.title", 'Missing required "info.title" string.');
  }
  if (info && !asString(getOwn(info, "version"))) {
    diagnostics.add("error", "info.version", 'Missing required "info.version" string.');
  }

  const servers: OpenApiServer[] = [];
  const rawServers = getOwn(parsed, "servers");
  if (Array.isArray(rawServers)) {
    for (const [idx, entry] of rawServers.entries()) {
      if (!isRecord(entry)) continue;
      const url = asString(getOwn(entry, "url"));
      if (!url) {
        diagnostics.add("warning", `servers[${idx}]`, "Server entry is missing a url.");
        continue;
      }
      servers.push({ url, description: asString(getOwn(entry, "description")) });
    }
  }

  const securitySchemes: OpenApiSecurityScheme[] = [];
  const rawComponents = getOwn(parsed, "components");
  const components = isRecord(rawComponents) ? rawComponents : null;
  const rawSchemas = components ? getOwn(components, "schemas") : undefined;
  const schemaCount = isRecord(rawSchemas) ? Object.keys(rawSchemas).length : 0;

  const rawSecuritySchemes = components ? getOwn(components, "securitySchemes") : undefined;
  if (isRecord(rawSecuritySchemes)) {
    for (const schemeName of Object.keys(rawSecuritySchemes)) {
      const resolved = resolveRefObject(
        parsed,
        getOwn(rawSecuritySchemes, schemeName),
        diagnostics,
        `components.securitySchemes.${schemeName}`,
      );
      const scheme = resolved.value;
      if (!scheme) continue;
      securitySchemes.push({
        name: schemeName,
        type: asString(getOwn(scheme, "type")) ?? "unknown",
        scheme: asString(getOwn(scheme, "scheme")),
        bearerFormat: asString(getOwn(scheme, "bearerFormat")),
        headerName: asString(getOwn(scheme, "name")),
        inLocation: asString(getOwn(scheme, "in")),
        description: asString(getOwn(scheme, "description")),
      });
    }
  }

  const globalSecurity = extractSecurityNames(getOwn(parsed, "security"));

  const tagDescriptions = new Map<string, string | null>();
  const declaredTagOrder: string[] = [];
  const rawTags = getOwn(parsed, "tags");
  if (Array.isArray(rawTags)) {
    for (const rawTag of rawTags) {
      if (!isRecord(rawTag)) continue;
      const name = asString(getOwn(rawTag, "name"));
      if (!name) continue;
      if (!tagDescriptions.has(name)) {
        declaredTagOrder.push(name);
      }
      tagDescriptions.set(name, asString(getOwn(rawTag, "description")));
    }
  }

  const rawPaths = getOwn(parsed, "paths");
  const operations: OpenApiOperation[] = [];
  let operationsTruncated = false;
  const seenOperationIds = new Set<string>();

  if (!isRecord(rawPaths)) {
    diagnostics.add("error", "paths", 'Missing required "paths" object.');
  } else {
    const pathKeys = Object.keys(rawPaths);
    if (pathKeys.length === 0) {
      diagnostics.add("warning", "paths", '"paths" object contains no endpoints.');
    }

    for (const pathKey of pathKeys) {
      if (operations.length >= MAX_OPERATIONS) {
        operationsTruncated = true;
        break;
      }

      const rawPathItem = getOwn(rawPaths, pathKey);
      const resolvedPathItem = resolveRefObject(
        parsed,
        rawPathItem,
        diagnostics,
        `paths.${pathKey}`,
      );
      const pathItem = resolvedPathItem.value;
      if (!pathItem) continue;

      const sharedParams = parseParameters(
        parsed,
        getOwn(pathItem, "parameters"),
        diagnostics,
        `paths.${pathKey}.parameters`,
      );

      for (const methodKey of Object.keys(pathItem)) {
        const lowerMethod = methodKey.toLowerCase();
        if (PATH_ITEM_METADATA_KEYS.has(lowerMethod) || methodKey.startsWith("x-")) continue;

        if (!HTTP_METHOD_SET.has(lowerMethod)) {
          diagnostics.add(
            "warning",
            `paths.${pathKey}.${methodKey}`,
            `Ignored unrecognized HTTP method "${methodKey}".`,
          );
          continue;
        }

        if (operations.length >= MAX_OPERATIONS) {
          operationsTruncated = true;
          break;
        }

        const rawOp = getOwn(pathItem, methodKey);
        if (!isRecord(rawOp)) continue;

        const diagPath = `paths.${pathKey}.${lowerMethod}`;
        const opParams = parseParameters(
          parsed,
          getOwn(rawOp, "parameters"),
          diagnostics,
          `${diagPath}.parameters`,
        );
        const parameters = mergeParameters(sharedParams, opParams);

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

        const operationId = asString(getOwn(rawOp, "operationId"));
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
            diagnostics,
            `${diagPath}.requestBody`,
          );
          if (resolvedBody.value) {
            requestBody = {
              required: getOwn(resolvedBody.value, "required") === true,
              description: asString(getOwn(resolvedBody.value, "description")),
              contents: parseMediaContents(
                parsed,
                getOwn(resolvedBody.value, "content"),
                diagnostics,
                `${diagPath}.requestBody.content`,
              ),
            };
          }
        }

        const responses: OpenApiResponse[] = [];
        const rawResponses = getOwn(rawOp, "responses");
        if (isRecord(rawResponses)) {
          for (const statusCode of Object.keys(rawResponses)) {
            const resolvedResp = resolveRefObject(
              parsed,
              getOwn(rawResponses, statusCode),
              diagnostics,
              `${diagPath}.responses.${statusCode}`,
            );
            if (!resolvedResp.value) continue;
            responses.push({
              statusCode,
              description: asString(getOwn(resolvedResp.value, "description")) ?? "",
              contents: parseMediaContents(
                parsed,
                getOwn(resolvedResp.value, "content"),
                diagnostics,
                `${diagPath}.responses.${statusCode}.content`,
              ),
            });
          }
        }

        const rawOpTags = getOwn(rawOp, "tags");
        const tags = Array.isArray(rawOpTags)
          ? rawOpTags.filter((t): t is string => typeof t === "string" && t.length > 0)
          : [];
        const normalizedTags = tags.length > 0 ? tags : ["Default"];

        const hasExplicitSecurity = Object.hasOwn(rawOp, "security");
        const rawOpSecurity = getOwn(rawOp, "security");
        const hasExplicitEmptySecurity =
          hasExplicitSecurity && Array.isArray(rawOpSecurity) && rawOpSecurity.length === 0;
        const securityRequirements = hasExplicitSecurity
          ? extractSecurityNames(rawOpSecurity)
          : globalSecurity;

        const methodUpper = lowerMethod.toUpperCase() as Uppercase<HttpMethod>;
        operations.push({
          id: `${lowerMethod}:${pathKey}`,
          method: methodUpper,
          path: pathKey,
          summary: asString(getOwn(rawOp, "summary")),
          description: asString(getOwn(rawOp, "description")),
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
    }
  }

  const groupMap = new Map<string, OpenApiOperation[]>();
  for (const tag of declaredTagOrder) {
    groupMap.set(tag, []);
  }
  for (const op of operations) {
    for (const tag of op.tags) {
      let bucket = groupMap.get(tag);
      if (!bucket) {
        bucket = [];
        groupMap.set(tag, bucket);
      }
      bucket.push(op);
    }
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
      openapiVersion: rawOpenapiVersion,
      title,
      version,
      description: info ? asString(getOwn(info, "description")) : null,
      servers,
      securitySchemes,
      globalSecurity,
      tags,
      operations,
      diagnostics: diagnostics.list,
      diagnosticsTruncated: diagnostics.truncated,
      operationsTruncated,
      byteSize,
      schemaCount,
    },
  };
}

function stripControlChars(value: string): string {
  return value.replace(/[\r\n\0]/g, "");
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
  const cleanBase = stripControlChars(baseUrl.trim() || "https://api.example.com").replace(
    /\/+$/,
    "",
  );
  const pathWithPlaceholders = stripControlChars(operation.path).replace(
    TEMPLATE_PARAM_RE,
    (_m, paramName: string) => `<${paramName}>`,
  );

  const requiredQuery = operation.parameters.filter((p) => p.inLocation === "query" && p.required);
  const queryParams =
    requiredQuery.length > 0
      ? requiredQuery
      : operation.parameters.filter((p) => p.inLocation === "query").slice(0, 2);

  const queryString =
    queryParams.length > 0
      ? `?${queryParams.map((p) => `${encodeURIComponent(p.name)}=<${p.name}>`).join("&")}`
      : "";

  const url = `${cleanBase}${pathWithPlaceholders.startsWith("/") ? "" : "/"}${pathWithPlaceholders}${queryString}`;

  const lines: string[] = [];
  const methodFlag = operation.method === "GET" ? "" : `-X ${operation.method} `;
  lines.push(`curl ${methodFlag}${shellQuote(url)}`);

  const schemeByName = new Map(securitySchemes.map((s) => [s.name, s]));
  if (!operation.hasExplicitEmptySecurity && operation.securityRequirements.length > 0) {
    const firstScheme = schemeByName.get(operation.securityRequirements[0] ?? "");
    if (firstScheme?.type === "http" && firstScheme.scheme?.toLowerCase() === "bearer") {
      lines.push(`  -H ${shellQuote("Authorization: Bearer <token>")}`);
    } else if (firstScheme?.type === "apiKey" && firstScheme.inLocation === "header") {
      const hdr = stripControlChars(firstScheme.headerName ?? "X-API-Key");
      lines.push(`  -H ${shellQuote(`${hdr}: <api-key>`)}`);
    } else if (firstScheme) {
      lines.push(`  -H ${shellQuote("Authorization: <credentials>")}`);
    }
  }

  for (const headerParam of operation.parameters.filter(
    (p) => p.inLocation === "header" && p.required,
  )) {
    const hdr = stripControlChars(headerParam.name);
    lines.push(`  -H ${shellQuote(`${hdr}: <${headerParam.name}>`)}`);
  }

  const jsonBody = operation.requestBody?.contents.find((c) =>
    c.mediaType.toLowerCase().includes("json"),
  );
  if (jsonBody) {
    lines.push(`  -H ${shellQuote(`Content-Type: ${jsonBody.mediaType}`)}`);
    if (jsonBody.sampleJson) {
      let compact = jsonBody.sampleJson;
      try {
        compact = JSON.stringify(JSON.parse(jsonBody.sampleJson));
      } catch {
        // Keep truncated sample text as-is
      }
      if (compact.length <= 2_000) {
        lines.push(`  -d ${shellQuote(compact)}`);
      }
    }
  }

  const joined = lines.join(" \\\n");
  return joined.length > MAX_CURL_LENGTH
    ? `${joined.slice(0, MAX_CURL_LENGTH)}\n# (truncated)`
    : joined;
}
