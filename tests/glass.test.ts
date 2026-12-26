import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_PROMINENT_COLOR,
  formatExifParts,
  formatLensName,
  formatTakenDate,
  getGlassPhotos,
  getLightboxTargetWidth,
  getPinnedGlassPhotos,
  parseGalleryPhotosFromHtml,
  planPhotoWidths,
  sanitizeGlassColor,
  sanitizeGlassImageUrl,
  sanitizeGlassShareUrl,
  selectGalleryPhotos,
  selectLightboxSource,
  type RawGlassPost,
} from "../src/lib/glass";

function makePost(id: string, overrides: Partial<RawGlassPost> = {}): RawGlassPost {
  return {
    friendly_id: id,
    description: `Photo ${id}`,
    share_url: `https://glass.photo/stephen-park/${id}`,
    width: 4000,
    height: 6000,
    prominent_color: "123456",
    is_pinned: false,
    image2048x2048: `https://cdn.glass.photo/${id}/2048`,
    exif: {
      camera: "Fujifilm X-S20",
      lens: "Sigma 23mm F1.4 DC DN | Contemporary",
      focal_length: "23mm (35mm)",
      aperture: "ƒ/2.0",
      exposure_time: "1/500s",
      iso: "160",
      date_time_original: "2026-01-15T10:00:00Z",
    },
    ...overrides,
  };
}

