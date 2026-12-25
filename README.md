# stephen-park.dev

Personal website for Stephen Park — Senior Software Engineer based in Seattle, WA.

Built with [Astro](https://astro.build), [Tailwind CSS v4](https://tailwindcss.com), and [DaisyUI](https://daisyui.com). Deployed on [Vercel](https://vercel.com).

## Stack

| Layer | Technology |
| :---- | :--------- |
| Framework | Astro 7 |
| Styling | Tailwind CSS v4 + DaisyUI v5 + `@tailwindcss/typography` |
| Analytics | Vercel Analytics + Speed Insights |
| Testing | Vitest |
| Package Manager | pnpm 12.16.1 |
| Node | ^26.13.0 |

## Commands

| Command          | Action                                      |
| :--------------- | :------------------------------------------ |
| `pnpm install`   | Install dependencies                        |
| `pnpm dev`       | Start local dev server at `localhost:4321`  |
| `pnpm build`     | Type-check with `astro check` and build     |
| `pnpm preview`   | Preview production build locally            |
| `pnpm test`      | Run Vitest build validation tests           |

## Project Structure

```
src/
├── components/
│   ├── BarChart.astro          # Reusable Observable Plot SVG horizontal bar chart
│   ├── Icon.astro              # Shared inline SVG UI icons
│   ├── LineChart.astro         # Reusable Observable Plot SVG line/area chart
│   ├── LocationStatus.astro    # Location label, live clock, and weather toggle
│   ├── PhotoGallery.astro      # Lens filters and row-first masonry gallery
│   ├── PhotoLightbox.astro     # Native <dialog> lightbox with progressive loading
│   ├── PhotosUnavailable.astro # Glass sync unavailable fallback state
│   ├── ScrollToTop.astro       # Floating back-to-top button for long pages
│   └── UsDotMap.astro          # Reusable Observable Plot U.S. Albers dot map
├── content/
│   └── journal/                # Markdown/MDX journal entries (.md, .mdx)
├── data/
│   └── us-climbing-gyms.json   # Deduplicated OpenStreetMap U.S. climbing gyms
├── layouts/
│   └── Layout.astro            # Root layout: theme toggle, meta, analytics
├── lib/
│   ├── glass.ts                # Build-time Glass profile photo loader
│   ├── journal.ts              # Journal sorting, date, and reading-time helpers
│   └── weather.ts              # Client-side Open-Meteo weather helper
├── pages/
│   ├── journal/
│   │   ├── index.astro         # Journal index page
│   │   └── [slug].astro        # Journal entry page
│   ├── 404.astro               # Custom 404 page
│   ├── index.astro             # Homepage
│   └── photos.astro            # Photography gallery
├── content.config.ts           # Astro Content Collections schema
└── styles/
    └── global.css              # Tailwind + DaisyUI config, animations
public/
└── favicon.svg
```
