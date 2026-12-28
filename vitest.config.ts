import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary", "json", "html"],
      reportOnFailure: true,
      include: ["src/lib/**/*.ts", "src/tools/**/*.ts"],
      exclude: [
        "src/lib/theme-init.ts",
        "src/lib/glass-fixture.ts",
        "src/lib/chart-tooltips.ts",
        "src/tools/**/controller.ts",
        "src/tools/**/worker.ts",
        "src/tools/shared/**",
      ],
    },
  },
});
