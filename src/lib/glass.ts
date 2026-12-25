import fallbackPhotos from "../data/pinned-photos-fallback.json";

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

const GLASS_PROFILE_URL = "https://glass.photo/stephen-park";
export const DEFAULT_LATEST_PHOTO_COUNT = 6;

function parseTimestamp(value?: string): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

function normalizePost(post: RawGlassPost): GlassPhoto | null {
  const imageUrl = post.image2048x2048 || post.image1656x0 || post.image828x0;
  if (!post.friendly_id || !imageUrl || !post.width || !post.height) {
    return null;
  }

  return {
    id: post.friendly_id,
    description: (post.description ?? "").trim(),
    shareUrl: post.share_url || `${GLASS_PROFILE_URL}/${post.friendly_id}`,
    width: post.width,
    height: post.height,
    prominentColor: post.prominent_color
      ? `#${post.prominent_color.replace(/^#/, "")}`
      : "#262626",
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
 * all pinned photos first (`isPinned: true`), followed by up to `latestCount`
 * most recent non-pinned photos (`isPinned: false`), deduplicated by `id`.
 */
export function selectGalleryPhotos(
  posts: readonly RawGlassPost[],
  latestCount: number = DEFAULT_LATEST_PHOTO_COUNT,
): GlassPhoto[] {
  const maxLatest = Math.max(0, Math.floor(latestCount));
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

export function parseGalleryPhotosFromHtml(
  html: string,
  latestCount: number = DEFAULT_LATEST_PHOTO_COUNT,
): GlassPhoto[] {
  const match = html.match(
    /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/,
  );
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

function getFallbackGlassPhotos(
  latestCount: number = DEFAULT_LATEST_PHOTO_COUNT,
): GlassPhoto[] {
  const maxLatest = Math.max(0, Math.floor(latestCount));
  const snapshot: readonly GlassPhoto[] = fallbackPhotos;
  const pinned = snapshot.filter((photo) => photo.isPinned);
  const latest = snapshot
    .filter((photo) => !photo.isPinned)
    .slice(0, maxLatest);
  return [...pinned, ...latest];
}

/**
 * Fetches pinned favorites plus the latest non-pinned photos from Glass at
 * build time, falling back to a checked-in snapshot if Glass is unreachable
 * or its page payload changes.
 */
export async function getGlassPhotos(
  latestCount: number = DEFAULT_LATEST_PHOTO_COUNT,
): Promise<GlassPhoto[]> {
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
      `[glass] Live fetch failed (${error instanceof Error ? error.message : String(error)}); using cached photos snapshot.`,
    );
    return getFallbackGlassPhotos(latestCount);
  }
}

/**
 * Fetches only pinned photos from Glass at build time, falling back to the
 * checked-in snapshot if Glass is unreachable.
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
