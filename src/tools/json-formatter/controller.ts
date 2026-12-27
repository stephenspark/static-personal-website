import { initCopyButtons } from "../shared/copy";
import { renderHighlightedJson } from "../shared/json-highlight";
import { formatJsonInput, SAMPLE_JSON, unescapeJsonString, type JsonIndentMode } from "./engine";

const el = <T extends HTMLElement = HTMLElement>(id: string): T | null =>
  document.getElementById(id) as T | null;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function initJsonFormatter(): void {
  const root = el("json-formatter-app");
  if (!root) return;

  initCopyButtons();

  const inputEl = el<HTMLTextAreaElement>("json-input");
  const loadSampleBtn = el<HTMLButtonElement>("json-load-sample");
  const unescapeBtn = el<HTMLButtonElement>("json-unescape-btn");
  const clearBtn = el<HTMLButtonElement>("json-clear-btn");
  const sortKeysBtn = el<HTMLButtonElement>("json-sort-keys");
  const indentButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("button[data-json-indent]"),
  );

  const errorBox = el("json-error-box");
  const errorText = el("json-error-text");
  const statsBar = el("json-stats-bar");
  const rootTypeBadge = el("json-root-type");
  const statsDetail = el("json-stats-detail");
  const outputEmpty = el("json-output-empty");
  const outputCode = el("json-output-code");
  const liveRegion = el("json-live-region");

  let indent: JsonIndentMode = "2";
  let sortKeys = false;

  const render = (): void => {
    const raw = inputEl?.value ?? "";
    const result = formatJsonInput(raw, { indent, sortKeys });

    if (result.kind === "empty") {
      inputEl?.removeAttribute("aria-invalid");
      if (errorBox) errorBox.hidden = true;
      if (statsBar) statsBar.hidden = true;
      if (unescapeBtn) unescapeBtn.hidden = true;
      if (outputEmpty) outputEmpty.hidden = false;
      if (outputCode) {
        outputCode.hidden = true;
        outputCode.textContent = "";
      }
      return;
    }

    if (result.kind === "error") {
      inputEl?.setAttribute("aria-invalid", "true");
      if (unescapeBtn) unescapeBtn.hidden = true;
      if (statsBar) statsBar.hidden = true;
      if (outputEmpty) outputEmpty.hidden = true;
      if (outputCode) {
        outputCode.hidden = true;
        outputCode.textContent = "";
      }
      if (errorBox && errorText) {
        const loc =
          result.line !== null && result.column !== null
            ? ` (line ${result.line}, col ${result.column})`
            : "";
        errorText.textContent = `${result.message}${loc}`;
        errorBox.hidden = false;
      }
      return;
    }

    inputEl?.removeAttribute("aria-invalid");
    if (errorBox) errorBox.hidden = true;
    if (outputEmpty) outputEmpty.hidden = true;
    if (unescapeBtn) unescapeBtn.hidden = !result.stats.canUnescape;

    if (statsBar) statsBar.hidden = false;
    if (rootTypeBadge) rootTypeBadge.textContent = result.stats.rootType;
    if (statsDetail) {
      statsDetail.textContent = `${result.stats.keyCount} keys · depth ${result.stats.maxDepth} · ${formatBytes(result.stats.inputBytes)} → ${formatBytes(result.stats.outputBytes)}`;
    }

    if (outputCode) {
      outputCode.hidden = false;
      renderHighlightedJson(outputCode, result.formatted);
    }
  };

  inputEl?.addEventListener("input", render);

  for (const btn of indentButtons) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.jsonIndent as JsonIndentMode | undefined;
      if (!next || next === indent) return;
      indent = next;
      for (const other of indentButtons) {
        other.setAttribute("aria-pressed", other.dataset.jsonIndent === indent ? "true" : "false");
      }
      render();
    });
  }

  sortKeysBtn?.addEventListener("click", () => {
    sortKeys = !sortKeys;
    sortKeysBtn.setAttribute("aria-pressed", sortKeys ? "true" : "false");
    render();
  });

  unescapeBtn?.addEventListener("click", () => {
    if (!inputEl) return;
    const unwrapped = unescapeJsonString(inputEl.value);
    if (unwrapped !== null) {
      inputEl.value = unwrapped;
      render();
      if (liveRegion) liveRegion.textContent = "Unescaped nested JSON string.";
    }
  });

  loadSampleBtn?.addEventListener("click", () => {
    if (!inputEl) return;
    inputEl.value = SAMPLE_JSON;
    render();
    if (liveRegion) liveRegion.textContent = "Loaded sample JSON payload.";
  });

  clearBtn?.addEventListener("click", () => {
    if (!inputEl) return;
    inputEl.value = "";
    render();
    inputEl.focus();
    if (liveRegion) liveRegion.textContent = "Cleared JSON input.";
  });
}
