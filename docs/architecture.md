# Architecture & Styling Reference

Detailed architecture, data pipelines, security headers, and styling reference for `www.stephenpark.dev`. Read this document when modifying routes, tools, media pipelines, CSP headers, charts, or themes.

## Routes & Pages

Fully static Astro 7 site deployed to Vercel (no SSR):

- **`/` (`src/pages/index.astro`)**: Editorial home page with headshot, bio, resume/social links, and `<LocationStatus />` (live local clock + Open-Meteo weather via `src/lib/weather.ts` with clickable `°F`/`°C` toggle).
- **`/photos` (`src/pages/photos.astro`)**: Row-first masonry photography gallery displaying pinned favorites and recent posts synced at build time from Glass (`https://glass.photo/stephen-park`), composed from `PhotoGallery.astro`, `PhotoLightbox.astro`, and `PhotosUnavailable.astro`.
- **`/journal` & `/journal/[slug]` (`src/pages/journal/`)**: Static Markdown/MDX journal powered by Astro Content Collections (`src/content.config.ts`, `@astrojs/mdx`, entries in `src/content/journal/*.{md,mdx}`), helpers in `src/lib/journal.ts` (draft filtering, newest-first sorting, UTC date formatting, MDX-aware reading-time estimates, view-transition IDs, TOC heading filtering), topic filtering, named cross-document view transitions (`view-transition-name`), clickable `#` heading anchors (`ProseH2.astro`, `ProseH3.astro`), responsive inline/margin auto-TOC (`JournalToc.astro`), build-time static SVG charts & U.S. Albers map (`src/lib/charts.ts`, lightweight interactive tooltip controller in `src/lib/chart-tooltips.ts`, `LineChart.astro`, `BarChart.astro`, `UsDotMap.astro` backed by `d3-geo`, `topojson-client`, `us-atlas/states-albers-10m.json`, and `src/data/us-climbing-gyms.json` with zero client plotting libraries), and `@tailwindcss/typography` prose styling.
- **`/tools` & `/tools/*` (`src/pages/tools/`, `src/tools/`)**: Feature-sliced client-side everyday and developer utilities registered in `src/tools/registry.ts`:
  - `bill-splitter` — itemized receipt splitter with uneven share weights (`1–99`), proportional/even tax & tip, Lean 4–verified `allocateCents` math, local draft persistence, and URL hash sharing (`#s=`).
  - `image-compressor` — client-side resizer/converter (`WebP`/`JPEG`/`PNG`) with up to 20-image batch queue, memory-bounded serial Web Worker encoding, and zero-dependency STORE PKZIP export (`zip.ts`).
  - `jwt-decoder` — local JWT decoder with live expiration countdowns, inline Edit & Re-sign mode (`HS/RS/PS/ES 256–512`, `none`), ephemeral test key-pair generation, and Web Crypto verification (HMAC, SPKI PEM, JWK, and JWKS `{ "keys": [...] }`).
  - `diff-checker` — Text/JSON/SQL diffing in a background Web Worker using Patience anchoring + linear-space Myers middle-snake with a global step budget, file upload/drop, change-hunk navigation, `.diff` download, and virtualized output scrolling.
  - `url-decoder` — URL query-parameter inspector, percent-encode/decode codec, and UTF-8 Base64/Base64URL converter.
- **`/404` (`src/pages/404.astro`)**: Custom branded 404 page linking back to `/` and `/photos`.

## Feature-Sliced Tools & Persistence

- Each tool lives in its own self-contained folder `src/tools/<slug>/` (e.g., `src/tools/bill-splitter/{engine.ts,controller.ts,sample.ts,share.ts,styles.css}`) paired with a thin route entrypoint in `src/pages/tools/<slug>.astro` and unit tests in `tests/tools/<slug>.test.ts`.
- Shared dev-tool UI helpers live in `src/tools/shared/` (`base64.ts`, `copy.ts`, `copy.css`, `dev-tool.css`, `json-highlight.ts`), keeping `src/lib/` and `src/styles/` focused on site-wide core modules.
- Any tool that persists drafts to `localStorage` **must** go through `createToolStore()` in `src/tools/storage.ts` (keyed as `stephenpark:tool:<slug>` from `ToolSlug`, wrapped in a versioned `{ schemaVersion, updatedAt, data }` envelope with validation, forward migration, cross-tab sync, and unified inspection/cleanup on `/tools`) rather than writing ad-hoc `localStorage` keys.
- Security-sensitive developer utilities (`jwt-decoder`, `diff-checker`, `url-decoder`) and `image-compressor` stay strictly in-memory (no `localStorage` or URL hash persistence).

## Shared Components, Layout & SEO

