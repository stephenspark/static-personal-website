import { TOOLS, type ToolSlug } from "./registry";

export const TOOL_STORAGE_PREFIX = "stephenpark:tool:";

export interface ToolStorageEnvelope<T> {
  readonly schemaVersion: number;
  readonly updatedAt: string;
  readonly data: T;
}

export type ToolStorageReadSource = "stored" | "migrated" | "fallback";

export interface ToolStorageReadResult<T> {
  readonly data: T;
  readonly source: ToolStorageReadSource;
  readonly updatedAt: string | null;
}

export type ToolStorageWriteResult =
  | { readonly ok: true; readonly updatedAt: string }
  | { readonly ok: false; readonly reason: "unavailable" | "quota" | "error" };

export interface ToolStoreOptions<T> {
  /** Registered tool slug from `TOOLS` — enforces a single canonical key per tool. */
  readonly slug: ToolSlug;
  /** Positive integer schema version for forward migrations. */
  readonly version: number;
  /** Returns a fresh default state when nothing valid is stored. */
  readonly fallback: () => T;
  /** Validates and normalizes a payload for the current schema version. */
  readonly sanitize: (raw: unknown) => T | null;
  /** Optional hook to upgrade older stored payloads from `fromVersion` to `version`. */
  readonly migrate?: (raw: unknown, fromVersion: number) => unknown;
  /** Optional pre-standardization keys to migrate once and delete upon read. */
  readonly legacyKeys?: readonly string[];
  /** Override backing Storage (useful in tests); defaults to `window.localStorage`. */
  readonly storage?: Storage | null;
}

export interface ToolStore<T> {
  readonly slug: ToolSlug;
  readonly key: string;
  readonly version: number;
  read: () => ToolStorageReadResult<T>;
  write: (data: T) => ToolStorageWriteResult;
  clear: () => boolean;
  subscribe: (listener: (next: T | null) => void) => () => void;
}

export interface ToolStorageSummary {
  readonly slug: ToolSlug;
  readonly key: string;
  readonly hasData: boolean;
  readonly schemaVersion: number | null;
  readonly updatedAt: string | null;
  readonly bytes: number;
}

export function getToolStorageKey(slug: ToolSlug): string {
  return `${TOOL_STORAGE_PREFIX}${slug}`;
}

function resolveDefaultStorage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function isEnvelope(value: unknown): value is ToolStorageEnvelope<unknown> {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.schemaVersion === "number" &&
    Number.isInteger(candidate.schemaVersion) &&
    candidate.schemaVersion >= 1 &&
    typeof candidate.updatedAt === "string" &&
    "data" in candidate
  );
}

function isQuotaError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name = "name" in error ? String(error.name) : "";
  return name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED";
}

function parseStoredPayload<T>(
  rawJson: string,
  options: Pick<ToolStoreOptions<T>, "version" | "sanitize" | "migrate">,
): { data: T; updatedAt: string | null; needsRewrite: boolean } | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return null;
  }

  if (isEnvelope(parsed)) {
    const { schemaVersion, updatedAt, data } = parsed;
    if (schemaVersion === options.version) {
      const clean = options.sanitize(data);
      return clean === null ? null : { data: clean, updatedAt, needsRewrite: false };
    }
    if (schemaVersion < options.version && options.migrate) {
      const migrated = options.migrate(data, schemaVersion);
      const clean = options.sanitize(migrated);
      return clean === null ? null : { data: clean, updatedAt, needsRewrite: true };
    }
    return null;
  }

  // Raw un-enveloped payload (e.g. from a legacy key)
  const upgraded = options.migrate ? options.migrate(parsed, 0) : parsed;
  const clean = options.sanitize(upgraded);
  return clean === null ? null : { data: clean, updatedAt: null, needsRewrite: true };
}

/**
 * Create a typed, versioned, cross-tab-synced localStorage store scoped to a registered tool.
 * Every interactive tool under `/tools` should persist local state through this helper rather
 * than accessing `localStorage` directly with bespoke keys.
 */
