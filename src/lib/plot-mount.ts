type PlotModule = typeof import("@observablehq/plot");

export interface BarChartItem {
  label: string;
  value: number;
  valueLabel?: string;
  note?: string;
  highlight?: boolean;
}

export interface BarChartReference {
  value: number;
  label: string;
}

export interface LineChartPoint {
  x: number;
  y: number;
  label?: string;
  note?: string;
}

export interface LineChartMarker {
  x: number;
  label: string;
}

export const PLOT_BASE_STYLE = {
  background: "transparent",
  color: "var(--color-base-content)",
  fontFamily: "var(--font-mono)",
  fontSize: "11px",
  overflow: "visible",
} as const;

let plotPromise: Promise<PlotModule> | undefined;

export function loadPlot(): Promise<PlotModule> {
  plotPromise ??= import("@observablehq/plot");
  return plotPromise;
}

export function mountPlotSvg(mount: HTMLElement, svg: Element, afterMount?: () => void): void {
  // Strip Plot's runtime <style> element so strict hashed style-src-elem CSP never blocks it
  svg.querySelector("style")?.remove();
  mount.replaceChildren(svg);
  afterMount?.();
}

export function observeResize(target: Element, onResize: () => void): (() => void) | undefined {
  if (typeof ResizeObserver === "undefined") return undefined;

  let rafId = 0;
  const observer = new ResizeObserver(() => {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(onResize);
  });
  observer.observe(target);

  return () => {
    if (rafId) cancelAnimationFrame(rafId);
    observer.disconnect();
  };
}

export function observeLazyMount(
  elements: Iterable<HTMLElement>,
  onMount: (element: HTMLElement) => void | Promise<void>,
  rootMargin = "250px 0px",
): (() => void) | undefined {
  const targets = Array.from(elements);
  if (targets.length === 0) return undefined;

  if (typeof IntersectionObserver !== "undefined") {
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const target = entry.target as HTMLElement;
          io.unobserve(target);
          void onMount(target);
        }
      },
      { rootMargin },
    );
    for (const target of targets) io.observe(target);
    return () => io.disconnect();
  }

  for (const target of targets) void onMount(target);
  return undefined;
}
