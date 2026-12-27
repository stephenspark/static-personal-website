import { copyTextWithFeedback, initCopyButtons } from "../shared/copy";
import {
  inspectUrl,
  SAMPLE_BASE64,
  SAMPLE_OAUTH_URL,
  SAMPLE_URL_ENCODED,
  transformBase64,
  transformUrlCodec,
  type CodecDirection,
  type CodecTab,
  type UrlEncodeScope,
} from "./engine";

const el = <T extends HTMLElement = HTMLElement>(id: string): T | null =>
  document.getElementById(id) as T | null;

export function initUrlDecoder(): void {
  const root = el("url-decoder-app");
  if (!root) return;

  initCopyButtons();

  const tabButtons = Array.from(root.querySelectorAll<HTMLButtonElement>("button[data-codec-tab]"));
  const loadSampleBtn = el<HTMLButtonElement>("url-load-sample");
  const clearBtn = el<HTMLButtonElement>("url-clear-btn");
  const liveRegion = el("url-live-region");

  // Mode 1: URL Inspector
  const inspectPanel = el("panel-inspect");
  const inspectInput = el<HTMLTextAreaElement>("url-inspect-input");
  const inspectErrorBox = el("url-inspect-error-box");
  const inspectErrorText = el("url-inspect-error-text");
  const inspectEmpty = el("url-inspect-empty");
  const inspectOutput = el("url-inspect-output");
  const inspectDecodedEl = el("url-inspect-decoded");
  const inspectPartsList = el("url-parts-list");
  const inspectPartsCard = el("url-parts-card");
  const inspectParamsCount = el("url-params-count");
  const inspectParamsEmpty = el("url-params-empty");
  const inspectParamsTableWrap = el("url-params-table-wrap");
  const inspectParamsTbody = el("url-params-tbody");

  // Mode 2: URL Encode / Decode
  const urlCodecPanel = el("panel-url-codec");
  const urlCodecDirButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("button[data-url-dir]"),
  );
  const urlScopeButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("button[data-url-scope]"),
  );
  const urlPlusSpaceCheckbox = el<HTMLInputElement>("url-plus-space");
  const urlCodecSwapBtn = el<HTMLButtonElement>("url-codec-swap");
  const urlCodecInput = el<HTMLTextAreaElement>("url-codec-input");
  const urlCodecErrorBox = el("url-codec-error-box");
  const urlCodecErrorText = el("url-codec-error-text");
  const urlCodecOutput = el("url-codec-output");
  const urlCodecMeta = el("url-codec-meta");

  // Mode 3: Base64 / Base64URL
  const base64Panel = el("panel-base64");
  const b64DirButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("button[data-b64-dir]"),
  );
  const b64UrlSafeCheckbox = el<HTMLInputElement>("b64-url-safe");
  const b64SwapBtn = el<HTMLButtonElement>("b64-swap");
  const b64Input = el<HTMLTextAreaElement>("b64-input");
  const b64ErrorBox = el("b64-error-box");
  const b64ErrorText = el("b64-error-text");
  const b64Output = el("b64-output");
  const b64Meta = el("b64-meta");

  let activeTab: CodecTab = "inspect";
  let urlDir: CodecDirection = "decode";
  let urlScope: UrlEncodeScope = "component";
  let b64Dir: CodecDirection = "decode";

  const setActiveTab = (next: CodecTab): void => {
    activeTab = next;
    for (const btn of tabButtons) {
      btn.setAttribute("aria-pressed", btn.dataset.codecTab === next ? "true" : "false");
    }
    if (inspectPanel) inspectPanel.hidden = next !== "inspect";
    if (urlCodecPanel) urlCodecPanel.hidden = next !== "url-codec";
    if (base64Panel) base64Panel.hidden = next !== "base64";
  };

  const renderInspect = (): void => {
    const result = inspectUrl(inspectInput?.value ?? "");

    if (result.kind === "empty") {
      inspectInput?.removeAttribute("aria-invalid");
      if (inspectErrorBox) inspectErrorBox.hidden = true;
      if (inspectEmpty) inspectEmpty.hidden = false;
      if (inspectOutput) inspectOutput.hidden = true;
      return;
    }

    if (result.kind === "error") {
      inspectInput?.setAttribute("aria-invalid", "true");
      if (inspectErrorBox && inspectErrorText) {
        inspectErrorText.textContent = result.message;
        inspectErrorBox.hidden = false;
      }
      if (inspectEmpty) inspectEmpty.hidden = true;
      if (inspectOutput) inspectOutput.hidden = true;
      return;
    }

    inspectInput?.removeAttribute("aria-invalid");
    if (inspectErrorBox) inspectErrorBox.hidden = true;
    if (inspectEmpty) inspectEmpty.hidden = true;
    if (inspectOutput) inspectOutput.hidden = false;

    if (inspectDecodedEl) inspectDecodedEl.textContent = result.decodedFull;

    if (inspectPartsCard && inspectPartsList) {
      inspectPartsCard.hidden = result.isQueryOnly;
      if (!result.isQueryOnly) {
        const parts: Array<{ label: string; value: string }> = [];
        if (result.protocol) parts.push({ label: "Protocol", value: result.protocol });
        if (result.host) parts.push({ label: "Host", value: result.host });
        if (result.decodedPathname) parts.push({ label: "Path", value: result.decodedPathname });
        if (result.hash) parts.push({ label: "Hash", value: result.hash });

        const frag = document.createDocumentFragment();
        for (const part of parts) {
          const row = document.createElement("div");
          row.className =
            "flex flex-col gap-0.5 py-2 first:pt-0 last:pb-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4";
          const dt = document.createElement("dt");
          dt.className = "shrink-0 font-mono text-xs text-base-content/65";
          dt.textContent = part.label;
          const dd = document.createElement("dd");
          dd.className = "min-w-0 font-mono text-xs break-all text-base-content sm:text-right";
          dd.textContent = part.value;
          row.append(dt, dd);
          frag.append(row);
        }
        inspectPartsList.replaceChildren(frag);
      }
    }

    if (inspectParamsCount) {
      inspectParamsCount.textContent = `${result.params.length} ${result.params.length === 1 ? "param" : "params"}`;
    }
    if (inspectParamsEmpty) inspectParamsEmpty.hidden = result.params.length > 0;
    if (inspectParamsTableWrap) inspectParamsTableWrap.hidden = result.params.length === 0;

    if (inspectParamsTbody) {
      const frag = document.createDocumentFragment();
      for (const param of result.params) {
        const tr = document.createElement("tr");
        tr.className = "border-t border-base-content/8";

        const keyTd = document.createElement("td");
        keyTd.className =
          "py-2.5 pr-3 align-top font-mono text-xs font-medium break-all text-primary";
        keyTd.textContent = param.key;

        const valTd = document.createElement("td");
        valTd.className = "py-2.5 pr-3 align-top font-mono text-xs break-all text-base-content";
        valTd.textContent = param.value;

        const actionTd = document.createElement("td");
        actionTd.className = "py-2 text-right align-top";

        const wrap = document.createElement("span");
        wrap.className = "inline-flex items-center gap-1.5";

        const tip = document.createElement("span");
        tip.dataset.copyTip = "";
        tip.setAttribute("role", "status");
        tip.className = "copy-status-tip font-mono text-[11px] text-primary";

        const btn = document.createElement("button");
        btn.type = "button";
        btn.dataset.copyParamValue = param.value;
        btn.setAttribute("aria-label", `Copy value for ${param.key}`);
        btn.className =
          "copy-btn inline-flex min-h-7 cursor-pointer items-center rounded-md border border-base-content/14 px-2 py-0.5 font-mono text-[11px] text-base-content/75 transition-colors hover:border-base-content/25 hover:text-base-content focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary";
        btn.textContent = "Copy";

        wrap.append(tip, btn);
        actionTd.append(wrap);
        tr.append(keyTd, valTd, actionTd);
        frag.append(tr);
      }
      inspectParamsTbody.replaceChildren(frag);
    }
  };

  const renderUrlCodec = (): void => {
    const result = transformUrlCodec(urlCodecInput?.value ?? "", {
      direction: urlDir,
      scope: urlScope,
      plusAsSpace: Boolean(urlPlusSpaceCheckbox?.checked),
    });

    if (result.kind === "empty") {
      urlCodecInput?.removeAttribute("aria-invalid");
      if (urlCodecErrorBox) urlCodecErrorBox.hidden = true;
      if (urlCodecOutput) urlCodecOutput.textContent = "";
      if (urlCodecMeta) urlCodecMeta.textContent = "";
      return;
    }

    if (result.kind === "error") {
      urlCodecInput?.setAttribute("aria-invalid", "true");
      if (urlCodecErrorBox && urlCodecErrorText) {
        urlCodecErrorText.textContent = result.message;
        urlCodecErrorBox.hidden = false;
      }
      if (urlCodecOutput) urlCodecOutput.textContent = "";
      if (urlCodecMeta) urlCodecMeta.textContent = "";
      return;
    }

    urlCodecInput?.removeAttribute("aria-invalid");
    if (urlCodecErrorBox) urlCodecErrorBox.hidden = true;
    if (urlCodecOutput) urlCodecOutput.textContent = result.output;
    if (urlCodecMeta) urlCodecMeta.textContent = `${result.inputBytes} B → ${result.outputBytes} B`;
  };

  const renderBase64 = (): void => {
    const result = transformBase64(b64Input?.value ?? "", {
      direction: b64Dir,
      urlSafe: Boolean(b64UrlSafeCheckbox?.checked),
    });

    if (result.kind === "empty") {
      b64Input?.removeAttribute("aria-invalid");
      if (b64ErrorBox) b64ErrorBox.hidden = true;
      if (b64Output) b64Output.textContent = "";
      if (b64Meta) b64Meta.textContent = "";
      return;
    }

    if (result.kind === "error") {
      b64Input?.setAttribute("aria-invalid", "true");
      if (b64ErrorBox && b64ErrorText) {
        b64ErrorText.textContent = result.message;
        b64ErrorBox.hidden = false;
      }
      if (b64Output) b64Output.textContent = "";
      if (b64Meta) b64Meta.textContent = "";
      return;
    }

    b64Input?.removeAttribute("aria-invalid");
    if (b64ErrorBox) b64ErrorBox.hidden = true;
    if (b64Output) b64Output.textContent = result.output;
    if (b64Meta) b64Meta.textContent = `${result.inputBytes} B → ${result.outputBytes} B`;
  };

  // Tab switching
  for (const btn of tabButtons) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.codecTab as CodecTab | undefined;
      if (next && next !== activeTab) setActiveTab(next);
    });
  }

  // Delegated copy for query param table buttons
  inspectParamsTbody?.addEventListener("click", (event) => {
    const btn = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>(
      "button[data-copy-param-value]",
    );
    if (!btn) return;
    const val = btn.dataset.copyParamValue ?? "";
    void copyTextWithFeedback(btn, val, "Copied");
  });

  inspectInput?.addEventListener("input", renderInspect);

  // URL Codec controls
  for (const btn of urlCodecDirButtons) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.urlDir as CodecDirection | undefined;
      if (!next || next === urlDir) return;
      urlDir = next;
      for (const other of urlCodecDirButtons) {
        other.setAttribute("aria-pressed", other.dataset.urlDir === urlDir ? "true" : "false");
      }
      renderUrlCodec();
    });
  }

  for (const btn of urlScopeButtons) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.urlScope as UrlEncodeScope | undefined;
      if (!next || next === urlScope) return;
      urlScope = next;
      for (const other of urlScopeButtons) {
        other.setAttribute("aria-pressed", other.dataset.urlScope === urlScope ? "true" : "false");
      }
      renderUrlCodec();
    });
  }

  urlPlusSpaceCheckbox?.addEventListener("change", renderUrlCodec);
  urlCodecInput?.addEventListener("input", renderUrlCodec);

  urlCodecSwapBtn?.addEventListener("click", () => {
    const currentOut = urlCodecOutput?.textContent ?? "";
    if (!currentOut || !urlCodecInput) return;
    urlCodecInput.value = currentOut;
    urlDir = urlDir === "decode" ? "encode" : "decode";
    for (const other of urlCodecDirButtons) {
      other.setAttribute("aria-pressed", other.dataset.urlDir === urlDir ? "true" : "false");
    }
    renderUrlCodec();
  });

  // Base64 controls
  for (const btn of b64DirButtons) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.b64Dir as CodecDirection | undefined;
      if (!next || next === b64Dir) return;
      b64Dir = next;
      for (const other of b64DirButtons) {
        other.setAttribute("aria-pressed", other.dataset.b64Dir === b64Dir ? "true" : "false");
      }
      renderBase64();
    });
  }

  b64UrlSafeCheckbox?.addEventListener("change", renderBase64);
  b64Input?.addEventListener("input", renderBase64);

  b64SwapBtn?.addEventListener("click", () => {
    const currentOut = b64Output?.textContent ?? "";
    if (!currentOut || !b64Input) return;
    b64Input.value = currentOut;
    b64Dir = b64Dir === "decode" ? "encode" : "decode";
    for (const other of b64DirButtons) {
      other.setAttribute("aria-pressed", other.dataset.b64Dir === b64Dir ? "true" : "false");
    }
    renderBase64();
  });

  // Header Sample & Clear buttons act on the active tab
  loadSampleBtn?.addEventListener("click", () => {
    if (activeTab === "inspect" && inspectInput) {
      inspectInput.value = SAMPLE_OAUTH_URL;
      renderInspect();
      if (liveRegion) liveRegion.textContent = "Loaded sample OAuth URL.";
    } else if (activeTab === "url-codec" && urlCodecInput) {
      urlDir = "decode";
      for (const other of urlCodecDirButtons) {
        other.setAttribute("aria-pressed", other.dataset.urlDir === "decode" ? "true" : "false");
      }
      urlCodecInput.value = SAMPLE_URL_ENCODED;
      renderUrlCodec();
      if (liveRegion) liveRegion.textContent = "Loaded sample percent-encoded URL.";
    } else if (activeTab === "base64" && b64Input) {
      b64Dir = "decode";
      for (const other of b64DirButtons) {
        other.setAttribute("aria-pressed", other.dataset.b64Dir === "decode" ? "true" : "false");
      }
      b64Input.value = SAMPLE_BASE64;
      renderBase64();
      if (liveRegion) liveRegion.textContent = "Loaded sample Base64 string.";
    }
  });

  clearBtn?.addEventListener("click", () => {
    if (activeTab === "inspect" && inspectInput) {
      inspectInput.value = "";
      renderInspect();
      inspectInput.focus();
    } else if (activeTab === "url-codec" && urlCodecInput) {
      urlCodecInput.value = "";
      renderUrlCodec();
      urlCodecInput.focus();
    } else if (activeTab === "base64" && b64Input) {
      b64Input.value = "";
      renderBase64();
      b64Input.focus();
    }
    if (liveRegion) liveRegion.textContent = "Cleared input.";
  });
}
