import { geoAlbersUsa } from "d3-geo";
import { feature, mesh } from "topojson-client";
import usStatesAlbers from "us-atlas/states-albers-10m.json";

export interface BarChartItem {
  readonly label: string;
  readonly value: number;
  readonly valueLabel?: string;
  readonly note?: string;
  readonly highlight?: boolean;
}

export interface BarChartReference {
  readonly value: number;
  readonly label: string;
}

export interface LineChartPoint {
  readonly x: number;
  readonly y: number;
  readonly label?: string;
  readonly note?: string;
}

export interface LineChartMarker {
  readonly x: number;
  readonly label: string;
}

export type UsMapPointTuple = readonly (string | number)[];

export interface BarTick {
  readonly value: number;
  readonly x: number;
  readonly label: string;
}

export interface DesktopBarRow {
  readonly labelLines: readonly string[];
  readonly value: number;
  readonly valueLabel: string;
  readonly note?: string;
  readonly highlight: boolean;
  readonly y: number;
  readonly barHeight: number;
  readonly barWidth: number;
  readonly valueX: number;
  readonly midY: number;
}

export interface DesktopBarChartModel {
  readonly width: number;
  readonly height: number;
  readonly plotLeft: number;
  readonly plotRight: number;
  readonly plotTop: number;
  readonly plotBottom: number;
  readonly hasHighlights: boolean;
  readonly ticks: readonly BarTick[];
  readonly referenceLine?: {
    readonly x: number;
    readonly label: string;
    readonly labelX: number;
    readonly anchor: "start" | "middle" | "end";
  };
  readonly rows: readonly DesktopBarRow[];
}

export interface MobileBarRow {
  readonly label: string;
  readonly valueLabel: string;
  readonly note?: string;
  readonly highlight: boolean;
  readonly labelY: number;
  readonly barY: number;
  readonly barHeight: number;
  readonly barWidth: number;
}

export interface MobileBarChartModel {
  readonly width: number;
  readonly height: number;
  readonly plotLeft: number;
  readonly plotRight: number;
  readonly plotTop: number;
  readonly plotBottom: number;
  readonly hasHighlights: boolean;
  readonly ticks: readonly BarTick[];
  readonly referenceLine?: {
    readonly x: number;
    readonly label: string;
    readonly labelX: number;
    readonly anchor: "start" | "middle" | "end";
  };
  readonly rows: readonly MobileBarRow[];
}

export interface LineTick {
  readonly value: number;
  readonly pos: number;
  readonly label: string;
}

export interface LineChartSvgModel {
  readonly width: number;
  readonly height: number;
  readonly plotLeft: number;
  readonly plotRight: number;
  readonly plotTop: number;
  readonly plotBottom: number;
  readonly linePath: string;
  readonly areaPath: string;
  readonly xTicks: readonly LineTick[];
  readonly yTicks: readonly LineTick[];
  readonly points: readonly {
    readonly x: number;
    readonly y: number;
    readonly cx: number;
    readonly cy: number;
    readonly title: string;
    readonly note: string;
    readonly tooltip: string;
  }[];
  readonly markers: readonly {
    readonly x: number;
    readonly label: string;
    readonly labelX: number;
    readonly anchor: "start" | "middle" | "end";
  }[];
}

export type ProjectedMapPointTuple = readonly [number, number, string, string];

