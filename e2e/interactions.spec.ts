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
    await expect(visibleCards).toHaveCount(6);

    // Every pair of cards in the same desktop grid row must share the exact same bottom tag baseline
    const tagBottoms = await page
      .locator("li[data-tool-category] a > div:last-child")
      .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().bottom)));
    expect(Math.abs((tagBottoms[0] ?? 0) - (tagBottoms[1] ?? 0))).toBeLessThanOrEqual(1);
    expect(Math.abs((tagBottoms[2] ?? 0) - (tagBottoms[3] ?? 0))).toBeLessThanOrEqual(1);
    expect(Math.abs((tagBottoms[4] ?? 0) - (tagBottoms[5] ?? 0))).toBeLessThanOrEqual(1);

    await page.locator('button[data-tool-category-filter="Developer"]').click();
    await expect(visibleCards).toHaveCount(4);

    await page.locator('button[data-tool-category-filter="Everyday"]').click();
    await expect(visibleCards).toHaveCount(2);

    await page.locator('button[data-tool-category-filter="all"]').click();
    await expect(visibleCards).toHaveCount(6);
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

  test("diff checker toggles full-width Focus Mode without persisting to localStorage", async ({
    page,
  }) => {
    await page.goto("/tools/diff-checker");
    await waitForPageReady(page);

    const toggle = page.locator("#diff-workspace-toggle");
    const html = page.locator("html");
    const footer = page.locator("footer");

    const initialMainWidth = await page
      .locator("main")
      .evaluate((el) => el.getBoundingClientRect().width);
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(footer).toBeVisible();

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(html).toHaveAttribute("data-workspace", "expanded");
    await expect(footer).toBeHidden();
    const expandedMainWidth = await page
      .locator("main")
      .evaluate((el) => el.getBoundingClientRect().width);
    expect(expandedMainWidth).toBeGreaterThan(initialMainWidth);

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(html).not.toHaveAttribute("data-workspace");
    await expect(footer).toBeVisible();

    const stored = await page.evaluate(() => localStorage.getItem("stephenpark:tool:diff-checker"));
    expect(stored).toBeNull();
  });

  test("openapi viewer loads example, filters, expands endpoints, toggles input & Focus Mode, rejects Swagger 2.0, uploads files, and stays in-memory", async ({
    page,
    context,
    browserName,
  }) => {
    if (browserName === "chromium") {
      await context.grantPermissions(["clipboard-write"]);
    }
    await page.goto("/tools/openapi-viewer");
    await waitForPageReady(page);

    await page.locator("#oas-load-sample").click();
    await expect(page.locator("#oas-api-title")).toHaveText("Trail Notes API");
    const visibleOps = page.locator("details.oas-op:not([hidden])");
    await expect(visibleOps).toHaveCount(4);

    // Filter by tag and debounced search (preserves cards via hidden attribute)
    await page.locator('button[data-oas-tag="Reports"]').click();
    await expect(visibleOps).toHaveCount(2);
    await page.locator("#oas-search").fill("create");
    await expect(visibleOps).toHaveCount(1);
    await expect(page.locator("#oas-live-region")).toContainText("Showing 1 endpoint");

    // Expand all hydrates body lazily and syncs aria-expanded on individual collapse
    const toggleAll = page.locator("#oas-toggle-all");
    await toggleAll.click();
    await expect(toggleAll).toHaveAttribute("aria-expanded", "true");
    await expect(visibleOps.first()).toHaveAttribute("open", "");
    await expect(visibleOps.first().locator("[data-oas-curl]")).toContainText(
      "https://api.example.com/v1/reports",
    );

    // Switching server updates copyable curl URL dynamically
    await page.locator("#oas-server-select").selectOption("https://staging-api.example.com/v1");
    await expect(visibleOps.first().locator("[data-oas-curl]")).toContainText(
      "https://staging-api.example.com/v1/reports",
    );

    // Copy button triggers accessible live status feedback (disambiguated per WCAG 2.5.3)
    const copyCurlBtn = visibleOps.first().getByRole("button", { name: /Copy curl/ });
    await expect(copyCurlBtn).toHaveAttribute("aria-label", "Copy curl for POST /reports");
    await copyCurlBtn.click();
    const copyTip = copyCurlBtn.locator("..").locator("[data-copy-tip]");
    if (browserName === "chromium") {
      await expect(copyCurlBtn).toHaveAttribute("data-copied", "");
      await expect(copyTip).toContainText("Copied");
    } else {
      // Non-Chromium headless browsers may deny clipboard writes without user-gesture config
      await expect(copyTip).toHaveText(/^(Copied|Copy failed)\u00A0?$/);
    }

    await visibleOps.first().locator("summary").click();
    await expect(toggleAll).toHaveAttribute("aria-expanded", "false");

    // Clear filters & expand one card for deterministic visual/a11y check (dark + silk)
    await page.locator("#oas-search").fill("");
    await expect(visibleOps).toHaveCount(2);
    await page.locator("button[data-oas-tag-all]").click();
    await expect(visibleOps).toHaveCount(4);
    const targetCard = visibleOps.nth(2);
    if ((await targetCard.getAttribute("open")) === null) {
      await targetCard.locator("summary").click();
    }
    await expect(targetCard).toHaveAttribute("open", "");
    await expectNoA11yViolations(page);
    await captureVisual(page, "tools-openapi-viewer-sample", { fullPage: true });

    await page.evaluate(async () => {
      document.documentElement.setAttribute("data-theme", "silk");
      await Promise.allSettled(
        document.documentElement.getAnimations({ subtree: true }).map((a) => a.finished),
      );
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    await expectNoA11yViolations(page);
    await page.evaluate(async () => {
      document.documentElement.setAttribute("data-theme", "dark");
      await Promise.allSettled(
        document.documentElement.getAnimations({ subtree: true }).map((a) => a.finished),
      );
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });

    // Collapse/restore input pane, and confirm Clear resets a collapsed pane
    const inputToggle = page.locator("#oas-input-toggle");
    await inputToggle.click();
    await expect(inputToggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("#oas-input-pane")).toBeHidden();
    await page.locator("#oas-clear-btn").click();
    await expect(inputToggle).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator("#oas-input-pane")).toBeVisible();
    await expect(page.locator("#oas-empty-state")).toBeVisible();

    // Reload sample, verify Focus Mode expands width, and resizing < 768px keeps footer visible
    await page.locator("#oas-load-sample").click();
    await expect(page.locator("#oas-api-title")).toHaveText("Trail Notes API");
    const initialMainWidth = await page
      .locator("main")
      .evaluate((el) => el.getBoundingClientRect().width);
    const workspaceToggle = page.locator("#oas-workspace-toggle");
    await workspaceToggle.click();
    await expect(page.locator("html")).toHaveAttribute("data-workspace", "expanded");
    await expect(page.locator("footer")).toBeHidden();
    const expandedMainWidth = await page
      .locator("main")
      .evaluate((el) => el.getBoundingClientRect().width);
    expect(expandedMainWidth).toBeGreaterThan(initialMainWidth);

    await page.setViewportSize({ width: 640, height: 900 });
    await expect(page.locator("footer")).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });
    await workspaceToggle.click();
    await expect(page.locator("html")).not.toHaveAttribute("data-workspace");

    // Validation diagnostics render cleanly for specs with warnings
    await page.locator("#oas-json-input").fill(
      JSON.stringify({
        openapi: "3.1.0",
        info: { title: "Warn API", version: "1.0.0" },
        paths: { "/x/{id}": { get: { responses: { "200": { description: "ok" } } } } },
      }),
    );
    await expect(page.locator("#oas-diagnostics-details")).toBeVisible();
    await expect(page.locator("#oas-diagnostics-summary")).toContainText("1 warning");
    await page.locator("#oas-diagnostics-details > summary").click();
    await expect(page.locator("#oas-diagnostics-list")).toBeVisible();
    await page.evaluate(async () => {
      await Promise.allSettled(
        document.documentElement.getAnimations({ subtree: true }).map((a) => a.finished),
      );
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    await expectNoA11yViolations(page);

    // File upload: valid .json loads, .yaml rejected, Swagger 2.0 rejected
    await page.locator("#oas-file-input").setInputFiles({
      name: "valid.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          openapi: "3.1.0",
          info: { title: "Uploaded API", version: "1.2.3" },
          paths: { "/hi": { get: { responses: { "200": { description: "ok" } } } } },
        }),
      ),
    });
    await expect(page.locator("#oas-api-title")).toHaveText("Uploaded API");
    await expect(page.locator("#oas-filename")).toHaveText("valid.json");

    await page.locator("#oas-file-input").setInputFiles({
      name: "spec.yaml",
      mimeType: "application/yaml",
      buffer: Buffer.from("openapi: 3.1.0\n"),
    });
    await expect(page.locator("#oas-error")).toContainText("YAML");
    await expect(page.locator("#oas-docs")).toBeHidden();

    await page
      .locator("#oas-json-input")
      .fill(
        JSON.stringify({ swagger: "2.0", info: { title: "Legacy", version: "1.0" }, paths: {} }),
      );
    await expect(page.locator("#oas-error")).toContainText("Swagger 2.0");
    await expect(page.locator("#oas-json-input")).toHaveAttribute("aria-invalid", "true");

    const stored = await page.evaluate(() =>
      localStorage.getItem("stephenpark:tool:openapi-viewer"),
    );
    expect(stored).toBeNull();
  });

  test("openapi viewer falls back synchronously on worker failure", async ({ page }) => {
    await page.addInitScript(() => {
      class FailingWorker extends EventTarget {
        postMessage(): void {
          window.setTimeout(() => this.dispatchEvent(new Event("error")), 0);
        }
        terminate(): void {}
      }
      Object.defineProperty(window, "Worker", {
        configurable: true,
        writable: true,
        value: FailingWorker,
      });
    });

    await page.goto("/tools/openapi-viewer");
    await waitForPageReady(page);
    await page.locator("#oas-load-sample").click();
    await expect(page.locator("#oas-api-title")).toHaveText("Trail Notes API");
    await expect(page.locator("#oas-parsing-badge")).toBeHidden();
  });

  test("openapi viewer clears in-flight parsing badge and terminates worker on pagehide", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      let terminated = 0;
      Object.defineProperty(window, "__oasWorkerTerminatedCount", {
        configurable: true,
        get: () => terminated,
      });
      class HangingWorker extends EventTarget {
        postMessage(): void {}
        terminate(): void {
          terminated += 1;
        }
      }
      Object.defineProperty(window, "Worker", {
        configurable: true,
        writable: true,
        value: HangingWorker,
      });
    });

    await page.goto("/tools/openapi-viewer");
    await waitForPageReady(page);
    await page.locator("#oas-load-sample").click();
    await expect(page.locator("#oas-parsing-badge")).toBeVisible();

    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    });
    await expect(page.locator("#oas-parsing-badge")).toBeHidden();
    const terminatedCount = await page.evaluate(
      () =>
        (window as unknown as { __oasWorkerTerminatedCount: number }).__oasWorkerTerminatedCount,
    );
    expect(terminatedCount).toBe(1);
  });

  test("openapi viewer skips syntax-highlighting truncated JSON strings to avoid DOM token explosion", async ({
    page,
  }) => {
    await page.goto("/tools/openapi-viewer");
    await waitForPageReady(page);
    const spec = JSON.stringify({
      openapi: "3.1.0",
      info: { title: "TruncSample", version: "1.0.0" },
      components: { examples: { n: { value: "0 ".repeat(12_500) } } },
      paths: {
        "/boom": {
          get: {
            responses: {
              "200": {
                description: "ok",
                content: {
                  "application/json": { examples: { n: { $ref: "#/components/examples/n" } } },
                },
              },
            },
          },
        },
      },
    });
    await page.locator("#oas-json-input").fill(spec);
    await expect(page.locator("#oas-api-title")).toHaveText("TruncSample");
    await page.locator("#oas-toggle-all").click();
    const code = page.locator("#oas-groups pre code").first();
    await expect(code).toContainText("... (truncated)");
    const spanCount = await code.locator("span").count();
    expect(spanCount).toBe(0);

    // Non-truncated multi-block operation shares the 4,000-token highlight budget across all <pre> blocks
    const multiBlockSpec = JSON.stringify({
      openapi: "3.1.0",
      info: { title: "MultiSample", version: "1.0.0" },
      components: {
        examples: { arr: { value: Array.from({ length: 499 }, () => 0) } },
        securitySchemes: Object.fromEntries(
          Array.from({ length: 25 }, (_, i) => [`scheme_${i}`, { type: "http", scheme: "bearer" }]),
        ),
      },
      security: [
        Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`scheme_${i}`, []])),
        Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`scheme_${20 + i}`, []])),
      ],
      paths: {
        "/boom": {
          get: {
            responses: Object.fromEntries(
              Array.from({ length: 21 }, (_, r) => [
                String(200 + r),
                {
                  description: "ok",
                  content: Object.fromEntries(
                    Array.from({ length: 10 }, (_, m) => [
                      `application/vnd.m${m}+json`,
                      { examples: { a: { $ref: "#/components/examples/arr" } } },
                    ]),
                  ),
                },
              ]),
            ),
          },
        },
      },
    });
    await page.locator("#oas-json-input").fill(multiBlockSpec);
    await expect(page.locator("#oas-api-title")).toHaveText("MultiSample");
    await page.locator("#oas-groups details > summary").first().click();
    const firstCard = page.locator("#oas-groups details").first();
    await expect(firstCard).toContainText("+5 more");
    const multiSpanCount = await firstCard.locator("pre code span").count();
    expect(multiSpanCount).toBeGreaterThan(0);
    expect(multiSpanCount).toBeLessThanOrEqual(4_000);
    const lastSampleCode = firstCard.locator("pre:not([aria-label^='curl']) code").last();
    await expect(lastSampleCode.locator("span")).toHaveCount(0);
    const hasHorizontalOverflow = await firstCard.evaluate((el) => el.scrollWidth > el.clientWidth);
    expect(hasHorizontalOverflow).toBe(false);

    // Non-truncated JSON exceeding MAX_HIGHLIGHT_TOKENS (4,000) falls back to plain textContent (0 spans)
    await page.goto("/tools/jwt-decoder");
    await waitForPageReady(page);
    const jwtWith4001Tokens = await page.evaluate(() => {
      const enc = (obj: unknown) =>
        btoa(JSON.stringify(obj)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      return `${enc({ alg: "none", typ: "JWT" })}.${enc({ items: Array.from({ length: 4_001 }, () => 0) })}.`;
    });
    await page.locator("#jwt-input").fill(jwtWith4001Tokens);
    const jwtPayloadCode = page.locator("#jwt-payload-json");
    await expect(jwtPayloadCode).toContainText('"items"');
    expect(await jwtPayloadCode.locator("span").count()).toBe(0);
  });

  test("openapi viewer restores pending repeat error text if pagehide fires before next rAF", async ({
    page,
  }) => {
    await page.goto("/tools/openapi-viewer");
    await waitForPageReady(page);

    const swaggerPayload = JSON.stringify({
      swagger: "2.0",
      info: { title: "Old", version: "1" },
      paths: {},
    });
    await page.locator("#oas-json-input").fill(swaggerPayload);
    await expect(page.locator("#oas-error")).toContainText("Swagger 2.0");

    // Re-upload the same invalid YAML file and fire pagehide synchronously before the repeat-error rAF runs
    const restored = await page.evaluate(async (raw) => {
      const errorEl = document.getElementById("oas-error");
      const inputEl = document.getElementById("oas-file-input") as HTMLInputElement;
      const makeYamlFiles = () => {
        const dt = new DataTransfer();
        dt.items.add(new File([raw], "spec.yaml", { type: "application/yaml" }));
        return dt.files;
      };
      inputEl.files = makeYamlFiles();
      inputEl.dispatchEvent(new Event("change", { bubbles: true }));
      const firstErrorText = errorEl?.textContent ?? "";
      // Trigger identical error a second time so rAF clearing activates
      inputEl.files = makeYamlFiles();
      inputEl.dispatchEvent(new Event("change", { bubbles: true }));
      const clearedBeforePagehide = errorEl?.textContent ?? "";
      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
      const syncRestoredAfterPagehide = errorEl?.textContent ?? "";
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return {
        hidden: errorEl?.hidden,
        firstErrorText,
        clearedBeforePagehide,
        syncRestoredAfterPagehide,
        text: errorEl?.textContent ?? "",
      };
    }, swaggerPayload);

    expect(restored.hidden).toBe(false);
    expect(restored.firstErrorText).toContain("YAML");
    expect(restored.clearedBeforePagehide).toBe("");
    expect(restored.syncRestoredAfterPagehide).toContain("YAML");
    expect(restored.text).toContain("YAML");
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

  test("openapi viewer shows invalid upload error on Input tab and passes Axe in populated Preview on mobile", async ({
    page,
  }) => {
    await page.goto("/tools/openapi-viewer");
    await waitForPageReady(page);

    // Invalid JSON file upload stays on Input tab so error alert is visible
    await page.locator("#oas-file-input").setInputFiles({
      name: "broken.json",
      mimeType: "application/json",
      buffer: Buffer.from("{bad json"),
    });
    await expect(page.locator("#oas-error")).toBeVisible();
    await expect(page.locator("#oas-error")).toContainText("Invalid JSON");
    await expect(page.locator("#oas-input-pane")).toBeVisible();

    // Loading example switches to Preview tab with zero horizontal overflow or Axe violations
    await page.locator("#oas-load-sample").click();
    await expect(page.locator("#oas-api-title")).toHaveText("Trail Notes API");
    await expect(page.locator("#oas-preview-pane")).toBeVisible();
    await page.locator("details.oas-op summary").nth(2).click();
    await expect(page.locator("details.oas-op").nth(2)).toHaveAttribute("open", "");

    const overflowPx = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflowPx).toBeLessThanOrEqual(0);
    await expectNoA11yViolations(page);
  });
});

