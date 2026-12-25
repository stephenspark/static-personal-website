# AGENTS.md

Guidance for AI coding agents working in this repository.

## Commands

```bash
pnpm dev                         # Start dev server at http://localhost:4321
pnpm check                       # Run `astro sync` + Rust TS 7.1 checker (`tsrs --noEmit --runExternalCode`)
pnpm lint                        # Run Oxlint with type-aware rules via `tsrs` (`--deny-warnings`)
pnpm lint:fix                    # Auto-fix Oxlint diagnostics
pnpm format                      # Format files with Oxfmt (`.astro`, MDX, CSS, TS, Tailwind class sorting)
pnpm format:check                # Verify formatting without modifying files
pnpm build                       # Run `astro sync`, `tsrs` TS 7.1 type-check, and `astro build` → ./dist/
pnpm preview                     # Preview production build locally
pnpm test                        # Run Vitest (unit tests + full `pnpm run build` check)
pnpm test -- --reporter=verbose  # Run tests with full output
```

- **Type-checking**: `pnpm build` (and `pnpm check`) runs `tsrs` (Oxc's Rust TypeScript 7.1 checker, `tsrs --noEmit --runExternalCode`) using `@astrojs/ts-content-mapper` configured in `tsconfig.json` for TypeScript and `.astro` component type validation.
- **Linting & Formatting**: `oxlint` (`.oxlintrc.json`, with `options.typeAware: true` backed by `tsrs` and `TSRS_LINT_RUN_EXTERNAL_CODE=1`) lints `.ts`/`.mjs` files and `<script>` blocks inside `.astro` components. `oxfmt` (`.oxfmtrc.json`, with `astro: true`, `@astrojs/compiler-rs`, and `sortTailwindcss` pointed at `src/styles/global.css`) formats the repo and sorts Tailwind utility classes.

## Toolchain

- **Runtime & Package Manager**: Node `^26.15.1` and pnpm `12.30.1`, pinned via `packageManager` and `devEngines` (`onFail: "download"`) in `package.json`.
- **Workspace Config**: `pnpm-workspace.yaml` enables `shellEmulator: true` (for cross-platform env prefixes in scripts), configures targeted security `overrides` for transitive dependencies (`css-select`, `css-what`, `domutils`, and `postcss-selector-parser`), and applies minimal `patchedDependencies` for `@vercel/analytics@2.0.1` and `@vercel/speed-insights@2.1.1` (stripping two unused `@ts-expect-error` directives that trip TS 7.1 `TS2578`).

## Architecture

Fully static Astro 7 site deployed to Vercel (no SSR):

- **`/` (`src/pages/index.astro`)**: Editorial home page with headshot, bio, resume/social links, `<LocationStatus />` (live local clock + Open-Meteo weather via `src/lib/weather.ts` with clickable `°F`/`°C` toggle), and `<TravelMapModal />` triggered from `"traveling"` in the bio (lazy-loading `src/lib/travel-modal-client.ts`, Observable Plot, and `world-atlas`/`us-atlas` on open to render Equal Earth world map, rotatable 3D globe, U.S. map, charts, and places log from `src/data/travels.json`).
- **`/photos` (`src/pages/photos.astro`)**: Row-first masonry photography gallery displaying pinned favorites and recent posts synced at build time from Glass (`https://glass.photo/stephen-park`), composed from `PhotoGallery.astro`, `PhotoLightbox.astro` (with ambient radial `prominentColor` glow), and `PhotosUnavailable.astro`.
- **`/journal` & `/journal/[slug]` (`src/pages/journal/`)**: Static Markdown/MDX journal powered by Astro Content Collections (`src/content.config.ts`, `@astrojs/mdx`, entries in `src/content/journal/*.{md,mdx}`), helpers in `src/lib/journal.ts` (draft filtering, newest-first sorting, UTC date formatting, MDX-aware reading-time estimates, view-transition IDs, TOC heading filtering), topic filtering, named cross-document view transitions (`view-transition-name`), clickable `#` heading anchors (`ProseH2.astro`, `ProseH3.astro`), responsive inline/margin auto-TOC (`JournalToc.astro`), Observable Plot charts & maps (`LineChart.astro`, `BarChart.astro`, `UsDotMap.astro` backed by `src/data/us-climbing-gyms.json`), and `@tailwindcss/typography` prose styling.
- **`/404` (`src/pages/404.astro`)**: Custom branded 404 page linking back to `/` and `/photos`.
- **Shared Components (`src/components/`)**: `BarChart.astro`, `Icon.astro`, `JournalToc.astro`, `LineChart.astro`, `LocationStatus.astro`, `PhotoGallery.astro`, `PhotoLightbox.astro`, `PhotosUnavailable.astro`, `ProseH2.astro`, `ProseH3.astro`, `ScrollToTop.astro`, `TravelMapModal.astro`, and `UsDotMap.astro`.
- **Shared Layout (`src/layouts/Layout.astro`)**: Sticky header navigation (with no-reload active-route click handling), theme and high-contrast toggles (bundled module script + tiny inline FOUC-prevention head script), font preloads, canonical/sitemap/Open Graph metadata, body-mounted Vercel analytics, and footer.
- **SEO & Navigation (`astro.config.mjs`, `src/pages/robots.txt.ts`)**: Configures `site: "https://www.stephenpark.dev"`, `@astrojs/sitemap`, dynamic `robots.txt` pointing to `sitemap-index.xml`, and `prefetch: { prefetchAll: true }` alongside CSS `@view-transition`.
- **Glass Build-Time Loader (`src/lib/glass.ts`)**: Parses `__NEXT_DATA__` from the Glass profile HTML at build time (`getGlassPhotos()`), returning all pinned favorites followed by all remaining recent non-pinned photos from Glass's profile payload (up to Glass's 50-post cap) with normalized EXIF metadata. If Glass is unreachable or its payload changes, it returns `[]` so `/photos` renders a clean unavailable state linking directly to the Glass profile.
- **Images**: Astro's image optimization (`<Image />` and `getImage()`), powered by the Rust-based `@astrojs/image-napi` service (`napiImageService()`), processes remote images from the domains allowlisted in `astro.config.mjs` (`stephen-park-personal-website-public.s3.amazonaws.com` and `cdn.glass.photo`). `astro.config.mjs` also marks `@napi-rs/image` external in `vite.build.rolldownOptions` so Vite 8 / Rolldown does not attempt to bundle the native `.node` binary. Gallery photos generate responsive `480w` and `900w` WebP thumbnails (`srcset`/`sizes`) and `1800w` WebP lightbox assets at build time.
- **Fonts**: Astro's built-in Fonts API in `astro.config.mjs` (`fontProviders.google()`) provides variable `Plus Jakarta Sans` (`--font-sans-face`, `400 700`) and `JetBrains Mono` (`--font-mono-face`, `400 500`, `fallbacks: ["monospace"]`), preloaded via `<Font />` in `src/layouts/Layout.astro` and mapped in `src/styles/global.css`.
- **Security Headers (`vercel.json`)**: Configures baseline response headers (`X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`) and an enforced `Content-Security-Policy` allowing `'self'`, `https://api.open-meteo.com`, and Vercel Toolbar origins (`vercel.live`, `vercel.com`, `assets.vercel.com`, `ws-us3.pusher.com`). Update `vercel.json` and `tests/vercel-config.test.ts` together when adding new external origins.

