import { copyTextWithFeedback } from "../shared/copy";
import { initWorkspaceToggle } from "../shared/workspace";
import {
  buildDisplayEntries,
  buildUnifiedItems,
  computeDiff,
  type DiffInputFormat,
  type DiffOptions,
  type DiffResult,
  type DiffRow,
  type DiffViewMode,
  type DisplayEntry,
  findChangeHunks,
  findUnifiedChangeHunks,
  formatSqlText,
  type InlineSegment,
  isLikelyBinaryText,
  SAMPLE_DIFF_JSON_LEFT,
  SAMPLE_DIFF_JSON_RIGHT,
  SAMPLE_DIFF_SQL_LEFT,
  SAMPLE_DIFF_SQL_RIGHT,
  SAMPLE_DIFF_TEXT_LEFT,
  SAMPLE_DIFF_TEXT_RIGHT,
  toUnifiedPatch,
  tryFormatJsonText,
  type UnifiedLineItem,
  validateDiffFile,
} from "./engine";
import type { DiffWorkerRequest, DiffWorkerResponse } from "./worker";

const VIRTUALIZE_THRESHOLD = 300;
const AUTO_COLLAPSE_THRESHOLD = 500;
const VIRTUAL_ROW_HEIGHT = 24;
const VIRTUAL_OVERSCAN = 25;

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing required element #${id}`);
  return el as T;
}

function appendInlineSegments(
  parent: HTMLElement,
  segments: readonly InlineSegment[] | undefined,
  fallbackText: string,
): void {
  if (!segments || segments.length === 0) {
    parent.textContent = fallbackText;
    return;
  }
  for (const seg of segments) {
    if (seg.kind === "equal") {
      parent.appendChild(document.createTextNode(seg.text));
    } else {
      const mark = document.createElement("mark");
      mark.className = seg.kind === "add" ? "diff-mark-add" : "diff-mark-del";
      mark.textContent = seg.text;
      parent.appendChild(mark);
    }
  }
}

function createSpacerRow(heightPx: number): HTMLTableRowElement {
  const tr = document.createElement("tr");
  tr.setAttribute("aria-hidden", "true");
  const td = document.createElement("td");
  td.colSpan = 4;
  td.style.height = `${Math.max(0, Math.round(heightPx))}px`;
  td.style.padding = "0";
  td.style.border = "0";
  tr.appendChild(td);
  return tr;
}

function createCollapsedRow(
  hunkKey: string,
  hiddenCount: number,
  virtualized: boolean,
): HTMLTableRowElement {
  const tr = document.createElement("tr");
  tr.className = virtualized
    ? "diff-virt-row border-y border-base-content/8 bg-base-100/65"
    : "border-y border-base-content/8 bg-base-100/65";

  const td = document.createElement("td");
  td.colSpan = 4;
  td.className = "px-3 py-0.5 text-center font-mono text-[11px]";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.dataset.expandHunk = hunkKey;
  btn.className =
    "cursor-pointer rounded px-2 py-0.5 text-primary transition-colors hover:bg-primary/12 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary";
  const noun = hiddenCount === 1 ? "line" : "lines";
  btn.textContent = `Show ${hiddenCount.toLocaleString("en-US")} unchanged ${noun}`;

  td.appendChild(btn);
  tr.appendChild(td);
  return tr;
}

