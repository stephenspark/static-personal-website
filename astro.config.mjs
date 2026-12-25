import { defineConfig, fontProviders } from "astro/config";

import tailwindcss from "@tailwindcss/vite";

// https://astro.build/config
export default defineConfig({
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
    domains: [
      "stephen-park-personal-website-public.s3.amazonaws.com",
      "cdn.glass.photo",
    ],
  },
  vite: {
    plugins: [tailwindcss()],
  },
});