## Styling & Theming

- **Tailwind CSS v4 + DaisyUI v5**: Integrated via `@tailwindcss/vite` in `astro.config.mjs` (with `vite.build.cssTarget` set for Lightning CSS prefix compatibility). `src/styles/global.css` uses CSS-first configuration (`@import "tailwindcss"`, `@custom-variant dark` bound to `[data-theme="dark"]`, `@plugin "@tailwindcss/typography"`, `@utility prose-journal`, scoped `@plugin "daisyui"` with `themes: false` and explicit `include`, `@theme inline`). Do not add a legacy `tailwind.config.mjs`.
- **Palettes & Toggles**: Two custom OKLCH palettes in `src/styles/global.css` — Zinc Dark with Amber accent (`dark`, default) and Warm Light (`silk`), plus high-contrast overrides for both themes (`data-contrast="high"` and `@media (prefers-contrast: more)`) and `@media (forced-colors: active)` support. Active theme (`theme`) and contrast override (`contrast`) are persisted to `localStorage`, restored inline in `<head>` to prevent FOUC, synced across tabs, and switched via adjacent icon toggles in `src/layouts/Layout.astro`.
- **View Transitions & Dialogs**: Pure CSS cross-document view transitions (`@view-transition { navigation: auto; }` plus named `view-transition-name` morphs between `/journal` and `/journal/[slug]`, respecting `prefers-reduced-motion`). Both `/photos` (`<dialog id="photo-lightbox" closedby="any">`, with ambient `--lightbox-glow` driven by `prominentColor`, EXIF display, adjacent-photo preloading, and keyboard/swipe navigation) and `/` (`<dialog id="travel-map-dialog" closedby="any">`) share native top-layer entry/exit animations (`@starting-style` + `transition-behavior: allow-discrete`) and Safari fallbacks.

## Analytics, Testing & CI

- **Analytics**: `@vercel/analytics` and `@vercel/speed-insights` Astro components are rendered in `src/layouts/Layout.astro`.
- **Tests**: Vitest runs unit tests for `src/lib/glass.ts` (`tests/glass.test.ts`), `src/lib/journal.ts` (`tests/journal.test.ts`), `src/lib/json.ts` (`tests/json.test.ts`), `src/lib/travels.ts` (`tests/travels.test.ts`), `vercel.json` security headers/CSP (`tests/vercel-config.test.ts`), and `src/lib/weather.ts` (`tests/weather.test.ts`), plus an end-to-end build test (`tests/build.test.ts`) that spawns `pnpm run build` with `NODE_ENV=production` (120s build timeout / 125s test timeout) and verifies exit code `0`.
- **CI**: `.github/workflows/ci.yml` runs `pnpm lint`, `pnpm format:check`, and `pnpm test` (`astro sync`, TS 7.1 type-check, Vitest, and `astro build`) on pushes/PRs to `main`. `.github/workflows/codeql.yml` runs GitHub CodeQL (`javascript-typescript`, `build-mode: none`) on pushes/PRs to `main` and weekly on schedule. `.github/workflows/rebuild-photos.yml` runs daily at `12:00 UTC` (and on manual `workflow_dispatch`) to POST the `VERCEL_DEPLOY_HOOK_URL` secret so newly pinned/posted Glass photos sync automatically.
