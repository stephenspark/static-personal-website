export interface GlassPhotoExif {
  camera: string;
  lens: string;
  focalLength: string;
  aperture: string;
  exposureTime: string;
  iso: string;
  dateTaken: string;
}

export interface GlassPhoto {
  id: string;
  description: string;
  shareUrl: string;
  width: number;
  height: number;
  prominentColor: string;
  imageUrl: string;
  isPinned: boolean;
  exif: GlassPhotoExif;
}

export interface PhotoSource {
  src: string;
  width: number;
}

export interface GalleryPhoto extends GlassPhoto {
  aspectRatio: number;
  defaultRowSpan: number;
  lens: string;
  thumbSrc: string;
  thumbSrcset: string;
  thumbWidth: number;
  thumbHeight: number;
  lightboxSources: PhotoSource[];
  fullWidth: number;
  fullHeight: number;
  cardMeta: string;
  exifParts: string[];
  altText: string;
}

export interface LensFilter {
  name: string;
  count: number;
}

export interface LightboxPhoto {
  index: number;
  lens: string;
  isPinned: boolean;
  title: string;
  alt: string;
  sources: PhotoSource[];
  width: number;
  height: number;
  prominentColor: string;
  shareUrl: string;
  exifParts: string[];
}

export interface RawGlassPost {
  friendly_id?: string;
  description?: string;
  share_url?: string;
  width?: number;
  height?: number;
  prominent_color?: string;
  is_pinned?: boolean;
  created_at?: string;
  image2048x2048?: string;
  image1656x0?: string;
  image828x0?: string;
  exif?: {
    camera?: string;
    lens?: string;
    focal_length?: string;
    aperture?: string;
    exposure_time?: string;
    iso?: string;
    date_time_original?: string;
  };
}

interface GlassNextData {
  props?: {
    pageProps?: {
      fallbackData?: {
        posts?: {
          data?: RawGlassPost[];
        };
      };
    };
  };
}

export const GLASS_PROFILE_URL = "https://glass.photo/stephen-park";
export const DEFAULT_PROMINENT_COLOR = "#262626";

const HEX_COLOR_PATTERN = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;
const ALLOWED_SHARE_HOSTS = new Set(["glass.photo", "www.glass.photo"]);
const GLASS_MAX_SOURCE_EDGE = 2048;
const LIGHTBOX_MAX_LONG_EDGE = 1600;
const BASE_THUMB_WIDTHS = [320, 640, 960] as const;

export function sanitizeGlassColor(value?: string): string {
  if (typeof value !== "string") return DEFAULT_PROMINENT_COLOR;
  const match = value.trim().match(HEX_COLOR_PATTERN);
  return match?.[1] ? `#${match[1].toLowerCase()}` : DEFAULT_PROMINENT_COLOR;
}

export function sanitizeGlassShareUrl(shareUrl: string | undefined, friendlyId: string): string {
  const safeFallback = `${GLASS_PROFILE_URL}/${encodeURIComponent(friendlyId.trim())}`;
  if (typeof shareUrl !== "string") return safeFallback;
  const trimmed = shareUrl.trim();
  if (!trimmed) return safeFallback;

  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === "https:" &&
      ALLOWED_SHARE_HOSTS.has(parsed.hostname.toLowerCase()) &&
      !parsed.username &&
      !parsed.password
    ) {
      return parsed.href;
    }
  } catch {
    // Fall through to safe fallback
  }

  return safeFallback;
}

export function sanitizeGlassImageUrl(imageUrl?: string): string | null {
  if (typeof imageUrl !== "string") return null;
  const trimmed = imageUrl.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (
      parsed.protocol === "https:" &&
      (host === "cdn.glass.photo" || host.endsWith(".glass.photo")) &&
      !parsed.username &&
      !parsed.password
    ) {
      return parsed.href;
    }
  } catch {
    return null;
  }

  return null;
}

export interface PhotoWidthPlan {
  thumbWidths: number[];
  lightboxWidths: number[];
  allWidths: number[];
  defaultThumbWidth: number;
  fullWidth: number;
}

