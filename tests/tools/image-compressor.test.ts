import { describe, expect, test } from "vitest";
import {
  buildOutputFilename,
  computeCompressionSavings,
  computeTargetDimensions,
  formatFileSize,
  formatShortLabel,
  MAX_BATCH_IMAGES,
  MAX_CANVAS_EDGE,
  MAX_IMAGE_FILE_BYTES,
  MAX_IMAGE_PIXELS,
  summarizeBatchSavings,
  validateImageDimensions,
  validateImageFile,
} from "../../src/tools/image-compressor/engine";
import {
  buildZipBytes,
  crc32,
  createZipFromBlobs,
  dedupeZipEntryNames,
} from "../../src/tools/image-compressor/zip";

describe("image-compressor engine", () => {
  test("validates file MIME type, empty files, and 50 MB size guardrail", () => {
    expect(validateImageFile(1024, "image/png")).toBeNull();
    expect(validateImageFile(MAX_IMAGE_FILE_BYTES, "image/webp")).toBeNull();

    expect(validateImageFile(1024, "image/svg+xml")).toContain("raster image");
    expect(validateImageFile(1024, "application/pdf")).toContain("raster image");
    expect(validateImageFile(0, "image/png")).toContain("empty");
    expect(validateImageFile(MAX_IMAGE_FILE_BYTES + 1, "image/jpeg")).toContain("50.00 MB");
    expect(validateImageFile(100 * 1024 * 1024 * 1024, "image/png")).toContain("100.00 GB");
  });

  test("rejects pixel decompression bombs (>50 MP) and oversized edges (>16,384px)", () => {
    expect(validateImageDimensions(6000, 4000)).toBeNull(); // 24 MP
    expect(validateImageDimensions(10_000, 5_000)).toBeNull(); // 50 MP exact

    expect(validateImageDimensions(10_000, 6_000)).toContain("50 MP"); // 60 MP
    expect(validateImageDimensions(MAX_CANVAS_EDGE + 1, 100)).toContain("16,384px");
    expect(validateImageDimensions(0, 100)).toContain("invalid dimensions");
  });

  test("computes aspect-preserving target dimensions, respects allowUpscale, and caps output pixels", () => {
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

    // Exact dimensions exceeding 50 MP are scaled down to stay inside browser memory budget
    const capped = computeTargetDimensions({
      srcWidth: 1600,
      srcHeight: 1200,
      mode: "exact",
      maxWidth: 1600,
      maxHeight: 1200,
      exactWidth: 16_000,
      exactHeight: 16_000,
      allowUpscale: true,
    });
    expect(capped.width * capped.height).toBeLessThanOrEqual(MAX_IMAGE_PIXELS);
    expect(capped.resized).toBe(true);
  });

  test("formats byte sizes and computes compression savings accurately", () => {
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(2048)).toBe("2.0 KB");
    expect(formatFileSize(1_572_864)).toBe("1.50 MB");
    expect(formatFileSize(2 * 1024 * 1024 * 1024)).toBe("2.00 GB");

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
    expect(MAX_BATCH_IMAGES).toBe(20);
  });

  test("summarizes aggregate batch savings across multiple images", () => {
    const summary = summarizeBatchSavings([
      { originalBytes: 100_000, outputBytes: 40_000 },
      { originalBytes: 200_000, outputBytes: 50_000 },
    ]);
    expect(summary.isSmaller).toBe(true);
    expect(summary.deltaBytes).toBe(210_000);
    expect(summary.percent).toBe(70);
  });

  test("builds valid STORE PKZIP archives with CRC-32 checksums and deduplicated filenames", async () => {
    // IEEE 802.3 CRC-32 standard test vector for "123456789" === 0xCBF43926
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);

    expect(dedupeZipEntryNames(["photo.webp", "PHOTO.webp", "photo.webp", "other.jpg"])).toEqual([
      "photo.webp",
      "PHOTO (2).webp",
      "photo (3).webp",
      "other.jpg",
    ]);

    const payloadA = new TextEncoder().encode("alpha-image-bytes");
    const payloadB = new TextEncoder().encode("beta-image-bytes-longer");
    const zipBytes = buildZipBytes(
      [
        { name: "shot.webp", bytes: payloadA },
        { name: "shot.webp", bytes: payloadB },
      ],
      new Date("2026-12-27T12:00:00Z"),
    );

    const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
    // Local file header signature at byte 0
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    // End of Central Directory signature at byte length - 22
    const eocdPos = zipBytes.length - 22;
    expect(view.getUint32(eocdPos, true)).toBe(0x06054b50);
    expect(view.getUint16(eocdPos + 8, true)).toBe(2); // 2 entries
    expect(view.getUint16(eocdPos + 10, true)).toBe(2);

    const centralOffset = view.getUint32(eocdPos + 16, true);
    expect(view.getUint32(centralOffset, true)).toBe(0x02014b50);

    const zipBlob = await createZipFromBlobs([
      { name: "a.webp", blob: new Blob([payloadA], { type: "image/webp" }) },
      { name: "b.webp", blob: new Blob([payloadB], { type: "image/webp" }) },
    ]);
    expect(zipBlob.type).toBe("application/zip");
    expect(zipBlob.size).toBeGreaterThan(payloadA.length + payloadB.length);
  });
});
