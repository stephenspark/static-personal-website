import { createArgosReporterOptions } from "@argos-ci/playwright/reporter";
import { defineConfig } from "@playwright/test";

const E2E_PORT = Number(process.env.E2E_PORT || "4322");
const BASE_URL = `http://127.0.0.1:${E2E_PORT}`;
const isCI = Boolean(process.env.CI);
const includeCrossBrowser = isCI || Boolean(process.env.E2E_ALL_BROWSERS);
const uploadToArgos = Boolean(isCI && process.env.ARGOS_TOKEN);

const CHROMIUM_LAUNCH_OPTIONS = {
  args: ["--disable-lcd-text", "--font-render-hinting=none"],
};

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  workers: isCI ? 4 : undefined,
  reporter: [
    isCI ? ["dot"] : ["list"],
    ["html", { open: "never" }],
    [
      "@argos-ci/playwright/reporter",
      createArgosReporterOptions({
        uploadToArgos,
      }),
    ],
  ],
  use: {
    baseURL: BASE_URL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    reducedMotion: "reduce",
  },
  projects: [
    {
      name: "desktop",
      use: {
        browserName: "chromium",
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1,
        launchOptions: CHROMIUM_LAUNCH_OPTIONS,
      },
    },
    {
      name: "mobile",
      use: {
        browserName: "chromium",
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
        launchOptions: CHROMIUM_LAUNCH_OPTIONS,
      },
    },
    ...(includeCrossBrowser
      ? [
          {
            name: "firefox",
            testMatch: /interactions\.spec\.ts/,
            use: {
              browserName: "firefox" as const,
              viewport: { width: 1440, height: 900 },
            },
          },
          {
            name: "webkit",
            testMatch: /interactions\.spec\.ts/,
            use: {
              browserName: "webkit" as const,
              viewport: { width: 1440, height: 900 },
            },
          },
        ]
      : []),
  ],
  webServer: {
    command: "node e2e/server.mjs",
    url: BASE_URL,
    reuseExistingServer: !isCI,
    timeout: 15_000,
  },
});