function createSplitRow(
  entry: DisplayEntry,
  virtualized: boolean,
  displayIndex: number,
  activeRowIndex: number | null,
): HTMLTableRowElement {
  if (entry.type === "collapsed") {
    return createCollapsedRow(entry.hunkKey, entry.hiddenCount, virtualized);
  }

  const { row } = entry;
  const tr = document.createElement("tr");
  tr.dataset.displayIdx = String(displayIndex);
  tr.className = virtualized
    ? "diff-virt-row border-b border-base-content/6 align-middle font-mono text-xs"
    : "border-b border-base-content/6 align-top font-mono text-xs leading-relaxed";
  if (activeRowIndex === displayIndex) tr.classList.add("diff-row-active");

  const cellWhitespace = virtualized ? "whitespace-pre" : "whitespace-pre-wrap break-all";

  const leftNum = document.createElement("td");
  leftNum.className =
    "diff-gutter w-12 shrink-0 border-r border-base-content/8 px-2 py-0.5 text-right text-[11px] tabular-nums";
  if (row.kind === "del" || row.kind === "modify") leftNum.classList.add("diff-row-del");
  else if (row.kind === "add") leftNum.classList.add("diff-row-empty");
  leftNum.textContent = row.leftLine !== null ? String(row.leftLine) : "";

  const leftCell = document.createElement("td");
  leftCell.className = `w-1/2 border-r border-base-content/10 px-3 py-0.5 ${cellWhitespace}`;
  if (row.kind === "del" || row.kind === "modify") {
    leftCell.classList.add("diff-row-del");
    appendInlineSegments(leftCell, row.leftSegments, row.leftText ?? "");
  } else if (row.kind === "add") {
    leftCell.classList.add("diff-row-empty");
  } else {
    leftCell.textContent = row.leftText ?? "";
  }

  const rightNum = document.createElement("td");
  rightNum.className =
    "diff-gutter w-12 shrink-0 border-r border-base-content/8 px-2 py-0.5 text-right text-[11px] tabular-nums";
  if (row.kind === "add" || row.kind === "modify") rightNum.classList.add("diff-row-add");
  else if (row.kind === "del") rightNum.classList.add("diff-row-empty");
  rightNum.textContent = row.rightLine !== null ? String(row.rightLine) : "";

  const rightCell = document.createElement("td");
  rightCell.className = `w-1/2 px-3 py-0.5 ${cellWhitespace}`;
  if (row.kind === "add" || row.kind === "modify") {
    rightCell.classList.add("diff-row-add");
    appendInlineSegments(rightCell, row.rightSegments, row.rightText ?? "");
  } else if (row.kind === "del") {
    rightCell.classList.add("diff-row-empty");
  } else {
    rightCell.textContent = row.rightText ?? "";
  }

  tr.append(leftNum, leftCell, rightNum, rightCell);
  return tr;
}

function createUnifiedRow(
  item: UnifiedLineItem,
  virtualized: boolean,
  displayIndex: number,
  activeRowIndex: number | null,
): HTMLTableRowElement {
  if (item.type === "collapsed") {
    return createCollapsedRow(item.hunkKey ?? "", item.hiddenCount ?? 0, virtualized);
  }

  const kind = item.kind ?? "equal";
  const tr = document.createElement("tr");
  tr.dataset.displayIdx = String(displayIndex);
  tr.className = virtualized
    ? "diff-virt-row border-b border-base-content/6 align-middle font-mono text-xs"
    : "border-b border-base-content/6 align-top font-mono text-xs leading-relaxed";
  if (kind === "add") tr.classList.add("diff-row-add");
  else if (kind === "del") tr.classList.add("diff-row-del");
  if (activeRowIndex === displayIndex) tr.classList.add("diff-row-active");

  const lNum = document.createElement("td");
  lNum.className =
    "diff-gutter w-12 border-r border-base-content/8 px-2 py-0.5 text-right text-[11px] tabular-nums";
  lNum.textContent = item.leftLine != null ? String(item.leftLine) : "";

  const rNum = document.createElement("td");
  rNum.className =
    "diff-gutter w-12 border-r border-base-content/8 px-2 py-0.5 text-right text-[11px] tabular-nums";
  rNum.textContent = item.rightLine != null ? String(item.rightLine) : "";

  const marker = document.createElement("td");
  marker.className = "w-6 px-1.5 py-0.5 text-center select-none";
  if (kind === "add") {
    marker.classList.add("dev-status-ok", "font-semibold");
    marker.textContent = "+";
  } else if (kind === "del") {
    marker.classList.add("dev-status-err", "font-semibold");
    marker.textContent = "−";
  } else {
    marker.classList.add("diff-gutter");
    marker.textContent = " ";
  }

  const content = document.createElement("td");
  content.className = virtualized
    ? "px-2 py-0.5 whitespace-pre"
    : "px-2 py-0.5 whitespace-pre-wrap break-all";
  appendInlineSegments(content, item.segments, item.text ?? "");

  tr.append(lNum, rNum, marker, content);
  return tr;
}

