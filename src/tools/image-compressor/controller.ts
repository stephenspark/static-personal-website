import {
  buildOutputFilename,
  computeCompressionSavings,
  computeTargetDimensions,
  formatFileSize,
  formatShortLabel,
  IMAGE_PRESETS,
  MAX_BATCH_IMAGES,
  type OutputImageFormat,
  type ResizeMode,
  summarizeBatchSavings,
  validateImageDimensions,
  validateImageFile,
} from "./engine";
import type { ImageEncodeSettings, ImageWorkerRequest, ImageWorkerResponse } from "./worker";

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing required element #${id}`);
  return el as T;
}

interface BatchItem {
  readonly id: string;
  readonly file: File;
  readonly name: string;
  readonly originalBytes: number;
  status: "queued" | "processing" | "done" | "error";
  error?: string;
  srcWidth?: number;
  srcHeight?: number;
  outWidth?: number;
  outHeight?: number;
  resized?: boolean;
  outFormat?: OutputImageFormat;
  outputBlob?: Blob;
  outputUrl?: string;
  outputFilename?: string;
}

interface ProcessedImageOutcome {
  readonly srcWidth: number;
  readonly srcHeight: number;
  readonly outWidth: number;
  readonly outHeight: number;
  readonly resized: boolean;
  readonly format: OutputImageFormat;
  readonly blob: Blob;
  readonly previewBitmap?: ImageBitmap;
}

function drawPreviewCanvas(canvas: HTMLCanvasElement, bitmap: ImageBitmap): void {
  const maxPreviewEdge = 960;
  const scale = Math.min(1, maxPreviewEdge / Math.max(bitmap.width, bitmap.height, 1));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
}

/** Procedurally generate a deterministic 1600×1067 sample PNG in memory (zero network). */
async function createSampleImageFile(): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = 1600;
  canvas.height = 1067;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable.");

  const sky = ctx.createLinearGradient(0, 0, 0, canvas.height);
  sky.addColorStop(0, "#1d2a44");
  sky.addColorStop(0.55, "#b35f42");
  sky.addColorStop(1, "#e6a45c");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const sun = ctx.createRadialGradient(1120, 460, 20, 1120, 460, 280);
  sun.addColorStop(0, "rgba(255, 244, 214, 0.95)");
  sun.addColorStop(0.45, "rgba(246, 179, 98, 0.45)");
  sun.addColorStop(1, "rgba(246, 179, 98, 0)");
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const drawRidge = (color: string, points: readonly [number, number][]): void => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, canvas.height);
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.lineTo(canvas.width, canvas.height);
    ctx.closePath();
    ctx.fill();
  };

  drawRidge("#42364d", [
    [0, 660],
    [260, 560],
    [520, 620],
    [820, 500],
    [1140, 610],
    [1420, 530],
    [1600, 600],
  ]);

  drawRidge("#272536", [
    [0, 760],
    [340, 650],
    [680, 730],
    [1040, 620],
    [1360, 710],
    [1600, 660],
  ]);

  drawRidge("#171822", [
    [0, 880],
    [420, 810],
    [900, 890],
    [1320, 800],
    [1600, 860],
  ]);

  ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
  ctx.lineWidth = 1;
  for (let y = 40; y < canvas.height; y += 24) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Failed to generate sample PNG."))),
      "image/png",
    );
  });

  return new File([blob], "cascade-dusk-sample.png", { type: "image/png" });
}

