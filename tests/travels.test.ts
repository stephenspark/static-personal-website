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

const FIXTURE_TRAVELS: readonly TravelPlace[] = [
  {
    id: "seattle",
    city: "Seattle",
    region: "WA",
    country: "United States",
    countryIso: "840",
    continent: "North America",
    lat: 47.6062,
    lon: -122.3321,
    status: "home",
    years: [2021, 2024, 2026],
    visits: 1,
    days: 1500,
    tags: ["bouldering", "photography", "food"],
    favorite: true,
    season: "Summer",
    highlight: "Home base.",
  },
  {
    id: "san-francisco",
    city: "San Francisco",
    region: "CA",
    country: "United States",
    countryIso: "840",
    continent: "North America",
    lat: 37.7749,
    lon: -122.4194,
    status: "lived",
    years: [2019, 2023],
    visits: 3,
    days: 700,
    tags: ["bouldering", "food"],
    favorite: true,
    season: "Fall",
    highlight: "Bay Area.",
  },
  {
    id: "tokyo",
    city: "Tokyo",
    country: "Japan",
    countryIso: "392",
    continent: "Asia",
    lat: 35.6762,
    lon: 139.6503,
    status: "visited",
    years: [2019, 2025],
    visits: 2,
    days: 20,
    tags: ["bouldering", "food", "photography"],
    favorite: true,
    season: "Spring",
    highlight: "Tokyo trip.",
  },
  {
    id: "seoul",
    city: "Seoul",
    country: "South Korea",
    countryIso: "410",
    continent: "Asia",
    lat: 37.5665,
    lon: 126.978,
    status: "visited",
    years: [2025],
    visits: 1,
    days: 7,
    tags: ["bouldering", "food"],
    favorite: false,
    season: "Fall",
    highlight: "Seoul trip.",
  },
  {
    id: "rome",
    city: "Rome",
    country: "Italy",
    countryIso: "380",
    continent: "Europe",
    lat: 41.9028,
    lon: 12.4964,
    status: "visited",
    years: [2026],
    visits: 1,
    days: 8,
    tags: ["city", "food", "photography"],
    favorite: true,
    season: "Fall",
    highlight: "Italy trip.",
  },
];

describe("travels helpers", () => {
  it("computes realistic great-circle distances with haversineKm", () => {
    // Seattle to Tokyo is ~7,700 km
    const seattleToTokyo = haversineKm(47.6062, -122.3321, 35.6762, 139.6503);
    expect(seattleToTokyo).toBeGreaterThan(7500);
    expect(seattleToTokyo).toBeLessThan(7900);
    expect(haversineKm(47.6062, -122.3321, 47.6062, -122.3321)).toBe(0);
  });

  it("filters places by continent, status, and tag", () => {
    const asiaBouldering = filterTravels(FIXTURE_TRAVELS, {
      continent: "Asia",
      status: "all",
      tag: "bouldering",
    });
    expect(asiaBouldering.map((p) => p.id)).toEqual(["tokyo", "seoul"]);

    const livedOrHome = filterTravels(FIXTURE_TRAVELS, {
      continent: "all",
      status: "home-lived",
      tag: "all",
    });
    expect(livedOrHome.map((p) => p.id)).toEqual(["seattle", "san-francisco"]);

    const favorites = filterTravels(FIXTURE_TRAVELS, {
      continent: "all",
      status: "favorites",
      tag: "all",
    });
    expect(favorites.every((p) => p.favorite)).toBe(true);
    expect(favorites).toHaveLength(4);
  });

  it("computes travel stats, flight arcs, continent breakdown, timeline, and tag counts", () => {
    const home = findHomeBase(FIXTURE_TRAVELS);
    expect(home?.id).toBe("seattle");

    const stats = computeTravelStats(FIXTURE_TRAVELS, home);
    expect(stats.cities).toBe(5);
    expect(stats.countries).toBe(4);
    expect(stats.continents).toBe(3);
    expect(stats.farthestCity).toBe("Rome, Italy");
    expect(stats.farthestKm).toBeGreaterThan(8500);

    const arcs = buildFlightArcs(FIXTURE_TRAVELS, home);
    expect(arcs).toHaveLength(4);
    expect(arcs.every((arc) => arc.fromCity === "Seattle" && arc.distanceKm > 0)).toBe(true);

    const regions = computeContinentBreakdown(FIXTURE_TRAVELS);
    expect(regions).toHaveLength(3);
    expect(regions.reduce((sum, r) => sum + r.cities, 0)).toBe(5);

    const timeline = computeYearTimeline(FIXTURE_TRAVELS);
    expect(timeline.map((t) => t.year)).toEqual([2019, 2021, 2023, 2024, 2025, 2026]);

    const tags = computeTagBreakdown(FIXTURE_TRAVELS);
    expect(tags[0]?.tag).toBe("food");
    expect(tags[0]?.count).toBe(5);
  });

  it("formats place labels using region when available and country otherwise", () => {
    expect(formatPlaceLocation(FIXTURE_TRAVELS[0]!)).toBe("Seattle, WA");
    expect(formatPlaceLocation(FIXTURE_TRAVELS[2]!)).toBe("Tokyo, Japan");
  });

  it("validates src/data/travels.json schema integrity", () => {
    const places = travelsData as TravelPlace[];
    expect(places.length).toBeGreaterThan(0);

    const ids = new Set<string>();
    for (const place of places) {
      expect(place.id).toMatch(/^[a-z0-9-]+$/);
      expect(ids.has(place.id)).toBe(false);
      ids.add(place.id);
      expect(place.countryIso).toMatch(/^[0-9]{3}$/);
      expect(place.lat).toBeGreaterThanOrEqual(-90);
      expect(place.lat).toBeLessThanOrEqual(90);
      expect(place.lon).toBeGreaterThanOrEqual(-180);
      expect(place.lon).toBeLessThanOrEqual(180);
      expect(place.years.length).toBeGreaterThan(0);
      expect(place.visits).toBeGreaterThanOrEqual(1);
      expect(place.days).toBeGreaterThanOrEqual(1);
      expect(place.tags.length).toBeGreaterThan(0);
    }
  });
});