export function planPhotoWidths(width: number, height: number): PhotoWidthPlan {
  const aspectRatio = height / width;
  const sourceLongEdge = Math.min(Math.max(width, height), GLASS_MAX_SOURCE_EDGE);
  const sourceWidth =
    width >= height ? sourceLongEdge : Math.max(1, Math.round(sourceLongEdge / aspectRatio));
  const fullWidth = Math.min(
    sourceWidth,
    Math.max(1, Math.round(LIGHTBOX_MAX_LONG_EDGE / Math.max(1, aspectRatio))),
  );

  const thumbSet = new Set<number>();
  for (const w of BASE_THUMB_WIDTHS) {
    thumbSet.add(Math.min(w, fullWidth));
  }
  const thumbWidths = Array.from(thumbSet).sort((a, b) => a - b);
  const maxThumb = thumbWidths[thumbWidths.length - 1] ?? fullWidth;

  let lightboxWidths: number[];
  if (fullWidth > Math.round(maxThumb * 1.15)) {
    lightboxWidths = [...thumbWidths, fullWidth];
  } else if (fullWidth > maxThumb) {
    thumbWidths[thumbWidths.length - 1] = fullWidth;
    lightboxWidths = [...thumbWidths];
  } else {
    lightboxWidths = [...thumbWidths];
  }

  const allWidths = Array.from(new Set([...thumbWidths, ...lightboxWidths])).sort((a, b) => a - b);
  const defaultThumbWidth = thumbWidths.includes(640)
    ? 640
    : (thumbWidths[thumbWidths.length - 1] ?? fullWidth);

  return {
    thumbWidths,
    lightboxWidths,
    allWidths,
    defaultThumbWidth,
    fullWidth: lightboxWidths[lightboxWidths.length - 1] ?? fullWidth,
  };
}

export function getLightboxTargetWidth(
  photoWidth: number,
  photoHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  devicePixelRatio = 1,
): number {
  const dpr = Math.min(Math.max(Number.isFinite(devicePixelRatio) ? devicePixelRatio : 1, 1), 2);
  const maxCssWidth = Math.min(viewportWidth * 0.88, 1088);
  const maxCssHeight = viewportHeight * 0.75;
  const aspectRatio = photoHeight / photoWidth;
  const renderedCssWidth = Math.min(maxCssWidth, maxCssHeight / aspectRatio);
  return Math.max(1, Math.ceil(renderedCssWidth * dpr));
}

export function selectLightboxSource(
  sources: readonly PhotoSource[],
  targetWidth: number,
): PhotoSource | null {
  if (sources.length === 0) return null;
  const ordered = [...sources].sort((a, b) => a.width - b.width);
  const threshold = targetWidth * 0.92;
  return ordered.find((source) => source.width >= threshold) ?? ordered[ordered.length - 1] ?? null;
}

function parseTimestamp(value?: string): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

function normalizePost(post: RawGlassPost): GlassPhoto | null {
  const friendlyId = typeof post.friendly_id === "string" ? post.friendly_id.trim() : "";
  const imageUrl =
    sanitizeGlassImageUrl(post.image2048x2048) ??
    sanitizeGlassImageUrl(post.image1656x0) ??
    sanitizeGlassImageUrl(post.image828x0);
  if (
    !friendlyId ||
    !imageUrl ||
    typeof post.width !== "number" ||
    !Number.isFinite(post.width) ||
    post.width <= 0 ||
    typeof post.height !== "number" ||
    !Number.isFinite(post.height) ||
    post.height <= 0
  ) {
    return null;
  }

  return {
    id: friendlyId,
    description: (post.description ?? "").trim(),
    shareUrl: sanitizeGlassShareUrl(post.share_url, friendlyId),
    width: post.width,
    height: post.height,
    prominentColor: sanitizeGlassColor(post.prominent_color),
    imageUrl,
    isPinned: Boolean(post.is_pinned),
    exif: {
      camera: post.exif?.camera ?? "",
      lens: post.exif?.lens ?? "",
      focalLength: post.exif?.focal_length ?? "",
      aperture: post.exif?.aperture ?? "",
      exposureTime: post.exif?.exposure_time ?? "",
      iso: post.exif?.iso ?? "",
      dateTaken: post.exif?.date_time_original ?? "",
    },
  };
}

/**
 * Normalizes and selects gallery photos from raw Glass posts:
 * all pinned photos first (`isPinned: true`), followed by non-pinned photos
 * (`isPinned: false`) ordered newest-first by `created_at` (optionally capped
 * by `latestCount`), deduplicated by `id`.
 */