function wrapInGlassHtml(posts: RawGlassPost[]): string {
  const payload = {
    props: {
      pageProps: {
        fallbackData: {
          posts: {
            data: posts,
          },
        },
      },
    },
  };
  return `<!doctype html><html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(payload)}</script></body></html>`;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("selectGalleryPhotos", () => {
  it("selects all pinned photos first followed by up to latestCount non-pinned photos", () => {
    const posts: RawGlassPost[] = [
      makePost("pinned-1", { is_pinned: true }),
      makePost("pinned-2", { is_pinned: true }),
      makePost("latest-1", { is_pinned: false }),
      makePost("latest-2", { is_pinned: false }),
      makePost("latest-3", { is_pinned: false }),
      makePost("latest-4", { is_pinned: false }),
    ];

    const result = selectGalleryPhotos(posts, 2);

    expect(result.map((p) => p.id)).toEqual(["pinned-1", "pinned-2", "latest-1", "latest-2"]);
    expect(result.map((p) => p.isPinned)).toEqual([true, true, false, false]);
  });

  it("includes all pinned and all non-pinned posts up to Glass's payload cap when latestCount is omitted", () => {
    const posts: RawGlassPost[] = [
      ...Array.from({ length: 9 }, (_, i) => makePost(`p-${i + 1}`, { is_pinned: true })),
      ...Array.from({ length: 41 }, (_, i) => makePost(`l-${i + 1}`, { is_pinned: false })),
    ];

    const result = selectGalleryPhotos(posts);

    expect(result).toHaveLength(50);
    expect(result.slice(0, 9).every((p) => p.isPinned)).toBe(true);
    expect(result.slice(9).every((p) => !p.isPinned)).toBe(true);
    expect(result[9]?.id).toBe("l-1");
    expect(result[49]?.id).toBe("l-41");
  });

  it("orders non-pinned photos newest-first by created_at when timestamps are present", () => {
    const posts: RawGlassPost[] = [
      makePost("pinned-1", {
        is_pinned: true,
        created_at: "2024-01-01T00:00:00Z",
      }),
      makePost("older", {
        is_pinned: false,
        created_at: "2025-01-01T00:00:00Z",
      }),
      makePost("newest", {
        is_pinned: false,
        created_at: "2026-03-01T00:00:00Z",
      }),
      makePost("middle", {
        is_pinned: false,
        created_at: "2025-09-01T00:00:00Z",
      }),
    ];

    const result = selectGalleryPhotos(posts, 2);

    expect(result.map((p) => p.id)).toEqual(["pinned-1", "newest", "middle"]);
    expect(result.map((p) => p.isPinned)).toEqual([true, false, false]);
  });

  it("deduplicates IDs across pinned and non-pinned posts without consuming latest slots", () => {
    const posts: RawGlassPost[] = [
      makePost("dup-pinned", { is_pinned: false }),
      makePost("dup-pinned", { is_pinned: true }),
      makePost("dup-pinned", { is_pinned: true }),
      makePost("latest-1", { is_pinned: false }),
      makePost("latest-1", { is_pinned: false }),
      makePost("latest-2", { is_pinned: false }),
      makePost("latest-3", { is_pinned: false }),
    ];

    const result = selectGalleryPhotos(posts, 2);

    expect(result.map((p) => p.id)).toEqual(["dup-pinned", "latest-1", "latest-2"]);
    expect(result.map((p) => p.isPinned)).toEqual([true, false, false]);
  });

  it("returns only pinned photos when latestCount is 0 or negative", () => {
    const posts: RawGlassPost[] = [
      makePost("pinned-1", { is_pinned: true }),
      makePost("latest-1", { is_pinned: false }),
    ];

    expect(selectGalleryPhotos(posts, 0).map((p) => p.id)).toEqual(["pinned-1"]);
    expect(selectGalleryPhotos(posts, -3).map((p) => p.id)).toEqual(["pinned-1"]);
  });

  it("skips malformed posts and normalizes color/image fallbacks", () => {
    const posts: RawGlassPost[] = [
      { friendly_id: "missing-image", width: 1000, height: 1000, is_pinned: true },
      {
        friendly_id: "missing-dims",
        image2048x2048: "https://cdn.glass.photo/x",
        is_pinned: false,
      },
      makePost("fallback-img", {
        is_pinned: false,
        prominent_color: undefined,
        image2048x2048: undefined,
        image1656x0: "https://cdn.glass.photo/fallback/1656",
      }),
    ];

    const result = selectGalleryPhotos(posts, 3);

    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe("fallback-img");
    expect(result[0]?.imageUrl).toBe("https://cdn.glass.photo/fallback/1656");
    expect(result[0]?.prominentColor).toBe("#262626");
    expect(result[0]?.isPinned).toBe(false);
  });
});

describe("parseGalleryPhotosFromHtml", () => {
  it("parses __NEXT_DATA__ and selects pinned + latest photos", () => {
    const html = wrapInGlassHtml([
      makePost("p-1", { is_pinned: true }),
      makePost("l-1", { is_pinned: false }),
      makePost("l-2", { is_pinned: false }),
      makePost("l-3", { is_pinned: false }),
    ]);

    const result = parseGalleryPhotosFromHtml(html, 2);

    expect(result.map((p) => p.id)).toEqual(["p-1", "l-1", "l-2"]);
    expect(result.map((p) => p.isPinned)).toEqual([true, false, false]);
  });

  it("throws when __NEXT_DATA__ script is missing", () => {
    expect(() => parseGalleryPhotosFromHtml("<html></html>")).toThrow(/__NEXT_DATA__/);
  });

  it("throws when Glass payload shape is unexpected", () => {
    const html = `<script id="__NEXT_DATA__">{"props":{}}</script>`;
    expect(() => parseGalleryPhotosFromHtml(html)).toThrow(/payload shape/i);
  });
});

describe("getGlassPhotos and fallback behavior", () => {
  it("returns live parsed photos when Glass fetch succeeds", async () => {
    const html = wrapInGlassHtml([
      makePost("live-p1", { is_pinned: true }),
      makePost("live-l1", { is_pinned: false }),
      makePost("live-l2", { is_pinned: false }),
    ]);

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => html,
      }),
    );

    const photos = await getGlassPhotos(1);
    expect(photos.map((p) => p.id)).toEqual(["live-p1", "live-l1"]);
    expect(photos.map((p) => p.isPinned)).toEqual([true, false]);

    const pinnedOnly = await getPinnedGlassPhotos();
    expect(pinnedOnly.map((p) => p.id)).toEqual(["live-p1"]);
    expect(pinnedOnly.every((p) => p.isPinned)).toBe(true);
  });

  it("returns an empty array on network error instead of a stale fixture", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network unreachable")));

    const photos = await getGlassPhotos();

    expect(warnSpy).toHaveBeenCalledOnce();
    expect(photos).toEqual([]);
  });

  it("returns an empty array on non-OK HTTP status or empty payload", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        text: async () => "Service Unavailable",
      }),
    );

    const photos = await getGlassPhotos();
    expect(warnSpy).toHaveBeenCalledOnce();
    expect(photos).toEqual([]);

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => wrapInGlassHtml([]),
      }),
    );

    const emptyFallback = await getGlassPhotos();
    expect(warnSpy).toHaveBeenCalledTimes(2);
    expect(emptyFallback).toEqual([]);
  });
});

