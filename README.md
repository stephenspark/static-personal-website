# stephen-park.dev

Personal website for Stephen Park — Senior Software Engineer based in Seattle, WA.

Built with [Astro](https://astro.build) and [Tailwind CSS v4](https://tailwindcss.com). Deployed on [Vercel](https://vercel.com).

## Stack

| Layer                | Technology                                                              |
| :------------------- | :---------------------------------------------------------------------- |
| Framework            | Astro 7 + MDX + Sitemap + `@astrojs/vercel` (`staticHeaders`)           |
| Styling              | Tailwind CSS v4 + `@tailwindcss/typography`                             |
| Data Viz             | Build-time static SVG + `d3-geo` / `us-atlas` / `topojson-client`       |
| Analytics            | Vercel Analytics + Speed Insights                                       |
| Testing & Audits     | Vitest + Playwright + `@axe-core/playwright` + Argos + Lighthouse CI    |
| Formal Verification  | Lean 4 (bill splitter rounding & conservation proofs)                   |
| Type-checking        | TypeScript 7.1 (`tsrs`) + `@astrojs/ts-content-mapper`                  |
| Linting & Formatting | Oxlint (`tsrs` type-aware) + Oxfmt (`.astro` + Tailwind sorting) + Knip |
| Package Manager      | pnpm 12.31.0                                                            |
| Node                 | ^26.15.1                                                                |

## Commands

| Command                | Action                                                               |
| :--------------------- | :------------------------------------------------------------------- |
| `pnpm install`         | Install dependencies                                                 |
| `pnpm dev`             | Start local dev server at `localhost:4321`                           |
| `pnpm check`           | Run `astro sync` and `tsrs` (Rust TypeScript 7.1) type-check         |
| `pnpm run audit`       | Check dependencies for high or critical security advisories          |
| `pnpm knip`            | Check for unused files, exports, and dependencies                    |
| `pnpm lint`            | Run type-aware Oxlint checks (backed by `tsrs`)                      |
| `pnpm lint:fix`        | Auto-fix Oxlint issues                                               |
| `pnpm format`          | Format files and sort Tailwind classes with Oxfmt                    |
| `pnpm format:check`    | Verify formatting with Oxfmt                                         |
| `pnpm build`           | Type-check with TypeScript 7.1 and build to `.vercel/output/`        |
| `pnpm preview`         | Preview production build locally                                     |
| `pnpm test`            | Run Vitest unit tests and build/CSP validation                       |
| `pnpm test:unit`       | Run fast Vitest unit tests only (skips full production build check)  |
| `pnpm test:coverage`   | Run Vitest unit tests with V8 coverage and build/CSP validation      |
| `pnpm test:e2e`        | Build with deterministic Glass fixtures and run Playwright/Axe/Argos |
| `pnpm test:e2e:only`   | Run Playwright E2E/visual suite against an existing production build |
| `pnpm lighthouse`      | Build with deterministic Glass fixtures and run Lighthouse CI        |
| `pnpm lighthouse:only` | Run Lighthouse CI against an existing production build               |

## Project Structure

```
.agents/               # Workspace agent plugins (zero-dependency TypeScript 7.1 `tsrs` LSP MCP server & rules)
.github/               # CI (audit, lint, coverage, cross-browser E2E, Lighthouse), scheduled audit, Dependabot, bundle size, Argos, Lean 4, CodeQL, Glass rebuild
docs/                  # Deep-dive architecture, styling, testing, and CI reference docs
e2e/                   # Local static server, Playwright/Axe/Argos specs, and deterministic fixtures
patches/               # pnpm patches for third-party packages
proofs/                # Lean 4 formal verification proofs for bill splitter math
public/                # Static assets served verbatim (favicon)
src/
├── components/        # Shared Astro UI, gallery, lightbox, and static SVG chart/map components
├── content/           # Astro Content Collections (Markdown/MDX journal entries)
├── data/              # Static datasets powering journal visualizations
├── fixtures/          # Deterministic local photo fixtures for E2E & Lighthouse builds
├── layouts/           # Root HTML layout (nav, theme/contrast toggles, metadata, analytics)
├── lib/               # Build-time loaders and site-wide helpers (Glass, journal, weather, theme)
├── pages/             # File-based routes (/, /photos, /journal, /tools, /404, /robots.txt)
├── styles/            # Tailwind v4 OKLCH themes and route-scoped journal typography
└── tools/             # Client-side utilities (bill splitter, image compressor, JWT, diff, URL/Base64) & storage
tests/                 # Vitest unit tests and end-to-end build/CSP verification
```
