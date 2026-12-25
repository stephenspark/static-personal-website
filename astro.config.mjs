import { defineConfig, fontProviders } from "astro/config";
import mdx from "@astrojs/mdx";
import { napiImageService } from "@astrojs/image-napi";

import tailwindcss from "@tailwindcss/vite";

// https://astro.build/config
export default defineConfig({
  integrations: [mdx()],
  fonts: [
    {
      provider: fontProviders.google(),
      name: "Plus Jakarta Sans",
      cssVariable: "--font-sans-face",
      weights: [400, 500, 600, 700],
      styles: ["normal"],
    },
    {
      provider: fontProviders.google(),
      name: "JetBrains Mono",
      cssVariable: "--font-mono-face",
      weights: [400, 500],
      styles: ["normal"],
    },
  ],
  image: {
    service: napiImageService(),
    domains: [
      "stephen-park-personal-website-public.s3.amazonaws.com",
      "cdn.glass.photo",
    ],
  },
  vite: {
    plugins: [tailwindcss()],
    build: {
      // Prevent Vite 8 / Rolldown from attempting to bundle @napi-rs/image's native .node binary
      rolldownOptions: {
        external: ["@napi-rs/image", /^@napi-rs\/image-/],
      },
    },
  },
});
