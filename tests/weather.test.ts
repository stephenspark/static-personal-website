import { afterEach, describe, expect, test, vi } from "vitest";
import {
  describeWeatherCode,
  fetchLocationWeather,
  formatTemperature,
  SEATTLE_LOCATION,
} from "../src/lib/weather";

describe("weather helpers", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("maps WMO weather codes with day/night awareness", () => {
    expect(describeWeatherCode(0, true)).toEqual({
      label: "Clear",
      icon: "sun",
    });
    expect(describeWeatherCode(0, false)).toEqual({
      label: "Clear",
      icon: "moon",
    });
    expect(describeWeatherCode(2, true)).toEqual({
      label: "Partly cloudy",
      icon: "cloud-sun",
    });
    expect(describeWeatherCode(2, false)).toEqual({
      label: "Partly cloudy",
      icon: "cloud-moon",
    });
    expect(describeWeatherCode(3, true)).toEqual({
      label: "Overcast",
      icon: "cloud",
    });
    expect(describeWeatherCode(61, true)).toEqual({
      label: "Light rain",
      icon: "rain",
    });
    expect(describeWeatherCode(95, false)).toEqual({
      label: "Thunderstorm",
      icon: "storm",
    });
  });

  test("formats Fahrenheit and Celsius temperatures without double rounding", () => {
    expect(formatTemperature(42.5, "F")).toBe("43°F");
    expect(formatTemperature(42.5, "C")).toBe("6°C");
    expect(formatTemperature(32, "C")).toBe("0°C");
  });

  test("parses Open-Meteo current weather payload and handles failures gracefully", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          current: {
            temperature_2m: 48.2,
            weather_code: 61,
            is_day: 0,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const weather = await fetchLocationWeather(SEATTLE_LOCATION, { bypassCache: true });
    expect(weather).toMatchObject({
      tempF: 48.2,
      weatherCode: 61,
      isDay: false,
    });

    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("network offline"));
    expect(await fetchLocationWeather(SEATTLE_LOCATION, { bypassCache: true })).toBeNull();
  });

  test("fetches weather for arbitrary coordinates and timezone", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          current: {
            temperature_2m: 64.4,
            weather_code: 0,
            is_day: 1,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const weather = await fetchLocationWeather(
      { latitude: 35.6762, longitude: 139.6503, timeZone: "Asia/Tokyo" },
      { bypassCache: true },
    );

    expect(weather).toMatchObject({
      tempF: 64.4,
      weatherCode: 0,
      isDay: true,
    });
    const firstArg = fetchSpy.mock.calls[0]?.[0];
    const calledUrl =
      typeof firstArg === "string"
        ? firstArg
        : firstArg instanceof URL
          ? firstArg.href
          : (firstArg?.url ?? "");
    expect(calledUrl).toContain("latitude=35.6762");
    expect(calledUrl).toContain("longitude=139.6503");
    expect(calledUrl).toContain("timezone=Asia%2FTokyo");
  });
});