describe("EXIF formatting helpers", () => {
  it("formats lens names, dates, and combined EXIF parts", () => {
    expect(formatLensName("Sigma 56mm F1.4 DC DN | Contemporary")).toBe("Sigma 56mm f/1.4");
    expect(formatLensName("Fujifilm XF18-55mmF2.8-4 R LM OIS")).toBe("XF18-55mm f/2.8-4");
    expect(formatTakenDate("2025-11-02T14:46:18Z")).toBe("Nov 2025");
    expect(formatTakenDate("not-a-date")).toBe("");
    expect(
      formatExifParts({
        camera: "Fujifilm X-S20",
        lens: "Sigma 23mm F1.4 DC DN | Contemporary",
        focalLength: "23mm (35mm)",
        aperture: "ƒ/2.0",
        exposureTime: "1/500s",
        iso: "160",
        dateTaken: "2026-01-15T10:00:00Z",
      }),
    ).toEqual(["Fujifilm X-S20", "Sigma 23mm f/1.4", "ƒ/2.0", "1/500s", "ISO 160", "Jan 2026"]);
  });
});

describe("Glass input sanitization", () => {
  it("validates prominent colors as 3- or 6-digit hex and blocks CSS injection", () => {
    expect(sanitizeGlassColor("12AB34")).toBe("#12ab34");
    expect(sanitizeGlassColor("#abc")).toBe("#abc");
    expect(sanitizeGlassColor("  #00ff88  ")).toBe("#00ff88");
    expect(sanitizeGlassColor("123456; background-image: url(https://evil.example/x)")).toBe(
      DEFAULT_PROMINENT_COLOR,
    );
    expect(sanitizeGlassColor("red")).toBe(DEFAULT_PROMINENT_COLOR);
    expect(sanitizeGlassColor("#12345")).toBe(DEFAULT_PROMINENT_COLOR);
    expect(sanitizeGlassColor("")).toBe(DEFAULT_PROMINENT_COLOR);
    expect(sanitizeGlassColor(undefined)).toBe(DEFAULT_PROMINENT_COLOR);
  });

  it("restricts share URLs to https://glass.photo and falls back with encoded friendlyId", () => {
    expect(sanitizeGlassShareUrl("https://glass.photo/stephen-park/abc", "abc")).toBe(
      "https://glass.photo/stephen-park/abc",
    );
    expect(sanitizeGlassShareUrl("https://www.glass.photo/stephen-park/abc", "abc")).toBe(
      "https://www.glass.photo/stephen-park/abc",
    );
    expect(sanitizeGlassShareUrl("javascript:alert(1)", "abc")).toBe(
      "https://glass.photo/stephen-park/abc",
    );
    expect(sanitizeGlassShareUrl("data:text/html,<script>alert(1)</script>", "abc")).toBe(
      "https://glass.photo/stephen-park/abc",
    );
    expect(sanitizeGlassShareUrl("http://glass.photo/stephen-park/abc", "abc")).toBe(
      "https://glass.photo/stephen-park/abc",
    );
    expect(sanitizeGlassShareUrl("https://evil.example/stephen-park/abc", "abc")).toBe(
      "https://glass.photo/stephen-park/abc",
    );
    expect(sanitizeGlassShareUrl("https://user:pass@glass.photo/stephen-park/abc", "abc")).toBe(
      "https://glass.photo/stephen-park/abc",
    );
    expect(sanitizeGlassShareUrl(undefined, "a/b?c=1#d")).toBe(
      "https://glass.photo/stephen-park/a%2Fb%3Fc%3D1%23d",
    );
  });

  it("validates Glass image URLs and drops posts with malicious or invalid image/dimension fields", () => {
    expect(sanitizeGlassImageUrl("https://cdn.glass.photo/abc/2048")).toBe(
      "https://cdn.glass.photo/abc/2048",
    );
    expect(sanitizeGlassImageUrl("http://cdn.glass.photo/abc/2048")).toBeNull();
    expect(sanitizeGlassImageUrl("https://evil.example/abc.jpg")).toBeNull();
    expect(sanitizeGlassImageUrl("javascript:alert(1)")).toBeNull();

    const posts: RawGlassPost[] = [
      makePost("bad-img", {
        image2048x2048: "https://evil.example/x.jpg",
        image1656x0: undefined,
        image828x0: undefined,
      }),
      makePost("bad-dims", { width: -100, height: 200 }),
      makePost("sanitized", {
        prominent_color: "000; position: fixed",
        share_url: "javascript:alert(1)",
        image2048x2048: "https://evil.example/x.jpg",
        image1656x0: "https://cdn.glass.photo/sanitized/1656",
      }),
    ];

    const result = selectGalleryPhotos(posts);
    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe("sanitized");
    expect(result[0]?.prominentColor).toBe(DEFAULT_PROMINENT_COLOR);
    expect(result[0]?.shareUrl).toBe("https://glass.photo/stephen-park/sanitized");
    expect(result[0]?.imageUrl).toBe("https://cdn.glass.photo/sanitized/1656");
  });
});

