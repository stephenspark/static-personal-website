# AGENTS.md

Guidance for AI coding agents working in this repository.

## Commands

```bash
pnpm dev                         # Start dev server at http://localhost:4321
pnpm check                       # Run `astro sync` + Rust TS 7.1 checker (`tsrs --noEmit --runExternalCode`)
pnpm knip                        # Check for unused files, exports, and dependencies (`knip.json`)
pnpm lint                        # Run Oxlint with type-aware rules via `tsrs` (`--deny-warnings`)
pnpm lint:fix                    # Auto-fix Oxlint diagnostics
pnpm format                      # Format files with Oxfmt (`.astro`, MDX, CSS, TS, Tailwind class sorting)
pnpm format:check                # Verify formatting without modifying files
pnpm build                       # Run `astro sync`, `tsrs` TS 7.1 type-check, and `astro build` → .vercel/output/
pnpm preview                     # Preview production build locally
pnpm test                        # Run Vitest (unit tests + full `pnpm run build` check)
pnpm test -- --reporter=verbose  # Run tests with full output
pnpm test:e2e                    # Build with deterministic Glass fixtures (`GLASS_FIXTURE=1`) + run Playwright/Axe/Argos suite
pnpm test:e2e:only               # Run Playwright E2E/visual suite against an existing `.vercel/output/static` build
pnpm lighthouse                  # Build with deterministic Glass fixtures + run Lighthouse CI (`.lighthouserc.cjs`)
pnpm lighthouse:only             # Run Lighthouse CI against an existing `.vercel/output/static` build
```

