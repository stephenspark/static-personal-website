import { describe, expect, test } from "vitest";
import {
  buildOutputFilename,
  computeCompressionSavings,
  computeTargetDimensions,
  formatFileSize,
  formatShortLabel,
} from "../../src/tools/image-compressor/engine";

describe("image-compressor engine", () => {
  test("computes aspect-preserving target dimensions and respects allowUpscale", () => {
    // Downscale 2000x1000 to max-width 1000 -> 1000x500
    expect(
      computeTargetDimensions({
        srcWidth: 2000,
        srcHeight: 1000,
        mode: "max-width",
        maxWidth: 1000,
        maxHeight: 1000,
        exactWidth: 800,
        exactHeight: 600,
        allowUpscale: false,
      }),
    ).toEqual({ width: 1000, height: 500, resized: true });

    // Prevent upscaling when max-width exceeds source width
    expect(
      computeTargetDimensions({
        srcWidth: 800,
        srcHeight: 600,
        mode: "max-width",
        maxWidth: 1600,
        maxHeight: 1200,
        exactWidth: 800,
        exactHeight: 600,
        allowUpscale: false,
      }),
    ).toEqual({ width: 800, height: 600, resized: false });

    // Upscale when explicitly enabled
    expect(
      computeTargetDimensions({
        srcWidth: 800,
        srcHeight: 600,
        mode: "max-width",
        maxWidth: 1600,
        maxHeight: 1200,
        exactWidth: 800,
        exactHeight: 600,
        allowUpscale: true,
      }),
    ).toEqual({ width: 1600, height: 1200, resized: true });

    // Max-height mode
    expect(
      computeTargetDimensions({
        srcWidth: 1600,
        srcHeight: 1200,
        mode: "max-height",
        maxWidth: 1600,
        maxHeight: 600,
        exactWidth: 800,
        exactHeight: 600,
        allowUpscale: false,
      }),
    ).toEqual({ width: 800, height: 600, resized: true });

    // Exact dimensions mode
    expect(
      computeTargetDimensions({
        srcWidth: 1600,
        srcHeight: 1200,
        mode: "exact",
        maxWidth: 1600,
        maxHeight: 1200,
        exactWidth: 512,
        exactHeight: 512,
        allowUpscale: false,
      }),
    ).toEqual({ width: 512, height: 512, resized: true });

    // Original mode
    expect(
      computeTargetDimensions({
        srcWidth: 1600,
        srcHeight: 1200,
        mode: "original",
        maxWidth: 800,
        maxHeight: 600,
        exactWidth: 512,
        exactHeight: 512,
        allowUpscale: false,
      }),
    ).toEqual({ width: 1600, height: 1200, resized: false });
  });

  test("formats byte sizes and computes compression savings accurately", () => {
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(2048)).toBe("2.0 KB");
    expect(formatFileSize(1_572_864)).toBe("1.50 MB");

    const smaller = computeCompressionSavings(100_000, 25_000);
    expect(smaller.isSmaller).toBe(true);
    expect(smaller.percent).toBe(75);
    expect(smaller.label).toContain("−75%");

    const larger = computeCompressionSavings(100_000, 120_000);
    expect(larger.isSmaller).toBe(false);
    expect(larger.percent).toBe(20);
    expect(larger.label).toBe("+20% larger");
  });

  test("builds sanitized output filenames and format labels", () => {
    expect(buildOutputFilename("vacation.photo.png", "image/webp", true)).toBe(
      "vacation.photo-resized.webp",
    );
    expect(buildOutputFilename("avatar.webp", "image/jpeg", false)).toBe("avatar-compressed.jpg");
    expect(buildOutputFilename("clip.jpg", "image/png", false)).toBe("clip-compressed.png");
    expect(formatShortLabel("image/webp")).toBe("WebP");
    expect(formatShortLabel("image/jpeg")).toBe("JPEG");
    expect(formatShortLabel("image/png")).toBe("PNG");
  });
});
