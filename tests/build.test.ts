import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";

interface VercelOutputRoute {
  src?: string;
  headers?: Record<string, string>;
  handle?: string;
}

interface VercelOutputConfig {
  version: number;
  routes?: VercelOutputRoute[];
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

function sha256Source(content: string): string {
  return `'sha256-${createHash("sha256").update(content).digest("base64")}'`;
}

// This test ensures the project builds without errors and emits strict hashed CSP headers

test("astro build exits with code 0 and emits verified per-route hashed CSP headers", () => {
  // npm_execpath is a JS entry point under Node-based installs, or a native binary (e.g. pnpm.exe)
  const packageManager = process.env.npm_execpath ?? "pnpm";
  const isScript = /\.[cm]?js$/.test(packageManager);
  const result = spawnSync(
    isScript ? process.execPath : packageManager,
    isScript ? [packageManager, "run", "build"] : ["run", "build"],
    {
      encoding: "utf-8",
      stdio: "pipe",
      timeout: 120000, // Allow headroom for cold remote Glass image builds
      env: { ...process.env, NODE_ENV: "production" },
    },
  );

  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);

  expect(result.status).toBe(0);

  const outputConfigPath = resolve(process.cwd(), ".vercel/output/config.json");
  const outputConfig = JSON.parse(readFileSync(outputConfigPath, "utf-8")) as VercelOutputConfig;
  expect(outputConfig.version).toBe(3);

  const routesBySrc = new Map(
    (outputConfig.routes ?? [])
      .filter((r): r is VercelOutputRoute & { src: string } => typeof r.src === "string")
      .map((r) => [r.src, r]),
  );

  const pageTargets: ReadonlyArray<{ route: string; htmlPath: string }> = [
    { route: "/", htmlPath: ".vercel/output/static/index.html" },
    { route: "/photos", htmlPath: ".vercel/output/static/photos/index.html" },
    { route: "/journal", htmlPath: ".vercel/output/static/journal/index.html" },
    {
      route: "/journal/why-bouldering-clicked",
      htmlPath: ".vercel/output/static/journal/why-bouldering-clicked/index.html",
    },
    { route: "/404", htmlPath: ".vercel/output/static/404.html" },
  ];

  for (const { route, htmlPath } of pageTargets) {
    const routeEntry = routesBySrc.get(route);
    expect(routeEntry, `Expected CSP route entry for ${route}`).toBeDefined();

    const csp = routeEntry?.headers?.["content-security-policy"];
    expect(csp, `Expected content-security-policy header for ${route}`).toBeDefined();

    const directives = parseCspDirectives(csp ?? "");
    expect(directives.get("default-src")).toEqual(["'self'"]);
    expect(directives.get("img-src")).toEqual(["'self'", "data:", "blob:"]);
    expect(directives.get("font-src")).toEqual(["'self'"]);
    expect(directives.get("connect-src")).toEqual(["'self'", "https://api.open-meteo.com"]);
    expect(directives.get("frame-src")).toEqual(["'none'"]);
    expect(directives.get("frame-ancestors")).toEqual(["'none'"]);
    expect(directives.get("base-uri")).toEqual(["'self'"]);
    expect(directives.get("object-src")).toEqual(["'none'"]);
    expect(directives.get("form-action")).toEqual(["'self'"]);
    expect(directives.has("upgrade-insecure-requests")).toBe(true);

    const scriptSrc = directives.get("script-src") ?? [];
    expect(scriptSrc).toContain("'self'");
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(scriptSrc).not.toContain("https://vercel.live");

    const styleSrcElem = directives.get("style-src-elem") ?? [];
    expect(styleSrcElem).toContain("'self'");
    expect(styleSrcElem).not.toContain("'unsafe-inline'");
    expect(styleSrcElem).not.toContain("https://vercel.live");
    expect(directives.get("style-src-attr")).toEqual(["'unsafe-inline'"]);

    // Verify no <meta http-equiv="content-security-policy"> fallback and every inline <script>/<style> is hashed
    const html = readFileSync(resolve(process.cwd(), htmlPath), "utf-8");
    expect(html.toLowerCase()).not.toContain('http-equiv="content-security-policy"');

    const inlineScripts = [
      ...html.matchAll(
        /<script(?![^>]*\bsrc=)(?![^>]*\btype="application\/json")[^>]*>([\s\S]*?)<\/script>/g,
      ),
    ];
    expect(inlineScripts.length).toBeGreaterThan(0);
    for (const match of inlineScripts) {
      const content = match[1] ?? "";
      expect(scriptSrc, `Missing script-src hash on ${route}`).toContain(sha256Source(content));
    }

    const inlineStyles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)];
    expect(inlineStyles.length).toBeGreaterThan(0);
    for (const match of inlineStyles) {
      const content = match[1] ?? "";
      expect(styleSrcElem, `Missing style-src-elem hash on ${route}`).toContain(
        sha256Source(content),
      );
    }
  }
}, 125000);
