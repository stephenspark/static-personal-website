import { copyTextWithFeedback } from "../shared/copy";
import {
  buildDisplayEntries,
  computeDiff,
  type DiffRow,
  type DiffViewMode,
  type InlineSegment,
  SAMPLE_DIFF_LEFT,
  SAMPLE_DIFF_RIGHT,
  toUnifiedPatch,
  tryFormatJsonText,
} from "./engine";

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

function renderSplitTable(rows: ReturnType<typeof buildDisplayEntries>): DocumentFragment {
  const frag = document.createDocumentFragment();

  for (const entry of rows) {
    const tr = document.createElement("tr");
    if (entry.type === "collapsed") {
      tr.className = "border-y border-base-content/8 bg-base-100/60";
      const td = document.createElement("td");
      td.colSpan = 4;
      td.className = "px-3 py-1.5 text-center font-mono text-[11px] text-base-content/65";
      const noun = entry.hiddenCount === 1 ? "line" : "lines";
      td.textContent = `··· ${entry.hiddenCount} unchanged ${noun} hidden ···`;
      tr.appendChild(td);
      frag.appendChild(tr);
      continue;
    }

    const { row } = entry;
    tr.className = "border-b border-base-content/6 align-top font-mono text-xs leading-relaxed";

    // Left line number
    const leftNum = document.createElement("td");
    leftNum.className =
      "diff-gutter w-10 shrink-0 border-r border-base-content/8 px-2 py-0.5 text-right text-[11px] tabular-nums";
    if (row.kind === "del" || row.kind === "modify") leftNum.classList.add("diff-row-del");
    else if (row.kind === "add") leftNum.classList.add("diff-row-empty");
    leftNum.textContent = row.leftLine !== null ? String(row.leftLine) : "";

    // Left code cell
    const leftCell = document.createElement("td");
    leftCell.className =
      "w-1/2 border-r border-base-content/10 px-3 py-0.5 whitespace-pre-wrap break-all";
    if (row.kind === "del" || row.kind === "modify") {
      leftCell.classList.add("diff-row-del");
      appendInlineSegments(leftCell, row.leftSegments, row.leftText ?? "");
    } else if (row.kind === "add") {
      leftCell.classList.add("diff-row-empty");
    } else {
      leftCell.textContent = row.leftText ?? "";
    }

    // Right line number
    const rightNum = document.createElement("td");
    rightNum.className =
      "diff-gutter w-10 shrink-0 border-r border-base-content/8 px-2 py-0.5 text-right text-[11px] tabular-nums";
    if (row.kind === "add" || row.kind === "modify") rightNum.classList.add("diff-row-add");
    else if (row.kind === "del") rightNum.classList.add("diff-row-empty");
    rightNum.textContent = row.rightLine !== null ? String(row.rightLine) : "";

    // Right code cell
    const rightCell = document.createElement("td");
    rightCell.className = "w-1/2 px-3 py-0.5 whitespace-pre-wrap break-all";
    if (row.kind === "add" || row.kind === "modify") {
      rightCell.classList.add("diff-row-add");
      appendInlineSegments(rightCell, row.rightSegments, row.rightText ?? "");
    } else if (row.kind === "del") {
      rightCell.classList.add("diff-row-empty");
    } else {
      rightCell.textContent = row.rightText ?? "";
    }

    tr.append(leftNum, leftCell, rightNum, rightCell);
    frag.appendChild(tr);
  }

  return frag;
}

function appendUnifiedLine(
  frag: DocumentFragment,
  kind: "equal" | "del" | "add",
  leftLine: number | null,
  rightLine: number | null,
  text: string,
  segments?: readonly InlineSegment[],
): void {
  const tr = document.createElement("tr");
  tr.className = "border-b border-base-content/6 align-top font-mono text-xs leading-relaxed";
  if (kind === "add") tr.classList.add("diff-row-add");
  else if (kind === "del") tr.classList.add("diff-row-del");

  const lNum = document.createElement("td");
  lNum.className =
    "diff-gutter w-10 border-r border-base-content/8 px-2 py-0.5 text-right text-[11px] tabular-nums";
  lNum.textContent = leftLine !== null ? String(leftLine) : "";

  const rNum = document.createElement("td");
  rNum.className =
    "diff-gutter w-10 border-r border-base-content/8 px-2 py-0.5 text-right text-[11px] tabular-nums";
  rNum.textContent = rightLine !== null ? String(rightLine) : "";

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
  content.className = "px-2 py-0.5 whitespace-pre-wrap break-all";
  appendInlineSegments(content, segments, text);

  tr.append(lNum, rNum, marker, content);
  frag.appendChild(tr);
}

