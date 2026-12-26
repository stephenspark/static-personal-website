import { defineConfig, fontProviders } from "astro/config";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";
import vercel from "@astrojs/vercel";
import { napiImageService } from "@astrojs/image-napi";

import tailwindcss from "@tailwindcss/vite";

// https://astro.build/config
export default defineConfig({
  site: "https://www.stephenpark.dev",
  adapter: vercel({
    staticHeaders: true,
  }),
  prefetch: {
    prefetchAll: true,
  },
  markdown: {
    syntaxHighlight: "prism",
  },
  security: {
    csp: {
      algorithm: "SHA-256",
      directives: [
        "default-src 'self'",
        "img-src 'self' data: blob:",
        "font-src 'self'",
        "connect-src 'self' https://api.open-meteo.com",
        "frame-src 'none'",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "object-src 'none'",
        "form-action 'self'",
        "upgrade-insecure-requests",
      ],
      scriptDirective: {
        resources: ["'self'"],
      },
      styleDirective: {
        resources: [
          { resource: "'self'", kind: "element" },
          { resource: "'unsafe-inline'", kind: "attribute" },
        ],
      },
    },
  },
  integrations: [mdx(), sitemap()],
  fonts: [
    {
      provider: fontProviders.google(),
      name: "Plus Jakarta Sans",
      cssVariable: "--font-sans-face",
      weights: ["400 700"],
      styles: ["normal"],
      fallbacks: ["sans-serif"],
    },
    {
      provider: fontProviders.google(),
      name: "JetBrains Mono",
      cssVariable: "--font-mono-face",
      weights: ["400 500"],
      styles: ["normal"],
      fallbacks: ["monospace"],
    },
  ],
  image: {
    service: napiImageService(),
    domains: ["stephen-park-personal-website-public.s3.amazonaws.com", "cdn.glass.photo"],
  },
  vite: {
    plugins: [tailwindcss()],
    build: {
      cssTarget: ["chrome111", "edge111", "firefox114", "safari16.4", "ios16.4"],
      // Prevent Vite 8 / Rolldown from attempting to bundle @napi-rs/image's native .node binary
      rolldownOptions: {
        external: ["@napi-rs/image", /^@napi-rs\/image-/],
      },
    },
  },
});