export function initImageCompressor(): void {
  const root = document.getElementById("image-compressor-app");
  if (!root) return;

  const dropzone = byId<HTMLElement>("img-dropzone");
  const fileInput = byId<HTMLInputElement>("img-file-input");
  const loadSampleBtn = byId<HTMLButtonElement>("img-load-sample");
  const clearBtn = byId<HTMLButtonElement>("img-clear-btn");
  const liveRegion = byId<HTMLElement>("img-live-region");
  const noticeBox = byId<HTMLElement>("img-notice-box");
  const noticeText = byId<HTMLElement>("img-notice-text");
  const errorBox = byId<HTMLElement>("img-error-box");
  const errorText = byId<HTMLElement>("img-error-text");

  const workspace = byId<HTMLElement>("img-workspace");
  const presetButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("button[data-img-preset]"),
  );
  const formatButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("button[data-img-format]"),
  );
  const resizeModeButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("button[data-resize-mode]"),
  );

  const qualitySlider = byId<HTMLInputElement>("img-quality-slider");
  const qualityReadout = byId<HTMLElement>("img-quality-readout");
  const qualityHint = byId<HTMLElement>("img-quality-hint");

  const maxWidthWrap = byId<HTMLElement>("img-max-width-wrap");
  const maxWidthInput = byId<HTMLInputElement>("img-max-width-input");
  const maxHeightWrap = byId<HTMLElement>("img-max-height-wrap");
  const maxHeightInput = byId<HTMLInputElement>("img-max-height-input");
  const exactWrap = byId<HTMLElement>("img-exact-wrap");
  const exactWidthInput = byId<HTMLInputElement>("img-exact-width-input");
  const exactHeightInput = byId<HTMLInputElement>("img-exact-height-input");
  const lockAspectCheckbox = byId<HTMLInputElement>("img-lock-aspect");
  const allowUpscaleCheckbox = byId<HTMLInputElement>("img-allow-upscale");
  const upscaleWrap = byId<HTMLElement>("img-upscale-wrap");

  const origPreview = byId<HTMLCanvasElement>("img-orig-preview");
  const origMeta = byId<HTMLElement>("img-orig-meta");
  const outPreview = byId<HTMLImageElement>("img-out-preview");
  const outMeta = byId<HTMLElement>("img-out-meta");
  const savingsBadge = byId<HTMLElement>("img-savings-badge");
  const workingBadge = byId<HTMLElement>("img-working-badge");
  const outputFilenameEl = byId<HTMLElement>("img-output-filename");
  const downloadBtn = byId<HTMLAnchorElement>("img-download-btn");
  const downloadLabelEl = byId<HTMLElement>("img-download-label");
  const downloadZipBtn = byId<HTMLButtonElement>("img-download-zip-btn");
  const downloadZipLabel = byId<HTMLElement>("img-download-zip-label");

  const batchSection = byId<HTMLElement>("img-batch-section");
  const batchSummaryEl = byId<HTMLElement>("img-batch-summary");
  const batchListEl = byId<HTMLUListElement>("img-batch-list");

  let items: BatchItem[] = [];
  let activeItemId: string | null = null;
  let itemIdSeq = 0;

  let format: OutputImageFormat = "image/webp";
  let quality = 82;
  let resizeMode: ResizeMode = "max-width";
  let maxWidth = 1600;
  let maxHeight = 1200;
  let exactWidth = 1200;
  let exactHeight = 800;
  let lockAspect = true;
  let allowUpscale = false;

  let runSeq = 0;
  let workerReqSeq = 0;
  let debounceTimer: number | null = null;
  let workingTimer: number | null = null;
  let worker: Worker | null = null;
  let workerDisabled = false;
  let pendingWorkerResolve: ((resp: ImageWorkerResponse) => void) | null = null;
  let pendingWorkerReqId = 0;

  const announce = (msg: string): void => {
    liveRegion.textContent = msg;
  };

  const showError = (msg: string): void => {
    errorBox.hidden = false;
    errorText.textContent = msg;
  };

  const hideError = (): void => {
    errorBox.hidden = true;
    errorText.textContent = "";
  };

  const showNotice = (msg: string): void => {
    noticeBox.hidden = false;
    noticeText.textContent = msg;
  };

  const hideNotice = (): void => {
    noticeBox.hidden = true;
    noticeText.textContent = "";
  };

  const clearWorkingIndicator = (): void => {
    if (workingTimer !== null) {
      window.clearTimeout(workingTimer);
      workingTimer = null;
    }
    workingBadge.hidden = true;
  };

  const scheduleWorkingIndicator = (label = "Compressing…"): void => {
    if (workingTimer !== null) window.clearTimeout(workingTimer);
    workingBadge.textContent = label;
    workingTimer = window.setTimeout(() => {
      workingBadge.hidden = false;
    }, 120);
  };

  const revokeItemUrl = (item: BatchItem): void => {
    if (item.outputUrl) {
      URL.revokeObjectURL(item.outputUrl);
      item.outputUrl = undefined;
    }
  };

  const getActiveItem = (): BatchItem | null => {
    if (items.length === 0) return null;
    return items.find((item) => item.id === activeItemId) ?? items[0] ?? null;
  };

  const getSettings = (): ImageEncodeSettings => ({
    mode: resizeMode,
    maxWidth,
    maxHeight,
    exactWidth,
    exactHeight,
    allowUpscale,
    format,
    quality,
  });

  const syncControlUi = (): void => {
    for (const btn of formatButtons) {
      btn.setAttribute("aria-pressed", btn.dataset.imgFormat === format ? "true" : "false");
    }
    for (const btn of resizeModeButtons) {
      btn.setAttribute("aria-pressed", btn.dataset.resizeMode === resizeMode ? "true" : "false");
    }

    const isPng = format === "image/png";
    qualitySlider.disabled = isPng;
    qualitySlider.value = String(quality);
    qualityReadout.textContent = isPng ? "Lossless" : `${quality}%`;
    qualityHint.textContent = isPng
      ? "PNG is always lossless; use WebP or JPEG for smaller files."
      : "Lower quality reduces file size; 75–85% is usually visually indistinguishable.";

    maxWidthWrap.hidden = resizeMode !== "max-width";
    maxHeightWrap.hidden = resizeMode !== "max-height";
    exactWrap.hidden = resizeMode !== "exact";
    upscaleWrap.hidden = resizeMode !== "max-width" && resizeMode !== "max-height";

    maxWidthInput.value = String(maxWidth);
    maxHeightInput.value = String(maxHeight);
    exactWidthInput.value = String(exactWidth);
    exactHeightInput.value = String(exactHeight);
  };

  const renderActionBarAndPreview = (): void => {
    const active = getActiveItem();
    const isBatch = items.length > 1;
    const completed = items.filter((item) => item.status === "done" && item.outputBlob);

    if (!active) {
      workspace.hidden = true;
      return;
    }

    workspace.hidden = false;

    if (active.srcWidth && active.srcHeight) {
      origMeta.textContent = `${active.srcWidth} × ${active.srcHeight} · ${formatFileSize(active.originalBytes)}`;
      origPreview.setAttribute(
        "aria-label",
        `Original image ${active.name} (${active.srcWidth} by ${active.srcHeight} pixels)`,
      );
    } else {
      origMeta.textContent = formatFileSize(active.originalBytes);
    }

    if (active.status === "done" && active.outputUrl && active.outputBlob && active.outFormat) {
      outPreview.src = active.outputUrl;
      outPreview.alt = `Compressed preview of ${active.name} (${active.outWidth} by ${active.outHeight} pixels)`;
      outMeta.textContent = `${active.outWidth} × ${active.outHeight} · ${formatShortLabel(active.outFormat)} · ${formatFileSize(active.outputBlob.size)}`;
      downloadBtn.href = active.outputUrl;
      downloadBtn.download = active.outputFilename ?? "compressed.webp";
      downloadBtn.hidden = false;
    } else {
      outPreview.removeAttribute("src");
      outMeta.textContent =
        active.status === "error" ? (active.error ?? "Encoding failed") : "Compressing…";
      downloadBtn.hidden = true;
    }

    if (isBatch) {
      downloadLabelEl.textContent = "Download selected";
      downloadBtn.className =
        "inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-base-content/14 bg-base-100/70 px-3.5 py-1.5 text-xs font-medium text-base-content/85 transition-colors hover:border-base-content/25 hover:text-base-content focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

      downloadZipBtn.hidden = false;
      downloadZipBtn.disabled = completed.length === 0;
      downloadZipLabel.textContent = `Download all (${completed.length}) as .zip`;

      if (completed.length > 0) {
        const agg = summarizeBatchSavings(
          completed.map((c) => ({
            originalBytes: c.originalBytes,
            outputBytes: c.outputBlob?.size ?? 0,
          })),
        );
        savingsBadge.textContent = agg.label;
        savingsBadge.className = agg.isSmaller
          ? "dev-badge-ok rounded-md px-2 py-0.5 font-mono text-xs font-medium"
          : "rounded-md border border-base-content/14 bg-base-100/70 px-2 py-0.5 font-mono text-xs font-medium text-base-content/80";
        outputFilenameEl.textContent = `${completed.length} of ${items.length} images ready`;
      } else {
        savingsBadge.textContent = "";
        savingsBadge.className = "";
        outputFilenameEl.textContent = `Processing ${items.length} images…`;
      }
    } else {
      downloadLabelEl.textContent = "Download image";
      downloadBtn.className =
        "inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-primary px-4 py-1.5 text-xs font-semibold text-primary-content transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
      downloadZipBtn.hidden = true;

      if (active.status === "done" && active.outputBlob) {
        const savings = computeCompressionSavings(active.originalBytes, active.outputBlob.size);
        savingsBadge.textContent = savings.label;
        savingsBadge.className = savings.isSmaller
          ? "dev-badge-ok rounded-md px-2 py-0.5 font-mono text-xs font-medium"
          : "rounded-md border border-base-content/14 bg-base-100/70 px-2 py-0.5 font-mono text-xs font-medium text-base-content/80";
        outputFilenameEl.textContent = active.outputFilename ?? "";
      } else {
        savingsBadge.textContent = "";
        savingsBadge.className = "";
        outputFilenameEl.textContent = active.name;
      }
    }
  };

  const renderBatchList = (): void => {
    const isBatch = items.length > 1;
    batchSection.hidden = !isBatch;
    if (!isBatch) {
      batchListEl.replaceChildren();
      return;
    }

    const doneCount = items.filter((item) => item.status === "done").length;
    batchSummaryEl.textContent = `${doneCount} / ${items.length} compressed (max ${MAX_BATCH_IMAGES})`;

    const frag = document.createDocumentFragment();
    for (const item of items) {
      const li = document.createElement("li");
      li.className =
        "flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0";

      const selectBtn = document.createElement("button");
      selectBtn.type = "button";
      selectBtn.dataset.batchSelect = item.id;
      const isSelected = item.id === activeItemId;
      selectBtn.setAttribute("aria-pressed", isSelected ? "true" : "false");
      selectBtn.className = isSelected
        ? "min-w-0 flex-1 cursor-pointer rounded-lg bg-primary/12 px-2.5 py-1.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        : "min-w-0 flex-1 cursor-pointer rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-base-content/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

      const nameEl = document.createElement("span");
      nameEl.className = "block truncate text-xs font-medium text-base-content";
      nameEl.textContent = item.name;

      const metaEl = document.createElement("span");
      metaEl.className = "mt-0.5 block font-mono text-[11px] text-base-content/65";
      if (item.status === "done" && item.outputBlob && item.outFormat) {
        const savings = computeCompressionSavings(item.originalBytes, item.outputBlob.size);
        metaEl.textContent = `${formatFileSize(item.originalBytes)} → ${formatFileSize(item.outputBlob.size)} (${savings.label}) · ${item.outWidth}×${item.outHeight} ${formatShortLabel(item.outFormat)}`;
      } else if (item.status === "error") {
        metaEl.className = "mt-0.5 block font-mono text-[11px] dev-status-err";
        metaEl.textContent = item.error ?? "Failed to compress";
      } else if (item.status === "processing") {
        metaEl.className = "mt-0.5 block font-mono text-[11px] text-primary";
        metaEl.textContent = `${formatFileSize(item.originalBytes)} · Compressing…`;
      } else {
        metaEl.textContent = `${formatFileSize(item.originalBytes)} · Queued`;
      }

      selectBtn.append(nameEl, metaEl);

      const actions = document.createElement("div");
      actions.className = "flex shrink-0 items-center gap-1.5";

      if (item.status === "done" && item.outputUrl && item.outputFilename) {
        const dlLink = document.createElement("a");
        dlLink.href = item.outputUrl;
        dlLink.download = item.outputFilename;
        dlLink.setAttribute("aria-label", `Save ${item.outputFilename}`);
        dlLink.className =
          "inline-flex min-h-7 items-center rounded-md border border-base-content/14 bg-base-100/70 px-2 py-1 font-mono text-[11px] text-base-content/80 transition-colors hover:border-base-content/25 hover:text-base-content focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
        dlLink.textContent = "Save";
        actions.append(dlLink);
      }

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.dataset.batchRemove = item.id;
      removeBtn.setAttribute("aria-label", `Remove ${item.name}`);
      removeBtn.className =
        "inline-flex min-h-7 cursor-pointer items-center rounded-md border border-base-content/14 px-2 py-1 font-mono text-[11px] text-base-content/70 transition-colors hover:border-base-content/25 hover:text-base-content focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
      removeBtn.textContent = "Remove";
      actions.append(removeBtn);

      li.append(selectBtn, actions);
      frag.append(li);
    }

    batchListEl.replaceChildren(frag);
  };

  const ensureWorker = (): Worker | null => {
    if (workerDisabled) return null;
    if (worker) return worker;
    if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined") {
      workerDisabled = true;
      return null;
    }

    try {
      worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
      worker.addEventListener("message", (event: MessageEvent<ImageWorkerResponse>) => {
        const msg = event.data;
        if (pendingWorkerResolve && msg.id === pendingWorkerReqId) {
          const resolve = pendingWorkerResolve;
          pendingWorkerResolve = null;
          resolve(msg);
        } else if (msg.type === "processed" && msg.previewBitmap) {
          msg.previewBitmap.close();
        }
      });
      worker.addEventListener("error", () => {
        worker?.terminate();
        worker = null;
        workerDisabled = true;
        if (pendingWorkerResolve) {
          const resolve = pendingWorkerResolve;
          pendingWorkerResolve = null;
          resolve({
            type: "error",
            id: pendingWorkerReqId,
            itemId: "",
            message: "Worker unavailable; switching to main-thread compression.",
          });
        }
      });
      return worker;
    } catch {
      workerDisabled = true;
      return null;
    }
  };

  const processOnMainThread = async (
    file: File,
    settings: ImageEncodeSettings,
    wantPreview: boolean,
  ): Promise<ProcessedImageOutcome> => {
    if (typeof createImageBitmap !== "function") {
      throw new Error("This browser does not support local image decoding.");
    }
    const bitmap = await createImageBitmap(file);
    try {
      const dimErr = validateImageDimensions(bitmap.width, bitmap.height);
      if (dimErr) throw new Error(dimErr);

      const dims = computeTargetDimensions({
        srcWidth: bitmap.width,
        srcHeight: bitmap.height,
        mode: settings.mode,
        maxWidth: settings.maxWidth,
        maxHeight: settings.maxHeight,
        exactWidth: settings.exactWidth,
        exactHeight: settings.exactHeight,
        allowUpscale: settings.allowUpscale,
      });

      if (wantPreview) {
        drawPreviewCanvas(origPreview, bitmap);
      }

      const canvas = document.createElement("canvas");
      canvas.width = dims.width;
      canvas.height = dims.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas 2D context is unavailable in this browser.");

      if (settings.format === "image/jpeg") {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, dims.width, dims.height);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bitmap, 0, 0, dims.width, dims.height);

      const blob = await new Promise<Blob | null>((resolve) => {
        const q = settings.format === "image/png" ? undefined : settings.quality / 100;
        canvas.toBlob((b) => resolve(b), settings.format, q);
      });
      if (!blob) {
        throw new Error(
          `Browser could not encode ${formatShortLabel(settings.format)} for this image.`,
        );
      }

      return {
        srcWidth: bitmap.width,
        srcHeight: bitmap.height,
        outWidth: dims.width,
        outHeight: dims.height,
        resized: dims.resized,
        format: settings.format,
        blob,
      };
    } finally {
      bitmap.close();
    }
  };

  const processItem = async (
    item: BatchItem,
    settings: ImageEncodeSettings,
    wantPreview: boolean,
  ): Promise<ProcessedImageOutcome> => {
    const activeWorker = ensureWorker();
    if (activeWorker) {
      const reqId = ++workerReqSeq;
      const resp = await new Promise<ImageWorkerResponse>((resolve) => {
        pendingWorkerReqId = reqId;
        pendingWorkerResolve = resolve;
        const req: ImageWorkerRequest = {
          type: "process",
          id: reqId,
          itemId: item.id,
          file: item.file,
          settings,
          wantPreview,
        };
        activeWorker.postMessage(req);
      });
      if (resp.type === "processed") {
        return resp;
      }
      if (!workerDisabled) {
        throw new Error(resp.message);
      }
    }
    return processOnMainThread(item.file, settings, wantPreview);
  };

  const refreshOriginalPreviewForActive = async (item: BatchItem): Promise<void> => {
    if (typeof createImageBitmap !== "function") return;
    try {
      const bitmap = await createImageBitmap(item.file);
      try {
        if (getActiveItem()?.id === item.id) {
          drawPreviewCanvas(origPreview, bitmap);
        }
      } finally {
        bitmap.close();
      }
    } catch {
      // Ignore preview errors for invalid files
    }
  };

  const processQueue = async (itemsToProcess?: readonly BatchItem[]): Promise<void> => {
    const seq = ++runSeq;
    const settings = getSettings();
    const targetList = itemsToProcess ? [...itemsToProcess] : [...items];
    if (targetList.length === 0) return;

    // Prioritize the active item first for snappy visual feedback
    targetList.sort((a, b) => (a.id === activeItemId ? -1 : b.id === activeItemId ? 1 : 0));

    for (const item of targetList) {
      item.status = "queued";
      item.error = undefined;
    }
    renderBatchList();
    renderActionBarAndPreview();

    let processedCount = 0;
    for (const item of targetList) {
      if (seq !== runSeq) return;
      if (!items.includes(item)) continue;

      item.status = "processing";
      scheduleWorkingIndicator(
        targetList.length > 1
          ? `Compressing ${processedCount + 1} / ${targetList.length}…`
          : "Compressing…",
      );
      renderBatchList();

      const wantPreview = item.id === activeItemId;
      try {
        const outcome = await processItem(item, settings, wantPreview);
        if (seq !== runSeq || !items.includes(item)) {
          outcome.previewBitmap?.close();
          return;
        }

        const wasFirstDecode = item.srcWidth === undefined;
        item.srcWidth = outcome.srcWidth;
        item.srcHeight = outcome.srcHeight;
        item.outWidth = outcome.outWidth;
        item.outHeight = outcome.outHeight;
        item.resized = outcome.resized;
        item.outFormat = outcome.format;
        item.outputBlob = outcome.blob;
        revokeItemUrl(item);
        item.outputUrl = URL.createObjectURL(outcome.blob);
        item.outputFilename = buildOutputFilename(item.name, outcome.format, outcome.resized);
        item.status = "done";

        if (outcome.previewBitmap) {
          if (item.id === activeItemId) {
            drawPreviewCanvas(origPreview, outcome.previewBitmap);
          }
          outcome.previewBitmap.close();
        }

        if (wasFirstDecode && item.id === activeItemId && items.length === 1) {
          exactWidth = outcome.srcWidth;
          exactHeight = outcome.srcHeight;
          syncControlUi();
        }
      } catch (err) {
        if (seq !== runSeq) return;
        item.status = "error";
        item.error = err instanceof Error ? err.message : "Could not compress image.";
        if (items.length === 1) {
          showError(item.error);
        }
      }

      processedCount += 1;
      renderBatchList();
      renderActionBarAndPreview();
    }

    if (seq === runSeq) {
      clearWorkingIndicator();
      const done = items.filter((entry) => entry.status === "done").length;
      if (items.length > 1) {
        announce(`Compressed ${done} of ${items.length} images.`);
      } else if (items[0]?.status === "done") {
        announce(`Compressed ${items[0].name}.`);
      }
    }
  };

  const scheduleRecompressAll = (): void => {
    if (items.length === 0) return;
    if (debounceTimer !== null) window.clearTimeout(debounceTimer);
    const active = getActiveItem();
    const pixels = (active?.srcWidth ?? 0) * (active?.srcHeight ?? 0);
    const delay = items.length > 1 || pixels > 4_000_000 ? 180 : 90;
    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      void processQueue();
    }, delay);
  };

  const handleFiles = async (
    fileList: readonly File[],
    replaceExisting: boolean,
  ): Promise<void> => {
    if (fileList.length === 0) return;
    hideError();
    hideNotice();

    if (replaceExisting) {
      for (const existing of items) revokeItemUrl(existing);
      items = [];
      activeItemId = null;
    }

    const availableSlots = Math.max(0, MAX_BATCH_IMAGES - items.length);
    if (availableSlots === 0) {
      showNotice(
        `Batch limit of ${MAX_BATCH_IMAGES} images reached. Clear or remove images to add more.`,
      );
      return;
    }

    const accepted: BatchItem[] = [];
    const rejectedMessages: string[] = [];
    let truncatedCount = 0;

    for (const file of fileList) {
      const validationErr = validateImageFile(file.size, file.type);
      if (validationErr) {
        rejectedMessages.push(`${file.name || "File"}: ${validationErr}`);
        continue;
      }
      if (accepted.length >= availableSlots) {
        truncatedCount += 1;
        continue;
      }
      accepted.push({
        id: `img-${++itemIdSeq}`,
        file,
        name: file.name || `pasted-image-${itemIdSeq}.png`,
        originalBytes: file.size,
        status: "queued",
      });
    }

    if (accepted.length === 0) {
      showError(rejectedMessages[0] ?? "Please select valid raster images.");
      return;
    }

    items.push(...accepted);
    if (!activeItemId) {
      activeItemId = accepted[0]?.id ?? null;
    }

    const notices: string[] = [];
    if (truncatedCount > 0) {
      notices.push(
        `Loaded ${accepted.length} ${accepted.length === 1 ? "image" : "images"} (${truncatedCount} skipped — ${MAX_BATCH_IMAGES}-image batch limit).`,
      );
    }
    if (rejectedMessages.length > 0) {
      notices.push(
        `Skipped ${rejectedMessages.length} unsupported ${rejectedMessages.length === 1 ? "file" : "files"}.`,
      );
    }
    if (notices.length > 0) showNotice(notices.join(" "));

    if (items.length === 1) {
      await processQueue(accepted);
    } else {
      await processQueue(accepted);
    }
  };

  fileInput.addEventListener("change", () => {
    const files = fileInput.files ? Array.from(fileInput.files) : [];
    if (files.length > 0) void handleFiles(files, false);
    fileInput.value = "";
  });

  const setDropActive = (active: boolean): void => {
    dropzone.classList.toggle("dropzone-active", active);
  };

  dropzone.addEventListener("dragenter", (e) => {
    e.preventDefault();
    setDropActive(true);
  });
  dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    setDropActive(true);
  });
  dropzone.addEventListener("dragleave", (e) => {
    if (!dropzone.contains(e.relatedTarget as Node | null)) {
      setDropActive(false);
    }
  });
  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    setDropActive(false);
    const files = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
    if (files.length > 0) void handleFiles(files, false);
  });

  window.addEventListener("paste", (e) => {
    const clipItems = e.clipboardData?.items;
    if (!clipItems) return;
    const files: File[] = [];
    for (const item of Array.from(clipItems)) {
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      void handleFiles(files, false);
    }
  });

  batchListEl.addEventListener("click", (event) => {
    const target = event.target as HTMLElement | null;
    const removeBtn = target?.closest<HTMLButtonElement>("button[data-batch-remove]");
    if (removeBtn?.dataset.batchRemove) {
      const targetId = removeBtn.dataset.batchRemove;
      const removed = items.find((item) => item.id === targetId);
      if (removed) revokeItemUrl(removed);
      items = items.filter((item) => item.id !== targetId);
      if (activeItemId === targetId) {
        activeItemId = items[0]?.id ?? null;
        const nextActive = getActiveItem();
        if (nextActive) void refreshOriginalPreviewForActive(nextActive);
      }
      if (items.length === 0) {
        clearWorkingIndicator();
        hideNotice();
        workspace.hidden = true;
      } else {
        renderBatchList();
        renderActionBarAndPreview();
      }
      if (removed) announce(`Removed ${removed.name} from batch.`);
      return;
    }

    const selectBtn = target?.closest<HTMLButtonElement>("button[data-batch-select]");
    if (selectBtn?.dataset.batchSelect) {
      const nextId = selectBtn.dataset.batchSelect;
      if (nextId === activeItemId) return;
      activeItemId = nextId;
      const active = getActiveItem();
      if (active) {
        if (active.srcWidth && active.srcHeight) {
          exactWidth = active.srcWidth;
          exactHeight = active.srcHeight;
          syncControlUi();
        }
        void refreshOriginalPreviewForActive(active);
      }
      renderBatchList();
      renderActionBarAndPreview();
    }
  });

  downloadZipBtn.addEventListener("click", () => {
    const completed = items.filter(
      (item): item is BatchItem & { outputBlob: Blob; outputFilename: string } =>
        item.status === "done" && Boolean(item.outputBlob && item.outputFilename),
    );
    if (completed.length === 0) return;

    downloadZipBtn.disabled = true;
    downloadZipLabel.textContent = "Building .zip…";
    void import("./zip")
      .then(({ createZipFromBlobs }) =>
        createZipFromBlobs(
          completed.map((item) => ({
            name: item.outputFilename,
            blob: item.outputBlob,
          })),
        ),
      )
      .then((zipBlob) => {
        const url = URL.createObjectURL(zipBlob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `compressed-images-${completed.length}.zip`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 2_000);
        announce(`Downloaded ZIP archive with ${completed.length} compressed images.`);
      })
      .catch(() => {
        showError("Could not build ZIP archive.");
      })
      .finally(() => {
        renderActionBarAndPreview();
      });
  });

  for (const btn of presetButtons) {
    btn.addEventListener("click", () => {
      const preset = IMAGE_PRESETS.find((p) => p.id === btn.dataset.imgPreset);
      if (!preset) return;
      format = preset.format;
      quality = preset.quality;
      resizeMode = preset.mode;
      maxWidth = preset.maxWidth;
      syncControlUi();
      void processQueue();
      announce(`Applied ${preset.label} preset.`);
    });
  }

  for (const btn of formatButtons) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.imgFormat as OutputImageFormat | undefined;
      if (!next || next === format) return;
      format = next;
      syncControlUi();
      void processQueue();
    });
  }

  for (const btn of resizeModeButtons) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.resizeMode as ResizeMode | undefined;
      if (!next || next === resizeMode) return;
      resizeMode = next;
      syncControlUi();
      void processQueue();
    });
  }

  qualitySlider.addEventListener("input", () => {
    quality = Number(qualitySlider.value) || 80;
    qualityReadout.textContent = `${quality}%`;
    scheduleRecompressAll();
  });

  maxWidthInput.addEventListener("input", () => {
    const parsed = Number(maxWidthInput.value);
    if (Number.isFinite(parsed) && parsed > 0) {
      maxWidth = Math.round(parsed);
      scheduleRecompressAll();
    }
  });

  maxHeightInput.addEventListener("input", () => {
    const parsed = Number(maxHeightInput.value);
    if (Number.isFinite(parsed) && parsed > 0) {
      maxHeight = Math.round(parsed);
      scheduleRecompressAll();
    }
  });

  exactWidthInput.addEventListener("input", () => {
    const parsed = Number(exactWidthInput.value);
    if (Number.isFinite(parsed) && parsed > 0) {
      exactWidth = Math.round(parsed);
      const active = getActiveItem();
      if (lockAspect && active?.srcWidth && active.srcHeight) {
        exactHeight = Math.max(1, Math.round((exactWidth * active.srcHeight) / active.srcWidth));
        exactHeightInput.value = String(exactHeight);
      }
      scheduleRecompressAll();
    }
  });

  exactHeightInput.addEventListener("input", () => {
    const parsed = Number(exactHeightInput.value);
    if (Number.isFinite(parsed) && parsed > 0) {
      exactHeight = Math.round(parsed);
      const active = getActiveItem();
      if (lockAspect && active?.srcWidth && active.srcHeight) {
        exactWidth = Math.max(1, Math.round((exactHeight * active.srcWidth) / active.srcHeight));
        exactWidthInput.value = String(exactWidth);
      }
      scheduleRecompressAll();
    }
  });

  lockAspectCheckbox.addEventListener("change", () => {
    lockAspect = lockAspectCheckbox.checked;
  });

  allowUpscaleCheckbox.addEventListener("change", () => {
    allowUpscale = allowUpscaleCheckbox.checked;
    void processQueue();
  });

  loadSampleBtn.addEventListener("click", () => {
    void createSampleImageFile().then((file) => handleFiles([file], true));
  });

  clearBtn.addEventListener("click", () => {
    runSeq += 1;
    clearWorkingIndicator();
    for (const item of items) revokeItemUrl(item);
    items = [];
    activeItemId = null;
    hideError();
    hideNotice();
    workspace.hidden = true;
    const ctx = origPreview.getContext("2d");
    ctx?.clearRect(0, 0, origPreview.width, origPreview.height);
    outPreview.removeAttribute("src");
    batchListEl.replaceChildren();
    announce("Cleared images.");
  });

  window.addEventListener("pagehide", () => {
    for (const item of items) revokeItemUrl(item);
    worker?.terminate();
    worker = null;
  });

  syncControlUi();
}
