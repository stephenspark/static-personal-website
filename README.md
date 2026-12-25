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
│   ├── Icon.astro              # Shared inline SVG UI icons
│   ├── LocationStatus.astro    # Location label, live clock, and weather toggle
│   ├── PhotoGallery.astro      # Lens filters and row-first masonry gallery
│   ├── PhotoLightbox.astro     # Native <dialog> lightbox with progressive loading
│   ├── PhotosUnavailable.astro # Glass sync unavailable fallback state
│   └── ScrollToTop.astro       # Floating back-to-top button for long pages
├── layouts/
│   └── Layout.astro            # Root layout: theme toggle, meta, analytics
├── lib/
│   ├── glass.ts                # Build-time Glass profile photo loader
│   └── weather.ts              # Client-side Open-Meteo weather helper
├── pages/
│   ├── 404.astro               # Custom 404 page
│   ├── index.astro             # Homepage
│   └── photos.astro            # Photography gallery
└── styles/
    └── global.css              # Tailwind + DaisyUI config, animations
public/
└── favicon.svg
```
