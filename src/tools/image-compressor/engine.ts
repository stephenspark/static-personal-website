export type OutputImageFormat = "image/webp" | "image/jpeg" | "image/png";
export type ResizeMode = "original" | "max-width" | "max-height" | "exact";

/** Sensible browser guardrails to reject multi-hundred-MB files and pixel decompression bombs. */
export const MAX_IMAGE_FILE_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_IMAGE_PIXELS = 50_000_000; // 50 megapixels (~200 MB uncompressed RGBA)
export const MAX_CANVAS_EDGE = 16_384;
export const MAX_BATCH_IMAGES = 20;

const ALLOWED_RASTER_TYPES: ReadonlySet<string> = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/bmp",
]);

export interface ResizeInput {
  readonly srcWidth: number;
  readonly srcHeight: number;
  readonly mode: ResizeMode;
  readonly maxWidth: number;
  readonly maxHeight: number;
  readonly exactWidth: number;
  readonly exactHeight: number;
  readonly allowUpscale: boolean;
}

export interface TargetDimensions {
  readonly width: number;
  readonly height: number;
  readonly resized: boolean;
}

export interface CompressionSavings {
  readonly deltaBytes: number;
  readonly percent: number;
  readonly isSmaller: boolean;
  readonly label: string;
}

export interface ImagePreset {
  readonly id: "web" | "chat" | "avatar" | "original";
  readonly label: string;
  readonly format: OutputImageFormat;
  readonly quality: number;
  readonly mode: ResizeMode;
  readonly maxWidth: number;
}

export const IMAGE_PRESETS: readonly ImagePreset[] = [
  {
    id: "web",
    label: "Web (1600px)",
    format: "image/webp",
    quality: 80,
    mode: "max-width",
    maxWidth: 1600,
  },
  {
    id: "chat",
    label: "Chat / Slack (1280px)",
    format: "image/webp",
    quality: 75,
    mode: "max-width",
    maxWidth: 1280,
  },
  {
    id: "avatar",
    label: "Avatar (512px)",
    format: "image/webp",
    quality: 85,
    mode: "max-width",
    maxWidth: 512,
  },
  {
    id: "original",
    label: "Original size",
    format: "image/webp",
    quality: 82,
    mode: "original",
    maxWidth: 1600,
  },
];

/** Validate file MIME type and size before reading or decoding a single pixel. */
export function validateImageFile(fileSize: number, fileType: string): string | null {
  if (!ALLOWED_RASTER_TYPES.has(fileType)) {
    return "Please choose a raster image file (PNG, JPEG, WebP, AVIF, GIF, or BMP).";
  }
  if (fileSize <= 0) {
    return "Selected file is empty.";
  }
  if (fileSize > MAX_IMAGE_FILE_BYTES) {
    return `File exceeds the ${formatFileSize(MAX_IMAGE_FILE_BYTES)} local limit (${formatFileSize(fileSize)}). Resize or compress it with a desktop tool first.`;
  }
  return null;
}

/** Validate decoded image dimensions against browser canvas edge and megapixel limits. */
export function validateImageDimensions(width: number, height: number): string | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
    return "Image has invalid dimensions.";
  }
  if (width > MAX_CANVAS_EDGE || height > MAX_CANVAS_EDGE) {
    return `Image dimensions (${width.toLocaleString("en-US")} × ${height.toLocaleString("en-US")}) exceed the ${MAX_CANVAS_EDGE.toLocaleString("en-US")}px browser canvas limit.`;
  }
  const pixels = width * height;
  if (pixels > MAX_IMAGE_PIXELS) {
    const mp = (pixels / 1_000_000).toFixed(1);
    const maxMp = Math.round(MAX_IMAGE_PIXELS / 1_000_000);
    return `Image resolution (${mp} MP) exceeds the ${maxMp} MP browser memory limit.`;
  }
  return null;
}

function clampEdge(value: number, fallback: number): number {
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(MAX_CANVAS_EDGE, Math.max(1, Math.round(value)));
}

function fitWithinPixelBudget(width: number, height: number): { width: number; height: number } {
  const pixels = width * height;
  if (pixels <= MAX_IMAGE_PIXELS) return { width, height };
  const scale = Math.sqrt(MAX_IMAGE_PIXELS / pixels);
  return {
    width: Math.max(1, Math.floor(width * scale)),
    height: Math.max(1, Math.floor(height * scale)),
  };
}

