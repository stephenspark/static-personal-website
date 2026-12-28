import {
  computeTargetDimensions,
  formatShortLabel,
  type OutputImageFormat,
  type ResizeMode,
  validateImageDimensions,
} from "./engine";

export interface ImageEncodeSettings {
  readonly mode: ResizeMode;
  readonly maxWidth: number;
  readonly maxHeight: number;
  readonly exactWidth: number;
  readonly exactHeight: number;
  readonly allowUpscale: boolean;
  readonly format: OutputImageFormat;
  readonly quality: number;
}

export interface ImageWorkerRequest {
  readonly type: "process";
  readonly id: number;
  readonly itemId: string;
  readonly file: File;
  readonly settings: ImageEncodeSettings;
  readonly wantPreview: boolean;
}

export type ImageWorkerResponse =
  | {
      readonly type: "processed";
      readonly id: number;
      readonly itemId: string;
      readonly srcWidth: number;
      readonly srcHeight: number;
      readonly outWidth: number;
      readonly outHeight: number;
      readonly resized: boolean;
      readonly format: OutputImageFormat;
      readonly blob: Blob;
      readonly previewBitmap?: ImageBitmap;
    }
  | {
      readonly type: "error";
      readonly id: number;
      readonly itemId: string;
      readonly message: string;
    };

interface WorkerPostScope {
  postMessage(message: ImageWorkerResponse, transfer?: Transferable[]): void;
}

const workerScope = self as unknown as WorkerPostScope;

async function handleProcess(req: ImageWorkerRequest): Promise<void> {
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(req.file);
    const dimError = validateImageDimensions(bitmap.width, bitmap.height);
    if (dimError) {
      const errResp: ImageWorkerResponse = {
        type: "error",
        id: req.id,
        itemId: req.itemId,
        message: dimError,
      };
      workerScope.postMessage(errResp);
      return;
    }

    const srcWidth = bitmap.width;
    const srcHeight = bitmap.height;
    const dims = computeTargetDimensions({
      srcWidth,
      srcHeight,
      mode: req.settings.mode,
      maxWidth: req.settings.maxWidth,
      maxHeight: req.settings.maxHeight,
      exactWidth: req.settings.exactWidth,
      exactHeight: req.settings.exactHeight,
      allowUpscale: req.settings.allowUpscale,
    });

    let previewBitmap: ImageBitmap | undefined;
    if (req.wantPreview) {
      const maxPreviewEdge = 960;
      const scale = Math.min(1, maxPreviewEdge / Math.max(srcWidth, srcHeight, 1));
      const previewW = Math.max(1, Math.round(srcWidth * scale));
      const previewH = Math.max(1, Math.round(srcHeight * scale));
      const previewCanvas = new OffscreenCanvas(previewW, previewH);
      const previewCtx = previewCanvas.getContext("2d");
      if (!previewCtx) throw new Error("OffscreenCanvas 2D context unavailable.");
      previewCtx.imageSmoothingEnabled = true;
      previewCtx.imageSmoothingQuality = "high";
      previewCtx.drawImage(bitmap, 0, 0, previewW, previewH);
      previewBitmap = previewCanvas.transferToImageBitmap();
    }

    const canvas = new OffscreenCanvas(dims.width, dims.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("OffscreenCanvas 2D context unavailable.");

    if (req.settings.format === "image/jpeg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, dims.width, dims.height);
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, dims.width, dims.height);

    const blob = await canvas.convertToBlob({
      type: req.settings.format,
      quality: req.settings.format === "image/png" ? undefined : req.settings.quality / 100,
    });

    const resp: ImageWorkerResponse = {
      type: "processed",
      id: req.id,
      itemId: req.itemId,
      srcWidth,
      srcHeight,
      outWidth: dims.width,
      outHeight: dims.height,
      resized: dims.resized,
      format: req.settings.format,
      blob,
      previewBitmap,
    };
    workerScope.postMessage(resp, previewBitmap ? [previewBitmap] : undefined);
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : `Browser could not encode ${formatShortLabel(req.settings.format)} for this image.`;
    const errResp: ImageWorkerResponse = {
      type: "error",
      id: req.id,
      itemId: req.itemId,
      message: msg,
    };
    workerScope.postMessage(errResp);
  } finally {
    // Always release decoded RGBA memory immediately so 20-image batches stay bounded to 1 bitmap
    bitmap?.close();
  }
}

self.addEventListener("message", (event: MessageEvent<ImageWorkerRequest>) => {
  if (event.data.type === "process") {
    void handleProcess(event.data);
  }
});
