import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, normalize, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { getCSPScriptHash } from "@argos-ci/playwright";

function resolvePort() {
  const portFlagIndex = process.argv.indexOf("--port");
  if (portFlagIndex !== -1 && process.argv[portFlagIndex + 1]) {
    return Number(process.argv[portFlagIndex + 1]);
  }
  return Number(process.env.E2E_PORT || "4322");
}

const PORT = resolvePort();
const HOST = "127.0.0.1";
const STATIC_DIR = resolve(process.cwd(), ".vercel/output/static");
const VERCEL_OUTPUT_CONFIG = resolve(process.cwd(), ".vercel/output/config.json");
const VERCEL_JSON = resolve(process.cwd(), "vercel.json");
const COMPRESSIBLE_EXTENSIONS = new Set([
  ".html",
  ".js",
  ".mjs",
  ".css",
  ".json",
  ".svg",
  ".txt",
  ".xml",
]);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".ico": "image/x-icon",
};

const argosScriptHash = getCSPScriptHash();
// SHA-256 hashes of @argos-ci/browser's 4 stabilization <style> tags injected during argosScreenshot()
const ARGOS_STYLE_HASHES = [
  "'sha256-jaMmkbnAr0xv3QT7OksaJtKeaPYqHKhLTNbRkEoD3RE='",
  "'sha256-7XV0EjVNQsFjt67A8moCr4DBFkTH0Igv0afNuIEpxl0='",
  "'sha256-XyOXSDqZsVZ8eEWOiE5xelwMJw5GKEGSlP30RSUXnrc='",
  "'sha256-jstMaW7M2i9Tx1pc9Vikt7kMPR8x2O3aZkbT6h4WbBg='",
].join(" ");

function loadBaselineHeaders() {
  const headers = {};
  if (!existsSync(VERCEL_JSON)) return headers;
  const parsed = JSON.parse(readFileSync(VERCEL_JSON, "utf-8"));
  for (const rule of parsed.headers ?? []) {
    if (rule.source === "/(.*)") {
      for (const h of rule.headers ?? []) {
        headers[h.key] = h.value;
      }
    }
  }
  return headers;
}

function adaptCspForLocalE2e(csp) {
  return csp
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && part !== "upgrade-insecure-requests")
    .map((part) => {
      if (part.startsWith("script-src ")) return `${part} ${argosScriptHash}`;
      if (part.startsWith("style-src-elem ")) return `${part} ${ARGOS_STYLE_HASHES}`;
      return part;
    })
    .join("; ");
}

function loadRouteCspMap() {
  const map = new Map();
  if (!existsSync(VERCEL_OUTPUT_CONFIG)) return map;
  const parsed = JSON.parse(readFileSync(VERCEL_OUTPUT_CONFIG, "utf-8"));
  for (const route of parsed.routes ?? []) {
    const csp = route?.headers?.["content-security-policy"];
    if (typeof route?.src === "string" && typeof csp === "string") {
      map.set(route.src, adaptCspForLocalE2e(csp));
    }
  }
  return map;
}

const baselineHeaders = loadBaselineHeaders();
const routeCspMap = loadRouteCspMap();

function resolveStaticFile(pathname) {
  const posixPath = normalize(decodeURIComponent(pathname))
    .replace(/\\/g, "/")
    .replace(/^(\.\.(\/|$))+/, "");
  const cleanPath = posixPath.startsWith("/") ? posixPath : `/${posixPath}`;
  const trimmed = cleanPath.endsWith("/") && cleanPath !== "/" ? cleanPath.slice(0, -1) : cleanPath;

  const exact = resolve(STATIC_DIR, `.${cleanPath}`);
  if (exact.startsWith(STATIC_DIR) && existsSync(exact) && statSync(exact).isFile()) {
    return { filePath: exact, status: 200, routeKey: trimmed || "/" };
  }

  const indexHtml = resolve(STATIC_DIR, `.${trimmed === "/" ? "" : trimmed}/index.html`);
  if (indexHtml.startsWith(STATIC_DIR) && existsSync(indexHtml) && statSync(indexHtml).isFile()) {
    return { filePath: indexHtml, status: 200, routeKey: trimmed || "/" };
  }

  const htmlFile = resolve(STATIC_DIR, `.${trimmed}.html`);
  if (htmlFile.startsWith(STATIC_DIR) && existsSync(htmlFile) && statSync(htmlFile).isFile()) {
    return { filePath: htmlFile, status: 200, routeKey: trimmed };
  }

  const notFound = resolve(STATIC_DIR, "404.html");
  if (existsSync(notFound)) {
    return { filePath: notFound, status: 404, routeKey: "/404" };
  }

  return null;
}

const server = createServer((req, res) => {
  const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);

  // Stub Vercel runtime-injected analytics/speed-insights scripts locally
  if (url.pathname.startsWith("/_vercel/")) {
    res.writeHead(200, {
      ...baselineHeaders,
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    });
    res.end();
    return;
  }

  const match = resolveStaticFile(url.pathname);

  if (!match) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return;
  }

  const ext = extname(match.filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";
  const headers = {
    ...baselineHeaders,
    "Content-Type": contentType,
  };

  if (url.pathname.startsWith("/_astro/")) {
    headers["Cache-Control"] = "public, max-age=31536000, immutable";
  }

  if (ext === ".html") {
    const csp = routeCspMap.get(match.routeKey);
    if (csp) {
      headers["Content-Security-Policy"] = csp;
    }
  }

  const rawBody = readFileSync(match.filePath);
  const acceptEncoding = String(req.headers["accept-encoding"] ?? "");
  const shouldCompress = COMPRESSIBLE_EXTENSIONS.has(ext) && acceptEncoding.includes("gzip");
  const body = shouldCompress ? gzipSync(rawBody) : rawBody;

  if (shouldCompress) {
    headers["Content-Encoding"] = "gzip";
    headers["Vary"] = "Accept-Encoding";
  }

  res.writeHead(match.status, headers);
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  res.end(body);
});

server.listen(PORT, HOST, () => {
  console.log(`[e2e-server] Serving ${STATIC_DIR} at http://${HOST}:${PORT}`);
});