/** Calculate target output dimensions while preserving aspect ratio and canvas safety bounds. */
export function computeTargetDimensions(input: ResizeInput): TargetDimensions {
  const srcW = clampEdge(input.srcWidth, 1);
  const srcH = clampEdge(input.srcHeight, 1);

  if (input.mode === "original") {
    const bounded = fitWithinPixelBudget(srcW, srcH);
    return {
      width: bounded.width,
      height: bounded.height,
      resized: bounded.width !== srcW || bounded.height !== srcH,
    };
  }

  if (input.mode === "max-width") {
    const targetW = clampEdge(input.maxWidth, srcW);
    if (!input.allowUpscale && targetW >= srcW) {
      return { width: srcW, height: srcH, resized: false };
    }
    const scale = targetW / srcW;
    const rawW = clampEdge(srcW * scale, srcW);
    const rawH = clampEdge(srcH * scale, srcH);
    const bounded = fitWithinPixelBudget(rawW, rawH);
    return {
      width: bounded.width,
      height: bounded.height,
      resized: bounded.width !== srcW || bounded.height !== srcH,
    };
  }

  if (input.mode === "max-height") {
    const targetH = clampEdge(input.maxHeight, srcH);
    if (!input.allowUpscale && targetH >= srcH) {
      return { width: srcW, height: srcH, resized: false };
    }
    const scale = targetH / srcH;
    const rawW = clampEdge(srcW * scale, srcW);
    const rawH = clampEdge(srcH * scale, srcH);
    const bounded = fitWithinPixelBudget(rawW, rawH);
    return {
      width: bounded.width,
      height: bounded.height,
      resized: bounded.width !== srcW || bounded.height !== srcH,
    };
  }

  const rawW = clampEdge(input.exactWidth, srcW);
  const rawH = clampEdge(input.exactHeight, srcH);
  const bounded = fitWithinPixelBudget(rawW, rawH);
  return {
    width: bounded.width,
    height: bounded.height,
    resized: bounded.width !== srcW || bounded.height !== srcH,
  };
}

/** Format raw byte counts cleanly for UI readouts. */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/** Compute byte & percentage delta between original and compressed image sizes. */
export function computeCompressionSavings(
  originalBytes: number,
  outputBytes: number,
): CompressionSavings {
  if (originalBytes <= 0) {
    return { deltaBytes: 0, percent: 0, isSmaller: true, label: "0%" };
  }
  const deltaBytes = originalBytes - outputBytes;
  const percent = Math.round((Math.abs(deltaBytes) / originalBytes) * 100);
  if (deltaBytes >= 0) {
    return {
      deltaBytes,
      percent,
      isSmaller: true,
      label: `−${percent}% (${formatFileSize(deltaBytes)} saved)`,
    };
  }
  return {
    deltaBytes,
    percent,
    isSmaller: false,
    label: `+${percent}% larger`,
  };
}

/** Compute aggregate compression savings across a batch of completed images. */
export function summarizeBatchSavings(
  items: readonly { readonly originalBytes: number; readonly outputBytes: number }[],
): CompressionSavings {
  let totalOriginal = 0;
  let totalOutput = 0;
  for (const item of items) {
    totalOriginal += Math.max(0, item.originalBytes);
    totalOutput += Math.max(0, item.outputBytes);
  }
  return computeCompressionSavings(totalOriginal, totalOutput);
}

const FORMAT_EXT: Record<OutputImageFormat, string> = {
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/png": "png",
};

export function formatShortLabel(format: OutputImageFormat): string {
  if (format === "image/webp") return "WebP";
  if (format === "image/jpeg") return "JPEG";
  return "PNG";
}

/** Generate a clean download filename matching the chosen output format. */
export function buildOutputFilename(
  originalName: string,
  format: OutputImageFormat,
  resized: boolean,
): string {
  const cleaned = originalName.trim().replaceAll(/[\\/:*?"<>|]/g, "") || "image";
  const base = cleaned.replace(/\.[^.]+$/, "") || "image";
  const suffix = resized ? "resized" : "compressed";
  return `${base}-${suffix}.${FORMAT_EXT[format]}`;
}