function renderUnifiedTable(rows: ReturnType<typeof buildDisplayEntries>): DocumentFragment {
  const frag = document.createDocumentFragment();

  for (const entry of rows) {
    if (entry.type === "collapsed") {
      const tr = document.createElement("tr");
      tr.className = "border-y border-base-content/8 bg-base-100/60";
      const td = document.createElement("td");
      td.colSpan = 4;
      td.className = "px-3 py-1.5 text-center font-mono text-[11px] text-base-content/65";
      const noun = entry.hiddenCount === 1 ? "line" : "lines";
      td.textContent = `··· ${entry.hiddenCount} unchanged ${noun} hidden ···`;
      tr.appendChild(td);
      frag.appendChild(tr);
      continue;
    }

    const { row } = entry;
    if (row.kind === "equal") {
      appendUnifiedLine(frag, "equal", row.leftLine, row.rightLine, row.leftText ?? "");
    } else if (row.kind === "del") {
      appendUnifiedLine(frag, "del", row.leftLine, null, row.leftText ?? "");
    } else if (row.kind === "add") {
      appendUnifiedLine(frag, "add", null, row.rightLine, row.rightText ?? "");
    } else {
      appendUnifiedLine(frag, "del", row.leftLine, null, row.leftText ?? "", row.leftSegments);
      appendUnifiedLine(frag, "add", null, row.rightLine, row.rightText ?? "", row.rightSegments);
    }
  }

  return frag;
}

