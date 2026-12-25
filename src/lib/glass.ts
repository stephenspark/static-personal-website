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
  exif: GlassPhotoExif;
}

interface RawGlassPost {
  friendly_id?: string;
  description?: string;
  share_url?: string;
  width?: number;
  height?: number;
  prominent_color?: string;
  is_pinned?: boolean;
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

function parsePinnedPhotosFromHtml(html: string): GlassPhoto[] {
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

  return posts
    .filter((post) => post.is_pinned)
    .map(normalizePost)
    .filter((photo): photo is GlassPhoto => photo !== null);
}

/**
 * Fetches pinned photos from Glass at build time, falling back to a checked-in
 * snapshot if Glass is unreachable or its page payload changes.
 */
export async function getPinnedGlassPhotos(): Promise<GlassPhoto[]> {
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
    const pinned = parsePinnedPhotosFromHtml(html);

    if (pinned.length === 0) {
      throw new Error("No pinned photos found in Glass profile response");
    }

    return pinned;
  } catch (error) {
    console.warn(
      `[glass] Live fetch failed (${error instanceof Error ? error.message : String(error)}); using cached pinned photos snapshot.`,
    );
    return fallbackPhotos;
  }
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
