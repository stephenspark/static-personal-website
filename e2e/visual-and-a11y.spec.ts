import {
  captureVisual,
  expect,
  expectNoA11yViolations,
  setThemeAndContrast,
  test,
  waitForPageReady,
} from "./fixtures";

interface RouteCheck {
  slug: string;
  path: string;
  expectedStatus?: number;
  mobile?: boolean;
  afterLoad?: (page: Parameters<typeof waitForPageReady>[0]) => Promise<void>;
}

const ROUTES: readonly RouteCheck[] = [
  {
    slug: "home",
    path: "/",
    mobile: true,
    afterLoad: async (page) => {
      await expect(page.locator("[data-location-weather]")).toContainText("48°F Partly cloudy");
    },
  },
  {
    slug: "photos",
    path: "/photos",
    mobile: true,
    afterLoad: async (page) => {
      await expect(page.locator("#photo-gallery figure[data-photo-lens]")).toHaveCount(9);
    },
  },
  {
    slug: "journal",
    path: "/journal",
    mobile: true,
  },
  {
    slug: "journal-bouldering",
    path: "/journal/indoor-bouldering-by-the-numbers",
    mobile: true,
  },
  {
    slug: "tools",
    path: "/tools",
    mobile: true,
  },
  {
    slug: "tools-bill-splitter",
    path: "/tools/bill-splitter",
    mobile: true,
  },
  {
    slug: "tools-image-compressor",
    path: "/tools/image-compressor",
    mobile: true,
  },
  {
    slug: "tools-jwt-decoder",
    path: "/tools/jwt-decoder",
    mobile: true,
  },
  {
    slug: "tools-diff-checker",
    path: "/tools/diff-checker",
    mobile: true,
  },
  {
    slug: "tools-url-decoder",
    path: "/tools/url-decoder",
    mobile: true,
  },
  {
    slug: "404",
    path: "/does-not-exist",
    expectedStatus: 404,
    mobile: false,
  },
];

async function expectFooterLinksUnderlined(
  page: Parameters<typeof waitForPageReady>[0],
  options: { highContrast?: boolean } = {},
): Promise<void> {
  const footerLinks = page.locator("footer a");
  await expect(footerLinks).toHaveCount(2);

  const styles = await footerLinks.evaluateAll((links) =>
    links.map((link) => {
      const computed = getComputedStyle(link);
      return {
        textDecorationLine: computed.textDecorationLine,
        textDecorationThickness: computed.textDecorationThickness,
      };
    }),
  );

  for (const style of styles) {
    expect(style.textDecorationLine).toContain("underline");
    if (options.highContrast) {
      expect(style.textDecorationThickness).toBe("2px");
    }
  }
}

for (const route of ROUTES) {
  test(`${route.slug} renders cleanly in dark mode`, async ({ page, diagnostics }, testInfo) => {
    const project = testInfo.project.name;
    test.skip(project === "mobile" && !route.mobile, "Route only snapshotted on desktop");
    if (route.expectedStatus === 404) diagnostics.allow404 = true;

    const response = await page.goto(route.path);
    expect(response?.status()).toBe(route.expectedStatus ?? 200);
    expect(response?.headers()["content-security-policy"]).toBeTruthy();
    const scrollPaddingTop = await page.evaluate(() =>
      Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop),
    );
    expect(
      scrollPaddingTop,
      `Expected html scroll-padding-top >= 72px on ${route.path}`,
    ).toBeGreaterThanOrEqual(72);
    await route.afterLoad?.(page);
    await waitForPageReady(page);
    if (project === "mobile") {
      const overflowPx = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(
        overflowPx,
        `Horizontal overflow detected on mobile ${route.path}`,
      ).toBeLessThanOrEqual(0);

      if (route.path.startsWith("/tools/")) {
        const backLinkHeight = await page
          .locator('main a[href="/tools"]')
          .first()
          .evaluate((node) => node.getBoundingClientRect().height);
        expect(
          backLinkHeight,
          `"All tools" back link wrapped onto multiple lines on mobile ${route.path}`,
        ).toBeLessThanOrEqual(28);
      }

      if (route.slug === "tools-diff-checker") {
        await expect(page.locator('button[data-diff-view="unified"]')).toHaveAttribute(
          "aria-pressed",
          "true",
        );
        await expect(page.locator("#diff-empty-state")).toContainText("click Load example");
      }

      if (route.slug === "journal-bouldering") {
        const chartBleeds = await page.locator("[data-bar-chart]").evaluateAll((figures) =>
          figures.map((fig) => {
            const figRect = fig.getBoundingClientRect();
            const svg = fig.querySelector<SVGSVGElement>("svg:not(.hidden)");
            const svgRect = svg?.getBoundingClientRect();
            if (!svgRect) return 0;
            return Math.max(
              0,
              Math.round(figRect.left - svgRect.left),
              Math.round(svgRect.right - figRect.right),
            );
          }),
        );
        expect(chartBleeds, "Mobile bar chart bled outside card").toEqual([0, 0, 0, 0]);
      }
    }
    if (route.slug === "home") {
      await expectFooterLinksUnderlined(page);
    }
    await expectNoA11yViolations(page);
    await captureVisual(page, `${route.slug}-${project}-dark`);
  });

  test(`${route.slug} renders cleanly in silk light mode`, async ({
    page,
    diagnostics,
  }, testInfo) => {
    const project = testInfo.project.name;
    test.skip(project !== "desktop", "Light theme matrix runs on desktop");
    if (route.expectedStatus === 404) diagnostics.allow404 = true;

    await setThemeAndContrast(page, { theme: "silk" });
    const response = await page.goto(route.path);
    expect(response?.status()).toBe(route.expectedStatus ?? 200);
    expect(response?.headers()["content-security-policy"]).toBeTruthy();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "silk");
    await route.afterLoad?.(page);
    await waitForPageReady(page);
    if (route.slug === "home") {
      await expectFooterLinksUnderlined(page);
    }
    await expectNoA11yViolations(page);
    await captureVisual(page, `${route.slug}-${project}-silk`);
  });
}

test("home renders cleanly in high-contrast dark mode", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "High-contrast snapshot runs on desktop");

  await setThemeAndContrast(page, { theme: "dark", contrast: "high" });
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page.locator("html")).toHaveAttribute("data-contrast", "high");
  await expect(page.locator("[data-location-weather]")).toContainText("48°F Partly cloudy");
  await waitForPageReady(page);
  await expectFooterLinksUnderlined(page, { highContrast: true });
  await expectNoA11yViolations(page);
  await captureVisual(page, "home-desktop-dark-high-contrast");
});