describe("Responsive photo width planning and lightbox source selection", () => {
  it("plans capped thumbnail and lightbox widths for landscape, portrait, square, and small photos", () => {
    const landscape = planPhotoWidths(6000, 4000);
    expect(landscape.thumbWidths).toEqual([320, 640, 960]);
    expect(landscape.lightboxWidths).toEqual([320, 640, 960, 1600]);
    expect(landscape.defaultThumbWidth).toBe(640);
    expect(landscape.fullWidth).toBe(1600);

    const portrait = planPhotoWidths(4000, 6000);
    expect(portrait.thumbWidths).toEqual([320, 640, 1067]);
    expect(portrait.lightboxWidths).toEqual([320, 640, 1067]);
    expect(portrait.defaultThumbWidth).toBe(640);
    expect(portrait.fullWidth).toBe(1067);

    const tall = planPhotoWidths(2250, 4000);
    expect(tall.thumbWidths).toEqual([320, 640, 900]);
    expect(tall.lightboxWidths).toEqual([320, 640, 900]);
    expect(tall.fullWidth).toBe(900);

    const small = planPhotoWidths(500, 500);
    expect(small.thumbWidths).toEqual([320, 500]);
    expect(small.lightboxWidths).toEqual([320, 500]);
    expect(small.defaultThumbWidth).toBe(500);
  });

  it("selects viewport-sized lightbox sources without over-fetching full resolution", () => {
    const portraitSources = [
      { src: "/320.webp", width: 320 },
      { src: "/640.webp", width: 640 },
      { src: "/1067.webp", width: 1067 },
    ];
    const landscapeSources = [
      { src: "/320.webp", width: 320 },
      { src: "/640.webp", width: 640 },
      { src: "/960.webp", width: 960 },
      { src: "/1600.webp", width: 1600 },
    ];

    // 1x desktop (1440x900): portrait renders ~450px wide -> 640w, landscape ~1012px -> 960w
    expect(
      selectLightboxSource(portraitSources, getLightboxTargetWidth(1067, 1600, 1440, 900, 1))?.src,
    ).toBe("/640.webp");
    expect(
      selectLightboxSource(landscapeSources, getLightboxTargetWidth(1600, 1067, 1440, 900, 1))?.src,
    ).toBe("/960.webp");

    // 2x Retina desktop (1440x900): portrait renders 900 device px -> 1067w, landscape -> 1600w
    expect(
      selectLightboxSource(portraitSources, getLightboxTargetWidth(1067, 1600, 1440, 900, 2))?.src,
    ).toBe("/1067.webp");
    expect(
      selectLightboxSource(landscapeSources, getLightboxTargetWidth(1600, 1067, 1440, 900, 2))?.src,
    ).toBe("/1600.webp");

    // 2x/3x mobile (390x844, DPR capped at 2): renders 686 device px -> reuses 640w thumbnail
    expect(
      selectLightboxSource(portraitSources, getLightboxTargetWidth(1067, 1600, 390, 844, 3))?.src,
    ).toBe("/640.webp");
    expect(
      selectLightboxSource(landscapeSources, getLightboxTargetWidth(1600, 1067, 390, 844, 2))?.src,
    ).toBe("/640.webp");
  });
});
