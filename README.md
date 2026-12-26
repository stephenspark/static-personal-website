# stephen-park.dev

Personal website for Stephen Park — Senior Software Engineer based in Seattle, WA.

Built with [Astro](https://astro.build) and [Tailwind CSS v4](https://tailwindcss.com). Deployed on [Vercel](https://vercel.com).

## Stack

| Layer                | Technology                                                       |
| :------------------- | :--------------------------------------------------------------- |
| Framework            | Astro 7 + MDX + Sitemap + `@astrojs/vercel` (`staticHeaders`)    |
| Styling              | Tailwind CSS v4 + `@tailwindcss/typography`                      |
| Data Viz             | Observable Plot + `us-atlas` / `topojson-client`                 |
| Analytics            | Vercel Analytics + Speed Insights                                |
| Testing              | Vitest                                                           |
| Type-checking        | TypeScript 7.1 (`tsrs`) + `@astrojs/ts-content-mapper`           |
| Linting & Formatting | Oxlint (`tsrs` type-aware) + Oxfmt (`.astro` + Tailwind sorting) |
| Package Manager      | pnpm 12.30.1                                                     |
| Node                 | ^26.15.1                                                         |

## Commands

| Command             | Action                                                       |
| :------------------ | :----------------------------------------------------------- |
| `pnpm install`      | Install dependencies                                         |
| `pnpm dev`          | Start local dev server at `localhost:4321`                   |
| `pnpm check`        | Run `astro sync` and `tsrs` (Rust TypeScript 7.1) type-check |
| `pnpm lint`         | Run type-aware Oxlint checks (backed by `tsrs`)              |
| `pnpm lint:fix`     | Auto-fix Oxlint issues                                       |
| `pnpm format`       | Format files and sort Tailwind classes with Oxfmt            |
| `pnpm format:check` | Verify formatting with Oxfmt                                 |
| `pnpm build`        | Type-check with TypeScript 7.1 and build                     |
| `pnpm preview`      | Preview production build locally                             |
| `pnpm test`         | Run Vitest unit tests and build validation                   |

## Project Structure

```
src/
├── components/
│   ├── BarChart.astro          # Reusable Observable Plot SVG horizontal bar chart
│   ├── Icon.astro              # Shared inline SVG UI icons
│   ├── JournalToc.astro        # Responsive inline & sticky margin TOC for journal posts
│   ├── LineChart.astro         # Reusable Observable Plot SVG line/area chart
│   ├── LocationStatus.astro    # Location label, live clock, and weather toggle
│   ├── PhotoGallery.astro      # Lens filters and row-first masonry gallery
│   ├── PhotoLightbox.astro     # Native <dialog> lightbox with progressive loading
│   ├── PhotosUnavailable.astro # Glass sync unavailable fallback state
│   ├── ProseH2.astro           # MDX h2 component with clickable # anchor link
│   ├── ProseH3.astro           # MDX h3 component with clickable # anchor link
│   ├── ScrollToTop.astro       # Floating back-to-top button for long pages
│   └── UsDotMap.astro          # Reusable Observable Plot U.S. Albers dot map
├── content/
│   └── journal/                # Markdown/MDX journal entries (.md, .mdx)
├── data/
│   └── us-climbing-gyms.json   # Deduplicated OpenStreetMap U.S. climbing gyms
├── layouts/
│   └── Layout.astro            # Root layout: nav, theme/contrast toggles, meta, analytics
├── lib/
│   ├── glass.ts                # Build-time Glass profile photo loader
│   ├── journal.ts              # Journal sorting, transitions, TOC, date & reading-time helpers
│   ├── json.ts                 # Safe JSON serializer for embedded script tags
│   ├── theme-init.ts           # Inline FOUC-prevention theme/contrast script + SHA-256 hash
│   └── weather.ts              # Client-side Open-Meteo weather helper
├── pages/
│   ├── journal/
│   │   ├── index.astro         # Journal index page
│   │   └── [slug].astro        # Journal entry page
│   ├── 404.astro               # Custom 404 page
│   ├── index.astro             # Homepage
│   ├── photos.astro            # Photography gallery
│   └── robots.txt.ts           # Dynamic robots.txt referencing sitemap-index.xml
├── content.config.ts           # Astro Content Collections schema
└── styles/
    ├── global.css              # Tailwind v4 OKLCH themes, high-contrast rules, animations
    └── journal.css             # Route-scoped @tailwindcss/typography & journal prose styles
public/
└── favicon.svg
tests/
├── build.test.ts               # End-to-end build + per-route hashed CSP verification
├── glass.test.ts               # Glass profile parser and EXIF helpers
├── journal.test.ts             # Journal filtering, UTC dates, reading time
├── json.test.ts                # Safe JSON script serialization checks
├── vercel-config.test.ts       # Baseline vercel.json security headers verification
└── weather.test.ts             # Open-Meteo client and WMO code mapping
.github/workflows/
├── ci.yml                      # Push/PR lint, format, type-check, Vitest, and build verification
├── codeql.yml                  # Weekly + push/PR CodeQL analysis
└── rebuild-photos.yml          # Daily Vercel deploy hook for Glass photo sync
.oxfmtrc.json                   # Oxfmt config (.astro + Tailwind v4 class sorting)
.oxlintrc.json                  # Oxlint config (type-aware via tsrs)
vercel.json                     # Baseline security headers (CSP generated by Astro)
```
