export type TravelStatus = "home" | "lived" | "visited";

export type TravelContinent = "North America" | "Europe" | "Asia" | "Oceania" | "South America";

export type TravelTag =
  | "bouldering"
  | "photography"
  | "food"
  | "nature"
  | "city"
  | "work"
  | "language";

export type TravelSeason = "Spring" | "Summer" | "Fall" | "Winter";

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
  years: number[];
  visits: number;
  days: number;
  tags: TravelTag[];
  favorite: boolean;
  season: TravelSeason;
  camera?: string;
  highlight: string;
}

export type TravelStatusFilter = "all" | "favorites" | "home-lived";

export interface TravelFilters {
  continent: "all" | TravelContinent;
  status: TravelStatusFilter;
  tag: "all" | TravelTag;
}

export interface TravelArc {
  id: string;
  fromCity: string;
  toCity: string;
  fromLon: number;
  fromLat: number;
  toLon: number;
  toLat: number;
  distanceKm: number;
  favorite: boolean;
  status: TravelStatus;
}

export interface TravelStats {
  cities: number;
  countries: number;
  continents: number;
  totalVisits: number;
  totalDays: number;
  favorites: number;
  countryIsos: string[];
  farthestCity: string | null;
  farthestKm: number;
}

export interface BreakdownCount {
  label: string;
  cities: number;
  visits: number;
  days: number;
}

export interface YearTimelinePoint {
  year: number;
  stops: number;
  countries: number;
}

export interface TagCount {
  tag: TravelTag;
  count: number;
}

const EARTH_RADIUS_KM = 6371;

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export function findHomeBase(places: readonly TravelPlace[]): TravelPlace | undefined {
  return places.find((place) => place.status === "home") ?? places[0];
}

export function filterTravels(
  places: readonly TravelPlace[],
  filters: TravelFilters,
): TravelPlace[] {
  return places.filter((place) => {
    if (filters.continent !== "all" && place.continent !== filters.continent) {
      return false;
    }
    if (filters.status === "favorites" && !place.favorite) {
      return false;
    }
    if (filters.status === "home-lived" && place.status === "visited") {
      return false;
    }
    if (filters.tag !== "all" && !place.tags.includes(filters.tag)) {
      return false;
    }
    return true;
  });
}

export function computeTravelStats(
  places: readonly TravelPlace[],
  homeBase?: TravelPlace,
): TravelStats {
  const home = homeBase ?? findHomeBase(places);
  const countryIsoSet = new Set<string>();
  const continentSet = new Set<string>();
  let totalVisits = 0;
  let totalDays = 0;
  let favorites = 0;
  let farthestCity: string | null = null;
  let farthestKm = 0;

  for (const place of places) {
    countryIsoSet.add(place.countryIso);
    continentSet.add(place.continent);
    totalVisits += place.visits;
    totalDays += place.days;
    if (place.favorite) favorites += 1;

    if (home && place.id !== home.id) {
      const dist = haversineKm(home.lat, home.lon, place.lat, place.lon);
      if (dist > farthestKm) {
        farthestKm = dist;
        farthestCity = `${place.city}, ${place.country}`;
      }
    }
  }

  return {
    cities: places.length,
    countries: countryIsoSet.size,
    continents: continentSet.size,
    totalVisits,
    totalDays,
    favorites,
    countryIsos: Array.from(countryIsoSet),
    farthestCity,
    farthestKm,
  };
}

export function buildFlightArcs(
  places: readonly TravelPlace[],
  homeBase?: TravelPlace,
): TravelArc[] {
  const home = homeBase ?? findHomeBase(places);
  if (!home) return [];

  return places
    .filter((place) => place.id !== home.id)
    .map((place) => ({
      id: `${home.id}-${place.id}`,
      fromCity: home.city,
      toCity: place.city,
      fromLon: home.lon,
      fromLat: home.lat,
      toLon: place.lon,
      toLat: place.lat,
      distanceKm: haversineKm(home.lat, home.lon, place.lat, place.lon),
      favorite: place.favorite,
      status: place.status,
    }));
}

export function computeContinentBreakdown(places: readonly TravelPlace[]): BreakdownCount[] {
  const map = new Map<string, BreakdownCount>();
  for (const place of places) {
    const existing = map.get(place.continent) ?? {
      label: place.continent,
      cities: 0,
      visits: 0,
      days: 0,
    };
    existing.cities += 1;
    existing.visits += place.visits;
    existing.days += place.days;
    map.set(place.continent, existing);
  }
  return Array.from(map.values()).toSorted(
    (a, b) => b.cities - a.cities || b.days - a.days || a.label.localeCompare(b.label),
  );
}

export function computeYearTimeline(places: readonly TravelPlace[]): YearTimelinePoint[] {
  const yearStops = new Map<number, { stops: number; countries: Set<string> }>();
  for (const place of places) {
    for (const year of place.years) {
      const bucket = yearStops.get(year) ?? { stops: 0, countries: new Set<string>() };
      bucket.stops += 1;
      bucket.countries.add(place.countryIso);
      yearStops.set(year, bucket);
    }
  }
  return Array.from(yearStops.entries())
    .toSorted((a, b) => a[0] - b[0])
    .map(([year, data]) => ({
      year,
      stops: data.stops,
      countries: data.countries.size,
    }));
}

export function computeTagBreakdown(places: readonly TravelPlace[]): TagCount[] {
  const counts = new Map<TravelTag, number>();
  for (const place of places) {
    for (const tag of place.tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .toSorted((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export function formatPlaceLocation(place: TravelPlace): string {
  return place.region ? `${place.city}, ${place.region}` : `${place.city}, ${place.country}`;
}
