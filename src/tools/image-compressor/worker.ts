import { formatShortLabel, type OutputImageFormat, validateImageDimensions } from "./engine";

export type ImageWorkerRequest =
  | { readonly type: "load"; readonly id: number; readonly file: File }
  | {
      readonly type: "encode";
      readonly id: number;
      readonly width: number;
      readonly height: number;
      readonly format: OutputImageFormat;
      readonly quality: number;
    }
  | { readonly type: "clear" };

export type ImageWorkerResponse =
  | {
      readonly type: "loaded";
      readonly id: number;
      readonly width: number;
      readonly height: number;
      readonly previewBitmap: ImageBitmap;
    }
  | {
      readonly type: "encoded";
      readonly id: number;
      readonly width: number;
      readonly height: number;
      readonly format: OutputImageFormat;
      readonly blob: Blob;
    }
  | { readonly type: "error"; readonly id: number; readonly message: string };

interface WorkerPostScope {
  postMessage(message: ImageWorkerResponse, transfer?: Transferable[]): void;
}

const workerScope = self as unknown as WorkerPostScope;

let currentBitmap: ImageBitmap | null = null;

function disposeBitmap(): void {
  if (currentBitmap) {
    currentBitmap.close();
    currentBitmap = null;
  }
}

async function handleLoad(id: number, file: File): Promise<void> {
  try {
    const bitmap = await createImageBitmap(file);
    const dimError = validateImageDimensions(bitmap.width, bitmap.height);
    if (dimError) {
      bitmap.close();
      const errResp: ImageWorkerResponse = { type: "error", id, message: dimError };
      self.postMessage(errResp);
      return;
    }

    disposeBitmap();
    currentBitmap = bitmap;

    // Render a compact <= 960px preview bitmap off-thread so the main thread never holds full-res RGBA
    const maxPreviewEdge = 960;
    const scale = Math.min(1, maxPreviewEdge / Math.max(bitmap.width, bitmap.height, 1));
    const previewW = Math.max(1, Math.round(bitmap.width * scale));
    const previewH = Math.max(1, Math.round(bitmap.height * scale));
    const previewCanvas = new OffscreenCanvas(previewW, previewH);
    const previewCtx = previewCanvas.getContext("2d");
    if (!previewCtx) throw new Error("OffscreenCanvas 2D context unavailable.");
    previewCtx.imageSmoothingEnabled = true;
    previewCtx.imageSmoothingQuality = "high";
    previewCtx.drawImage(bitmap, 0, 0, previewW, previewH);
    const previewBitmap = previewCanvas.transferToImageBitmap();

    const resp: ImageWorkerResponse = {
      type: "loaded",
      id,
      width: bitmap.width,
      height: bitmap.height,
      previewBitmap,
    };
    workerScope.postMessage(resp, [previewBitmap]);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Could not decode image file.";
    const errResp: ImageWorkerResponse = { type: "error", id, message: msg };
    self.postMessage(errResp);
  }
}

async function handleEncode(
  id: number,
  width: number,
  height: number,
  format: OutputImageFormat,
  quality: number,
): Promise<void> {
  if (!currentBitmap) return;

  try {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("OffscreenCanvas 2D context unavailable.");

    if (format === "image/jpeg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(currentBitmap, 0, 0, width, height);

    const blob = await canvas.convertToBlob({
      type: format,
      quality: format === "image/png" ? undefined : quality / 100,
    });

    const resp: ImageWorkerResponse = { type: "encoded", id, width, height, format, blob };
    self.postMessage(resp);
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : `Browser could not encode ${formatShortLabel(format)} for this image.`;
    const errResp: ImageWorkerResponse = { type: "error", id, message: msg };
    self.postMessage(errResp);
  }
}

self.addEventListener("message", (event: MessageEvent<ImageWorkerRequest>) => {
  const data = event.data;
  if (data.type === "clear") {
    disposeBitmap();
    return;
  }
  if (data.type === "load") {
    void handleLoad(data.id, data.file);
    return;
  }
  void handleEncode(data.id, data.width, data.height, data.format, data.quality);
});