export interface UsDotMapSvgModel {
  readonly width: number;
  readonly height: number;
  readonly nationPath: string;
  readonly stateBordersPath: string;
  readonly dotsPath: string;
  readonly projectedPoints: readonly ProjectedMapPointTuple[];
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function formatBarItemValue(
  item: BarChartItem,
  valuePrefix: string,
  valueSuffix: string,
): string {
  return item.valueLabel ?? `${valuePrefix}${item.value}${valueSuffix}`;
}

/** Generate clean, round numeric axis ticks in `[0, domainMax]`. */
export function generateLinearTicks(domainMax: number, targetCount: number): number[] {
  if (!Number.isFinite(domainMax) || domainMax <= 0) return [0];
  const count = Math.max(2, targetCount);
  const rawStep = domainMax / count;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const normalized = rawStep / magnitude;

  let step: number;
  if (normalized <= 1) step = 1 * magnitude;
  else if (normalized <= 2) step = 2 * magnitude;
  else if (normalized <= 2.5) step = 2.5 * magnitude;
  else if (normalized <= 5) step = 5 * magnitude;
  else step = 10 * magnitude;

  const ticks: number[] = [];
  for (let v = 0; v <= domainMax + step * 1e-6; v += step) {
    const clean = Math.round(v * 1e6) / 1e6;
    if (clean <= domainMax + 1e-6) {
      ticks.push(clean);
    }
  }
  return ticks.length >= 2 ? ticks : [0, domainMax];
}

function formatAxisTick(
  value: number,
  isLast: boolean,
  prefix: string,
  suffix: string,
  compact: boolean,
): string {
  // Keep single-character suffixes (like "%") on every tick; place verbose suffixes (e.g. " gyms", "/mo")
  // only on the highest non-zero tick on compact charts to prevent x-axis label collisions.
  const isVerboseSuffix = suffix.trim().length > 1;
  if (compact && isVerboseSuffix && !isLast) {
    return `${prefix}${value}`;
  }
  if (value === 0 && isVerboseSuffix) {
    return `${prefix}0`;
  }
  return `${prefix}${value}${suffix}`;
}

function filterNonCollidingTicks(ticks: BarTick[], minGapPx: number): BarTick[] {
  const kept: BarTick[] = [];
  for (const tick of ticks) {
    const prev = kept.at(-1);
    if (!prev) {
      kept.push(tick);
      continue;
    }
    const prevHalf = (prev.label.length * 6.5) / 2;
    const curHalf = (tick.label.length * 6.5) / 2;
    if (tick.x - prev.x >= prevHalf + curHalf + minGapPx) {
      kept.push(tick);
    }
  }
  return kept;
}

/** Wrap a category label into at most 2 lines so left axis labels never bleed outside the card. */
export function wrapAxisLabel(label: string, maxChars: number): string[] {
  if (label.length <= maxChars) return [label];
  const words = label.split(/\s+/);
  if (words.length <= 1) return [label];

  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  if (lines.length <= 2) return lines;
  return [lines[0] ?? label, lines.slice(1).join(" ")];
}

function computeReferenceLabelPlacement(
  refX: number,
  label: string,
  plotLeft: number,
  plotRight: number,
): { labelX: number; anchor: "start" | "middle" | "end" } {
  const halfWidth = (label.length * 6.4) / 2;
  if (refX - halfWidth < plotLeft + 2) {
    return { labelX: plotLeft + 2, anchor: "start" };
  }
  if (refX + halfWidth > plotRight - 2) {
    return { labelX: plotRight - 2, anchor: "end" };
  }
  return { labelX: round1(refX), anchor: "middle" };
}

/** Build the desktop horizontal bar chart SVG geometry (`viewBox="0 0 680 H"`). */
export function buildDesktopBarChartModel(params: {
  data: readonly BarChartItem[];
  valuePrefix?: string;
  valueSuffix?: string;
  xMax?: number;
  referenceLine?: BarChartReference;
}): DesktopBarChartModel {
  const { data, valuePrefix = "", valueSuffix = "", referenceLine } = params;
  const width = 680;
  const maxVal = data.length > 0 ? Math.max(...data.map((d) => d.value)) : 100;
  const domainMax = params.xMax ?? Math.max(10, Math.ceil((maxVal * 1.18) / 10) * 10);
  const hasHighlights = data.some((d) => d.highlight);

  const wrappedLabels = data.map((d) => wrapAxisLabel(d.label, 24));
  const longestLabelLine = Math.max(
    4,
    ...wrappedLabels.flatMap((lines) => lines.map((line) => line.length)),
  );
  const longestValue = Math.max(
    3,
    ...data.map((d) => formatBarItemValue(d, valuePrefix, valueSuffix).length),
  );

  const plotLeft = clamp(Math.ceil(longestLabelLine * 7.2 + 20), 60, 212);
  const marginRight = clamp(Math.ceil(longestValue * 7.4 + 22), 54, 116);
  const plotRight = width - marginRight;
  const plotWidth = Math.max(120, plotRight - plotLeft);
  const plotTop = referenceLine ? 30 : 12;
  const rowStep = 40;
  const barHeight = 24;
  const plotBottom = plotTop + Math.max(1, data.length) * rowStep;
  const height = plotBottom + 32;

  const scaleX = (value: number): number =>
    plotLeft + (clamp(value, 0, domainMax) / domainMax) * plotWidth;

  const rawTicks = generateLinearTicks(domainMax, 4);
  const ticks = filterNonCollidingTicks(
    rawTicks.map((val, idx) => ({
      value: val,
      x: round1(scaleX(val)),
      label: formatAxisTick(val, idx === rawTicks.length - 1, valuePrefix, valueSuffix, false),
    })),
    12,
  );

  const rows: DesktopBarRow[] = data.map((item, idx) => {
    const rowTop = plotTop + idx * rowStep;
    const barY = rowTop + (rowStep - barHeight) / 2;
    const endX = scaleX(item.value);
    const barWidth = Math.max(item.value > 0 ? 3 : 0, round1(endX - plotLeft));
    return {
      labelLines: wrappedLabels[idx] ?? [item.label],
      value: item.value,
      valueLabel: formatBarItemValue(item, valuePrefix, valueSuffix),
      note: item.note,
      highlight: Boolean(item.highlight),
      y: round1(barY),
      barHeight,
      barWidth,
      valueX: round1(plotLeft + barWidth + 8),
      midY: round1(barY + barHeight / 2),
    };
  });

  const refLine = referenceLine
    ? (() => {
        const x = round1(scaleX(referenceLine.value));
        const placement = computeReferenceLabelPlacement(
          x,
          referenceLine.label,
          plotLeft,
          plotRight,
        );
        return { x, label: referenceLine.label, ...placement };
      })()
    : undefined;

  return {
    width,
    height,
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
    hasHighlights,
    ticks,
    referenceLine: refLine,
    rows,
  };
}

/**
 * Build the compact mobile stacked bar chart SVG geometry (`viewBox="0 0 340 H"`).
 * Places category labels and formatted values cleanly above full-width bar tracks so long labels
 * never clip or bleed outside cards and x-axis ticks never collide on 390px viewports.
 */
export function buildMobileBarChartModel(params: {
  data: readonly BarChartItem[];
  valuePrefix?: string;
  valueSuffix?: string;
  xMax?: number;
  referenceLine?: BarChartReference;
}): MobileBarChartModel {
  const { data, valuePrefix = "", valueSuffix = "", referenceLine } = params;
  const width = 340;
  const plotLeft = 4;
  const plotRight = width - 16;
  const plotWidth = plotRight - plotLeft;
  const maxVal = data.length > 0 ? Math.max(...data.map((d) => d.value)) : 100;
  const domainMax = params.xMax ?? Math.max(10, Math.ceil((maxVal * 1.18) / 10) * 10);
  const hasHighlights = data.some((d) => d.highlight);

  const plotTop = referenceLine ? 28 : 8;
  const rowStep = 44;
  const barHeight = 14;
  const plotBottom = plotTop + Math.max(1, data.length) * rowStep;
  const height = plotBottom + 28;

  const scaleX = (value: number): number =>
    plotLeft + (clamp(value, 0, domainMax) / domainMax) * plotWidth;

  const rawTicks = generateLinearTicks(domainMax, 3);
  const ticks = filterNonCollidingTicks(
    rawTicks.map((val, idx) => ({
      value: val,
      x: round1(scaleX(val)),
      label: formatAxisTick(val, idx === rawTicks.length - 1, valuePrefix, valueSuffix, true),
    })),
    14,
  );

  const rows: MobileBarRow[] = data.map((item, idx) => {
    const rowTop = plotTop + idx * rowStep;
    const labelY = rowTop + 14;
    const barY = rowTop + 21;
    const endX = scaleX(item.value);
    const barWidth = Math.max(item.value > 0 ? 3 : 0, round1(endX - plotLeft));
    return {
      label: item.label,
      valueLabel: formatBarItemValue(item, valuePrefix, valueSuffix),
      note: item.note,
      highlight: Boolean(item.highlight),
      labelY: round1(labelY),
      barY: round1(barY),
      barHeight,
      barWidth,
    };
  });

  const refLine = referenceLine
    ? (() => {
        const x = round1(scaleX(referenceLine.value));
        const placement = computeReferenceLabelPlacement(
          x,
          referenceLine.label,
          plotLeft,
          plotRight,
        );
        return { x, label: referenceLine.label, ...placement };
      })()
    : undefined;

  return {
    width,
    height,
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
    hasHighlights,
    ticks,
    referenceLine: refLine,
    rows,
  };
}

/**
 * Compute a smooth monotone cubic SVG path (`monotone-x`) through sorted `(cx, cy)` points
 * using Steffen's monotonicity-preserving tangents so curves never overshoot data points.
 */
export function buildMonotoneXPath(points: readonly { cx: number; cy: number }[]): string {
  const n = points.length;
  if (n === 0) return "";
  if (n === 1) {
    const p = points[0];
    return p ? `M${round1(p.cx)},${round1(p.cy)}` : "";
  }

  const dx: number[] = [];
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    const p0 = points[i];
    const p1 = points[i + 1];
    if (!p0 || !p1) continue;
    const h = p1.cx - p0.cx;
    dx.push(h);
    slopes.push(h !== 0 ? (p1.cy - p0.cy) / h : 0);
  }

