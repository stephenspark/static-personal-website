export type TemperatureUnit = "F" | "C";

export type WeatherIconName =
  | "sun"
  | "moon"
  | "cloud-sun"
  | "cloud-moon"
  | "cloud"
  | "fog"
  | "drizzle"
  | "rain"
  | "snow"
  | "storm";

export interface WeatherLocation {
  latitude: number;
  longitude: number;
  timeZone: string;
}

export interface WeatherSnapshot {
  tempF: number;
  weatherCode: number;
  isDay: boolean;
  fetchedAt: number;
}

export type SeattleWeather = WeatherSnapshot;

export interface WeatherCondition {
  label: string;
  icon: WeatherIconName;
}

export const SEATTLE_LOCATION: WeatherLocation = {
  latitude: 47.6062,
  longitude: -122.3321,
  timeZone: "America/Los_Angeles",
};

const CACHE_KEY_PREFIX = "location-weather-v1:";
const UNIT_KEY = "weather-unit";
const CACHE_TTL_MS = 15 * 60 * 1000;
const FETCH_TIMEOUT_MS = 5_000;

function getCacheKey(location: WeatherLocation): string {
  return `${CACHE_KEY_PREFIX}${location.latitude.toFixed(4)},${location.longitude.toFixed(4)}`;
}

function buildWeatherUrl(location: WeatherLocation): string {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.search = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    current: "temperature_2m,weather_code,is_day",
    temperature_unit: "fahrenheit",
    timezone: location.timeZone,
  }).toString();
  return url.toString();
}

export function describeWeatherCode(
  code: number,
  isDay: boolean,
): WeatherCondition {
  switch (code) {
    case 0:
      return { label: "Clear", icon: isDay ? "sun" : "moon" };
    case 1:
      return { label: "Mostly clear", icon: isDay ? "sun" : "moon" };
    case 2:
      return { label: "Partly cloudy", icon: isDay ? "cloud-sun" : "cloud-moon" };
    case 3:
      return { label: "Overcast", icon: "cloud" };
    case 45:
    case 48:
      return { label: "Fog", icon: "fog" };
    case 51:
    case 53:
    case 55:
      return { label: "Drizzle", icon: "drizzle" };
    case 56:
    case 57:
      return { label: "Freezing drizzle", icon: "drizzle" };
    case 61:
      return { label: "Light rain", icon: "rain" };
    case 63:
      return { label: "Rain", icon: "rain" };
    case 65:
      return { label: "Heavy rain", icon: "rain" };
    case 66:
    case 67:
      return { label: "Freezing rain", icon: "rain" };
    case 71:
    case 73:
    case 75:
    case 77:
      return { label: "Snow", icon: "snow" };
    case 80:
    case 81:
    case 82:
      return { label: "Showers", icon: "rain" };
    case 85:
    case 86:
      return { label: "Snow showers", icon: "snow" };
    case 95:
    case 96:
    case 99:
      return { label: "Thunderstorm", icon: "storm" };
    default:
      return { label: "Cloudy", icon: "cloud" };
  }
}

export function formatTemperature(
  tempF: number,
  unit: TemperatureUnit,
): string {
  const value =
    unit === "C" ? Math.round(((tempF - 32) * 5) / 9) : Math.round(tempF);
  return `${value}°${unit}`;
}

export function readStoredUnit(): TemperatureUnit {
  try {
    return localStorage.getItem(UNIT_KEY) === "C" ? "C" : "F";
  } catch {
    return "F";
  }
}

export function writeStoredUnit(unit: TemperatureUnit): void {
  try {
    localStorage.setItem(UNIT_KEY, unit);
  } catch {
    // Ignore storage errors (e.g. restricted private browsing)
  }
}

function isValidWeather(value: unknown): value is WeatherSnapshot {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.tempF === "number" &&
    Number.isFinite(candidate.tempF) &&
    typeof candidate.weatherCode === "number" &&
    Number.isInteger(candidate.weatherCode) &&
    typeof candidate.isDay === "boolean" &&
    typeof candidate.fetchedAt === "number" &&
    Number.isFinite(candidate.fetchedAt)
  );
}

