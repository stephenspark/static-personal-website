import {
  buildOutputFilename,
  computeCompressionSavings,
  computeTargetDimensions,
  formatFileSize,
  formatShortLabel,
  IMAGE_PRESETS,
  type OutputImageFormat,
  type ResizeMode,
} from "./engine";

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing required element #${id}`);
  return el as T;
}

const ALLOWED_RASTER_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/bmp",
]);

interface LoadedImage {
  readonly name: string;
  readonly originalBytes: number;
  readonly width: number;
  readonly height: number;
  readonly bitmap: ImageBitmap;
}

async function decodeImageFile(file: File): Promise<LoadedImage> {
  if (typeof createImageBitmap !== "function") {
    throw new Error("This browser does not support local image decoding (createImageBitmap).");
  }

  const bitmap = await createImageBitmap(file);
  return {
    name: file.name || "pasted-image.png",
    originalBytes: file.size,
    width: bitmap.width,
    height: bitmap.height,
    bitmap,
  };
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

  // Sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, canvas.height);
  sky.addColorStop(0, "#1d2a44");
  sky.addColorStop(0.55, "#b35f42");
  sky.addColorStop(1, "#e6a45c");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Sun glow
  const sun = ctx.createRadialGradient(1120, 460, 20, 1120, 460, 280);
  sun.addColorStop(0, "rgba(255, 244, 214, 0.95)");
  sun.addColorStop(0.45, "rgba(246, 179, 98, 0.45)");
  sun.addColorStop(1, "rgba(246, 179, 98, 0)");
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Distant ridges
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

  // Subtle geometric detail so PNG vs WebP/JPEG compression shows realistic savings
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
  const outputFilenameEl = byId<HTMLElement>("img-output-filename");
  const downloadBtn = byId<HTMLAnchorElement>("img-download-btn");

  let loaded: LoadedImage | null = null;
  let compressedUrl: string | null = null;
  let format: OutputImageFormat = "image/webp";
  let quality = 82;
  let resizeMode: ResizeMode = "max-width";
  let maxWidth = 1600;
  let maxHeight = 1200;
  let exactWidth = 1200;
  let exactHeight = 800;
  let lockAspect = true;
  let allowUpscale = false;
  let encodeSeq = 0;
  let debounceTimer: number | null = null;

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

  const revokeCompressedUrl = (): void => {
    if (compressedUrl) {
      URL.revokeObjectURL(compressedUrl);
      compressedUrl = null;
    }
  };

  const cleanupLoaded = (): void => {
    if (loaded) {
      loaded.bitmap.close();
      loaded = null;
    }
    revokeCompressedUrl();
  };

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

  const renderCompressed = async (): Promise<void> => {
    if (!loaded) return;
    const seq = ++encodeSeq;

    const dims = computeTargetDimensions({
      srcWidth: loaded.width,
      srcHeight: loaded.height,
      mode: resizeMode,
      maxWidth,
      maxHeight,
      exactWidth,
      exactHeight,
      allowUpscale,
    });

    const canvas = document.createElement("canvas");
    canvas.width = dims.width;
    canvas.height = dims.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      showError("Canvas 2D context is unavailable in this browser.");
      return;
    }

    if (format === "image/jpeg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, dims.width, dims.height);
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(loaded.bitmap, 0, 0, dims.width, dims.height);

    const blob = await new Promise<Blob | null>((resolve) => {
      const q = format === "image/png" ? undefined : quality / 100;
      canvas.toBlob((b) => resolve(b), format, q);
    });

    // Drop stale renders if the user adjusted a slider while encoding
    if (seq !== encodeSeq || !loaded) return;

    if (!blob) {
      showError(`Browser could not encode ${formatShortLabel(format)} for this image.`);
      return;
    }

    hideError();
    revokeCompressedUrl();
    compressedUrl = URL.createObjectURL(blob);

    outPreview.src = compressedUrl;
    outPreview.alt = `Compressed preview (${dims.width} by ${dims.height} pixels)`;
    outMeta.textContent = `${dims.width} × ${dims.height} · ${formatShortLabel(format)} · ${formatFileSize(blob.size)}`;

    const savings = computeCompressionSavings(loaded.originalBytes, blob.size);
    savingsBadge.textContent = savings.label;
    savingsBadge.className = savings.isSmaller
      ? "dev-badge-ok rounded-md px-2 py-0.5 font-mono text-xs font-medium"
      : "rounded-md border border-base-content/14 bg-base-100/70 px-2 py-0.5 font-mono text-xs font-medium text-base-content/80";

    const filename = buildOutputFilename(loaded.name, format, dims.resized);
    outputFilenameEl.textContent = filename;
    downloadBtn.href = compressedUrl;
    downloadBtn.download = filename;
  };

  const scheduleCompress = (): void => {
    if (debounceTimer !== null) window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      void renderCompressed();
    }, 80);
  };

  const handleFile = async (file: File): Promise<void> => {
    if (!ALLOWED_RASTER_TYPES.has(file.type)) {
      showError("Please choose a raster image file (PNG, JPEG, WebP, AVIF, GIF, or BMP).");
      return;
    }

    hideError();
    try {
      const next = await decodeImageFile(file);
      cleanupLoaded();
      loaded = next;

      exactWidth = next.width;
      exactHeight = next.height;
      syncControlUi();

      drawPreviewCanvas(origPreview, next.bitmap);
      origPreview.setAttribute(
        "aria-label",
        `Original image ${next.name} (${next.width} by ${next.height} pixels)`,
      );
      origMeta.textContent = `${next.width} × ${next.height} · ${formatFileSize(next.originalBytes)}`;

      workspace.hidden = false;
      await renderCompressed();
      announce(`Loaded ${next.name} (${next.width} by ${next.height}).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not load image file.";
      showError(msg);
    }
  };

  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (file) void handleFile(file);
    fileInput.value = "";
  });

  // Drag & drop events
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
    const file = e.dataTransfer?.files?.[0];
    if (file) void handleFile(file);
  });

  // Clipboard paste support for quick screenshot compression
  window.addEventListener("paste", (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void handleFile(file);
          return;
        }
      }
    }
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
      void renderCompressed();
      announce(`Applied ${preset.label} preset.`);
    });
  }

  for (const btn of formatButtons) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.imgFormat as OutputImageFormat | undefined;
      if (!next || next === format) return;
      format = next;
      syncControlUi();
      void renderCompressed();
    });
  }

  for (const btn of resizeModeButtons) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.resizeMode as ResizeMode | undefined;
      if (!next || next === resizeMode) return;
      resizeMode = next;
      syncControlUi();
      void renderCompressed();
    });
  }

  qualitySlider.addEventListener("input", () => {
    quality = Number(qualitySlider.value) || 80;
    qualityReadout.textContent = `${quality}%`;
    scheduleCompress();
  });

  maxWidthInput.addEventListener("input", () => {
    const parsed = Number(maxWidthInput.value);
    if (Number.isFinite(parsed) && parsed > 0) {
      maxWidth = Math.round(parsed);
      scheduleCompress();
    }
  });

  maxHeightInput.addEventListener("input", () => {
    const parsed = Number(maxHeightInput.value);
    if (Number.isFinite(parsed) && parsed > 0) {
      maxHeight = Math.round(parsed);
      scheduleCompress();
    }
  });

  exactWidthInput.addEventListener("input", () => {
    const parsed = Number(exactWidthInput.value);
    if (Number.isFinite(parsed) && parsed > 0) {
      exactWidth = Math.round(parsed);
      if (lockAspect && loaded && loaded.width > 0) {
        exactHeight = Math.max(1, Math.round((exactWidth * loaded.height) / loaded.width));
        exactHeightInput.value = String(exactHeight);
      }
      scheduleCompress();
    }
  });

  exactHeightInput.addEventListener("input", () => {
    const parsed = Number(exactHeightInput.value);
    if (Number.isFinite(parsed) && parsed > 0) {
      exactHeight = Math.round(parsed);
      if (lockAspect && loaded && loaded.height > 0) {
        exactWidth = Math.max(1, Math.round((exactHeight * loaded.width) / loaded.height));
        exactWidthInput.value = String(exactWidth);
      }
      scheduleCompress();
    }
  });

  lockAspectCheckbox.addEventListener("change", () => {
    lockAspect = lockAspectCheckbox.checked;
  });

  allowUpscaleCheckbox.addEventListener("change", () => {
    allowUpscale = allowUpscaleCheckbox.checked;
    void renderCompressed();
  });

  loadSampleBtn.addEventListener("click", () => {
    void createSampleImageFile().then((file) => handleFile(file));
  });

  clearBtn.addEventListener("click", () => {
    cleanupLoaded();
    hideError();
    workspace.hidden = true;
    const ctx = origPreview.getContext("2d");
    ctx?.clearRect(0, 0, origPreview.width, origPreview.height);
    outPreview.removeAttribute("src");
    announce("Cleared image.");
  });

  window.addEventListener("pagehide", cleanupLoaded);
  syncControlUi();
}
