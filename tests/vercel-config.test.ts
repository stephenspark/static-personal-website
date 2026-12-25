import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

interface VercelHeader {
  key: string;
  value: string;
}

interface VercelHeaderRule {
  source: string;
  headers: VercelHeader[];
}

interface VercelConfig {
  $schema?: string;
  headers?: VercelHeaderRule[];
}

function loadVercelConfig(): VercelConfig {
  const configUrl = new URL("../vercel.json", import.meta.url);
  return JSON.parse(readFileSync(configUrl, "utf-8")) as VercelConfig;
}

function parseCspDirectives(csp: string): Map<string, string[]> {
  const directives = new Map<string, string[]>();
  for (const rawDirective of csp.split(";")) {
    const trimmed = rawDirective.trim();
    if (!trimmed) continue;
    const [name, ...values] = trimmed.split(/\s+/);
    if (!name) continue;
    directives.set(name, values);
  }
  return directives;
}

describe("vercel.json security headers", () => {
  it("parses cleanly with the Vercel JSON schema", () => {
    const config = loadVercelConfig();
    expect(config.$schema).toBe("https://openapi.vercel.sh/vercel.json");
    expect(Array.isArray(config.headers)).toBe(true);
  });

  it("defines baseline security headers for all routes", () => {
    const config = loadVercelConfig();
    const globalRule = config.headers?.find((rule) => rule.source === "/(.*)");

    expect(globalRule).toBeDefined();
    const headers = globalRule?.headers ?? [];
    const headerMap = new Map(headers.map((h) => [h.key, h.value]));

    expect(headerMap.size).toBe(headers.length);
    expect(headerMap.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headerMap.get("Referrer-Policy")).toBe(
      "strict-origin-when-cross-origin",
    );
    expect(headerMap.get("X-Frame-Options")).toBe("DENY");
    expect(headerMap.get("Permissions-Policy")).toBe(
      "camera=(), microphone=(), geolocation=(), browsing-topics=()",
    );
  });

  it("ships a report-only CSP covering site origins and Vercel Toolbar", () => {
    const config = loadVercelConfig();
    const globalRule = config.headers?.find((rule) => rule.source === "/(.*)");
    const csp = globalRule?.headers.find(
      (h) => h.key === "Content-Security-Policy-Report-Only",
    )?.value;

    expect(csp).toBeDefined();
    const directives = parseCspDirectives(csp ?? "");

    expect(directives.get("default-src")).toEqual(["'self'"]);
    expect(directives.get("script-src")).toEqual([
      "'self'",
      "'unsafe-inline'",
      "https://vercel.live",
    ]);
    expect(directives.get("style-src")).toEqual([
      "'self'",
      "'unsafe-inline'",
      "https://vercel.live",
    ]);
    expect(directives.get("img-src")).toEqual([
      "'self'",
      "data:",
      "blob:",
      "https://vercel.live",
      "https://vercel.com",
    ]);
    expect(directives.get("font-src")).toEqual([
      "'self'",
      "https://vercel.live",
      "https://assets.vercel.com",
    ]);
    expect(directives.get("connect-src")).toEqual([
      "'self'",
      "https://api.open-meteo.com",
      "https://vercel.live",
      "wss://ws-us3.pusher.com",
    ]);
    expect(directives.get("frame-src")).toEqual(["https://vercel.live"]);
    expect(directives.get("frame-ancestors")).toEqual(["'none'"]);
    expect(directives.get("base-uri")).toEqual(["'self'"]);
    expect(directives.get("object-src")).toEqual(["'none'"]);
    expect(directives.get("form-action")).toEqual(["'self'"]);
    expect(directives.has("upgrade-insecure-requests")).toBe(true);
  });
});