test.describe("sticky scroll container focus visibility", () => {
  test("reverse keyboard navigation keeps focused controls below the sticky site header", async ({
    page,
  }) => {
    await page.goto("/tools/bill-splitter");
    await waitForPageReady(page);
    await page.locator("#load-sample-btn").click();
    await expect(page.locator("#people-count")).not.toHaveText("0");

    const htmlScrollPaddingTop = await page.evaluate(() =>
      Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop),
    );
    expect(htmlScrollPaddingTop).toBeGreaterThanOrEqual(72);

    // Start from the footer at the bottom of the page and Shift+Tab upward
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const footerLink = page.locator("footer a").last();
    await footerLink.focus();

    let checkedInMain = 0;
    let reachedHeader = false;
    for (let step = 0; step < 120; step += 1) {
      await page.keyboard.press("Shift+Tab");

      const state = await page.evaluate(() => {
        const active = document.activeElement as HTMLElement | null;
        const header = document.querySelector<HTMLElement>("body > header");
        const main = document.querySelector<HTMLElement>("main");
        if (!active || !header || !main || header.contains(active)) {
          return {
            done: true,
            reachedHeader: Boolean(header && active && header.contains(active)),
            inMain: false,
            label: "",
          };
        }
        if (!main.contains(active)) {
          return { done: false, reachedHeader: false, inMain: false, label: "" };
        }
        return {
          done: false,
          reachedHeader: false,
          inMain: true,
          label: `${active.tagName.toLowerCase()} "${(active.textContent ?? "").trim().slice(0, 40)}"`,
        };
      });

      if (state.done) {
        reachedHeader = state.reachedHeader;
        break;
      }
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
    expect(reachedHeader, "Expected Shift+Tab loop to reach <header>").toBe(true);
  });
});