export function createToolStore<T>(options: ToolStoreOptions<T>): ToolStore<T> {
  const key = getToolStorageKey(options.slug);
  const getStorage = (): Storage | null =>
    options.storage === undefined ? resolveDefaultStorage() : options.storage;

  const write = (data: T): ToolStorageWriteResult => {
    const storage = getStorage();
    if (!storage) return { ok: false, reason: "unavailable" };

    const updatedAt = new Date().toISOString();
    const envelope: ToolStorageEnvelope<T> = {
      schemaVersion: options.version,
      updatedAt,
      data,
    };

    try {
      storage.setItem(key, JSON.stringify(envelope));
      return { ok: true, updatedAt };
    } catch (error) {
      return { ok: false, reason: isQuotaError(error) ? "quota" : "error" };
    }
  };

  const clear = (): boolean => {
    const storage = getStorage();
    if (!storage) return false;
    try {
      storage.removeItem(key);
      if (options.legacyKeys) {
        for (const legacyKey of options.legacyKeys) {
          storage.removeItem(legacyKey);
        }
      }
      return true;
    } catch {
      return false;
    }
  };

  const read = (): ToolStorageReadResult<T> => {
    const storage = getStorage();
    if (!storage) {
      return { data: options.fallback(), source: "fallback", updatedAt: null };
    }

    try {
      const primaryRaw = storage.getItem(key);
      if (primaryRaw !== null) {
        const result = parseStoredPayload(primaryRaw, options);
        if (result) {
          if (result.needsRewrite) {
            const written = write(result.data);
            return {
              data: result.data,
              source: "migrated",
              updatedAt: written.ok ? written.updatedAt : result.updatedAt,
            };
          }
          return { data: result.data, source: "stored", updatedAt: result.updatedAt };
        }
      }

      if (options.legacyKeys) {
        for (const legacyKey of options.legacyKeys) {
          const legacyRaw = storage.getItem(legacyKey);
          if (legacyRaw === null) continue;
          const result = parseStoredPayload(legacyRaw, options);
          if (result) {
            const written = write(result.data);
            if (written.ok) {
              storage.removeItem(legacyKey);
            }
            return {
              data: result.data,
              source: "migrated",
              updatedAt: written.ok ? written.updatedAt : result.updatedAt,
            };
          }
        }
      }
    } catch {
      // Storage blocked or corrupted — fall through cleanly to default state
    }

    return { data: options.fallback(), source: "fallback", updatedAt: null };
  };

  const subscribe = (listener: (next: T | null) => void): (() => void) => {
    if (typeof window === "undefined") return () => {};
    const onStorage = (event: StorageEvent): void => {
      if (event.key !== null && event.key !== key) return;
      if (event.newValue === null) {
        listener(null);
        return;
      }
      const parsed = parseStoredPayload(event.newValue, options);
      if (parsed) {
        listener(parsed.data);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("storage", onStorage);
    };
  };

  return {
    slug: options.slug,
    key,
    version: options.version,
    read,
    write,
    clear,
    subscribe,
  };
}

/** Inspect localStorage usage across all registered tools in `TOOLS`. */
export function getToolStorageSnapshot(storageOverride?: Storage | null): ToolStorageSummary[] {
  const storage = storageOverride === undefined ? resolveDefaultStorage() : storageOverride;

  return TOOLS.map((tool) => {
    const key = getToolStorageKey(tool.slug);
    if (!storage) {
      return {
        slug: tool.slug,
        key,
        hasData: false,
        schemaVersion: null,
        updatedAt: null,
        bytes: 0,
      };
    }

    try {
      const raw = storage.getItem(key);
      if (raw === null) {
        return {
          slug: tool.slug,
          key,
          hasData: false,
          schemaVersion: null,
          updatedAt: null,
          bytes: 0,
        };
      }
      const bytes = new TextEncoder().encode(raw).length;
      const parsed: unknown = JSON.parse(raw);
      if (isEnvelope(parsed)) {
        return {
          slug: tool.slug,
          key,
          hasData: true,
          schemaVersion: parsed.schemaVersion,
          updatedAt: parsed.updatedAt,
          bytes,
        };
      }
      return {
        slug: tool.slug,
        key,
        hasData: true,
        schemaVersion: null,
        updatedAt: null,
        bytes,
      };
    } catch {
      return {
        slug: tool.slug,
        key,
        hasData: false,
        schemaVersion: null,
        updatedAt: null,
        bytes: 0,
      };
    }
  });
}

/** Clear stored data for a single registered tool or all registered tools. */
export function clearAllToolStorage(storageOverride?: Storage | null): boolean {
  const storage = storageOverride === undefined ? resolveDefaultStorage() : storageOverride;
  if (!storage) return false;
  try {
    for (const tool of TOOLS) {
      storage.removeItem(getToolStorageKey(tool.slug));
    }
    return true;
  } catch {
    return false;
  }
}
