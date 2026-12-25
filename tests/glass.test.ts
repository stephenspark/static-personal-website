import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_LATEST_PHOTO_COUNT,
  formatExifParts,
  formatLensName,
  formatTakenDate,
  getGlassPhotos,
  getPinnedGlassPhotos,
  parseGalleryPhotosFromHtml,
  selectGalleryPhotos,
  type RawGlassPost,
} from "../src/lib/glass";

function makePost(
  id: string,
  overrides: Partial<RawGlassPost> = {},
): RawGlassPost {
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

    expect(result.map((p) => p.id)).toEqual([
      "pinned-1",
      "pinned-2",
      "latest-1",
      "latest-2",
    ]);
    expect(result.map((p) => p.isPinned)).toEqual([true, true, false, false]);
  });

  it("uses DEFAULT_LATEST_PHOTO_COUNT (6) when latestCount is omitted", () => {
    const posts: RawGlassPost[] = [
      ...Array.from({ length: 9 }, (_, i) =>
        makePost(`p-${i + 1}`, { is_pinned: true }),
      ),
      ...Array.from({ length: 10 }, (_, i) =>
        makePost(`l-${i + 1}`, { is_pinned: false }),
      ),
    ];

    const result = selectGalleryPhotos(posts);

    expect(DEFAULT_LATEST_PHOTO_COUNT).toBe(6);
    expect(result).toHaveLength(15);
    expect(result.slice(0, 9).every((p) => p.isPinned)).toBe(true);
    expect(result.slice(9).every((p) => !p.isPinned)).toBe(true);
    expect(result.slice(9).map((p) => p.id)).toEqual([
      "l-1",
      "l-2",
      "l-3",
      "l-4",
      "l-5",
      "l-6",
    ]);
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

    expect(result.map((p) => p.id)).toEqual([
      "dup-pinned",
      "latest-1",
      "latest-2",
    ]);
    expect(result.map((p) => p.isPinned)).toEqual([true, false, false]);
  });

  it("returns only pinned photos when latestCount is 0 or negative", () => {
    const posts: RawGlassPost[] = [
      makePost("pinned-1", { is_pinned: true }),
      makePost("latest-1", { is_pinned: false }),
    ];

    expect(selectGalleryPhotos(posts, 0).map((p) => p.id)).toEqual([
      "pinned-1",
    ]);
    expect(selectGalleryPhotos(posts, -3).map((p) => p.id)).toEqual([
      "pinned-1",
    ]);
  });

  it("skips malformed posts and normalizes color/image fallbacks", () => {
    const posts: RawGlassPost[] = [
      { friendly_id: "missing-image", width: 1000, height: 1000, is_pinned: true },
      { friendly_id: "missing-dims", image2048x2048: "https://cdn.glass.photo/x", is_pinned: false },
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
    expect(() => parseGalleryPhotosFromHtml("<html></html>")).toThrow(
      /__NEXT_DATA__/,
    );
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

  it("falls back to checked-in snapshot on network error", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("network unreachable")),
    );

    const photos = await getGlassPhotos();

    expect(warnSpy).toHaveBeenCalledOnce();
    expect(photos.length).toBeGreaterThan(0);
    expect(photos.every((p) => typeof p.isPinned === "boolean")).toBe(true);
    expect(photos.every((p) => p.isPinned)).toBe(true);
  });

  it("falls back to checked-in snapshot on non-OK HTTP status or empty payload", async () => {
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
    expect(photos.length).toBeGreaterThan(0);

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
    expect(emptyFallback.length).toBeGreaterThan(0);
  });
});

describe("EXIF formatting helpers", () => {
  it("formats lens names, dates, and combined EXIF parts", () => {
    expect(formatLensName("Sigma 56mm F1.4 DC DN | Contemporary")).toBe(
      "Sigma 56mm f/1.4",
    );
    expect(formatLensName("Fujifilm XF18-55mmF2.8-4 R LM OIS")).toBe(
      "XF18-55mm f/2.8-4",
    );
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
    ).toEqual([
      "Fujifilm X-S20",
      "Sigma 23mm f/1.4",
      "ƒ/2.0",
      "1/500s",
      "ISO 160",
      "Jan 2026",
    ]);
  });
});
