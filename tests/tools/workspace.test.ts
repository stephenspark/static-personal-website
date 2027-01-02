import { afterEach, describe, expect, it, vi } from "vitest";
import { initWorkspaceToggle } from "../../src/tools/shared/workspace";

interface MockListenerMap {
  [type: string]: Array<(event: unknown) => void>;
}

function createFakeDom() {
  const attrs = new Map<string, string>();
  const root = {
    setAttribute: (k: string, v: string) => attrs.set(k, v),
    removeAttribute: (k: string) => attrs.delete(k),
    getAttribute: (k: string) => attrs.get(k) ?? null,
  };

  const windowListeners: MockListenerMap = {};
  const fakeWindow = {
    addEventListener: (type: string, fn: (event: unknown) => void) => {
      (windowListeners[type] ??= []).push(fn);
    },
    removeEventListener: (type: string, fn: (event: unknown) => void) => {
      windowListeners[type] = (windowListeners[type] ?? []).filter((f) => f !== fn);
    },
    dispatch: (type: string, event: unknown = {}) => {
      for (const fn of windowListeners[type] ?? []) fn(event);
    },
  };

  const btnAttrs = new Map<string, string>();
  const btnListeners: MockListenerMap = {};
  const button = {
    title: "",
    setAttribute: (k: string, v: string) => btnAttrs.set(k, v),
    getAttribute: (k: string) => btnAttrs.get(k) ?? null,
    addEventListener: (type: string, fn: (event: unknown) => void) => {
      (btnListeners[type] ??= []).push(fn);
    },
    removeEventListener: (type: string, fn: (event: unknown) => void) => {
      btnListeners[type] = (btnListeners[type] ?? []).filter((f) => f !== fn);
    },
    click: () => {
      for (const fn of btnListeners.click ?? []) fn({});
    },
  };

  vi.stubGlobal("document", { documentElement: root });
  vi.stubGlobal("window", fakeWindow);

  return { root, fakeWindow, button };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("workspace Focus Mode toggle", () => {
  it("toggles data-workspace, aria-pressed, title, and invokes onChange", () => {
    const { root, button } = createFakeDom();
    const states: boolean[] = [];

    const dispose = initWorkspaceToggle(button as unknown as HTMLButtonElement, (expanded) => {
      states.push(expanded);
    });

    expect(root.getAttribute("data-workspace")).toBeNull();
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(button.title).toContain("Expand");

    button.click();
    expect(root.getAttribute("data-workspace")).toBe("expanded");
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(button.title).toContain("Exit");

    button.click();
    expect(root.getAttribute("data-workspace")).toBeNull();
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(states).toEqual([false, true, false]);

    dispose();
  });

  it("resets attributes and keeps click handler active across bfcache pagehide", () => {
    const { root, fakeWindow, button } = createFakeDom();
    const states: boolean[] = [];

    initWorkspaceToggle(button as unknown as HTMLButtonElement, (expanded) => {
      states.push(expanded);
    });

    button.click();
    expect(root.getAttribute("data-workspace")).toBe("expanded");

    fakeWindow.dispatch("pagehide", { persisted: true });
    expect(root.getAttribute("data-workspace")).toBeNull();
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(button.title).toContain("Expand");

    // Click still works after bfcache restore
    button.click();
    expect(root.getAttribute("data-workspace")).toBe("expanded");
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(states).toEqual([false, true, false, true]);
  });

  it("resets attributes and removes listeners on dispose", () => {
    const { root, button } = createFakeDom();
    const dispose = initWorkspaceToggle(button as unknown as HTMLButtonElement);

    button.click();
    expect(root.getAttribute("data-workspace")).toBe("expanded");

    dispose();
    expect(root.getAttribute("data-workspace")).toBeNull();
    expect(button.getAttribute("aria-pressed")).toBe("false");

    button.click();
    expect(root.getAttribute("data-workspace")).toBeNull();
  });
});
