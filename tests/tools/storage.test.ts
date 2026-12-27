import { describe, expect, test } from "vitest";
import {
  clearAllToolStorage,
  createToolStore,
  getToolStorageKey,
  getToolStorageSnapshot,
  TOOL_STORAGE_PREFIX,
  type ToolStorageEnvelope,
} from "../../src/tools/storage";

class MemoryStorage implements Storage {
  private readonly map = new Map<string, string>();
  public throwOnSet: Error | null = null;

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    if (this.throwOnSet) throw this.throwOnSet;
    this.map.set(key, value);
  }
}

interface DemoState {
  count: number;
  label: string;
}

const sanitizeDemo = (raw: unknown): DemoState | null => {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.count !== "number" || typeof obj.label !== "string") return null;
  return { count: obj.count, label: obj.label };
};

describe("tool-storage", () => {
  test("writes and reads a versioned envelope under the canonical tool key", () => {
    const storage = new MemoryStorage();
    const store = createToolStore<DemoState>({
      slug: "bill-splitter",
      version: 1,
      fallback: () => ({ count: 0, label: "default" }),
      sanitize: sanitizeDemo,
      storage,
    });

    expect(store.key).toBe(`${TOOL_STORAGE_PREFIX}bill-splitter`);
    expect(store.read()).toEqual({
      data: { count: 0, label: "default" },
      source: "fallback",
      updatedAt: null,
    });

    const written = store.write({ count: 3, label: "dinner" });
    expect(written.ok).toBe(true);

    const raw = storage.getItem(getToolStorageKey("bill-splitter"));
    expect(raw).not.toBeNull();
    const envelope = JSON.parse(raw ?? "{}") as ToolStorageEnvelope<DemoState>;
    expect(envelope.schemaVersion).toBe(1);
    expect(typeof envelope.updatedAt).toBe("string");
    expect(envelope.data).toEqual({ count: 3, label: "dinner" });

    const hydrated = store.read();
    expect(hydrated.source).toBe("stored");
    expect(hydrated.data).toEqual({ count: 3, label: "dinner" });
    expect(hydrated.updatedAt).toBe(envelope.updatedAt);
  });

  test("falls back cleanly on corrupted JSON or failed sanitization", () => {
    const storage = new MemoryStorage();
    storage.setItem(getToolStorageKey("bill-splitter"), "{not valid json");

    const store = createToolStore<DemoState>({
      slug: "bill-splitter",
      version: 1,
      fallback: () => ({ count: 0, label: "safe" }),
      sanitize: sanitizeDemo,
      storage,
    });

    expect(store.read()).toEqual({
      data: { count: 0, label: "safe" },
      source: "fallback",
      updatedAt: null,
    });

    storage.setItem(
      getToolStorageKey("bill-splitter"),
      JSON.stringify({
        schemaVersion: 1,
        updatedAt: "2026-01-01T00:00:00Z",
        data: { count: "bad" },
      }),
    );
    expect(store.read().source).toBe("fallback");
  });

  test("runs forward schema migrations and rewrites upgraded envelopes", () => {
    const storage = new MemoryStorage();
    storage.setItem(
      getToolStorageKey("bill-splitter"),
      JSON.stringify({
        schemaVersion: 1,
        updatedAt: "2026-01-01T00:00:00Z",
        data: { count: 5 },
      }),
    );

    const store = createToolStore<DemoState>({
      slug: "bill-splitter",
      version: 2,
      fallback: () => ({ count: 0, label: "empty" }),
      sanitize: sanitizeDemo,
      migrate: (raw, fromVersion) => {
        if (fromVersion === 1 && raw && typeof raw === "object") {
          const prev = raw as { count?: number };
          return { count: prev.count ?? 0, label: "migrated-v2" };
        }
        return null;
      },
      storage,
    });

    const result = store.read();
    expect(result.source).toBe("migrated");
    expect(result.data).toEqual({ count: 5, label: "migrated-v2" });

    const rewritten = JSON.parse(
      storage.getItem(getToolStorageKey("bill-splitter")) ?? "{}",
    ) as ToolStorageEnvelope<DemoState>;
    expect(rewritten.schemaVersion).toBe(2);
    expect(rewritten.data).toEqual({ count: 5, label: "migrated-v2" });
  });

  test("migrates legacy pre-envelope keys once and deletes the old key", () => {
    const storage = new MemoryStorage();
    const legacyKey = "stephenpark:bill-splitter:v1";
    storage.setItem(legacyKey, JSON.stringify({ count: 9, label: "legacy" }));

    const store = createToolStore<DemoState>({
      slug: "bill-splitter",
      version: 1,
      fallback: () => ({ count: 0, label: "empty" }),
      sanitize: sanitizeDemo,
      legacyKeys: [legacyKey],
      storage,
    });

    const result = store.read();
    expect(result.source).toBe("migrated");
    expect(result.data).toEqual({ count: 9, label: "legacy" });
    expect(storage.getItem(legacyKey)).toBeNull();
    expect(storage.getItem(store.key)).not.toBeNull();
  });

  test("reports quota and unavailable storage failures without throwing", () => {
    const storage = new MemoryStorage();
    const quotaErr = new Error("Storage full");
    quotaErr.name = "QuotaExceededError";
    storage.throwOnSet = quotaErr;

    const store = createToolStore<DemoState>({
      slug: "bill-splitter",
      version: 1,
      fallback: () => ({ count: 0, label: "default" }),
      sanitize: sanitizeDemo,
      storage,
    });

    expect(store.write({ count: 1, label: "x" })).toEqual({ ok: false, reason: "quota" });

    const noStorageStore = createToolStore<DemoState>({
      slug: "bill-splitter",
      version: 1,
      fallback: () => ({ count: 0, label: "default" }),
      sanitize: sanitizeDemo,
      storage: null,
    });
    expect(noStorageStore.write({ count: 1, label: "x" })).toEqual({
      ok: false,
      reason: "unavailable",
    });
    expect(noStorageStore.clear()).toBe(false);
  });

  test("getToolStorageSnapshot and clearAllToolStorage manage all registered tools", () => {
    const storage = new MemoryStorage();
    const store = createToolStore<DemoState>({
      slug: "bill-splitter",
      version: 1,
      fallback: () => ({ count: 0, label: "default" }),
      sanitize: sanitizeDemo,
      storage,
    });

    expect(getToolStorageSnapshot(storage)[0]?.hasData).toBe(false);

    store.write({ count: 2, label: "saved" });
    const populated = getToolStorageSnapshot(storage);
    expect(populated[0]).toMatchObject({
      slug: "bill-splitter",
      key: "stephenpark:tool:bill-splitter",
      hasData: true,
      schemaVersion: 1,
    });
    expect(populated[0]?.bytes).toBeGreaterThan(0);

    expect(clearAllToolStorage(storage)).toBe(true);
    expect(getToolStorageSnapshot(storage)[0]?.hasData).toBe(false);
  });
});