- **Shared Components (`src/components/`)**: `BarChart.astro`, `ChartFigure.astro`, `Icon.astro`, `JournalToc.astro`, `LineChart.astro`, `LocationStatus.astro`, `PhotoGallery.astro`, `PhotoLightbox.astro`, `PhotosUnavailable.astro`, `ProseH2.astro`, `ProseH3.astro`, `ScrollToTop.astro`, and `UsDotMap.astro`.
- **Shared Layout (`src/layouts/Layout.astro`)**: Sticky header navigation (with no-reload active-route click handling), theme and high-contrast toggles (bundled module script + SHA-256-hashed inline FOUC-prevention script from `src/lib/theme-init.ts` registered via `Astro.csp?.insertScriptHash()`), font preloads, canonical/sitemap/Open Graph metadata, body-mounted Vercel analytics (`@vercel/analytics` and `@vercel/speed-insights`), and footer.
- **SEO & Navigation (`astro.config.mjs`, `src/pages/robots.txt.ts`)**: Configures `site: "https://www.stephenpark.dev"`, `@astrojs/sitemap`, dynamic `robots.txt` pointing to `sitemap-index.xml`, and `prefetch: { prefetchAll: true }` alongside CSS `@view-transition`.

## Media, Fonts & Glass Loader

- **Glass Build-Time Loader (`src/lib/glass.ts`)**: Parses `__NEXT_DATA__` from the Glass profile HTML at build time (`getGlassPhotos()`), returning all pinned favorites followed by all remaining recent non-pinned photos from Glass's profile payload (up to Glass's 50-post cap) with normalized EXIF metadata. If Glass is unreachable or its payload changes, it returns `[]` so `/photos` renders a clean unavailable state linking directly to the Glass profile.
- **Images**: Astro's image optimization (`<Image />` and `getImage()`), powered by the Rust-based `@astrojs/image-napi` service (`napiImageService()`), processes remote images from the domains allowlisted in `astro.config.mjs` (`stephen-park-personal-website-public.s3.amazonaws.com` and `cdn.glass.photo`). `astro.config.mjs` also marks `@napi-rs/image` external in `vite.build.rolldownOptions` so Vite 8 / Rolldown does not attempt to bundle the native `.node` binary. Gallery photos generate responsive WebP thumbnails (`320w`/`640w`/`960w` or `1067w` for portraits via `planPhotoWidths()`) and longest-edge-capped (`1600px`) WebP lightbox assets selected per viewport/DPR at build and runtime.
- **Fonts**: Astro's built-in Fonts API in `astro.config.mjs` (`fontProviders.google()`) provides variable `Plus Jakarta Sans` (`--font-sans-face`, `400 700`) and `JetBrains Mono` (`--font-mono-face`, `400 500`, `fallbacks: ["monospace"]`), preloaded via `<Font />` in `src/layouts/Layout.astro` and mapped in `src/styles/global.css`.

## Security Headers & Strict CSP

- `astro.config.mjs` enables Astro 7's `security.csp` (`SHA-256` script/style hashing with `style-src-elem` hashed and `style-src-attr 'unsafe-inline'` via `kind: "attribute"`, plus Prism syntax highlighting) paired with `@astrojs/vercel` `staticHeaders: true` so per-route HTTP `Content-Security-Policy` headers are emitted into `.vercel/output/config.json` without `<meta>` fallback tags.
- `vercel.json` retains the four baseline non-CSP headers (`X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`).
- Update `astro.config.mjs`, `tests/build.test.ts`, and `tests/vercel-config.test.ts` together when adding new external origins.

## Styling, Theming & Motion

- **Tailwind CSS v4**: Integrated via `@tailwindcss/vite` in `astro.config.mjs` (with `vite.build.cssTarget` set for Lightning CSS prefix compatibility). `src/styles/global.css` uses CSS-first configuration (`@import "tailwindcss"`, `@custom-variant dark` bound to `[data-theme="dark"]`, `@theme` for semantic OKLCH color tokens, `@theme inline` for font stacks). Journal prose (`@plugin "@tailwindcss/typography"` and `.prose-journal`) is isolated in `src/styles/journal.css` and imported only by `src/pages/journal/[slug].astro`. Do not add a legacy `tailwind.config.mjs`.
- **Palettes & Toggles**: Two custom OKLCH palettes in `src/styles/global.css` — Zinc Dark with Amber accent (`dark`, default) and Warm Light (`silk`), plus high-contrast overrides for both themes (`data-contrast="high"` and `@media (prefers-contrast: more)`) and `@media (forced-colors: active)` support. Active theme (`theme`) and contrast override (`contrast`) are persisted to `localStorage`, restored inline in `<head>` to prevent FOUC, synced across tabs, and switched via adjacent icon toggles in `src/layouts/Layout.astro`.
- **View Transitions & Lightbox**: Pure CSS cross-document view transitions (`@view-transition { navigation: auto; }` with `:root { view-transition-name: none; }` and `pointer-events: none` on all `::view-transition*` pseudo-elements, plus `skipTransition()` on `pointerdown`/`keydown` in `Layout.astro` so rapid navigation clicks are never blocked) morph named elements (`journal-title-*`, `tool-title-*`) while respecting `prefers-reduced-motion`. The `/photos` lightbox uses a native `<dialog id="photo-lightbox" closedby="any">` with CSS top-layer entry/exit animations (`@starting-style` + `transition-behavior: allow-discrete`), Safari fallbacks, EXIF display, adjacent-photo preloading, and keyboard/swipe navigation.