  const tangents: number[] = Array.from({ length: n }, () => 0);
  tangents[0] = slopes[0] ?? 0;
  tangents[n - 1] = slopes[n - 2] ?? 0;
  for (let i = 1; i < n - 1; i += 1) {
    const s0 = slopes[i - 1] ?? 0;
    const s1 = slopes[i] ?? 0;
    if (s0 * s1 <= 0) {
      tangents[i] = 0;
    } else {
      const h0 = dx[i - 1] ?? 1;
      const h1 = dx[i] ?? 1;
      const common = h0 + h1;
      const harmonic = (3 * common) / ((common + h1) / s0 + (common + h0) / s1);
      tangents[i] = harmonic;
    }
  }

  const first = points[0];
  if (!first) return "";
  const parts: string[] = [`M${round1(first.cx)},${round1(first.cy)}`];
  for (let i = 0; i < n - 1; i += 1) {
    const p0 = points[i];
    const p1 = points[i + 1];
    if (!p0 || !p1) continue;
    const h = (p1.cx - p0.cx) / 3;
    const c1x = round1(p0.cx + h);
    const c1y = round1(p0.cy + h * (tangents[i] ?? 0));
    const c2x = round1(p1.cx - h);
    const c2y = round1(p1.cy - h * (tangents[i + 1] ?? 0));
    parts.push(`C${c1x},${c1y} ${c2x},${c2y} ${round1(p1.cx)},${round1(p1.cy)}`);
  }

