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

    // Interactive pointer tooltips work on static LineChart and BarChart SVGs
    const lineSvg = page.locator("[data-line-chart] svg:visible").first();
    await lineSvg.scrollIntoViewIfNeeded();
    const lineBox = await lineSvg.boundingBox();
    expect(lineBox).not.toBeNull();
    if (lineBox) {
      await page.mouse.move(lineBox.x + lineBox.width * 0.5, lineBox.y + lineBox.height * 0.5);
      await expect(lineSvg.locator("[data-tip-layer] text")).toBeVisible();
      await page.mouse.move(0, 0);
      await expect(lineSvg.locator("[data-tip-layer] text")).toHaveCount(0);
    }

    const barSvg = page.locator("[data-bar-chart] svg:visible").first();
    await barSvg.scrollIntoViewIfNeeded();
    const barBox = await barSvg.boundingBox();
    expect(barBox).not.toBeNull();
    if (barBox) {
      await page.mouse.move(barBox.x + barBox.width * 0.5, barBox.y + barBox.height * 0.5);
      await expect(barSvg.locator("[data-tip-layer] text")).toBeVisible();
      await page.mouse.move(0, 0);
      await expect(barSvg.locator("[data-tip-layer] text")).toHaveCount(0);
    }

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

  test("bill splitter adds people and items, calculates exact split, persists, and shares via hash", async ({
    page,
  }) => {
    await page.goto("/tools/bill-splitter");
    await waitForPageReady(page);

    // Add people in a comma-separated batch
    await page.locator("#person-name-input").fill("Alex, Sam");
    await page.locator('#add-person-form button[type="submit"]').click();
    await expect(page.locator("#people-count")).toHaveText("2");

    // Add two receipt items
    await page.locator("#item-name-input").fill("Ramen");
    await page.locator("#item-price-input").fill("20.00");
    await page.locator('#add-item-form button[type="submit"]').click();

    await page.locator("#item-name-input").fill("Gyoza");
    await page.locator("#item-price-input").fill("10.00");
    await page.locator('#add-item-form button[type="submit"]').click();

    await expect(page.locator("#items-count")).toHaveText("2");
    await expect(page.locator("#unassigned-alert")).toBeVisible();

    // Assign Ramen to Alex, split Gyoza among everyone, then test uneven 2:1 share weight
    await page.getByRole("button", { name: "Alex — Ramen" }).click();
    await page.getByRole("button", { name: "All — split Gyoza evenly" }).click();
    await expect(page.locator("#unassigned-alert")).toBeHidden();

    // Bump Alex to 2 shares on Gyoza (2/3 vs 1/3) and verify uneven split hint + exact total
    await page.getByRole("button", { name: /Increase shares for Alex on Gyoza/ }).click();
    await expect(page.locator("#items-list")).toContainText("3 shares · 2 people (uneven)");
    // Step back down to equal 1:1 split for the downstream $39.00 persistence check
    await page.getByRole("button", { name: /Decrease shares for Alex on Gyoza/ }).click();
    await expect(page.locator("#items-list")).toContainText("~$5.00 each · 2 people");

    // Set tax to $3.00 and tip preset to 20% ($6.00) -> Grand Total $39.00
    await page.locator("#tax-value-input").fill("3.00");
    await page.locator('button[data-tip-preset="20"]').click();
    await expect(page.locator("#summary-grand-total")).toHaveText("$39.00");

    // Verify localStorage persistence under shared versioned tool storage envelope
    const storedEnvelope = await page.evaluate(() => {
      const raw = localStorage.getItem("stephenpark:tool:bill-splitter");
      return raw ? (JSON.parse(raw) as { schemaVersion?: number; updatedAt?: string }) : null;
    });
    expect(storedEnvelope?.schemaVersion).toBe(1);
    expect(typeof storedEnvelope?.updatedAt).toBe("string");

    await page.reload();
    await expect(page.locator("#summary-grand-total")).toHaveText("$39.00");
    await expect(page.locator("#people-count")).toHaveText("2");

    // Tools directory surfaces saved draft badge and supports clearing all tool drafts
    await page.goto("/tools");
    await expect(page.locator('[data-tool-saved-badge="bill-splitter"]')).toBeVisible();
    await expect(page.locator("#clear-all-tools-btn")).toBeVisible();
    await page.locator("#clear-all-tools-btn").click();
    await expect(page.locator('[data-tool-saved-badge="bill-splitter"]')).toBeHidden();
    await expect(page.locator("#clear-all-tools-btn")).toBeHidden();

    // Return to bill splitter — cleared draft starts fresh
    await page.goto("/tools/bill-splitter");
    await expect(page.locator("#summary-grand-total")).toHaveText("$0.00");

    // Header actions & save status updates must not shift the workspace vertically
    const workspaceTopBefore = await page
      .locator("#people-section-heading")
      .evaluate((node) => node.getBoundingClientRect().top);

    // Load sample receipt, verify itemized breakdown, and check accessibility on populated UI
    await page.locator("#load-sample-btn").click();
    await expect(page.locator("#summary-grand-total")).toHaveText("$115.27");
    await page.locator("#show-itemized-toggle").click();
    await expectNoA11yViolations(page);
    await captureVisual(page, "tools-bill-splitter-sample", { fullPage: true });

    // Reset clears bill & storage and supports undo without shifting header height
    await page.locator("#reset-bill-btn").click();
    await expect(page.locator("#summary-grand-total")).toHaveText("$0.00");
    await expect(page.locator("#undo-action-btn")).toBeVisible();
    const workspaceTopAfterReset = await page
      .locator("#people-section-heading")
      .evaluate((node) => node.getBoundingClientRect().top);
    expect(workspaceTopAfterReset).toBe(workspaceTopBefore);
    const afterReset = await page.evaluate(() =>
      localStorage.getItem("stephenpark:tool:bill-splitter"),
    );
    expect(afterReset).toBeNull();
    await page.locator("#undo-action-btn").click();
    await expect(page.locator("#summary-grand-total")).toHaveText("$115.27");

    // Verify lazy-loaded URL hash hydration restores a shared receipt without touching storage
    await page.locator("#reset-bill-btn").click();
    await expect(page.locator("#summary-grand-total")).toHaveText("$0.00");
    const sampleToken = Buffer.from(
      JSON.stringify({
        title: "Shared Sushi",
        people: [
          { id: "p1", name: "Alex" },
          { id: "p2", name: "Sam" },
        ],
        items: [{ id: "i1", name: "Omakase", priceCents: 10000, shares: { p1: 1, p2: 1 } }],
        paidById: "p1",
        taxMode: "amount",
        taxValue: 1000,
        tipMode: "percent",
        tipValue: 20,
        tipBasis: "subtotal",
        feeCents: 0,
        discountCents: 0,
        extrasSplitMode: "proportional",
      }),
    ).toString("base64url");
    await page.goto(`/tools/bill-splitter#s=${sampleToken}`);
    await expect(page.locator("#shared-bill-banner")).toBeVisible();
    await expect(page.locator("#summary-grand-total")).toHaveText("$130.00");
  });

  test("tools directory filters by category and aligns card capability tags consistently", async ({
    page,
  }) => {
    await page.goto("/tools");
    await waitForPageReady(page);

    const visibleCards = page.locator("li[data-tool-category]:not([hidden])");
    await expect(visibleCards).toHaveCount(5);

    // Every pair of cards in the same desktop grid row must share the exact same bottom tag baseline
    const tagBottoms = await page
      .locator("li[data-tool-category] a > div:last-child")
      .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().bottom)));
    expect(Math.abs((tagBottoms[0] ?? 0) - (tagBottoms[1] ?? 0))).toBeLessThanOrEqual(1);
    expect(Math.abs((tagBottoms[2] ?? 0) - (tagBottoms[3] ?? 0))).toBeLessThanOrEqual(1);

    await page.locator('button[data-tool-category-filter="Developer"]').click();
    await expect(visibleCards).toHaveCount(3);

    await page.locator('button[data-tool-category-filter="Everyday"]').click();
    await expect(visibleCards).toHaveCount(2);

    await page.locator('button[data-tool-category-filter="all"]').click();
    await expect(visibleCards).toHaveCount(5);
  });

  test("jwt decoder decodes claims, verifies HS256 locally via Web Crypto, and never writes to localStorage", async ({
    page,
  }) => {
    await page.goto("/tools/jwt-decoder");
    await waitForPageReady(page);

    await page.locator("#jwt-load-sample").click();
    await expect(page.locator("#jwt-output-region")).toBeVisible();
    await expect(page.locator("#jwt-alg-badge")).toHaveText("alg: HS256");
    await expect(page.locator("#jwt-header-json")).toContainText("demo-key-2026");
    await expect(page.locator("#jwt-payload-json")).toContainText("Alex Rivera");
    await expect(page.locator("#jwt-claims-list")).toContainText("user_01JDEMO9K3M2");

    // Toggle timestamps to UTC
    await page.locator('button[data-tz-mode="utc"]').click();
    await expect(page.locator("#jwt-claims-list")).toContainText("UTC");

    // Expand optional local verification and verify with the sample secret
    await page.locator("#jwt-verify-details summary").click();
    await page.locator("#jwt-secret-input").fill("demo-secret-key-not-for-production");
    await page.locator('#jwt-verify-form button[type="submit"]').click();
    await expect(page.locator("#jwt-verify-status")).toContainText(
      "Signature verified locally (HS256).",
    );

    // Switch to Edit & Re-sign mode: re-sign HS256 live, then generate ES256 keypair and verify via JWKS
    await page.locator('button[data-jwt-mode="edit"]').click();
    await expect(page.locator("#jwt-edit-section")).toBeVisible();
    await page.locator('button[data-jwt-claim-helper="exp-24h"]').click();
    await expect(page.locator("#jwt-sign-status")).toContainText("Re-signed locally with HS256.");

    await page.locator("#jwt-sign-alg").selectOption("ES256");
    await page.locator("#jwt-gen-keypair-btn").click();
    await expect(page.locator("#jwt-alg-badge")).toHaveText("alg: ES256");
    await expect(page.locator("#jwt-sign-status")).toContainText("Re-signed locally with ES256.");
    await page.locator('#jwt-verify-form button[type="submit"]').click();
    await expect(page.locator("#jwt-verify-status")).toContainText(
      "Signature verified locally via JWKS (ES256",
    );

    // Return to Inspect mode for the visual snapshot (#jwt-verify-details is already open)
    await page.locator("#jwt-load-sample").click();
    await page.locator('button[data-jwt-mode="inspect"]').click();
    await page.locator("#jwt-secret-input").fill("demo-secret-key-not-for-production");
    await page.locator('#jwt-verify-form button[type="submit"]').click();
    await expect(page.locator("#jwt-verify-status")).toContainText(
      "Signature verified locally (HS256).",
    );

    // Privacy check: zero tool storage written
    const stored = await page.evaluate(() => localStorage.getItem("stephenpark:tool:jwt-decoder"));
    expect(stored).toBeNull();

    await expectNoA11yViolations(page);
    await captureVisual(page, "tools-jwt-decoder-sample", { fullPage: true });

    await page.locator("#jwt-clear-btn").click();
    await expect(page.locator("#jwt-empty-state")).toBeVisible();
  });

  test("diff checker supports Text/JSON/SQL conditional options, Web Worker diffing, auto-collapse, and virtualization", async ({
    page,
  }) => {
    await page.goto("/tools/diff-checker");
    await waitForPageReady(page);

    // Text mode shows Ignore case and hides JSON/SQL options
    await expect(page.locator("#diff-opts-text")).toBeVisible();
    await expect(page.locator("#diff-opts-json")).toBeHidden();
    await expect(page.locator("#diff-opts-sql")).toBeHidden();

    // Switch to JSON mode -> conditional JSON options appear
    await page.locator('button[data-diff-format="json"]').click();
    await expect(page.locator("#diff-opts-json")).toBeVisible();
    await page.locator("#diff-load-sample").click();
    await expect(page.locator("#diff-output-region")).toBeVisible();
    const sortedStats = (await page.locator("#diff-stats-badge").textContent()) ?? "";
    await page.locator("#diff-json-normalize").click();
    await expect(page.locator("#diff-stats-badge")).not.toHaveText(sortedStats);

    // Switch to SQL mode -> conditional SQL options appear
    await page.locator('button[data-diff-format="sql"]').click();
    await expect(page.locator("#diff-opts-sql")).toBeVisible();
    await page.locator("#diff-load-sample").click();
    await expect(page.locator("#diff-split-tbody")).toContainText("INNER JOIN");

    // Large 1,200-line diff auto-enables Collapse unchanged and virtualizes DOM rows when expanded
    await page.locator('button[data-diff-format="text"]').click();
    const largeLeft = Array.from({ length: 1200 }, (_, i) => `row_${i}=value_${i}`).join("\n");
    const largeRight = largeLeft.replace("row_600=value_600", "row_600=EDITED");
    await page.locator("#diff-left-input").fill(largeLeft);
    await page.locator("#diff-right-input").fill(largeRight);

    await expect(page.locator("#diff-stats-badge")).toHaveText("+1 / −1");
    await expect(page.locator("#diff-collapse-unchanged")).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("button[data-expand-hunk]").first()).toBeVisible();

    // Turning off Collapse unchanged renders 1,200 rows via virtualized scroll (bounded DOM nodes)
    await page.locator("#diff-collapse-unchanged").click();
    await expect(page.locator("#diff-split-wrap")).toHaveClass(/diff-virtualized/);
    const renderedRows = await page.locator("#diff-split-tbody tr").count();
    expect(renderedRows).toBeGreaterThan(20);
    expect(renderedRows).toBeLessThan(200);

    // File upload + Prev/Next change hunk navigation + .diff patch download
    await page.locator("#diff-left-file").setInputFiles({
      name: "before.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("line 1\nline 2\nline 3\nline 4\nline 5\n"),
    });
    await page.locator("#diff-right-file").setInputFiles({
      name: "after.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("line 1\nLINE TWO\nline 3\nline 4\nLINE FIVE\n"),
    });
    await expect(page.locator("#diff-left-filename")).toHaveText("before.txt");
    await expect(page.locator("#diff-right-filename")).toHaveText("after.txt");
    await expect(page.locator("#diff-hunk-nav")).toBeVisible();
    await page.locator("#diff-next-hunk").click();
    await expect(page.locator("#diff-hunk-counter")).toHaveText("1 / 2");
    await page.locator("#diff-next-hunk").click();
    await expect(page.locator("#diff-hunk-counter")).toHaveText("2 / 2");
    await expect(page.locator("#diff-download-btn")).toBeVisible();

    const stored = await page.evaluate(() => localStorage.getItem("stephenpark:tool:diff-checker"));
    expect(stored).toBeNull();

    await expectNoA11yViolations(page);
  });

  test("image compressor loads sample image, resizes with presets, compresses locally, and stays in-memory", async ({
    page,
  }) => {
    await page.goto("/tools/image-compressor");
    await waitForPageReady(page);

    await page.locator("#img-load-sample").click();
    await expect(page.locator("#img-workspace")).toBeVisible();
    await expect(page.locator("#img-orig-meta")).toContainText("1600 × 1067");
    await expect(page.locator("#img-out-meta")).toContainText("WebP");
    await expect(page.locator("#img-download-btn")).toHaveAttribute("href", /^blob:/);

    // Apply Chat / Slack (1280px) preset -> resizes proportionally to 1280 × 854
    await page.locator('button[data-img-preset="chat"]').click();
    await expect(page.locator("#img-out-meta")).toContainText("1280 × 854");

    // Switching to PNG switches quality readout to Lossless
    await page.locator('button[data-img-format="image/png"]').click();
    await expect(page.locator("#img-quality-readout")).toHaveText("Lossless");
    await expect(page.locator("#img-out-meta")).toContainText("PNG");

    // Batch upload of multiple images surfaces Batch Queue and enables ZIP export
    // Minimal valid 1x1 PNG buffer
    const tinyPng = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    await page.locator("#img-clear-btn").click();
    await page.locator("#img-file-input").setInputFiles([
      { name: "first.png", mimeType: "image/png", buffer: tinyPng },
      { name: "second.png", mimeType: "image/png", buffer: tinyPng },
    ]);
    await expect(page.locator("#img-batch-section")).toBeVisible();
    await expect(page.locator("#img-batch-list li")).toHaveCount(2);
    await expect(page.locator("#img-download-zip-btn")).toBeVisible();
    await expect(page.locator("#img-download-zip-btn")).toBeEnabled();
    await expect(page.locator("#img-download-zip-label")).toContainText("Download all (2) as .zip");

    const stored = await page.evaluate(() =>
      localStorage.getItem("stephenpark:tool:image-compressor"),
    );
    expect(stored).toBeNull();

    await expectNoA11yViolations(page);
  });

  test("url and base64 decoder inspects query params, switches modes, and stays in-memory", async ({
    page,
  }) => {
    await page.goto("/tools/url-decoder");
    await waitForPageReady(page);

    // Mode 1: URL Inspector
    await page.locator("#url-load-sample").click();
    await expect(page.locator("#url-inspect-output")).toBeVisible();
    await expect(page.locator("#url-params-count")).toHaveText("5 params");
    await expect(page.locator("#url-params-tbody")).toContainText("web_app_42");
    await expect(page.locator("#url-params-tbody")).toContainText(
      "https://app.example.com/callback?next=%2Fdashboard",
    );
    await expectNoA11yViolations(page);

    // Mode 2: URL Encode / Decode
    await page.locator('button[data-codec-tab="url-codec"]').click();
    await page.locator("#url-load-sample").click();
    await expect(page.locator("#url-codec-output")).toHaveText(
      "https://api.example.com/v1/search?q=clean energy&region=us-west-2",
    );
    await page.locator("#url-codec-swap").click();
    await expect(page.locator("#url-codec-output")).toContainText("https%3A%2F%2Fapi.example.com");

    // Mode 3: Base64 / Base64URL
    await page.locator('button[data-codec-tab="base64"]').click();
    await page.locator("#url-load-sample").click();
    await expect(page.locator("#b64-output")).toContainText("Hello 👋");

    const stored = await page.evaluate(() => localStorage.getItem("stephenpark:tool:url-decoder"));
    expect(stored).toBeNull();
  });

  test("rapid primary navbar clicks are never blocked by view transitions", async ({ page }) => {
    await page.goto("/");
    const nav = page.locator('nav[aria-label="Primary"]');

    await nav.getByRole("link", { name: "Photos" }).click();
    await expect(page).toHaveURL(/\/photos\/?$/);

    // Click immediately without waiting for the view-transition animation to settle
    await nav.getByRole("link", { name: "Journal" }).click();
    await expect(page).toHaveURL(/\/journal\/?$/);

    await nav.getByRole("link", { name: "Tools" }).click();
    await expect(page).toHaveURL(/\/tools\/?$/);

    await nav.getByRole("link", { name: "Home" }).click();
    await expect(page).toHaveURL(/\/$/);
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

test.describe("mobile layout regressions", () => {
  test.skip(({ isMobile }) => !isMobile, "Mobile layout specs run on mobile viewport");

  test("bill splitter gives item name inputs full width on mobile", async ({ page }) => {
    await page.goto("/tools/bill-splitter");
    await waitForPageReady(page);

    await page.locator("#load-sample-btn").click();
    const firstNameWidth = await page
      .locator('#items-list input[data-item-field="name"]')
      .first()
      .evaluate((node) => node.getBoundingClientRect().width);
    expect(firstNameWidth).toBeGreaterThanOrEqual(220);
  });
});

test.describe("sticky scroll container focus visibility", () => {
  test("reverse keyboard navigation keeps focused controls below the sticky site header", async ({
    page,
  }) => {
    await page.goto("/journal/indoor-bouldering-by-the-numbers");
    await waitForPageReady(page);

    const htmlScrollPaddingTop = await page.evaluate(() =>
      Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop),
    );
    expect(htmlScrollPaddingTop).toBeGreaterThanOrEqual(72);

    // Start from the footer at the bottom of the long article and Shift+Tab upward
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const footerLink = page.locator("footer a").last();
    await footerLink.focus();

    let checkedInMain = 0;
    for (let step = 0; step < 60; step += 1) {
      await page.keyboard.press("Shift+Tab");

      const state = await page.evaluate(() => {
        const active = document.activeElement as HTMLElement | null;
        const header = document.querySelector<HTMLElement>("body > header");
        const main = document.querySelector<HTMLElement>("main");
        if (!active || !header || !main || header.contains(active)) {
          return { done: true, inMain: false, label: "" };
        }
        if (!main.contains(active)) {
          return { done: false, inMain: false, label: "" };
        }
        return {
          done: false,
          inMain: true,
          label: `${active.tagName.toLowerCase()} "${(active.textContent ?? "").trim().slice(0, 40)}"`,
        };
      });

      if (state.done) break;
      if (!state.inMain) continue;

      checkedInMain += 1;
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const active = document.activeElement as HTMLElement | null;
              const header = document.querySelector<HTMLElement>("body > header");
              if (!active || !header) return Number.NEGATIVE_INFINITY;
              return active.getBoundingClientRect().top - header.getBoundingClientRect().bottom;
            }),
          {
            message: `Reverse-tabbed element ${state.label} was obscured by sticky header`,
            timeout: 2_000,
          },
        )
        .toBeGreaterThanOrEqual(0);
    }

    expect(checkedInMain).toBeGreaterThan(0);
  });

  test("reverse keyboard navigation inside UsDotMap keeps focused row buttons below sticky thead", async ({
    page,
  }) => {
    await page.goto("/journal/indoor-bouldering-by-the-numbers");
    await waitForPageReady(page);

    const mapFigure = page.locator("[data-us-dot-map]");
    await mapFigure.scrollIntoViewIfNeeded();

    const directory = mapFigure.locator("[data-map-directory]");
    await directory.locator("summary").click();
    await expect(directory).toHaveAttribute("open", "");
    await expect(mapFigure.locator("[data-map-tbody] tr")).toHaveCount(526);

    const scrollRegion = mapFigure.locator('div[role="region"]');
    const regionScrollPaddingTop = await scrollRegion.evaluate((el) =>
      Number.parseFloat(getComputedStyle(el).scrollPaddingTop),
    );
    expect(regionScrollPaddingTop).toBeGreaterThanOrEqual(40);

    // Focus a row well below the initial fold and Shift+Tab upward through sticky <thead>
    const startButton = mapFigure.locator('button[data-map-select="25"]');
    await startButton.scrollIntoViewIfNeeded();
    await startButton.focus();

    let checkedRows = 0;
    for (let step = 0; step < 20; step += 1) {
      await page.keyboard.press("Shift+Tab");

      const state = await page.evaluate(() => {
        const active = document.activeElement as HTMLElement | null;
        const thead = document.querySelector<HTMLElement>("[data-us-dot-map] thead");
        if (!active || !thead || !active.matches("button[data-map-select]")) {
          return { isRowButton: false, label: "" };
        }
        return {
          isRowButton: true,
          label: `${active.dataset.mapSelect ?? ""} "${(active.textContent ?? "").trim()}"`,
        };
      });

      if (!state.isRowButton) break;

      checkedRows += 1;
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const active = document.activeElement as HTMLElement | null;
              const thead = document.querySelector<HTMLElement>("[data-us-dot-map] thead");
              if (!active || !thead) return Number.NEGATIVE_INFINITY;
              return active.getBoundingClientRect().top - thead.getBoundingClientRect().bottom;
            }),
          {
            message: `Reverse-tabbed UsDotMap row button ${state.label} was obscured by sticky thead`,
            timeout: 2_000,
          },
        )
        .toBeGreaterThanOrEqual(0);
    }

    expect(checkedRows).toBeGreaterThanOrEqual(15);
  });
});