export function selectGalleryPhotos(
  posts: readonly RawGlassPost[],
  latestCount?: number,
): GlassPhoto[] {
  const maxLatest =
    latestCount === undefined ? Number.POSITIVE_INFINITY : Math.max(0, Math.floor(latestCount));
  const seenIds = new Set<string>();
  const pinned: GlassPhoto[] = [];

  for (const post of posts) {
    if (!post.is_pinned) continue;
    const normalized = normalizePost(post);
    if (!normalized || seenIds.has(normalized.id)) continue;
    seenIds.add(normalized.id);
    pinned.push(normalized);
  }

  if (maxLatest === 0) {
    return pinned;
  }

  const nonPinnedCandidates = posts
    .filter((post) => !post.is_pinned)
    .sort((a, b) => {
      const aTime = parseTimestamp(a.created_at);
      const bTime = parseTimestamp(b.created_at);
      if (aTime !== null && bTime !== null) {
        return bTime - aTime;
      }
      return 0;
    });

  const latest: GlassPhoto[] = [];
  for (const post of nonPinnedCandidates) {
    if (latest.length >= maxLatest) break;
    const normalized = normalizePost(post);
    if (!normalized || seenIds.has(normalized.id)) continue;
    seenIds.add(normalized.id);
    latest.push(normalized);
  }

  return [...pinned, ...latest];
}

export function parseGalleryPhotosFromHtml(html: string, latestCount?: number): GlassPhoto[] {
  const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!match?.[1]) {
    throw new Error("Could not locate __NEXT_DATA__ in Glass profile HTML");
  }

  const parsed = JSON.parse(match[1]) as GlassNextData;
  const posts = parsed.props?.pageProps?.fallbackData?.posts?.data;
  if (!Array.isArray(posts)) {
    throw new Error("Unexpected Glass profile payload shape");
  }

  return selectGalleryPhotos(posts, latestCount);
}

/**
 * Fetches pinned favorites plus all remaining recent non-pinned photos from
 * Glass's profile payload at build time (optionally capped by `latestCount`),
 * returning an empty list if Glass is unreachable or its payload changes so
 * the UI can render a clean link to the Glass profile.
 */
export async function getGlassPhotos(latestCount?: number): Promise<GlassPhoto[]> {
  try {
    const response = await fetch(GLASS_PROFILE_URL, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; stephenpark-site-builder/1.0)",
        Accept: "text/html,application/xhtml+xml",
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      throw new Error(`Glass responded with HTTP ${response.status}`);
    }

    const html = await response.text();
    const photos = parseGalleryPhotosFromHtml(html, latestCount);

    if (photos.length === 0) {
      throw new Error("No photos found in Glass profile response");
    }

    return photos;
  } catch (error) {
    console.warn(
      `[glass] Live fetch failed (${error instanceof Error ? error.message : String(error)}); rendering unavailable state.`,
    );
    return [];
  }
}

/**
 * Fetches only pinned photos from Glass at build time, returning an empty list
 * if Glass is unreachable.
 */
export async function getPinnedGlassPhotos(): Promise<GlassPhoto[]> {
  return getGlassPhotos(0);
}

export function formatLensName(lens: string): string {
  return lens
    .replace(/\s*\|\s*Contemporary$/i, "")
    .replace(/\s+DC DN$/i, "")
    .replace(/\s+R LM OIS$/i, "")
    .replace(/^Fujifilm\s+/i, "")
    .replace(/(mm|\s)F(\d+(?:\.\d+)?)/g, "$1f/$2")
    .replace(/mmf\//g, "mm f/")
    .trim();
}

export function formatTakenDate(isoDate: string): string {
  if (!isoDate) return "";
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function formatExifParts(exif: GlassPhotoExif): string[] {
  const parts: string[] = [];
  if (exif.camera) parts.push(exif.camera);
  if (exif.lens) parts.push(formatLensName(exif.lens));
  if (exif.aperture) parts.push(exif.aperture);
  if (exif.exposureTime) parts.push(exif.exposureTime);
  if (exif.iso) parts.push(`ISO ${exif.iso}`);
  const formattedDate = formatTakenDate(exif.dateTaken);
  if (formattedDate) parts.push(formattedDate);
  return parts;
}
