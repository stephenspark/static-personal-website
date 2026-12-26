export type TravelStatus = "visited" | "planned";

export const TRAVEL_CONTINENTS = [
  "North America",
  "Europe",
  "Asia",
  "South America",
  "Africa",
  "Oceania",
] as const;

export type TravelContinent = (typeof TRAVEL_CONTINENTS)[number];

export interface TravelPlace {
  id: string;
  city: string;
  region?: string;
  country: string;
  countryIso: string;
  continent: TravelContinent;
  lat: number;
  lon: number;
  status: TravelStatus;
  highlight?: string;
}

export type TravelStatusFilter = "all" | TravelStatus;

export interface TravelFilters {
  continent: "all" | TravelContinent;
  countryIso?: string;
  status: TravelStatusFilter;
}

export interface TravelStats {
  cities: number;
  countries: number;
  continents: number;
  visited: number;
  planned: number;
  countryIsos: string[];
}

export interface RegionBreakdown {
  region: TravelContinent;
  cities: number;
  visited: number;
  planned: number;
  countries: number;
}

export interface CountryBreakdown {
  country: string;
  countryIso: string;
  continent: TravelContinent;
  cities: number;
  visited: number;
  planned: number;
}

export function filterTravels(
  places: readonly TravelPlace[],
  filters: TravelFilters,
): TravelPlace[] {
  const countryFilter = filters.countryIso ?? "all";
  return places.filter((place) => {
    if (filters.continent !== "all" && place.continent !== filters.continent) {
      return false;
    }
    if (countryFilter !== "all" && place.countryIso !== countryFilter) {
      return false;
    }
    if (filters.status !== "all" && place.status !== filters.status) {
      return false;
    }
    return true;
  });
}

export function computeTravelStats(places: readonly TravelPlace[]): TravelStats {
  const countryIsoSet = new Set<string>();
  const continentSet = new Set<string>();
  let visited = 0;
  let planned = 0;

  for (const place of places) {
    countryIsoSet.add(place.countryIso);
    continentSet.add(place.continent);
    if (place.status === "planned") {
      planned += 1;
    } else {
      visited += 1;
    }
  }

  return {
    cities: places.length,
    countries: countryIsoSet.size,
    continents: continentSet.size,
    visited,
    planned,
    countryIsos: Array.from(countryIsoSet),
  };
}

export function computeRegionBreakdown(
  places: readonly TravelPlace[],
  includeEmpty = true,
): RegionBreakdown[] {
  const map = new Map<
    TravelContinent,
    { cities: number; visited: number; planned: number; countries: Set<string> }
  >();

  if (includeEmpty) {
    for (const region of TRAVEL_CONTINENTS) {
      map.set(region, { cities: 0, visited: 0, planned: 0, countries: new Set() });
    }
  }

  for (const place of places) {
    const bucket = map.get(place.continent) ?? {
      cities: 0,
      visited: 0,
      planned: 0,
      countries: new Set<string>(),
    };
    bucket.cities += 1;
    if (place.status === "planned") {
      bucket.planned += 1;
    } else {
      bucket.visited += 1;
    }
    bucket.countries.add(place.countryIso);
    map.set(place.continent, bucket);
  }

  return Array.from(map.entries())
    .map(([region, data]) => ({
      region,
      cities: data.cities,
      visited: data.visited,
      planned: data.planned,
      countries: data.countries.size,
    }))
    .toSorted((a, b) => b.cities - a.cities || a.region.localeCompare(b.region));
}

export function computeCountryBreakdown(places: readonly TravelPlace[]): CountryBreakdown[] {
  const map = new Map<string, CountryBreakdown>();
  for (const place of places) {
    const existing = map.get(place.countryIso) ?? {
      country: place.country,
      countryIso: place.countryIso,
      continent: place.continent,
      cities: 0,
      visited: 0,
      planned: 0,
    };
    existing.cities += 1;
    if (place.status === "planned") {
      existing.planned += 1;
    } else {
      existing.visited += 1;
    }
    map.set(place.countryIso, existing);
  }

  return Array.from(map.values()).toSorted(
    (a, b) => b.cities - a.cities || a.country.localeCompare(b.country),
  );
}

export function formatPlaceLocation(place: TravelPlace): string {
  return place.region ? `${place.city}, ${place.region}` : `${place.city}, ${place.country}`;
}
