# stephen-park.dev

Personal website for Stephen Park — Senior Software Engineer based in Seattle, WA.

Built with [Astro](https://astro.build) and [Tailwind CSS v4](https://tailwindcss.com). Deployed on [Vercel](https://vercel.com).

## Stack

| Layer                | Technology                                                              |
| :------------------- | :---------------------------------------------------------------------- |
| Framework            | Astro 7 + MDX + Sitemap + `@astrojs/vercel` (`staticHeaders`)           |
| Styling              | Tailwind CSS v4 + `@tailwindcss/typography`                             |
| Data Viz             | Observable Plot + `us-atlas` / `topojson-client`                        |
| Analytics            | Vercel Analytics + Speed Insights                                       |
| Testing & Audits     | Vitest + Playwright + `@axe-core/playwright` + Argos + Lighthouse CI    |
| Type-checking        | TypeScript 7.1 (`tsrs`) + `@astrojs/ts-content-mapper`                  |
| Linting & Formatting | Oxlint (`tsrs` type-aware) + Oxfmt (`.astro` + Tailwind sorting) + Knip |
| Package Manager      | pnpm 12.30.1                                                            |
| Node                 | ^26.15.1                                                                |

## Commands

| Command                | Action                                                               |
| :--------------------- | :------------------------------------------------------------------- |
| `pnpm install`         | Install dependencies                                                 |
| `pnpm dev`             | Start local dev server at `localhost:4321`                           |
| `pnpm check`           | Run `astro sync` and `tsrs` (Rust TypeScript 7.1) type-check         |
| `pnpm knip`            | Check for unused files, exports, and dependencies                    |
| `pnpm lint`            | Run type-aware Oxlint checks (backed by `tsrs`)                      |
| `pnpm lint:fix`        | Auto-fix Oxlint issues                                               |
| `pnpm format`          | Format files and sort Tailwind classes with Oxfmt                    |
| `pnpm format:check`    | Verify formatting with Oxfmt                                         |
| `pnpm build`           | Type-check with TypeScript 7.1 and build to `.vercel/output/`        |
| `pnpm preview`         | Preview production build locally                                     |
| `pnpm test`            | Run Vitest unit tests and build/CSP validation                       |
| `pnpm test:e2e`        | Build with deterministic Glass fixtures and run Playwright/Axe/Argos |
| `pnpm test:e2e:only`   | Run Playwright E2E/visual suite against an existing production build |
| `pnpm lighthouse`      | Build with deterministic Glass fixtures and run Lighthouse CI        |
| `pnpm lighthouse:only` | Run Lighthouse CI against an existing production build               |

## Project Structure

```
.github/               # CI (lint, test, E2E, Lighthouse), CodeQL, and daily Glass rebuild workflows
e2e/                   # Local static server, Playwright/Axe/Argos specs, and deterministic fixtures
patches/               # pnpm patches for third-party packages
public/                # Static assets served verbatim (favicon)
src/
├── components/        # Shared Astro UI, gallery, lightbox, and Observable Plot components
├── content/           # Astro Content Collections (Markdown/MDX journal entries)
├── data/              # Static datasets powering journal visualizations
├── fixtures/          # Deterministic local photo fixtures for E2E & Lighthouse builds
├── layouts/           # Root HTML layout (nav, theme/contrast toggles, metadata, analytics)
├── lib/               # Build-time loaders and client/shared helpers (Glass, journal, weather, theme)
├── pages/             # File-based routes (/, /photos, /journal, /404, /robots.txt)
└── styles/            # Tailwind v4 OKLCH themes and route-scoped journal typography
tests/                 # Vitest unit tests and end-to-end build/CSP verification
.lighthouserc.cjs      # Lighthouse CI routes, budgets, and local server config
.oxfmtrc.json          # Oxfmt config (.astro + Tailwind v4 class sorting)
.oxlintrc.json         # Oxlint config (type-aware via tsrs + vitest/node overrides)
astro.config.mjs       # Astro 7 config (Vercel staticHeaders, strict SHA-256 CSP, fonts, NAPI images)
knip.json              # Knip dead-code and unused-dependency config
playwright.config.ts   # Playwright & Argos CI configuration (desktop + mobile)
pnpm-workspace.yaml    # pnpm shell emulator, security overrides, and patches
tsconfig.json          # Strict Astro TypeScript config with @astrojs/ts-content-mapper
vercel.json            # Baseline security headers (per-route CSP emitted by Astro)
vitest.config.ts       # Vitest test runner configuration
```
