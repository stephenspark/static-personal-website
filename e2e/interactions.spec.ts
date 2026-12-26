import { captureVisual, expect, expectNoA11yViolations, test, waitForPageReady } from "./fixtures";

test.describe("interactive behaviors", () => {
  test.skip(({ isMobile }) => isMobile, "Interaction specs run on desktop");

  test("theme and high-contrast toggles persist across reload", async ({ page }) => {
    await page.goto("/");
    const html = page.locator("html");
    const themeToggle = page.locator("#theme-toggle");
    const contrastToggle = page.locator("#contrast-toggle");
    const themeMeta = page.locator('meta[name="theme-color"]');

    await expect(html).toHaveAttribute("data-theme", "dark");
    await expect(themeToggle).toHaveAttribute("aria-pressed", "false");
    await expect(contrastToggle).toHaveAttribute("aria-pressed", "false");

    await themeToggle.click();
    await expect(html).toHaveAttribute("data-theme", "silk");
    await expect(themeToggle).toHaveAttribute("aria-pressed", "true");
    await expect(themeMeta).toHaveAttribute("content", "#f9f6f2");

    await contrastToggle.click();
    await expect(html).toHaveAttribute("data-contrast", "high");
    await expect(contrastToggle).toHaveAttribute("aria-pressed", "true");

    await page.reload();
    await expect(html).toHaveAttribute("data-theme", "silk");
    await expect(html).toHaveAttribute("data-contrast", "high");
    await expect(themeToggle).toHaveAttribute("aria-pressed", "true");
    await expect(contrastToggle).toHaveAttribute("aria-pressed", "true");
  });

  test("weather unit toggle switches between °F and °C and persists", async ({ page }) => {
    await page.goto("/");
    const weatherBtn = page.locator("[data-location-weather]");

    await expect(weatherBtn).toContainText("48°F Partly cloudy");
    await weatherBtn.click();
    await expect(weatherBtn).toContainText("9°C Partly cloudy");

    await page.reload();
    await expect(weatherBtn).toContainText("9°C Partly cloudy");
  });

  test("photos gallery filters by lens and navigates native lightbox", async ({ page }) => {
    await page.goto("/photos");

    const cards = page.locator("#photo-gallery figure[data-photo-lens]");
    await expect(cards).toHaveCount(9);

    // Check initial HTML loading/priority attributes before scrolling/decoding lazy images
    const imgs = page.locator("#photo-gallery img");
    await expect(imgs.nth(0)).toHaveAttribute("fetchpriority", "high");
    await expect(imgs.nth(0)).toHaveAttribute("loading", "eager");
    await expect(imgs.nth(1)).not.toHaveAttribute("fetchpriority", "high");
    await expect(imgs.nth(3)).toHaveAttribute("loading", "lazy");

    await waitForPageReady(page);

    // Filter to Sigma 56mm f/1.4 (3 fixture photos)
    const lensBtn = page.locator('button[data-lens-filter="Sigma 56mm f/1.4"]');
    await lensBtn.click();
    await expect(lensBtn).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#photo-gallery figure[data-photo-lens]:not([hidden])")).toHaveCount(
      3,
    );

    // Open the first visible filtered photo in native <dialog> lightbox
    await page
      .locator("#photo-gallery figure[data-photo-lens]:not([hidden]) button[data-photo-index]")
      .first()
      .click();

    const dialog = page.locator("#photo-lightbox");
    await expect(dialog).toBeVisible();
    await expect(page.locator("#lightbox-counter")).toHaveText("1 / 3");
    await expect(page.locator("#lightbox-pinned")).toBeVisible();
    await expect(page.locator("#lightbox-exif")).toContainText("Sigma 56mm f/1.4");
    await expect(page.locator("#lightbox-glass-link")).toHaveAttribute(
      "href",
      /^https:\/\/glass\.photo\//,
    );
    await expectNoA11yViolations(page);
    await captureVisual(page, "photos-lightbox-open", { fullPage: false });

    // Keyboard navigation and Escape close
    await page.keyboard.press("ArrowRight");
    await expect(page.locator("#lightbox-counter")).toHaveText("2 / 3");
    await page.keyboard.press("ArrowLeft");
    await expect(page.locator("#lightbox-counter")).toHaveText("1 / 3");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("journal map directory renders lazily on expand and supports stepping and filtering", async ({
    page,
  }) => {
    await page.goto("/journal/indoor-bouldering-by-the-numbers");
    await waitForPageReady(page);

    const mapFigure = page.locator("[data-us-dot-map]");
    await mapFigure.scrollIntoViewIfNeeded();

    const tbodyRows = mapFigure.locator("[data-map-tbody] tr");
    // Regression guard: directory rows are not pre-rendered into static HTML
    await expect(tbodyRows).toHaveCount(0);

    // Prev/next stepping works before opening the directory
    await mapFigure.locator("[data-map-next]").click();
    await expect(mapFigure.locator("[data-map-readout]")).toContainText("(1 / 526)");
    await expect(mapFigure.locator("[data-map-clear]")).toBeVisible();

    // Expanding <details> lazily renders all 526 rows and preserves active selection
    const directory = mapFigure.locator("[data-map-directory]");
    await directory.locator("summary").click();
    await expect(directory).toHaveAttribute("open", "");
    await expect(tbodyRows).toHaveCount(526);
    await expect(mapFigure.locator('button[data-map-select="0"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // Search filters rows live (debounced 120ms)
    await mapFigure.locator("[data-map-search]").fill("Seattle");
    await expect(mapFigure.locator("[data-map-filter-count]")).not.toHaveText("Showing 526 of 526");
    await expect(mapFigure.locator("[data-map-filter-count]")).toContainText(/Showing \d+ of 526/);
    const visibleRows = mapFigure.locator("[data-map-tbody] tr:not([hidden])");
    const visibleCount = await visibleRows.count();
    expect(visibleCount).toBeGreaterThan(0);
    expect(visibleCount).toBeLessThan(30);

    await captureVisual(page, "journal-map-directory-open", {
      element: mapFigure,
      fullPage: false,
    });

    // Clear resets selection
    await mapFigure.locator("[data-map-clear]").click();
    await expect(mapFigure.locator("[data-map-clear]")).toBeHidden();
    await expect(mapFigure.locator("[data-map-readout]")).toContainText(
      "Step through 526 mapped locations",
    );
  });

  test("404 page links navigate back to home", async ({ page, diagnostics }) => {
    diagnostics.allow404 = true;
    const response = await page.goto("/missing-route-check");
    expect(response?.status()).toBe(404);
    await page.getByRole("link", { name: "Back to Home" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { name: "Stephen Park" })).toBeVisible();
  });
});
