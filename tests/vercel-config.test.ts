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

describe("vercel.json security headers", () => {
  it("parses cleanly with the Vercel JSON schema", () => {
    const config = loadVercelConfig();
    expect(config.$schema).toBe("https://openapi.vercel.sh/vercel.json");
    expect(Array.isArray(config.headers)).toBe(true);
  });

  it("defines baseline security headers for all routes without overriding Astro CSP", () => {
    const config = loadVercelConfig();
    const globalRule = config.headers?.find((rule) => rule.source === "/(.*)");

    expect(globalRule).toBeDefined();
    const headers = globalRule?.headers ?? [];
    const headerMap = new Map(headers.map((h) => [h.key, h.value]));

    expect(headerMap.size).toBe(headers.length);
    expect(headerMap.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headerMap.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(headerMap.get("X-Frame-Options")).toBe("DENY");
    expect(headerMap.get("Permissions-Policy")).toBe(
      "camera=(), microphone=(), geolocation=(), browsing-topics=()",
    );
    // CSP is generated per-route by Astro security.csp + @astrojs/vercel staticHeaders
    expect(headerMap.has("Content-Security-Policy")).toBe(false);
  });
});