- **Type-checking**: `pnpm build` (and `pnpm check`) runs `tsrs` (Oxc's Rust TypeScript 7.1 checker, `tsrs --noEmit --runExternalCode`) using `@astrojs/ts-content-mapper` configured in `tsconfig.json` for TypeScript and `.astro` component type validation.
- **Linting, Dead Code & Formatting**: `oxlint` (`.oxlintrc.json`, with `options.typeAware: true` backed by `tsrs` and `TSRS_LINT_RUN_EXTERNAL_CODE=1`, plus `vitest` overrides on `tests/**/*.ts` and `node` overrides on Node configs/scripts/tests/E2E) lints `.ts`/`.mjs`/`.cjs` files and `<script>` blocks inside `.astro` components. `knip` (`knip.json`) checks for unused files, exports, and dependencies. `oxfmt` (`.oxfmtrc.json`, with `astro: true`, `@astrojs/compiler-rs`, and `sortTailwindcss` pointed at `src/styles/global.css`) formats the repo and sorts Tailwind utility classes.

## Toolchain

- **Runtime & Package Manager**: Node `^26.15.1` and pnpm `12.30.1`, pinned via `packageManager` and `devEngines` (`onFail: "download"`) in `package.json`.
- **Workspace Config**: `pnpm-workspace.yaml` enables `shellEmulator: true` (for cross-platform env prefixes in scripts), configures targeted security `overrides` for transitive dependencies (`css-select`, `css-what`, `path-to-regexp`, `postcss-selector-parser`, and `tar`), and applies minimal `patchedDependencies` for `@vercel/analytics@2.0.1` and `@vercel/speed-insights@2.1.1` (stripping two unused `@ts-expect-error` directives that trip TS 7.1 `TS2578`).

## Architecture

Fully static Astro 7 site deployed to Vercel (no SSR):

- **`/` (`src/pages/index.astro`)**: Editorial home page with headshot, bio, resume/social links, and `<LocationStatus />` (live local clock + Open-Meteo weather via `src/lib/weather.ts` with clickable `°F`/`°C` toggle).
- **`/photos` (`src/pages/photos.astro`)**: Row-first masonry photography gallery displaying pinned favorites and recent posts synced at build time from Glass (`https://glass.photo/stephen-park`), composed from `PhotoGallery.astro`, `PhotoLightbox.astro`, and `PhotosUnavailable.astro`.
- **`/journal` & `/journal/[slug]` (`src/pages/journal/`)**: Static Markdown/MDX journal powered by Astro Content Collections (`src/content.config.ts`, `@astrojs/mdx`, entries in `src/content/journal/*.{md,mdx}`), helpers in `src/lib/journal.ts` (draft filtering, newest-first sorting, UTC date formatting, MDX-aware reading-time estimates, view-transition IDs, TOC heading filtering), topic filtering, named cross-document view transitions (`view-transition-name`), clickable `#` heading anchors (`ProseH2.astro`, `ProseH3.astro`), responsive inline/margin auto-TOC (`JournalToc.astro`), Observable Plot charts & maps (`LineChart.astro`, `BarChart.astro`, `UsDotMap.astro` backed by `src/data/us-climbing-gyms.json`), and `@tailwindcss/typography` prose styling.
- **`/404` (`src/pages/404.astro`)**: Custom branded 404 page linking back to `/` and `/photos`.
- **Shared Components (`src/components/`)**: `BarChart.astro`, `Icon.astro`, `JournalToc.astro`, `LineChart.astro`, `LocationStatus.astro`, `PhotoGallery.astro`, `PhotoLightbox.astro`, `PhotosUnavailable.astro`, `ProseH2.astro`, `ProseH3.astro`, `ScrollToTop.astro`, and `UsDotMap.astro`.
- **Shared Layout (`src/layouts/Layout.astro`)**: Sticky header navigation (with no-reload active-route click handling), theme and high-contrast toggles (bundled module script + SHA-256-hashed inline FOUC-prevention script from `src/lib/theme-init.ts` registered via `Astro.csp?.insertScriptHash()`), font preloads, canonical/sitemap/Open Graph metadata, body-mounted Vercel analytics, and footer.
- **SEO & Navigation (`astro.config.mjs`, `src/pages/robots.txt.ts`)**: Configures `site: "https://www.stephenpark.dev"`, `@astrojs/sitemap`, dynamic `robots.txt` pointing to `sitemap-index.xml`, and `prefetch: { prefetchAll: true }` alongside CSS `@view-transition`.
- **Glass Build-Time Loader (`src/lib/glass.ts`)**: Parses `__NEXT_DATA__` from the Glass profile HTML at build time (`getGlassPhotos()`), returning all pinned favorites followed by all remaining recent non-pinned photos from Glass's profile payload (up to Glass's 50-post cap) with normalized EXIF metadata. If Glass is unreachable or its payload changes, it returns `[]` so `/photos` renders a clean unavailable state linking directly to the Glass profile.
- **Images**: Astro's image optimization (`<Image />` and `getImage()`), powered by the Rust-based `@astrojs/image-napi` service (`napiImageService()`), processes remote images from the domains allowlisted in `astro.config.mjs` (`stephen-park-personal-website-public.s3.amazonaws.com` and `cdn.glass.photo`). `astro.config.mjs` also marks `@napi-rs/image` external in `vite.build.rolldownOptions` so Vite 8 / Rolldown does not attempt to bundle the native `.node` binary. Gallery photos generate responsive WebP thumbnails (`320w`/`640w`/`960w` or `1067w` for portraits via `planPhotoWidths()`) and longest-edge-capped (`1600px`) WebP lightbox assets selected per viewport/DPR at build and runtime.
- **Fonts**: Astro's built-in Fonts API in `astro.config.mjs` (`fontProviders.google()`) provides variable `Plus Jakarta Sans` (`--font-sans-face`, `400 700`) and `JetBrains Mono` (`--font-mono-face`, `400 500`, `fallbacks: ["monospace"]`), preloaded via `<Font />` in `src/layouts/Layout.astro` and mapped in `src/styles/global.css`.
- **Security Headers & Strict CSP (`astro.config.mjs`, `vercel.json`)**: `astro.config.mjs` enables Astro 7's `security.csp` (`SHA-256` script/style hashing with `style-src-elem` hashed and `style-src-attr 'unsafe-inline'` via `kind: "attribute"`, plus Prism syntax highlighting) paired with `@astrojs/vercel` `staticHeaders: true` so per-route HTTP `Content-Security-Policy` headers are emitted into `.vercel/output/config.json` without `<meta>` fallback tags. `vercel.json` retains the four baseline non-CSP headers (`X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`). Update `astro.config.mjs`, `tests/build.test.ts`, and `tests/vercel-config.test.ts` together when adding new external origins.

## Styling & Theming