export function initDiffChecker(): void {
  const root = document.getElementById("diff-checker-app");
  if (!root) return;

  const leftPane = byId<HTMLElement>("diff-left-pane");
  const rightPane = byId<HTMLElement>("diff-right-pane");
  const leftFileInput = byId<HTMLInputElement>("diff-left-file");
  const rightFileInput = byId<HTMLInputElement>("diff-right-file");
  const leftFilenameEl = byId<HTMLElement>("diff-left-filename");
  const rightFilenameEl = byId<HTMLElement>("diff-right-filename");
  const leftInput = byId<HTMLTextAreaElement>("diff-left-input");
  const rightInput = byId<HTMLTextAreaElement>("diff-right-input");
  const leftErrorBox = byId<HTMLElement>("diff-left-error");
  const rightErrorBox = byId<HTMLElement>("diff-right-error");
  const limitBanner = byId<HTMLElement>("diff-limit-banner");
  const limitText = byId<HTMLElement>("diff-limit-text");

  const loadSampleBtn = byId<HTMLButtonElement>("diff-load-sample");
  const swapBtn = byId<HTMLButtonElement>("diff-swap-btn");
  const clearBtn = byId<HTMLButtonElement>("diff-clear-btn");
  const liveRegion = byId<HTMLElement>("diff-live-region");

  const formatButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("button[data-diff-format]"),
  );
  const textOptsGroup = byId<HTMLElement>("diff-opts-text");
  const jsonOptsGroup = byId<HTMLElement>("diff-opts-json");
  const sqlOptsGroup = byId<HTMLElement>("diff-opts-sql");

  const ignoreCaseToggle = byId<HTMLButtonElement>("diff-ignore-case");
  const jsonNormalizeToggle = byId<HTMLButtonElement>("diff-json-normalize");
  const formatJsonBtn = byId<HTMLButtonElement>("diff-format-json");
  const sqlNormalizeToggle = byId<HTMLButtonElement>("diff-sql-normalize");
  const sqlCommentsToggle = byId<HTMLButtonElement>("diff-sql-comments");
  const formatSqlBtn = byId<HTMLButtonElement>("diff-format-sql");

  const ignoreWsToggle = byId<HTMLButtonElement>("diff-ignore-ws");
  const collapseToggle = byId<HTMLButtonElement>("diff-collapse-unchanged");
  const viewButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("button[data-diff-view]"),
  );
  const hunkNav = byId<HTMLElement>("diff-hunk-nav");
  const prevHunkBtn = byId<HTMLButtonElement>("diff-prev-hunk");
  const nextHunkBtn = byId<HTMLButtonElement>("diff-next-hunk");
  const hunkCounterEl = byId<HTMLElement>("diff-hunk-counter");
  const copyDiffBtn = byId<HTMLButtonElement>("diff-copy-btn");
  const downloadDiffBtn = byId<HTMLButtonElement>("diff-download-btn");

  const emptyState = byId<HTMLElement>("diff-empty-state");
  const outputRegion = byId<HTMLElement>("diff-output-region");
  const statsBadge = byId<HTMLElement>("diff-stats-badge");
  const statsDetail = byId<HTMLElement>("diff-stats-detail");
  const computingBadge = byId<HTMLElement>("diff-computing-badge");
  const splitWrap = byId<HTMLElement>("diff-split-wrap");
  const splitTbody = byId<HTMLTableSectionElement>("diff-split-tbody");
  const unifiedWrap = byId<HTMLElement>("diff-unified-wrap");
  const unifiedTbody = byId<HTMLTableSectionElement>("diff-unified-tbody");

  const narrowMedia =
    typeof window.matchMedia === "function" ? window.matchMedia("(max-width: 767px)") : null;
  let inputFormat: DiffInputFormat = "text";
  let viewMode: DiffViewMode = narrowMedia?.matches ? "unified" : "split";
  let userTouchedViewMode = false;
  let formatJson = true;
  let normalizeSql = true;
  let ignoreSqlComments = false;
  let ignoreWhitespace = false;
  let ignoreCase = false;
  let collapseUnchanged = false;
  let userTouchedCollapse = false;

  let leftFilename = "";
  let rightFilename = "";
  let lastRows: readonly DiffRow[] = [];
  let expandedHunks = new Set<string>();
  let currentSplitEntries: readonly DisplayEntry[] = [];
  let currentUnifiedItems: readonly UnifiedLineItem[] = [];
  let currentHunkIndices: number[] = [];
  let activeHunkPos = -1;
  let isVirtualized = false;
  let lastVirtRange = "";
  let scrollRafId = 0;

  let requestSeq = 0;
  let debounceTimer: number | null = null;
  let computingTimer: number | null = null;
  let worker: Worker | null = null;

  const ensureWorker = (): Worker | null => {
    if (worker) return worker;
    if (typeof Worker === "undefined") return null;
    try {
      worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
      worker.addEventListener("message", (event: MessageEvent<DiffWorkerResponse>) => {
        if (event.data.id !== requestSeq) return;
        clearComputingIndicator();
        applyDiffResult(event.data.result);
      });
      worker.addEventListener("error", () => {
        // Gracefully fall back to main-thread execution if worker fails
        worker?.terminate();
        worker = null;
      });
      return worker;
    } catch {
      return null;
    }
  };

  const announce = (msg: string): void => {
    liveRegion.textContent = msg;
  };

  const clearComputingIndicator = (): void => {
    if (computingTimer !== null) {
      window.clearTimeout(computingTimer);
      computingTimer = null;
    }
    computingBadge.hidden = true;
  };

  const syncViewButtons = (): void => {
    for (const btn of viewButtons) {
      btn.setAttribute("aria-pressed", btn.dataset.diffView === viewMode ? "true" : "false");
    }
  };

  const syncFilenameChips = (): void => {
    leftFilenameEl.hidden = leftFilename.length === 0;
    leftFilenameEl.textContent = leftFilename;
    rightFilenameEl.hidden = rightFilename.length === 0;
    rightFilenameEl.textContent = rightFilename;
  };

  const syncHunkNavUi = (): void => {
    const count = currentHunkIndices.length;
    hunkNav.hidden = count === 0;
    if (count === 0) {
      hunkCounterEl.textContent = "";
      return;
    }
    hunkCounterEl.textContent =
      activeHunkPos >= 0
        ? `${activeHunkPos + 1} / ${count}`
        : `${count} ${count === 1 ? "change" : "changes"}`;
  };

  const syncModeControls = (): void => {
    for (const btn of formatButtons) {
      btn.setAttribute("aria-pressed", btn.dataset.diffFormat === inputFormat ? "true" : "false");
    }
    textOptsGroup.hidden = inputFormat !== "text";
    jsonOptsGroup.hidden = inputFormat !== "json";
    sqlOptsGroup.hidden = inputFormat !== "sql";

    const placeholders: Record<DiffInputFormat, [string, string]> = {
      text: [
        "Paste or drop original text, code, or config...",
        "Paste or drop modified text, code, or config...",
      ],
      json: ["Paste or drop original JSON...", "Paste or drop modified JSON..."],
      sql: ["Paste or drop original SQL query...", "Paste or drop modified SQL query..."],
    };
    const [leftPh, rightPh] = placeholders[inputFormat];
    leftInput.placeholder = leftPh;
    rightInput.placeholder = rightPh;
  };

  const renderVisibleWindow = (): void => {
    const isSplit = viewMode === "split";
    const container = isSplit ? splitWrap : unifiedWrap;
    const tbody = isSplit ? splitTbody : unifiedTbody;
    const total = isSplit ? currentSplitEntries.length : currentUnifiedItems.length;
    const activeRowIndex = activeHunkPos >= 0 ? (currentHunkIndices[activeHunkPos] ?? null) : null;

    if (!isVirtualized) {
      const frag = document.createDocumentFragment();
      if (isSplit) {
        currentSplitEntries.forEach((entry, idx) =>
          frag.appendChild(createSplitRow(entry, false, idx, activeRowIndex)),
        );
      } else {
        currentUnifiedItems.forEach((item, idx) =>
          frag.appendChild(createUnifiedRow(item, false, idx, activeRowIndex)),
        );
      }
      tbody.replaceChildren(frag);
      return;
    }

    const viewportHeight = container.clientHeight || 560;
    const scrollTop = container.scrollTop;
    const start = Math.max(0, Math.floor(scrollTop / VIRTUAL_ROW_HEIGHT) - VIRTUAL_OVERSCAN);
    const visibleCount = Math.ceil(viewportHeight / VIRTUAL_ROW_HEIGHT) + VIRTUAL_OVERSCAN * 2;
    const end = Math.min(total, start + visibleCount);

    const rangeKey = `${viewMode}:${start}:${end}:${total}:${activeRowIndex ?? -1}`;
    if (rangeKey === lastVirtRange) return;
    lastVirtRange = rangeKey;

    const frag = document.createDocumentFragment();
    if (start > 0) {
      frag.appendChild(createSpacerRow(start * VIRTUAL_ROW_HEIGHT));
    }
    if (isSplit) {
      for (let i = start; i < end; i += 1) {
        const entry = currentSplitEntries[i];
        if (entry) frag.appendChild(createSplitRow(entry, true, i, activeRowIndex));
      }
    } else {
      for (let i = start; i < end; i += 1) {
        const item = currentUnifiedItems[i];
        if (item) frag.appendChild(createUnifiedRow(item, true, i, activeRowIndex));
      }
    }
    if (end < total) {
      frag.appendChild(createSpacerRow((total - end) * VIRTUAL_ROW_HEIGHT));
    }
    tbody.replaceChildren(frag);
  };

  const renderTable = (resetScroll: boolean): void => {
    currentSplitEntries = buildDisplayEntries(lastRows, collapseUnchanged, 3, expandedHunks);
    currentUnifiedItems = viewMode === "unified" ? buildUnifiedItems(currentSplitEntries) : [];
    currentHunkIndices =
      viewMode === "split"
        ? findChangeHunks(currentSplitEntries)
        : findUnifiedChangeHunks(currentUnifiedItems);
    if (resetScroll || activeHunkPos >= currentHunkIndices.length) {
      activeHunkPos = -1;
    }

    const isSplit = viewMode === "split";
    const visibleTotal = isSplit ? currentSplitEntries.length : currentUnifiedItems.length;
    isVirtualized = visibleTotal > VIRTUALIZE_THRESHOLD;
    lastVirtRange = "";

    splitWrap.hidden = !isSplit;
    unifiedWrap.hidden = isSplit;
    splitWrap.classList.toggle("diff-virtualized", isVirtualized && isSplit);
    unifiedWrap.classList.toggle("diff-virtualized", isVirtualized && !isSplit);

    if (resetScroll) {
      splitWrap.scrollTop = 0;
      unifiedWrap.scrollTop = 0;
    }

    syncHunkNavUi();
    renderVisibleWindow();
  };

  const jumpToHunk = (delta: 1 | -1): void => {
    const count = currentHunkIndices.length;
    if (count === 0) return;

    if (activeHunkPos < 0) {
      activeHunkPos = delta > 0 ? 0 : count - 1;
    } else {
      activeHunkPos = (activeHunkPos + delta + count) % count;
    }

    const rowIdx = currentHunkIndices[activeHunkPos];
    if (rowIdx === undefined) return;

    syncHunkNavUi();
    const isSplit = viewMode === "split";
    const container = isSplit ? splitWrap : unifiedWrap;
    const tbody = isSplit ? splitTbody : unifiedTbody;

    if (isVirtualized) {
      const targetTop = Math.max(
        0,
        rowIdx * VIRTUAL_ROW_HEIGHT - Math.floor((container.clientHeight || 560) / 3),
      );
      container.scrollTop = targetTop;
      lastVirtRange = "";
      renderVisibleWindow();
    } else {
      renderVisibleWindow();
      const targetRow = tbody.querySelector<HTMLTableRowElement>(
        `tr[data-display-idx="${rowIdx}"]`,
      );
      targetRow?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    announce(`Jumped to change ${activeHunkPos + 1} of ${count}.`);
  };

  const loadFileIntoSide = async (side: "left" | "right", file: File): Promise<void> => {
    const errorEl = side === "left" ? leftErrorBox : rightErrorBox;
    const inputEl = side === "left" ? leftInput : rightInput;
    const validationErr = validateDiffFile(file.size, file.type);
    if (validationErr) {
      errorEl.hidden = false;
      errorEl.textContent = validationErr;
      inputEl.setAttribute("aria-invalid", "true");
      return;
    }

    try {
      const text = await file.text();
      if (isLikelyBinaryText(text)) {
        errorEl.hidden = false;
        errorEl.textContent =
          "Binary files cannot be compared as text. Choose a text, code, JSON, SQL, or config file.";
        inputEl.setAttribute("aria-invalid", "true");
        return;
      }
      errorEl.hidden = true;
      inputEl.removeAttribute("aria-invalid");
      inputEl.value = text;
      if (side === "left") leftFilename = file.name;
      else rightFilename = file.name;
      syncFilenameChips();

      const lower = file.name.toLowerCase();
      if (lower.endsWith(".json") && inputFormat !== "json") {
        inputFormat = "json";
        syncModeControls();
      } else if (lower.endsWith(".sql") && inputFormat !== "sql") {
        inputFormat = "sql";
        syncModeControls();
      }

      runDiff();
      announce(`Loaded ${file.name} into ${side === "left" ? "Original" : "Modified"}.`);
    } catch {
      errorEl.hidden = false;
      errorEl.textContent = "Could not read the selected file.";
      inputEl.setAttribute("aria-invalid", "true");
    }
  };

  const bindFilePane = (
    pane: HTMLElement,
    fileInput: HTMLInputElement,
    side: "left" | "right",
  ): void => {
    fileInput.addEventListener("change", () => {
      const file = fileInput.files?.[0];
      if (file) void loadFileIntoSide(side, file);
      fileInput.value = "";
    });

    pane.addEventListener("dragenter", (e) => {
      if (e.dataTransfer?.types.includes("Files")) {
        e.preventDefault();
        pane.classList.add("dropzone-active");
      }
    });
    pane.addEventListener("dragover", (e) => {
      if (e.dataTransfer?.types.includes("Files")) {
        e.preventDefault();
        pane.classList.add("dropzone-active");
      }
    });
    pane.addEventListener("dragleave", (e) => {
      if (!pane.contains(e.relatedTarget as Node | null)) {
        pane.classList.remove("dropzone-active");
      }
    });
    pane.addEventListener("drop", (e) => {
      const files = e.dataTransfer?.files;
      pane.classList.remove("dropzone-active");
      if (!files || files.length === 0) return;
      e.preventDefault();
      if (files.length >= 2) {
        const first = files[0];
        const second = files[1];
        if (first) void loadFileIntoSide("left", first);
        if (second) void loadFileIntoSide("right", second);
      } else if (files[0]) {
        void loadFileIntoSide(side, files[0]);
      }
    });
  };

  const applyDiffResult = (result: DiffResult): void => {
    if (result.kind === "limit-exceeded") {
      limitBanner.hidden = false;
      limitText.textContent = result.error.message;
      leftInput.setAttribute("aria-invalid", result.error.side === "left" ? "true" : "false");
      rightInput.setAttribute("aria-invalid", result.error.side === "right" ? "true" : "false");
      emptyState.hidden = true;
      outputRegion.hidden = true;
      lastRows = [];
      return;
    }

    limitBanner.hidden = true;
    limitText.textContent = "";

    if (result.parseNotice.leftError) {
      leftErrorBox.hidden = false;
      leftErrorBox.textContent = `Original is not valid JSON (${result.parseNotice.leftError}) — comparing raw text.`;
      leftInput.setAttribute("aria-invalid", "true");
    } else {
      leftErrorBox.hidden = true;
      leftInput.removeAttribute("aria-invalid");
    }

    if (result.parseNotice.rightError) {
      rightErrorBox.hidden = false;
      rightErrorBox.textContent = `Modified is not valid JSON (${result.parseNotice.rightError}) — comparing raw text.`;
      rightInput.setAttribute("aria-invalid", "true");
    } else {
      rightErrorBox.hidden = true;
      rightInput.removeAttribute("aria-invalid");
    }

    lastRows = result.rows;
    expandedHunks = new Set();

    // Auto-collapse unchanged lines on large diffs (> 500 rows) unless the user explicitly toggled it
    if (
      !userTouchedCollapse &&
      result.stats.totalRows > AUTO_COLLAPSE_THRESHOLD &&
      !result.stats.identical
    ) {
      collapseUnchanged = true;
      collapseToggle.setAttribute("aria-pressed", "true");
    }

    emptyState.hidden = true;
    outputRegion.hidden = false;

    if (result.stats.identical) {
      statsBadge.textContent = "Identical";
      statsBadge.className = "dev-badge-ok rounded-md px-2 py-0.5 font-mono text-xs font-medium";
      statsDetail.textContent = `${result.stats.unchanged.toLocaleString("en-US")} matching ${result.stats.unchanged === 1 ? "line" : "lines"}`;
    } else {
      statsBadge.textContent = `+${result.stats.added.toLocaleString("en-US")} / −${result.stats.removed.toLocaleString("en-US")}`;
      statsBadge.className =
        "rounded-md bg-primary/14 px-2 py-0.5 font-mono text-xs font-medium text-primary";
      statsDetail.textContent = `${result.stats.unchanged.toLocaleString("en-US")} unchanged`;
    }

    renderTable(true);
  };

  const getDiffOptions = (): DiffOptions => ({
    inputFormat,
    formatJson,
    sortJsonKeys: formatJson,
    normalizeSql,
    ignoreSqlComments,
    ignoreWhitespace,
    ignoreCase,
  });

  const runDiff = (): void => {
    const rawLeft = leftInput.value;
    const rawRight = rightInput.value;

    if (rawLeft.length === 0 && rawRight.length === 0) {
      clearComputingIndicator();
      limitBanner.hidden = true;
      leftErrorBox.hidden = true;
      rightErrorBox.hidden = true;
      leftInput.removeAttribute("aria-invalid");
      rightInput.removeAttribute("aria-invalid");
      emptyState.hidden = false;
      outputRegion.hidden = true;
      lastRows = [];
      return;
    }

    const id = ++requestSeq;
    const options = getDiffOptions();
    const activeWorker = ensureWorker();

    if (activeWorker) {
      if (computingTimer !== null) window.clearTimeout(computingTimer);
      computingTimer = window.setTimeout(() => {
        computingBadge.hidden = false;
      }, 120);
      const req: DiffWorkerRequest = { id, rawLeft, rawRight, options };
      activeWorker.postMessage(req);
    } else {
      clearComputingIndicator();
      applyDiffResult(computeDiff(rawLeft, rawRight, options));
    }
  };

  const scheduleRunDiff = (): void => {
    if (debounceTimer !== null) window.clearTimeout(debounceTimer);
    const totalChars = leftInput.value.length + rightInput.value.length;
    const delay = totalChars > 100_000 ? 220 : 60;
    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      runDiff();
    }, delay);
  };

  const onVirtualScroll = (): void => {
    if (!isVirtualized || scrollRafId !== 0) return;
    scrollRafId = window.requestAnimationFrame(() => {
      scrollRafId = 0;
      renderVisibleWindow();
    });
  };

  splitWrap.addEventListener("scroll", onVirtualScroll, { passive: true });
  unifiedWrap.addEventListener("scroll", onVirtualScroll, { passive: true });

  // Click delegation for "Show N unchanged lines" expand buttons
  const onExpandClick = (event: MouseEvent): void => {
    const btn = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>(
      "button[data-expand-hunk]",
    );
    const key = btn?.dataset.expandHunk;
    if (!key) return;
    expandedHunks.add(key);
    renderTable(false);
    announce("Expanded hidden unchanged lines.");
  };

  splitTbody.addEventListener("click", onExpandClick);
  unifiedTbody.addEventListener("click", onExpandClick);

  leftInput.addEventListener("input", scheduleRunDiff);
  rightInput.addEventListener("input", scheduleRunDiff);

  for (const btn of formatButtons) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.diffFormat as DiffInputFormat | undefined;
      if (!next || next === inputFormat) return;
      inputFormat = next;
      syncModeControls();
      runDiff();
      announce(`Switched input mode to ${next.toUpperCase()}.`);
    });
  }

  ignoreCaseToggle.addEventListener("click", () => {
    ignoreCase = !ignoreCase;
    ignoreCaseToggle.setAttribute("aria-pressed", ignoreCase ? "true" : "false");
    runDiff();
  });

  jsonNormalizeToggle.addEventListener("click", () => {
    formatJson = !formatJson;
    jsonNormalizeToggle.setAttribute("aria-pressed", formatJson ? "true" : "false");
    runDiff();
    announce(
      formatJson
        ? "JSON pretty-print and key sorting enabled."
        : "JSON normalization disabled; comparing raw JSON text.",
    );
  });

  formatJsonBtn.addEventListener("click", () => {
    let count = 0;
    const leftRes = tryFormatJsonText(leftInput.value, formatJson);
    if (leftRes.ok && leftInput.value.trim().length > 0) {
      leftInput.value = leftRes.text;
      count += 1;
    }
    const rightRes = tryFormatJsonText(rightInput.value, formatJson);
    if (rightRes.ok && rightInput.value.trim().length > 0) {
      rightInput.value = rightRes.text;
      count += 1;
    }
    runDiff();
    announce(
      count > 0
        ? `Formatted ${count} JSON ${count === 1 ? "input" : "inputs"} in place.`
        : "Inputs are not valid JSON to format.",
    );
  });

  sqlNormalizeToggle.addEventListener("click", () => {
    normalizeSql = !normalizeSql;
    sqlNormalizeToggle.setAttribute("aria-pressed", normalizeSql ? "true" : "false");
    runDiff();
  });

  sqlCommentsToggle.addEventListener("click", () => {
    ignoreSqlComments = !ignoreSqlComments;
    sqlCommentsToggle.setAttribute("aria-pressed", ignoreSqlComments ? "true" : "false");
    runDiff();
  });

  formatSqlBtn.addEventListener("click", () => {
    if (leftInput.value.trim().length > 0) {
      leftInput.value = formatSqlText(leftInput.value, ignoreSqlComments);
    }
    if (rightInput.value.trim().length > 0) {
      rightInput.value = formatSqlText(rightInput.value, ignoreSqlComments);
    }
    runDiff();
    announce("Formatted SQL inputs in place.");
  });

  ignoreWsToggle.addEventListener("click", () => {
    ignoreWhitespace = !ignoreWhitespace;
    ignoreWsToggle.setAttribute("aria-pressed", ignoreWhitespace ? "true" : "false");
    runDiff();
  });

  collapseToggle.addEventListener("click", () => {
    userTouchedCollapse = true;
    collapseUnchanged = !collapseUnchanged;
    collapseToggle.setAttribute("aria-pressed", collapseUnchanged ? "true" : "false");
    expandedHunks = new Set();
    if (lastRows.length > 0) renderTable(true);
  });

  for (const btn of viewButtons) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.diffView as DiffViewMode | undefined;
      if (!next || next === viewMode) return;
      userTouchedViewMode = true;
      viewMode = next;
      syncViewButtons();
      if (lastRows.length > 0) renderTable(true);
    });
  }

  narrowMedia?.addEventListener("change", (event) => {
    if (userTouchedViewMode) return;
    viewMode = event.matches ? "unified" : "split";
    syncViewButtons();
    if (lastRows.length > 0) renderTable(true);
  });

  prevHunkBtn.addEventListener("click", () => jumpToHunk(-1));
  nextHunkBtn.addEventListener("click", () => jumpToHunk(1));

  swapBtn.addEventListener("click", () => {
    const tmp = leftInput.value;
    leftInput.value = rightInput.value;
    rightInput.value = tmp;
    const tmpName = leftFilename;
    leftFilename = rightFilename;
    rightFilename = tmpName;
    syncFilenameChips();
    runDiff();
    announce("Swapped original and modified inputs.");
  });

  loadSampleBtn.addEventListener("click", () => {
    leftFilename = "";
    rightFilename = "";
    syncFilenameChips();
    if (inputFormat === "json") {
      leftInput.value = SAMPLE_DIFF_JSON_LEFT;
      rightInput.value = SAMPLE_DIFF_JSON_RIGHT;
    } else if (inputFormat === "sql") {
      leftInput.value = SAMPLE_DIFF_SQL_LEFT;
      rightInput.value = SAMPLE_DIFF_SQL_RIGHT;
    } else {
      leftInput.value = SAMPLE_DIFF_TEXT_LEFT;
      rightInput.value = SAMPLE_DIFF_TEXT_RIGHT;
    }
    runDiff();
    announce(`Loaded example ${inputFormat.toUpperCase()} diff.`);
  });

  clearBtn.addEventListener("click", () => {
    leftInput.value = "";
    rightInput.value = "";
    leftFilename = "";
    rightFilename = "";
    syncFilenameChips();
    userTouchedCollapse = false;
    collapseUnchanged = false;
    collapseToggle.setAttribute("aria-pressed", "false");
    runDiff();
    leftInput.focus();
    announce("Cleared both inputs.");
  });

  copyDiffBtn.addEventListener("click", () => {
    if (lastRows.length === 0) return;
    void copyTextWithFeedback(
      copyDiffBtn,
      toUnifiedPatch(
        lastRows,
        leftFilename || rightFilename ? { left: leftFilename, right: rightFilename } : undefined,
      ),
      "Diff copied",
    );
  });

  downloadDiffBtn.addEventListener("click", () => {
    if (lastRows.length === 0) return;
    const patch = toUnifiedPatch(lastRows, {
      left: leftFilename || "original",
      right: rightFilename || "modified",
    });
    const blob = new Blob([`${patch}\n`], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "changes.diff";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
    announce("Downloaded unified diff patch.");
  });

  bindFilePane(leftPane, leftFileInput, "left");
  bindFilePane(rightPane, rightFileInput, "right");

  const workspaceToggle = document.getElementById(
    "diff-workspace-toggle",
  ) as HTMLButtonElement | null;
  const disposeWorkspace = workspaceToggle ? initWorkspaceToggle(workspaceToggle) : null;

  window.addEventListener("pagehide", (event) => {
    if (!event.persisted) {
      disposeWorkspace?.();
    }
    worker?.terminate();
    worker = null;
  });

  syncModeControls();
  syncViewButtons();
  syncFilenameChips();
  if (leftInput.value.length > 0 || rightInput.value.length > 0) {
    runDiff();
  }
}