export function initDiffChecker(): void {
  const root = document.getElementById("diff-checker-app");
  if (!root) return;

  const leftInput = byId<HTMLTextAreaElement>("diff-left-input");
  const rightInput = byId<HTMLTextAreaElement>("diff-right-input");
  const leftErrorBox = byId<HTMLElement>("diff-left-error");
  const rightErrorBox = byId<HTMLElement>("diff-right-error");
  const loadSampleBtn = byId<HTMLButtonElement>("diff-load-sample");
  const formatInputsBtn = byId<HTMLButtonElement>("diff-format-inputs");
  const swapBtn = byId<HTMLButtonElement>("diff-swap-btn");
  const clearBtn = byId<HTMLButtonElement>("diff-clear-btn");
  const liveRegion = byId<HTMLElement>("diff-live-region");

  const jsonNormalizeToggle = byId<HTMLButtonElement>("diff-json-normalize");
  const ignoreWsToggle = byId<HTMLButtonElement>("diff-ignore-ws");
  const changesOnlyToggle = byId<HTMLButtonElement>("diff-changes-only");
  const viewButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("button[data-diff-view]"),
  );
  const copyDiffBtn = byId<HTMLButtonElement>("diff-copy-btn");

  const emptyState = byId<HTMLElement>("diff-empty-state");
  const outputRegion = byId<HTMLElement>("diff-output-region");
  const statsBadge = byId<HTMLElement>("diff-stats-badge");
  const statsDetail = byId<HTMLElement>("diff-stats-detail");
  const splitWrap = byId<HTMLElement>("diff-split-wrap");
  const splitTbody = byId<HTMLTableSectionElement>("diff-split-tbody");
  const unifiedWrap = byId<HTMLElement>("diff-unified-wrap");
  const unifiedTbody = byId<HTMLTableSectionElement>("diff-unified-tbody");

  let viewMode: DiffViewMode = "split";
  let formatJson = false;
  let ignoreWhitespace = false;
  let changesOnly = false;
  let lastRows: readonly DiffRow[] = [];
  let debounceTimer: number | null = null;

  const announce = (msg: string): void => {
    liveRegion.textContent = msg;
  };

  const render = (): void => {
    const rawLeft = leftInput.value;
    const rawRight = rightInput.value;

    if (rawLeft.length === 0 && rawRight.length === 0) {
      leftErrorBox.hidden = true;
      rightErrorBox.hidden = true;
      leftInput.removeAttribute("aria-invalid");
      rightInput.removeAttribute("aria-invalid");
      emptyState.hidden = false;
      outputRegion.hidden = true;
      lastRows = [];
      return;
    }

    const result = computeDiff(rawLeft, rawRight, {
      formatJson,
      sortJsonKeys: formatJson,
      ignoreWhitespace,
    });
    lastRows = result.rows;

    if (result.jsonNotice.leftError) {
      leftErrorBox.hidden = false;
      leftErrorBox.textContent = `Original is not valid JSON (${result.jsonNotice.leftError}) — comparing raw text.`;
      leftInput.setAttribute("aria-invalid", "true");
    } else {
      leftErrorBox.hidden = true;
      leftInput.removeAttribute("aria-invalid");
    }

    if (result.jsonNotice.rightError) {
      rightErrorBox.hidden = false;
      rightErrorBox.textContent = `Modified is not valid JSON (${result.jsonNotice.rightError}) — comparing raw text.`;
      rightInput.setAttribute("aria-invalid", "true");
    } else {
      rightErrorBox.hidden = true;
      rightInput.removeAttribute("aria-invalid");
    }

    emptyState.hidden = true;
    outputRegion.hidden = false;

    if (result.stats.identical) {
      statsBadge.textContent = "Identical";
      statsBadge.className = "dev-badge-ok rounded-md px-2 py-0.5 font-mono text-xs font-medium";
      statsDetail.textContent = `${result.stats.unchanged} matching ${result.stats.unchanged === 1 ? "line" : "lines"}`;
    } else {
      statsBadge.textContent = `+${result.stats.added} / −${result.stats.removed}`;
      statsBadge.className =
        "rounded-md bg-primary/14 px-2 py-0.5 font-mono text-xs font-medium text-primary";
      statsDetail.textContent = `${result.stats.unchanged} unchanged`;
    }

    const entries = buildDisplayEntries(result.rows, changesOnly);
    const isSplit = viewMode === "split";
    splitWrap.hidden = !isSplit;
    unifiedWrap.hidden = isSplit;

    if (isSplit) {
      splitTbody.replaceChildren(renderSplitTable(entries));
    } else {
      unifiedTbody.replaceChildren(renderUnifiedTable(entries));
    }
  };

  const scheduleRender = (): void => {
    if (debounceTimer !== null) window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      render();
    }, 60);
  };

  leftInput.addEventListener("input", scheduleRender);
  rightInput.addEventListener("input", scheduleRender);

  jsonNormalizeToggle.addEventListener("click", () => {
    formatJson = !formatJson;
    jsonNormalizeToggle.setAttribute("aria-pressed", formatJson ? "true" : "false");
    render();
    announce(
      formatJson
        ? "JSON pretty-print and key sorting enabled before diffing."
        : "JSON normalization disabled; comparing raw text.",
    );
  });

  ignoreWsToggle.addEventListener("click", () => {
    ignoreWhitespace = !ignoreWhitespace;
    ignoreWsToggle.setAttribute("aria-pressed", ignoreWhitespace ? "true" : "false");
    render();
  });

  changesOnlyToggle.addEventListener("click", () => {
    changesOnly = !changesOnly;
    changesOnlyToggle.setAttribute("aria-pressed", changesOnly ? "true" : "false");
    render();
  });

  for (const btn of viewButtons) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.diffView as DiffViewMode | undefined;
      if (!next || next === viewMode) return;
      viewMode = next;
      for (const other of viewButtons) {
        other.setAttribute("aria-pressed", other.dataset.diffView === viewMode ? "true" : "false");
      }
      render();
    });
  }

  formatInputsBtn.addEventListener("click", () => {
    let formattedCount = 0;
    const leftRes = tryFormatJsonText(leftInput.value, formatJson);
    if (leftRes.ok && leftInput.value.trim().length > 0) {
      leftInput.value = leftRes.text;
      formattedCount += 1;
    }
    const rightRes = tryFormatJsonText(rightInput.value, formatJson);
    if (rightRes.ok && rightInput.value.trim().length > 0) {
      rightInput.value = rightRes.text;
      formattedCount += 1;
    }
    render();
    announce(
      formattedCount > 0
        ? `Formatted ${formattedCount} JSON ${formattedCount === 1 ? "input" : "inputs"} in place.`
        : "Inputs are not valid JSON to format.",
    );
  });

  swapBtn.addEventListener("click", () => {
    const tmp = leftInput.value;
    leftInput.value = rightInput.value;
    rightInput.value = tmp;
    render();
    announce("Swapped original and modified text.");
  });

  loadSampleBtn.addEventListener("click", () => {
    leftInput.value = SAMPLE_DIFF_LEFT;
    rightInput.value = SAMPLE_DIFF_RIGHT;
    render();
    announce("Loaded example JSON diff.");
  });

  clearBtn.addEventListener("click", () => {
    leftInput.value = "";
    rightInput.value = "";
    render();
    leftInput.focus();
    announce("Cleared both inputs.");
  });

  copyDiffBtn.addEventListener("click", () => {
    if (lastRows.length === 0) return;
    void copyTextWithFeedback(copyDiffBtn, toUnifiedPatch(lastRows), "Diff copied");
  });

  if (leftInput.value.length > 0 || rightInput.value.length > 0) {
    render();
  }
}