  return parts.join(" ");
}

/** Build a static SVG LineChart layout for either desktop or mobile viewBox dimensions. */
export function buildLineChartModel(params: {
  data: readonly LineChartPoint[];
  markers?: readonly LineChartMarker[];
  yMax?: number;
  xFormat?: "year" | "number";
  valueUnit?: string;
  compact: boolean;
}): LineChartSvgModel {
  const { data, markers = [], xFormat = "year", valueUnit = "", compact } = params;
  const width = compact ? 340 : 680;
  const height = compact ? 230 : 320;
  const plotLeft = compact ? 38 : 44;
  const plotRight = width - (compact ? 14 : 24);
  const plotTop = markers.length > 0 ? 30 : 16;
  const plotBottom = height - 32;

  const sorted = [...data].sort((a, b) => a.x - b.x);
  const xMin = sorted.length > 0 ? (sorted[0]?.x ?? 0) : 0;
  const xMax = sorted.length > 0 ? (sorted.at(-1)?.x ?? 1) : 1;
  const xSpan = Math.max(1e-6, xMax - xMin);
  const maxDataY = sorted.length > 0 ? Math.max(...sorted.map((d) => d.y)) : 100;
  const yDomainMax = params.yMax ?? Math.max(10, Math.ceil((maxDataY * 1.15) / 100) * 100);

  const scaleX = (x: number): number => plotLeft + ((x - xMin) / xSpan) * (plotRight - plotLeft);
  const scaleY = (y: number): number =>
    plotBottom - (clamp(y, 0, yDomainMax) / yDomainMax) * (plotBottom - plotTop);

  const points = sorted.map((d) => {
    const suffix = valueUnit ? ` ${valueUnit}` : "";
    const title = `${d.x}: ${d.label ?? d.y}${suffix}`;
    const note = d.note ?? "";
    const tooltip = note ? `${title} — ${note}` : title;
    return {
      x: d.x,
      y: d.y,
      cx: round1(scaleX(d.x)),
      cy: round1(scaleY(d.y)),
      title,
      note,
      tooltip,
    };
  });

  const linePath = buildMonotoneXPath(points);
  const firstPt = points[0];
  const lastPt = points.at(-1);
  const areaPath =
    firstPt && lastPt && linePath
      ? `${linePath} L${lastPt.cx},${plotBottom} L${firstPt.cx},${plotBottom} Z`
      : "";

  const yTicks = generateLinearTicks(yDomainMax, 4).map((val) => ({
    value: val,
    pos: round1(scaleY(val)),
    label: String(val),
  }));

  const xTickCount = compact ? 4 : 6;
  const rawXStep = xSpan / xTickCount;
  const niceXStep =
    xFormat === "year"
      ? Math.max(1, Math.ceil(rawXStep))
      : Math.max(1, generateLinearTicks(xSpan, xTickCount)[1] ?? 1);

  const xTickVals: number[] = [];
  const firstTick = xFormat === "year" ? Math.ceil(xMin / niceXStep) * niceXStep : xMin;
  for (let v = firstTick; v <= xMax + 1e-6; v += niceXStep) {
    xTickVals.push(Math.round(v * 1e6) / 1e6);
  }
  if (xTickVals.length < 2) {
    xTickVals.push(xMin, xMax);
  }

  const xTicks: LineTick[] = [];
  for (const val of xTickVals) {
    const pos = round1(scaleX(val));
    const prev = xTicks.at(-1);
    if (!prev || pos - prev.pos >= (compact ? 46 : 56)) {
      xTicks.push({ value: val, pos, label: String(val) });
    }
  }

  const mappedMarkers = markers.map((m) => {
    const x = round1(scaleX(m.x));
    const placement = computeReferenceLabelPlacement(x, m.label, plotLeft, plotRight);
    return { x, label: m.label, ...placement };
  });

  return {
    width,
    height,
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
    linePath,
    areaPath,
    xTicks,
    yTicks,
    points,
    markers: mappedMarkers,
  };
}

