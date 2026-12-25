import { describe, expect, it } from "vitest";
import travelsData from "../src/data/travels.json";
import {
  buildFlightArcs,
  computeContinentBreakdown,
  computeTagBreakdown,
  computeTravelStats,
  computeYearTimeline,
  filterTravels,
  findHomeBase,
  formatPlaceLocation,
  haversineKm,
  type TravelPlace,
} from "../src/lib/travels";

const travels = travelsData as TravelPlace[];

describe("travels helpers", () => {
  it("computes realistic great-circle distances with haversineKm", () => {
    // Seattle to Tokyo is ~7,700 km
    const seattleToTokyo = haversineKm(47.6062, -122.3321, 35.6762, 139.6503);
    expect(seattleToTokyo).toBeGreaterThan(7500);
    expect(seattleToTokyo).toBeLessThan(7900);
    expect(haversineKm(47.6062, -122.3321, 47.6062, -122.3321)).toBe(0);
  });

  it("filters places by continent, status, and tag", () => {
    const asiaBouldering = filterTravels(travels, {
      continent: "Asia",
      status: "all",
      tag: "bouldering",
    });
    expect(asiaBouldering.map((p) => p.id)).toEqual(["tokyo", "seoul"]);

    const livedOrHome = filterTravels(travels, {
      continent: "all",
      status: "home-lived",
      tag: "all",
    });
    expect(livedOrHome.every((p) => p.status === "home" || p.status === "lived")).toBe(true);
    expect(livedOrHome.length).toBeGreaterThanOrEqual(2);

    const favorites = filterTravels(travels, {
      continent: "all",
      status: "favorites",
      tag: "all",
    });
    expect(favorites.every((p) => p.favorite)).toBe(true);
  });

  it("computes travel stats, flight arcs, continent breakdown, timeline, and tag counts", () => {
    const home = findHomeBase(travels);
    expect(home?.id).toBe("seattle");

    const stats = computeTravelStats(travels, home);
    expect(stats.cities).toBe(travels.length);
    expect(stats.countries).toBeGreaterThanOrEqual(10);
    expect(stats.continents).toBe(5);
    expect(stats.farthestKm).toBeGreaterThan(10000);
    expect(stats.farthestCity).toBeTruthy();

    const arcs = buildFlightArcs(travels, home);
    expect(arcs).toHaveLength(travels.length - 1);
    expect(arcs.every((arc) => arc.fromCity === "Seattle" && arc.distanceKm > 0)).toBe(true);

    const regions = computeContinentBreakdown(travels);
    expect(regions.length).toBe(5);
    expect(regions.reduce((sum, r) => sum + r.cities, 0)).toBe(travels.length);

    const timeline = computeYearTimeline(travels);
    expect(timeline.length).toBeGreaterThanOrEqual(5);
    expect(timeline[0]!.year).toBeLessThan(timeline[timeline.length - 1]!.year);

    const tags = computeTagBreakdown(travels);
    expect(tags.length).toBeGreaterThanOrEqual(5);
    expect(tags[0]!.count).toBeGreaterThanOrEqual(tags[tags.length - 1]!.count);
  });

  it("formats place labels using region when available and country otherwise", () => {
    const seattle = travels.find((p) => p.id === "seattle")!;
    const tokyo = travels.find((p) => p.id === "tokyo")!;
    expect(formatPlaceLocation(seattle)).toBe("Seattle, WA");
    expect(formatPlaceLocation(tokyo)).toBe("Tokyo, Japan");
  });
});
