import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadPlot,
  mountPlotSvg,
  observeLazyMount,
  observeResize,
  PLOT_BASE_STYLE,
} from "../src/lib/plot-mount";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("PLOT_BASE_STYLE", () => {
  it("defines shared transparent theme-aware font styling", () => {
    expect(PLOT_BASE_STYLE).toEqual({
      background: "transparent",
      color: "var(--color-base-content)",
      fontFamily: "var(--font-mono)",
      fontSize: "11px",
      overflow: "visible",
    });
  });
});

describe("loadPlot", () => {
  it("caches the dynamic @observablehq/plot import promise", async () => {
    const first = loadPlot();
    const second = loadPlot();

    expect(second).toBe(first);
    const mod = await first;
    expect(typeof mod.plot).toBe("function");
  });
});

describe("mountPlotSvg", () => {
  it("strips runtime <style> elements for CSP, replaces mount children, and runs afterMount", () => {
    const removeStyle = vi.fn();
    const querySelector = vi.fn().mockReturnValue({ remove: removeStyle });
    const replaceChildren = vi.fn();
    const callOrder: string[] = [];

    removeStyle.mockImplementation(() => callOrder.push("removeStyle"));
    replaceChildren.mockImplementation(() => callOrder.push("replaceChildren"));

    const mount = { replaceChildren } as unknown as HTMLElement;
    const svg = { querySelector } as unknown as Element;
    const afterMount = vi.fn(() => callOrder.push("afterMount"));

    mountPlotSvg(mount, svg, afterMount);

    expect(querySelector).toHaveBeenCalledWith("style");
    expect(removeStyle).toHaveBeenCalledTimes(1);
    expect(replaceChildren).toHaveBeenCalledWith(svg);
    expect(afterMount).toHaveBeenCalledTimes(1);
    expect(callOrder).toEqual(["removeStyle", "replaceChildren", "afterMount"]);
  });

  it("handles SVGs without a <style> element and optional afterMount", () => {
    const querySelector = vi.fn().mockReturnValue(null);
    const replaceChildren = vi.fn();

    const mount = { replaceChildren } as unknown as HTMLElement;
    const svg = { querySelector } as unknown as Element;

    mountPlotSvg(mount, svg);

    expect(querySelector).toHaveBeenCalledWith("style");
    expect(replaceChildren).toHaveBeenCalledWith(svg);
  });
});

describe("observeResize", () => {
  it("returns undefined when ResizeObserver is unavailable", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    const target = {} as Element;
    const onResize = vi.fn();

    expect(observeResize(target, onResize)).toBeUndefined();
    expect(onResize).not.toHaveBeenCalled();
  });

  it("debounces resize callbacks with requestAnimationFrame and cleans up on disconnect", () => {
    let resizeCallback: (() => void) | undefined;
    const observe = vi.fn();
    const disconnect = vi.fn();

    class MockResizeObserver {
      constructor(cb: () => void) {
        resizeCallback = cb;
      }
      observe = observe;
      disconnect = disconnect;
    }

    let nextRafId = 1;
    const rafCallbacks = new Map<number, () => void>();
    const requestAnimationFrameMock = vi.fn((cb: () => void) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    });
    const cancelAnimationFrameMock = vi.fn((id: number) => {
      rafCallbacks.delete(id);
    });

    vi.stubGlobal("ResizeObserver", MockResizeObserver);
    vi.stubGlobal("requestAnimationFrame", requestAnimationFrameMock);
    vi.stubGlobal("cancelAnimationFrame", cancelAnimationFrameMock);

    const target = {} as Element;
    const onResize = vi.fn();
    const cleanup = observeResize(target, onResize);

    expect(observe).toHaveBeenCalledWith(target);
    expect(typeof cleanup).toBe("function");

    resizeCallback?.();
    resizeCallback?.();
    expect(cancelAnimationFrameMock).toHaveBeenCalledWith(1);
    expect(rafCallbacks.size).toBe(1);

    rafCallbacks.get(2)?.();
    expect(onResize).toHaveBeenCalledTimes(1);

    resizeCallback?.();
    cleanup?.();
    expect(cancelAnimationFrameMock).toHaveBeenCalledWith(3);
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});

describe("observeLazyMount", () => {
  it("returns undefined for an empty list", () => {
    const onMount = vi.fn();
    expect(observeLazyMount([], onMount)).toBeUndefined();
    expect(onMount).not.toHaveBeenCalled();
  });

  it("mounts immediately when IntersectionObserver is unavailable", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    const el1 = {} as HTMLElement;
    const el2 = {} as HTMLElement;
    const onMount = vi.fn();

    const cleanup = observeLazyMount([el1, el2], onMount);

    expect(cleanup).toBeUndefined();
    expect(onMount).toHaveBeenCalledTimes(2);
    expect(onMount).toHaveBeenNthCalledWith(1, el1);
    expect(onMount).toHaveBeenNthCalledWith(2, el2);
  });

  it("observes elements with default rootMargin 250px 0px and unobserves on intersection", () => {
    let ioCallback: ((entries: IntersectionObserverEntry[]) => void) | undefined;
    let ioOptions: IntersectionObserverInit | undefined;
    const observe = vi.fn();
    const unobserve = vi.fn();
    const disconnect = vi.fn();

    class MockIntersectionObserver {
      constructor(
        cb: (entries: IntersectionObserverEntry[]) => void,
        options?: IntersectionObserverInit,
      ) {
        ioCallback = cb;
        ioOptions = options;
      }
      observe = observe;
      unobserve = unobserve;
      disconnect = disconnect;
    }

    vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);

    const el1 = {} as HTMLElement;
    const el2 = {} as HTMLElement;
    const onMount = vi.fn();

    const cleanup = observeLazyMount([el1, el2], onMount);

    expect(ioOptions).toEqual({ rootMargin: "250px 0px" });
    expect(observe).toHaveBeenCalledTimes(2);
    expect(observe).toHaveBeenCalledWith(el1);
    expect(observe).toHaveBeenCalledWith(el2);

    ioCallback?.([
      { isIntersecting: false, target: el1 } as unknown as IntersectionObserverEntry,
      { isIntersecting: true, target: el2 } as unknown as IntersectionObserverEntry,
    ]);

    expect(unobserve).toHaveBeenCalledTimes(1);
    expect(unobserve).toHaveBeenCalledWith(el2);
    expect(onMount).toHaveBeenCalledTimes(1);
    expect(onMount).toHaveBeenCalledWith(el2);

    cleanup?.();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
