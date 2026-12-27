const { existsSync } = require("node:fs");
const { chromium } = require("@playwright/test");

function resolveChromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  try {
    const playwrightChrome = chromium.executablePath();
    if (playwrightChrome && existsSync(playwrightChrome)) {
      return playwrightChrome;
    }
  } catch {
    // Fall back to chrome-launcher auto-detection
  }
  return undefined;
}

const chromePath = resolveChromePath();
const numberOfRuns = process.env.CI && process.env.GITHUB_EVENT_NAME === "pull_request" ? 2 : 3;

module.exports = {
  ci: {
    collect: {
      startServerCommand: "node e2e/server.mjs --port 4323",
      startServerReadyPattern: "\\[e2e-server\\] Serving",
      startServerReadyTimeout: 15000,
      numberOfRuns,
      ...(chromePath ? { chromePath } : {}),
      url: [
        "http://127.0.0.1:4323/",
        "http://127.0.0.1:4323/photos",
        "http://127.0.0.1:4323/journal",
        "http://127.0.0.1:4323/journal/indoor-bouldering-by-the-numbers",
        "http://127.0.0.1:4323/tools",
        "http://127.0.0.1:4323/tools/bill-splitter",
        "http://127.0.0.1:4323/tools/image-compressor",
        "http://127.0.0.1:4323/tools/jwt-decoder",
        "http://127.0.0.1:4323/tools/diff-checker",
        "http://127.0.0.1:4323/tools/url-decoder",
      ],
      settings: {
        chromeFlags: "--headless=new --no-sandbox --disable-dev-shm-usage --disable-gpu",
      },
    },
    assert: {
      assertions: {
        "categories:performance": ["error", { minScore: 0.9 }],
        "categories:accessibility": ["error", { minScore: 1 }],
        "categories:best-practices": ["error", { minScore: 0.95 }],
        "categories:seo": ["error", { minScore: 0.95 }],
        "largest-contentful-paint": ["warn", { maxNumericValue: 2500 }],
        "cumulative-layout-shift": ["error", { maxNumericValue: 0.05 }],
        "total-blocking-time": ["warn", { maxNumericValue: 200 }],
      },
    },
    upload: {
      target: "filesystem",
      outputDir: ".lighthouseci",
    },
  },
};
