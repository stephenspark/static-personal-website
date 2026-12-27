export type OutputImageFormat = "image/webp" | "image/jpeg" | "image/png";
export type ResizeMode = "original" | "max-width" | "max-height" | "exact";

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

const MAX_CANVAS_EDGE = 16_384;

function clampEdge(value: number, fallback: number): number {
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(MAX_CANVAS_EDGE, Math.max(1, Math.round(value)));
}

/** Calculate target output dimensions while preserving aspect ratio cleanly. */
export function computeTargetDimensions(input: ResizeInput): TargetDimensions {
  const srcW = clampEdge(input.srcWidth, 1);
  const srcH = clampEdge(input.srcHeight, 1);

  if (input.mode === "original") {
    return { width: srcW, height: srcH, resized: false };
  }

  if (input.mode === "max-width") {
    const targetW = clampEdge(input.maxWidth, srcW);
    if (!input.allowUpscale && targetW >= srcW) {
      return { width: srcW, height: srcH, resized: false };
    }
    const scale = targetW / srcW;
    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));
    return { width, height, resized: width !== srcW || height !== srcH };
  }

  if (input.mode === "max-height") {
    const targetH = clampEdge(input.maxHeight, srcH);
    if (!input.allowUpscale && targetH >= srcH) {
      return { width: srcW, height: srcH, resized: false };
    }
    const scale = targetH / srcH;
    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));
    return { width, height, resized: width !== srcW || height !== srcH };
  }

  const width = clampEdge(input.exactWidth, srcW);
  const height = clampEdge(input.exactHeight, srcH);
  return { width, height, resized: width !== srcW || height !== srcH };
}

/** Format raw byte counts cleanly for UI readouts. */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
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