// --- Build-time U.S. Albers map SVG serializer (zero client TopoJSON / d3-geo / Plot JS) ---

type Point2D = readonly [number, number];

function pointToSegmentDistSq(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  if (dx === 0 && dy === 0) {
    const ex = p[0] - a[0];
    const ey = p[1] - a[1];
    return ex * ex + ey * ey;
  }
  const t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy), 0, 1);
  const projX = a[0] + t * dx;
  const projY = a[1] + t * dy;
  const ex = p[0] - projX;
  const ey = p[1] - projY;
  return ex * ex + ey * ey;
}

/** Ramer-Douglas-Peucker simplification for crisp, compact static SVG geography paths. */
function simplifyLine(coords: readonly Point2D[], tolerance: number): Point2D[] {
  if (coords.length <= 2) return [...coords];
  const tolSq = tolerance * tolerance;
  const keep = new Uint8Array(coords.length);
  keep[0] = 1;
  keep[coords.length - 1] = 1;

  const stack: Array<[number, number]> = [[0, coords.length - 1]];
  while (stack.length > 0) {
    const range = stack.pop();
    if (!range) break;
    const [start, end] = range;
    const a = coords[start];
    const b = coords[end];
    if (!a || !b) continue;

    let maxDistSq = -1;
    let maxIdx = -1;
    for (let i = start + 1; i < end; i += 1) {
      const p = coords[i];
      if (!p) continue;
      const distSq = pointToSegmentDistSq(p, a, b);
      if (distSq > maxDistSq) {
        maxDistSq = distSq;
        maxIdx = i;
      }
    }

    if (maxDistSq > tolSq && maxIdx > start && maxIdx < end) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const result: Point2D[] = [];
  for (let i = 0; i < coords.length; i += 1) {
    const pt = coords[i];
    if (keep[i] && pt) result.push(pt);
  }
  return result;
}

function serializeRing(coords: readonly Point2D[], close: boolean, tolerance: number): string {
  const simplified = simplifyLine(coords, tolerance);
  if (simplified.length < 2) return "";
  let out = "";
  let prevX = Number.NaN;
  let prevY = Number.NaN;
  let count = 0;

  for (const pt of simplified) {
    const x = Math.round(pt[0]);
    const y = Math.round(pt[1]);
    if (x === prevX && y === prevY) continue;
    if (count === 0) {
      out += `M${x},${y}`;
    } else {
      const dx = x - prevX;
      const dy = y - prevY;
      out += `l${dx},${dy}`;
    }
    prevX = x;
    prevY = y;
    count += 1;
  }

  if (count < 2) return "";
  return close ? `${out}Z` : out;
}

interface GeoGeometry {
  readonly type: string;
  readonly coordinates?: unknown;
  readonly geometries?: readonly GeoGeometry[];
}

function geometryToSvgPath(geometry: GeoGeometry, tolerance: number): string {
  const segments: string[] = [];

  const visit = (geom: GeoGeometry): void => {
    if (geom.type === "Polygon") {
      const rings = geom.coordinates as readonly (readonly Point2D[])[];
      for (const ring of rings) {
        const seg = serializeRing(ring, true, tolerance);
        if (seg) segments.push(seg);
      }
    } else if (geom.type === "MultiPolygon") {
      const polys = geom.coordinates as readonly (readonly (readonly Point2D[])[])[];
      for (const poly of polys) {
        for (const ring of poly) {
          const seg = serializeRing(ring, true, tolerance);
          if (seg) segments.push(seg);
        }
      }
    } else if (geom.type === "LineString") {
      const line = geom.coordinates as readonly Point2D[];
      const seg = serializeRing(line, false, tolerance);
      if (seg) segments.push(seg);
    } else if (geom.type === "MultiLineString") {
      const lines = geom.coordinates as readonly (readonly Point2D[])[];
      for (const line of lines) {
        const seg = serializeRing(line, false, tolerance);
        if (seg) segments.push(seg);
      }
    } else if (geom.type === "GeometryCollection" && geom.geometries) {
      for (const child of geom.geometries) visit(child);
    }
  };

  visit(geometry);
  return segments.join("");
}

let cachedUsBasePaths: { nationPath: string; stateBordersPath: string } | undefined;

function getUsBasePaths(): { nationPath: string; stateBordersPath: string } {
  if (cachedUsBasePaths) return cachedUsBasePaths;

  type UsTopology = Parameters<typeof feature>[0];
  type UsObject = Parameters<typeof feature>[1];
  type UsGeometryCollection = Parameters<typeof mesh>[1];

  const topology = usStatesAlbers as unknown as UsTopology & {
    objects: { states: UsGeometryCollection; nation: UsObject };
  };

  const nationFc = feature(topology, topology.objects.nation) as unknown as {
    features?: ReadonlyArray<{ geometry: GeoGeometry }>;
    geometry?: GeoGeometry;
  };
  const nationGeoms: GeoGeometry[] = nationFc.features
    ? nationFc.features.map((f) => f.geometry)
    : nationFc.geometry
      ? [nationFc.geometry]
      : [];

  const nationPath = nationGeoms.map((g) => geometryToSvgPath(g, 1.8)).join("");
  const internalBorders = mesh(
    topology,
    topology.objects.states,
    (a, b) => a !== b,
  ) as unknown as GeoGeometry;
  const stateBordersPath = geometryToSvgPath(internalBorders, 1.8);

  cachedUsBasePaths = { nationPath, stateBordersPath };
  return cachedUsBasePaths;
}

/**
 * Project U.S. `[lon, lat, name, place?]` points at build time using the exact Albers-USA
 * projection matching `us-atlas/states-albers-10m.json` (`975×610` viewBox) and serialize
 * the entire base map + dot layer into compact static SVG paths.
 */
export function buildUsDotMapModel(points: readonly UsMapPointTuple[]): UsDotMapSvgModel {
  const { nationPath, stateBordersPath } = getUsBasePaths();
  const projection = geoAlbersUsa().scale(1300).translate([487.5, 305]);

  const projectedPoints: ProjectedMapPointTuple[] = [];
  const dotCmds: string[] = [];

  for (const raw of points) {
    const lon = Number(raw[0]);
    const lat = Number(raw[1]);
    const name = String(raw[2] ?? "");
    const place = raw[3] !== undefined ? String(raw[3]) : "";
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;

    const coords = projection([lon, lat]);
    if (!coords) continue;
    const x = round1(coords[0]);
    const y = round1(coords[1]);
    projectedPoints.push([x, y, name, place]);
    dotCmds.push(`M${Math.round(x)},${Math.round(y)}h.1`);
  }

  return {
    width: 975,
    height: 610,
    nationPath,
    stateBordersPath,
    dotsPath: dotCmds.join(""),
    projectedPoints,
  };
}
