import { describe, expect, it } from "vitest";
import usClimbingGyms from "../src/data/us-climbing-gyms.json";
import {
  buildDesktopBarChartModel,
  buildLineChartModel,
  buildMobileBarChartModel,
  buildMonotoneXPath,
  buildUsDotMapModel,
  formatBarItemValue,
  generateLinearTicks,
  wrapAxisLabel,
} from "../src/lib/charts";

describe("charts build-time SVG builders", () => {
  it("generates clean round linear ticks", () => {
    expect(generateLinearTicks(100, 4)).toEqual([0, 25, 50, 75, 100]);
    expect(generateLinearTicks(40, 4)).toEqual([0, 10, 20, 30, 40]);
    expect(generateLinearTicks(280, 4)).toEqual([0, 100, 200]);
    expect(generateLinearTicks(0, 4)).toEqual([0]);
  });

  it("wraps long axis labels cleanly into at most two lines", () => {
    expect(wrapAxisLabel("Movement", 24)).toEqual(["Movement"]);
    expect(wrapAxisLabel("Never climbed outdoors in life", 18)).toEqual([
      "Never climbed",
      "outdoors in life",
    ]);
  });

  it("formats bar item values with fallback prefix/suffix", () => {
    expect(formatBarItemValue({ label: "A", value: 73 }, "", "%")).toBe("73%");
    expect(formatBarItemValue({ label: "A", value: 73, valueLabel: "~73%" }, "", "%")).toBe("~73%");
    expect(formatBarItemValue({ label: "A", value: 105 }, "$", "/mo")).toBe("$105/mo");
  });

  it("builds desktop and mobile bar chart models without bleeding labels or colliding ticks", () => {
    const data = [
      { label: "Planet Fitness", value: 15 },
      { label: "Bouldering Project", value: 105, highlight: true },
      { label: "Equinox (Rainier Sq)", value: 250, valueLabel: "~$250/mo" },
    ];

    const desktop = buildDesktopBarChartModel({
      data,
      valuePrefix: "$",
      valueSuffix: "/mo",
      xMax: 280,
      referenceLine: { value: 100, label: "$100 median" },
    });
    expect(desktop.width).toBe(680);
    expect(desktop.plotLeft).toBeGreaterThanOrEqual(150);
    expect(desktop.rows).toHaveLength(3);
    expect(desktop.referenceLine?.x).toBeGreaterThan(desktop.plotLeft);
    expect(desktop.referenceLine?.labelX).toBeLessThanOrEqual(desktop.plotRight);

    const mobile = buildMobileBarChartModel({
      data,
      valuePrefix: "$",
      valueSuffix: "/mo",
      xMax: 280,
      referenceLine: { value: 100, label: "$100 median" },
    });
    expect(mobile.width).toBe(340);
    expect(mobile.plotLeft).toBe(4);
    expect(mobile.rows).toHaveLength(3);
    // Verbose suffix only placed on final non-zero tick on compact charts
    expect(mobile.ticks[0]?.label).toBe("$0");
    expect(mobile.ticks.at(-1)?.label).toContain("/mo");
    // Ensure adjacent ticks stay comfortably separated
    for (let i = 1; i < mobile.ticks.length; i += 1) {
      const prev = mobile.ticks[i - 1];
      const cur = mobile.ticks[i];
      if (prev && cur) {
        expect(cur.x - prev.x).toBeGreaterThan(40);
      }
    }
  });

  it("builds monotone-x cubic line paths and desktop/mobile line chart layouts", () => {
    expect(buildMonotoneXPath([])).toBe("");
    expect(buildMonotoneXPath([{ cx: 10, cy: 20 }])).toBe("M10,20");

    const model = buildLineChartModel({
      data: [
        { x: 2014, y: 353 },
        { x: 2020, y: 537 },
        { x: 2021, y: 591 },
        { x: 2025, y: 698, label: "~700" },
      ],
      markers: [{ x: 2021, label: "Tokyo Olympics" }],
      yMax: 800,
      xFormat: "year",
      valueUnit: "gyms",
      compact: true,
    });

    expect(model.width).toBe(340);
    expect(model.linePath).toContain("M");
    expect(model.linePath).toContain("C");
    expect(model.areaPath.endsWith("Z")).toBe(true);
    expect(model.points).toHaveLength(4);
    expect(model.markers).toHaveLength(1);
    expect(model.markers[0]?.labelX).toBeGreaterThanOrEqual(model.plotLeft);
    expect(model.markers[0]?.labelX).toBeLessThanOrEqual(model.plotRight);
  });

  it("projects all U.S. climbing gyms and builds compact Albers-USA SVG paths at build time", () => {
    const model = buildUsDotMapModel(usClimbingGyms);
    expect(model.width).toBe(975);
    expect(model.height).toBe(610);
    expect(model.projectedPoints).toHaveLength(usClimbingGyms.length);
    expect(model.nationPath.startsWith("M")).toBe(true);
    expect(model.stateBordersPath.startsWith("M")).toBe(true);
    expect(model.dotsPath.startsWith("M")).toBe(true);
    // Keep static map geography + dots compact so HTML stays well under build budget
    expect(model.nationPath.length + model.stateBordersPath.length).toBeLessThan(30_000);
    expect(model.dotsPath.length).toBeLessThan(12_000);
  });
});