- **Tailwind CSS v4**: Integrated via `@tailwindcss/vite` in `astro.config.mjs` (with `vite.build.cssTarget` set for Lightning CSS prefix compatibility). `src/styles/global.css` uses CSS-first configuration (`@import "tailwindcss"`, `@custom-variant dark` bound to `[data-theme="dark"]`, `@theme` for semantic OKLCH color tokens, `@theme inline` for font stacks). Journal prose (`@plugin "@tailwindcss/typography"` and `.prose-journal`) is isolated in `src/styles/journal.css` and imported only by `src/pages/journal/[slug].astro`. Do not add a legacy `tailwind.config.mjs`.
- **Palettes & Toggles**: Two custom OKLCH palettes in `src/styles/global.css` — Zinc Dark with Amber accent (`dark`, default) and Warm Light (`silk`), plus high-contrast overrides for both themes (`data-contrast="high"` and `@media (prefers-contrast: more)`) and `@media (forced-colors: active)` support. Active theme (`theme`) and contrast override (`contrast`) are persisted to `localStorage`, restored inline in `<head>` to prevent FOUC, synced across tabs, and switched via adjacent icon toggles in `src/layouts/Layout.astro`.
- **View Transitions & Lightbox**: Pure CSS cross-document view transitions (`@view-transition { navigation: auto; }` plus named `view-transition-name` morphs between `/journal` and `/journal/[slug]`, respecting `prefers-reduced-motion`). The `/photos` lightbox uses a native `<dialog id="photo-lightbox" closedby="any">` with CSS top-layer entry/exit animations (`@starting-style` + `transition-behavior: allow-discrete`), Safari fallbacks, EXIF display, adjacent-photo preloading, and keyboard/swipe navigation.

## Analytics, Testing & CI

- **Analytics**: `@vercel/analytics` and `@vercel/speed-insights` Astro components are rendered in `src/layouts/Layout.astro`.
- **Tests**: Vitest (`vitest.config.ts`, `tests/**/*.test.ts`) runs unit tests for `src/lib/glass.ts` (`tests/glass.test.ts`), `src/lib/journal.ts` (`tests/journal.test.ts`), `src/lib/json.ts` (`tests/json.test.ts`), `vercel.json` baseline security headers (`tests/vercel-config.test.ts`), and `src/lib/weather.ts` (`tests/weather.test.ts`), plus an end-to-end build & CSP verification test (`tests/build.test.ts`) that spawns `pnpm run build` with `NODE_ENV=production` (120s build timeout / 125s test timeout), verifies exit code `0`, and cryptographically checks that every inline `<script>` and `<style>` across all generated static routes matches a SHA-256 hash in `.vercel/output/config.json`.
- **E2E, Accessibility & Visual Regression**: Playwright (`playwright.config.ts`, `e2e/`) serves `.vercel/output/static` via `e2e/server.mjs` with the real per-route CSP headers from `.vercel/output/config.json` (plus Argos's CSP script/style hashes) and baseline headers from `vercel.json`, builds `/photos` deterministically via `GLASS_FIXTURE=1` (`src/lib/glass-fixture.ts` + 9 local WebP fixtures in `src/fixtures/glass-photos/`), mocks Open-Meteo weather and freezes time (`e2e/fixtures.ts`), asserts zero console/page/CSP errors and zero `@axe-core/playwright` violations across `desktop` (`1440×900`) and `mobile` (`390×844`) viewports, verifies interactive flows (`e2e/interactions.spec.ts`), and captures Argos CI visual snapshots (`@argos-ci/playwright`, uploaded in CI via `secrets.ARGOS_CI_TOKEN` → `ARGOS_TOKEN`).
- **Lighthouse CI**: `.lighthouserc.cjs` runs `@lhci/cli` (3 passes per route across `/`, `/photos`, `/journal`, and `/journal/indoor-bouldering-by-the-numbers`) against `e2e/server.mjs` (`--port 4323`, serving real CSP/cache headers, gzip compression, and stubbed `/_vercel/*` scripts) using Playwright's Chromium when available, enforcing category and Core Web Vitals budgets.
- **CI**: `.github/workflows/ci.yml` runs `test-and-build` (`pnpm lint`, `pnpm format:check`, `pnpm knip`, and `pnpm test`) alongside a parallel `e2e` job (Chromium-cached Playwright + Axe + Argos visual checks followed by Lighthouse CI) on pushes/PRs to `main`. `.github/workflows/codeql.yml` runs GitHub CodeQL (`javascript-typescript`, `build-mode: none`) on pushes/PRs to `main` and weekly on schedule. `.github/workflows/rebuild-photos.yml` runs daily at `12:00 UTC` (and on manual `workflow_dispatch`) to POST the `VERCEL_DEPLOY_HOOK_URL` secret so newly pinned/posted Glass photos sync automatically.