export function readCachedLocationWeather(
  location: WeatherLocation,
  now = Date.now(),
): WeatherSnapshot | null {
  try {
    const raw = sessionStorage.getItem(getCacheKey(location));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isValidWeather(parsed)) return null;
    if (now - parsed.fetchedAt > CACHE_TTL_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function readCachedSeattleWeather(
  now = Date.now(),
): WeatherSnapshot | null {
  return readCachedLocationWeather(SEATTLE_LOCATION, now);
}

function writeCachedLocationWeather(
  location: WeatherLocation,
  weather: WeatherSnapshot,
): void {
  try {
    sessionStorage.setItem(getCacheKey(location), JSON.stringify(weather));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

interface OpenMeteoResponse {
  current?: {
    temperature_2m?: unknown;
    weather_code?: unknown;
    is_day?: unknown;
  };
}

export async function fetchLocationWeather(
  location: WeatherLocation,
  options: { bypassCache?: boolean } = {},
): Promise<WeatherSnapshot | null> {
  if (!options.bypassCache) {
    const cached = readCachedLocationWeather(location);
    if (cached) return cached;
  }

  try {
    const requestInit: RequestInit & { priority?: "high" | "low" | "auto" } = {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      priority: "low",
    };
    const response = await fetch(buildWeatherUrl(location), requestInit);
    if (!response.ok) return null;

    const data = (await response.json()) as OpenMeteoResponse;
    const tempF = data.current?.temperature_2m;
    const weatherCode = data.current?.weather_code;
    const isDayRaw = data.current?.is_day;

    if (
      typeof tempF !== "number" ||
      !Number.isFinite(tempF) ||
      typeof weatherCode !== "number" ||
      !Number.isInteger(weatherCode)
    ) {
      return null;
    }

    const weather: WeatherSnapshot = {
      tempF,
      weatherCode,
      isDay: isDayRaw !== 0,
      fetchedAt: Date.now(),
    };

    writeCachedLocationWeather(location, weather);
    return weather;
  } catch {
    return null;
  }
}

export async function fetchSeattleWeather(
  options: { bypassCache?: boolean } = {},
): Promise<WeatherSnapshot | null> {
  return fetchLocationWeather(SEATTLE_LOCATION, options);
}

const SVG_NS = "http://www.w3.org/2000/svg";

type SvgElementSpec =
  | { tag: "path"; d: string }
  | { tag: "circle"; cx: string; cy: string; r: string }
  | { tag: "line"; x1: string; y1: string; x2: string; y2: string };

const ICON_SHAPES: Record<WeatherIconName, readonly SvgElementSpec[]> = {
  sun: [
    { tag: "circle", cx: "12", cy: "12", r: "4" },
    { tag: "path", d: "M12 2v2" },
    { tag: "path", d: "M12 20v2" },
    { tag: "path", d: "m4.93 4.93 1.41 1.41" },
    { tag: "path", d: "m17.66 17.66 1.41 1.41" },
    { tag: "path", d: "M2 12h2" },
    { tag: "path", d: "M20 12h2" },
    { tag: "path", d: "m6.34 17.66-1.41 1.41" },
    { tag: "path", d: "m19.07 4.93-1.41 1.41" },
  ],
  moon: [{ tag: "path", d: "M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" }],
  "cloud-sun": [
    { tag: "path", d: "M12 2v2" },
    { tag: "path", d: "m4.93 4.93 1.41 1.41" },
    { tag: "path", d: "M20 12h2" },
    { tag: "path", d: "m19.07 4.93-1.41 1.41" },
    { tag: "path", d: "M15.947 12.65a4 4 0 0 0-5.925-4.128" },
    { tag: "path", d: "M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z" },
  ],
  "cloud-moon": [
    { tag: "path", d: "M13 16a3 3 0 0 1 0 6H7a5 5 0 1 1 4.9-6z" },
    {
      tag: "path",
      d: "M18.376 14.512a6 6 0 0 0 3.461-4.127c.148-.625-.659-.97-1.248-.714a4 4 0 0 1-5.259-5.26c.255-.589-.09-1.395-.716-1.248a6 6 0 0 0-4.594 5.36",
    },
  ],
  cloud: [
    { tag: "path", d: "M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" },
  ],
  fog: [
    { tag: "path", d: "M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242" },
    { tag: "path", d: "M16 17H7" },
    { tag: "path", d: "M17 21H9" },
  ],
  drizzle: [
    { tag: "path", d: "M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242" },
    { tag: "path", d: "M8 19v1" },
    { tag: "path", d: "M8 14v1" },
    { tag: "path", d: "M16 19v1" },
    { tag: "path", d: "M16 14v1" },
    { tag: "path", d: "M12 21v1" },
    { tag: "path", d: "M12 16v1" },
  ],
  rain: [
    { tag: "path", d: "M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242" },
    { tag: "path", d: "M16 14v6" },
    { tag: "path", d: "M8 14v6" },
    { tag: "path", d: "M12 16v6" },
  ],
  snow: [
    { tag: "path", d: "M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242" },
    { tag: "path", d: "M8 15h.01" },
    { tag: "path", d: "M8 19h.01" },
    { tag: "path", d: "M12 17h.01" },
    { tag: "path", d: "M12 21h.01" },
    { tag: "path", d: "M16 15h.01" },
    { tag: "path", d: "M16 19h.01" },
  ],
  storm: [
    { tag: "path", d: "M6 16.326A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 .5 8.973" },
    { tag: "path", d: "m13 12-3 5h4l-3 5" },
  ],
};

export function createWeatherIcon(name: WeatherIconName): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("xmlns", SVG_NS);
  svg.setAttribute("width", "13");
  svg.setAttribute("height", "13");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "shrink-0 opacity-75");

  for (const shape of ICON_SHAPES[name]) {
    const el = document.createElementNS(SVG_NS, shape.tag);
    if (shape.tag === "path") {
      el.setAttribute("d", shape.d);
    } else if (shape.tag === "circle") {
      el.setAttribute("cx", shape.cx);
      el.setAttribute("cy", shape.cy);
      el.setAttribute("r", shape.r);
    } else {
      el.setAttribute("x1", shape.x1);
      el.setAttribute("y1", shape.y1);
      el.setAttribute("x2", shape.x2);
      el.setAttribute("y2", shape.y2);
    }
    svg.appendChild(el);
  }

  return svg;
}
