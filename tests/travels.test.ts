import { describe, expect, it } from "vitest";
import travelsData from "../src/data/travels.json";
import {
  computeCountryBreakdown,
  computeRegionBreakdown,
  computeTravelStats,
  filterTravels,
  formatPlaceLocation,
  TRAVEL_CONTINENTS,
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
    status: "visited",
    highlight: "Pacific Northwest.",
  },
  {
    id: "vancouver",
    city: "Vancouver",
    region: "BC",
    country: "Canada",
    countryIso: "124",
    continent: "North America",
    lat: 49.2827,
    lon: -123.1207,
    status: "visited",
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
  },
  {
    id: "london",
    city: "London",
    country: "United Kingdom",
    countryIso: "826",
    continent: "Europe",
    lat: 51.5072,
    lon: -0.1276,
    status: "planned",
    highlight: "Planned fall trip.",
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
  },
];

describe("travels helpers", () => {
  it("filters places by continent, countryIso, and visited/planned status", () => {
    const europePlanned = filterTravels(FIXTURE_TRAVELS, {
      continent: "Europe",
      status: "planned",
    });
    expect(europePlanned.map((p) => p.id)).toEqual(["london"]);

    const canadaOnly = filterTravels(FIXTURE_TRAVELS, {
      continent: "North America",
      countryIso: "124",
      status: "all",
    });
    expect(canadaOnly.map((p) => p.id)).toEqual(["vancouver"]);

    const visitedOnly = filterTravels(FIXTURE_TRAVELS, {
      continent: "all",
      status: "visited",
    });
    expect(visitedOnly).toHaveLength(4);
    expect(visitedOnly.every((p) => p.status === "visited")).toBe(true);
  });

  it("computes stats, all-6-region breakdown, and country breakdown", () => {
    const stats = computeTravelStats(FIXTURE_TRAVELS);
    expect(stats.cities).toBe(5);
    expect(stats.countries).toBe(5);
    expect(stats.continents).toBe(3);
    expect(stats.visited).toBe(4);
    expect(stats.planned).toBe(1);

    const allRegions = computeRegionBreakdown(FIXTURE_TRAVELS, true);
    expect(allRegions).toHaveLength(6);
    expect(allRegions.filter((r) => r.cities === 0).map((r) => r.region)).toEqual([
      "Africa",
      "Oceania",
      "South America",
    ]);

    const countries = computeCountryBreakdown(FIXTURE_TRAVELS);
    expect(countries).toHaveLength(5);
    expect(countries.find((c) => c.country === "United Kingdom")?.planned).toBe(1);
  });

  it("formats place labels using region when available and country otherwise", () => {
    expect(formatPlaceLocation(FIXTURE_TRAVELS[0]!)).toBe("Seattle, WA");
    expect(formatPlaceLocation(FIXTURE_TRAVELS[2]!)).toBe("Tokyo, Japan");
  });

  it("validates src/data/travels.json schema integrity", () => {
    const places = travelsData as TravelPlace[];
    expect(places.length).toBeGreaterThan(0);

    const validContinents = new Set<string>(TRAVEL_CONTINENTS);
    const ids = new Set<string>();
    for (const place of places) {
      expect(place.id).toMatch(/^[a-z0-9-]+$/);
      expect(ids.has(place.id)).toBe(false);
      ids.add(place.id);
      expect(place.countryIso).toMatch(/^[0-9]{3}$/);
      expect(validContinents.has(place.continent)).toBe(true);
      expect(["visited", "planned"]).toContain(place.status);
      expect(place.lat).toBeGreaterThanOrEqual(-90);
      expect(place.lat).toBeLessThanOrEqual(90);
      expect(place.lon).toBeGreaterThanOrEqual(-180);
      expect(place.lon).toBeLessThanOrEqual(180);
    }
  });
});
