import { argosScreenshot, type ArgosScreenshotOptions } from "@argos-ci/playwright";
import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type Page } from "@playwright/test";

const FIXED_TIME = new Date("2026-12-26T18:30:00Z"); // 10:30 AM PST in Seattle
const MOCK_WEATHER_RESPONSE = {
  current: {
    temperature_2m: 48.2,
    weather_code: 2,
    is_day: 1,
  },
};

export interface RuntimeDiagnostics {
  consoleErrors: string[];
  pageErrors: string[];
  cspViolations: string[];
  allow404: boolean;
}

interface E2eFixtures {
  diagnostics: RuntimeDiagnostics;
}

export const test = base.extend<E2eFixtures>({
  diagnostics: [
    async ({ page }, use) => {
      const diagnostics: RuntimeDiagnostics = {
        consoleErrors: [],
        pageErrors: [],
        cspViolations: [],
        allow404: false,
      };

      await page.clock.setFixedTime(FIXED_TIME);

      await page.addInitScript(() => {
        const store: string[] = [];
        (window as unknown as { __e2eCspViolations?: string[] }).__e2eCspViolations = store;
        document.addEventListener("securitypolicyviolation", (event) => {
          store.push(
            `${event.effectiveDirective} blocked ${event.blockedURI || "inline"} (${event.sourceFile || "document"}:${event.lineNumber})`,
          );
        });
      });

      page.on("console", (msg) => {
        if (msg.type() === "error") {
          diagnostics.consoleErrors.push(msg.text());
        }
      });

      page.on("pageerror", (error) => {
        diagnostics.pageErrors.push(error.message);
      });

      await page.route("https://api.open-meteo.com/**", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(MOCK_WEATHER_RESPONSE),
        });
      });

      await page.route("**/_vercel/**", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/javascript",
          body: "",
        });
      });

      await use(diagnostics);

      const violations = await page
        .evaluate(
          () => (window as unknown as { __e2eCspViolations?: string[] }).__e2eCspViolations ?? [],
        )
        .catch(() => []);
      diagnostics.cspViolations.push(...violations);

      const unexpectedConsoleErrors = diagnostics.allow404
        ? diagnostics.consoleErrors.filter(
            (msg) => !msg.includes("the server responded with a status of 404 (Not Found)"),
          )
        : diagnostics.consoleErrors;

      expect(unexpectedConsoleErrors, "Unexpected console.error messages").toEqual([]);
      expect(diagnostics.pageErrors, "Unexpected uncaught page errors").toEqual([]);
      expect(diagnostics.cspViolations, "Unexpected CSP violations").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export async function setThemeAndContrast(
  page: Page,
  options: { theme?: "dark" | "silk"; contrast?: "high" | "normal" } = {},
): Promise<void> {
  await page.addInitScript(({ theme, contrast }) => {
    if (theme) localStorage.setItem("theme", theme);
    if (contrast) localStorage.setItem("contrast", contrast);
  }, options);
}

export async function waitForPageReady(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready);

  // Trigger IntersectionObserver on lazy Observable Plot charts & maps so they render cleanly
  const chartMounts = page.locator("[data-chart-mount], [data-map-mount]");
  const mountCount = await chartMounts.count();
  for (let i = 0; i < mountCount; i += 1) {
    const mount = chartMounts.nth(i);
    await mount.scrollIntoViewIfNeeded();
    await expect(mount.locator("svg").first()).toBeVisible({ timeout: 10_000 });
  }

  if (mountCount > 0) {
    await page.evaluate(() => window.scrollTo(0, 0));
  }

  // Ensure every visible <img> with a src has decoded cleanly with positive naturalWidth
  const brokenImages = await page.evaluate(async () => {
    const imgs = Array.from(document.querySelectorAll("img"));
    const broken: string[] = [];
    for (const img of imgs) {
      const src = img.getAttribute("src");
      if (!src) continue;
      const rect = img.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      if (img.loading === "lazy") {
        img.loading = "eager";
      }
      if (!img.complete) {
        await new Promise<void>((resolve) => {
          img.addEventListener("load", () => resolve(), { once: true });
          img.addEventListener("error", () => resolve(), { once: true });
          setTimeout(resolve, 5_000);
        });
      }
      if (img.naturalWidth === 0) {
        broken.push(src);
      }
    }
    return broken;
  });

  expect(brokenImages, "Broken images found on page").toEqual([]);
}

export async function expectNoA11yViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  const formatted = results.violations.map(
    (v) => `${v.id} (${v.impact ?? "unknown"}): ${v.help} [${v.nodes.length} node(s)]`,
  );
  expect(formatted, "Accessibility violations detected by axe-core").toEqual([]);
}

export async function captureVisual(
  page: Page,
  name: string,
  options: ArgosScreenshotOptions = {},
): Promise<void> {
  await argosScreenshot(page, name, {
    fullPage: true,
    animations: "disabled",
    ...options,
  });
}
