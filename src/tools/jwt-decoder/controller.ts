import { copyTextWithFeedback, initCopyButtons } from "../shared/copy";
import { renderHighlightedJson } from "../shared/json-highlight";
import {
  decodeJwt,
  formatEpochTimestamp,
  formatRelativeDelta,
  parseJwtJsonSegment,
  SAMPLE_JWT,
  SAMPLE_JWT_SECRET,
  type DecodedJwt,
  type TimestampDisplayMode,
} from "./engine";

const el = <T extends HTMLElement = HTMLElement>(id: string): T | null =>
  document.getElementById(id) as T | null;

type WorkspaceMode = "inspect" | "edit";

export function initJwtDecoder(): void {
  const root = el("jwt-decoder-app");
  if (!root) return;

  initCopyButtons();

  const tokenInput = el<HTMLTextAreaElement>("jwt-input");
  const copyTokenBtn = el<HTMLButtonElement>("jwt-copy-token-btn");
  const loadSampleBtn = el<HTMLButtonElement>("jwt-load-sample");
  const clearBtn = el<HTMLButtonElement>("jwt-clear-btn");
  const strippedHint = el("jwt-stripped-hint");
  const errorBox = el("jwt-error-box");
  const errorText = el("jwt-error-text");
  const liveRegion = el("jwt-live-region");

  const emptyState = el("jwt-empty-state");
  const outputRegion = el("jwt-output-region");
  const algBadge = el("jwt-alg-badge");
  const typBadge = el("jwt-typ-badge");
  const expiryBadge = el("jwt-expiry-badge");
  const unsignedAlert = el("jwt-unsigned-alert");
  const segmentSizesEl = el("jwt-segment-sizes");

  const modeButtons = Array.from(root.querySelectorAll<HTMLButtonElement>("button[data-jwt-mode]"));
  const inspectGrid = el("jwt-inspect-grid");
  const editSection = el("jwt-edit-section");

  const headerCode = el("jwt-header-json");
  const payloadCode = el("jwt-payload-json");
  const claimsList = el("jwt-claims-list");
  const claimsEmpty = el("jwt-claims-empty");
  const tzButtons = Array.from(root.querySelectorAll<HTMLButtonElement>("button[data-tz-mode]"));

  // Editor & re-signing elements
  const headerEditor = el<HTMLTextAreaElement>("jwt-header-editor");
  const payloadEditor = el<HTMLTextAreaElement>("jwt-payload-editor");
  const headerEditErr = el("jwt-header-edit-err");
  const payloadEditErr = el("jwt-payload-edit-err");
  const signAlgSelect = el<HTMLSelectElement>("jwt-sign-alg");
  const claimHelperButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("button[data-jwt-claim-helper]"),
  );
  const signForm = el<HTMLFormElement>("jwt-sign-form");
  const signSecretWrap = el("jwt-sign-secret-wrap");
  const signSecretInput = el<HTMLInputElement>("jwt-sign-secret");
  const signSecretToggle = el<HTMLButtonElement>("jwt-sign-secret-toggle");
  const signSecretBase64 = el<HTMLInputElement>("jwt-sign-secret-base64");
  const signPrivKeyWrap = el("jwt-sign-privkey-wrap");
  const signPrivKeyInput = el<HTMLTextAreaElement>("jwt-sign-privkey");
  const genKeyPairBtn = el<HTMLButtonElement>("jwt-gen-keypair-btn");
  const signStatusEl = el("jwt-sign-status");

  // Signature verification elements
  const verifyDetails = el<HTMLDetailsElement>("jwt-verify-details");
  const verifyForm = el<HTMLFormElement>("jwt-verify-form");
  const verifyAlgNote = el("jwt-verify-alg-note");
  const verifySecretWrap = el("jwt-secret-wrap");
  const verifySecretInput = el<HTMLInputElement>("jwt-secret-input");
  const verifySecretToggle = el<HTMLButtonElement>("jwt-secret-toggle");
  const verifySecretBase64 = el<HTMLInputElement>("jwt-secret-base64");
  const verifyPubKeyWrap = el("jwt-pubkey-wrap");
  const verifyPubKeyInput = el<HTMLTextAreaElement>("jwt-pubkey-input");
  const verifyStatusEl = el("jwt-verify-status");

  let currentDecoded: DecodedJwt | null = null;
  let workspaceMode: WorkspaceMode = "inspect";
  let tzMode: TimestampDisplayMode = "local";
  let tickTimer: number | null = null;
  let liveResignTimer: number | null = null;
  let suppressEditorSync = false;

  const stopTick = (): void => {
    if (tickTimer !== null) {
      window.clearInterval(tickTimer);
      tickTimer = null;
    }
  };

  const resetVerifyResult = (): void => {
    if (verifyStatusEl) {
      verifyStatusEl.hidden = true;
      verifyStatusEl.textContent = "";
      verifyStatusEl.className = "mt-3 rounded-lg px-3 py-2 text-xs font-medium";
    }
  };

  const resetSignStatus = (): void => {
    if (signStatusEl) {
      signStatusEl.hidden = true;
      signStatusEl.textContent = "";
      signStatusEl.className = "mt-3 rounded-lg px-3 py-2 text-xs font-medium";
    }
  };

  const setSignKeyVisibility = (alg: string): void => {
    const isHmac = alg.startsWith("HS");
    const isNone = alg.toLowerCase() === "none";
    if (signSecretWrap) signSecretWrap.hidden = !isHmac;
    if (signPrivKeyWrap) signPrivKeyWrap.hidden = isHmac || isNone;
    if (genKeyPairBtn) genKeyPairBtn.hidden = isHmac || isNone;
  };

  const syncVerifyKeyFields = (decoded: DecodedJwt | null): void => {
    const alg = decoded?.alg ?? "";
    const isHmac = alg.startsWith("HS");

    if (verifySecretWrap) verifySecretWrap.hidden = !isHmac && alg.length > 0;
    if (verifyPubKeyWrap) verifyPubKeyWrap.hidden = isHmac || alg.length === 0;
    if (verifyAlgNote) {
      if (!decoded) {
        verifyAlgNote.textContent = "Paste a JWT above to enable local Web Crypto verification.";
      } else if (decoded.isUnsigned) {
        verifyAlgNote.textContent = "Unsigned token — no cryptographic signature to verify.";
      } else if (isHmac) {
        verifyAlgNote.textContent = `Algorithm ${alg}: enter the shared HMAC secret (never leaves this tab).`;
      } else {
        verifyAlgNote.textContent = `Algorithm ${alg}: paste a SPKI PEM public key, public JWK, or JWKS key set.`;
      }
    }
  };

  const syncEditorsFromDecoded = (decoded: DecodedJwt): void => {
    if (headerEditor) headerEditor.value = decoded.headerJson;
    if (payloadEditor) payloadEditor.value = decoded.payloadJson;
    if (headerEditErr) headerEditErr.hidden = true;
    if (payloadEditErr) payloadEditErr.hidden = true;
    headerEditor?.removeAttribute("aria-invalid");
    payloadEditor?.removeAttribute("aria-invalid");

    const alg = decoded.alg ?? "HS256";
    if (signAlgSelect) {
      const hasOption = Array.from(signAlgSelect.options).some((opt) => opt.value === alg);
      if (hasOption) signAlgSelect.value = alg;
    }
    setSignKeyVisibility(signAlgSelect?.value ?? alg);
  };

  const syncWorkspaceMode = (): void => {
    for (const btn of modeButtons) {
      btn.setAttribute("aria-pressed", btn.dataset.jwtMode === workspaceMode ? "true" : "false");
    }
    if (inspectGrid) inspectGrid.hidden = workspaceMode !== "inspect";
    if (editSection) editSection.hidden = workspaceMode !== "edit";
    if (workspaceMode === "edit" && currentDecoded) {
      syncEditorsFromDecoded(currentDecoded);
      if (
        signSecretInput &&
        signSecretInput.value.length === 0 &&
        verifySecretInput &&
        verifySecretInput.value.length > 0
      ) {
        signSecretInput.value = verifySecretInput.value;
      }
    }
  };

  const updateExpiryAndClaims = (): void => {
    const decoded = currentDecoded;
    if (!decoded) return;
    const nowMs = Date.now();
    const { claims } = decoded;

    if (expiryBadge) {
      if (claims.exp !== null) {
        const delta = formatRelativeDelta(claims.exp, nowMs);
        expiryBadge.hidden = false;
        if (delta.state === "past") {
          expiryBadge.textContent = `Expired · ${delta.label}`;
          expiryBadge.className =
            "rounded-md px-2 py-0.5 font-mono text-[11px] font-medium dev-badge-err";
        } else {
          expiryBadge.textContent = `Valid · expires ${delta.label}`;
          expiryBadge.className =
            "rounded-md px-2 py-0.5 font-mono text-[11px] font-medium dev-badge-ok";
        }
      } else {
        expiryBadge.hidden = true;
      }
    }

    if (!claimsList || !claimsEmpty) return;

    const rows: Array<{
      key: string;
      label: string;
      value: string;
      note?: string;
      tone?: "ok" | "err";
    }> = [];

    if (claims.exp !== null) {
      const delta = formatRelativeDelta(claims.exp, nowMs);
      rows.push({
        key: "exp",
        label: "Expires",
        value: formatEpochTimestamp(claims.exp, tzMode),
        note: delta.state === "past" ? `Expired (${delta.label})` : delta.label,
        tone: delta.state === "past" ? "err" : "ok",
      });
    }
    if (claims.nbf !== null) {
      const delta = formatRelativeDelta(claims.nbf, nowMs);
      rows.push({
        key: "nbf",
        label: "Not before",
        value: formatEpochTimestamp(claims.nbf, tzMode),
        note:
          delta.state === "future" ? `Not active yet (${delta.label})` : `Active (${delta.label})`,
        tone: delta.state === "future" ? "err" : "ok",
      });
    }
    if (claims.iat !== null) {
      const delta = formatRelativeDelta(claims.iat, nowMs);
      rows.push({
        key: "iat",
        label: "Issued at",
        value: formatEpochTimestamp(claims.iat, tzMode),
        note: delta.label,
      });
    }
    if (claims.iss) rows.push({ key: "iss", label: "Issuer", value: claims.iss });
    if (claims.sub) rows.push({ key: "sub", label: "Subject", value: claims.sub });
    if (claims.aud.length > 0) {
      rows.push({ key: "aud", label: "Audience", value: claims.aud.join(", ") });
    }
    if (claims.jti) rows.push({ key: "jti", label: "JWT ID", value: claims.jti });
    if (claims.scope) rows.push({ key: "scope", label: "Scope", value: claims.scope });

    claimsEmpty.hidden = rows.length > 0;
    const frag = document.createDocumentFragment();
    for (const row of rows) {
      const div = document.createElement("div");
      div.className =
        "flex flex-col gap-0.5 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4";

      const dt = document.createElement("dt");
      dt.className = "flex shrink-0 items-center gap-2 text-xs";

      const code = document.createElement("code");
      code.className = "rounded bg-base-content/8 px-1.5 py-0.5 font-mono text-[11px] text-primary";
      code.textContent = row.key;

      const labelSpan = document.createElement("span");
      labelSpan.className = "text-base-content/70";
      labelSpan.textContent = row.label;

      dt.append(code, labelSpan);

      const dd = document.createElement("dd");
      dd.className =
        "min-w-0 text-left font-mono text-xs break-all text-base-content sm:text-right";
      dd.textContent = row.value;

      if (row.note) {
        const noteSpan = document.createElement("span");
        noteSpan.className =
          row.tone === "ok"
            ? "ml-2 text-[11px] dev-status-ok"
            : row.tone === "err"
              ? "ml-2 text-[11px] dev-status-err"
              : "ml-2 text-[11px] text-base-content/65";
        noteSpan.textContent = `(${row.note})`;
        dd.append(noteSpan);
      }

      div.append(dt, dd);
      frag.append(div);
    }
    claimsList.replaceChildren(frag);
  };

  const startTickIfNeeded = (): void => {
    stopTick();
    if (!currentDecoded) return;
    const { exp, nbf, iat } = currentDecoded.claims;
    if (exp === null && nbf === null && iat === null) return;
    tickTimer = window.setInterval(() => {
      if (!document.hidden && currentDecoded) {
        updateExpiryAndClaims();
      }
    }, 1000);
  };

  const renderFromInput = (): void => {
    const raw = tokenInput?.value ?? "";
    const result = decodeJwt(raw);
    resetVerifyResult();

    if (result.kind === "empty") {
      currentDecoded = null;
      stopTick();
      tokenInput?.removeAttribute("aria-invalid");
      if (strippedHint) strippedHint.hidden = true;
      if (errorBox) errorBox.hidden = true;
      if (emptyState) emptyState.hidden = false;
      if (outputRegion) outputRegion.hidden = true;
      syncVerifyKeyFields(null);
      return;
    }

    if (strippedHint) {
      if (result.strippedPrefix) {
        strippedHint.textContent = `Stripped leading "${result.strippedPrefix}" prefix`;
        strippedHint.hidden = false;
      } else {
        strippedHint.hidden = true;
      }
    }

    if (result.kind === "error") {
      currentDecoded = null;
      stopTick();
      tokenInput?.setAttribute("aria-invalid", "true");
      if (errorBox && errorText) {
        errorText.textContent = result.message;
        errorBox.hidden = false;
      }
      if (emptyState) emptyState.hidden = true;
      if (outputRegion) outputRegion.hidden = true;
      syncVerifyKeyFields(null);
      return;
    }

    currentDecoded = result;
    tokenInput?.removeAttribute("aria-invalid");
    if (errorBox) errorBox.hidden = true;
    if (emptyState) emptyState.hidden = true;
    if (outputRegion) outputRegion.hidden = false;

    if (algBadge) {
      algBadge.textContent = `alg: ${result.alg ?? "none"}`;
    }
    if (typBadge) {
      typBadge.hidden = !result.typ && !result.kid;
      const parts: string[] = [];
      if (result.typ) parts.push(`typ: ${result.typ}`);
      if (result.kid) parts.push(`kid: ${result.kid}`);
      typBadge.textContent = parts.join(" · ");
    }
    if (unsignedAlert) {
      unsignedAlert.hidden = !result.isUnsigned;
    }
    if (segmentSizesEl) {
      segmentSizesEl.textContent = `Header ${result.headerBytes} B · Payload ${result.payloadBytes} B · Signature ${result.signatureBytes} B`;
    }

    if (headerCode) renderHighlightedJson(headerCode, result.headerJson);
    if (payloadCode) renderHighlightedJson(payloadCode, result.payloadJson);
    if (!suppressEditorSync) {
      syncEditorsFromDecoded(result);
    }

    updateExpiryAndClaims();
    syncVerifyKeyFields(result);
    startTickIfNeeded();
  };

  const runSignFromEditors = async (silentOnMissingKey = false): Promise<void> => {
    if (!headerEditor || !payloadEditor) return;

    const parsedHeader = parseJwtJsonSegment(headerEditor.value, true);
    if (!parsedHeader.ok) {
      headerEditor.setAttribute("aria-invalid", "true");
      if (headerEditErr) {
        headerEditErr.textContent = `Invalid header JSON: ${parsedHeader.error}`;
        headerEditErr.hidden = false;
      }
      return;
    }
    headerEditor.removeAttribute("aria-invalid");
    if (headerEditErr) headerEditErr.hidden = true;

    const parsedPayload = parseJwtJsonSegment(payloadEditor.value, false);
    if (!parsedPayload.ok) {
      payloadEditor.setAttribute("aria-invalid", "true");
      if (payloadEditErr) {
        payloadEditErr.textContent = `Invalid payload JSON: ${parsedPayload.error}`;
        payloadEditErr.hidden = false;
      }
      return;
    }
    payloadEditor.removeAttribute("aria-invalid");
    if (payloadEditErr) payloadEditErr.hidden = true;

    const headerObj = parsedHeader.value as Record<string, unknown>;
    const alg =
      (typeof headerObj.alg === "string" && headerObj.alg.trim()) ||
      signAlgSelect?.value ||
      "HS256";
    setSignKeyVisibility(alg);

    const isHmac = alg.startsWith("HS");
    const keyInput = isHmac ? (signSecretInput?.value ?? "") : (signPrivKeyInput?.value ?? "");
    if (silentOnMissingKey && alg.toLowerCase() !== "none" && keyInput.trim().length === 0) {
      return;
    }

    const { signJwt } = await import("./verify");
    const signed = await signJwt({
      header: { ...headerObj, alg },
      payload: parsedPayload.value,
      keyInput,
      secretIsBase64: Boolean(signSecretBase64?.checked),
    });

    if (!signed.ok) {
      if (signStatusEl) {
        signStatusEl.hidden = false;
        signStatusEl.textContent = signed.message;
        signStatusEl.className = "mt-3 rounded-lg px-3 py-2 text-xs font-medium dev-badge-err";
      }
      return;
    }

    if (tokenInput) {
      suppressEditorSync = true;
      tokenInput.value = signed.token;
      renderFromInput();
      suppressEditorSync = false;
    }

    if (isHmac && verifySecretInput && signSecretInput) {
      verifySecretInput.value = signSecretInput.value;
      if (verifySecretBase64 && signSecretBase64) {
        verifySecretBase64.checked = signSecretBase64.checked;
      }
    }

    if (signStatusEl) {
      signStatusEl.hidden = false;
      signStatusEl.textContent = signed.message;
      signStatusEl.className =
        signed.alg === "none"
          ? "mt-3 rounded-lg border border-primary/35 bg-primary/12 px-3 py-2 text-xs font-medium text-base-content"
          : "mt-3 rounded-lg px-3 py-2 text-xs font-medium dev-badge-ok";
    }
    if (liveRegion && !silentOnMissingKey) {
      liveRegion.textContent = signed.message;
    }
  };

  const scheduleLiveResign = (): void => {
    if (workspaceMode !== "edit") return;
    if (liveResignTimer !== null) window.clearTimeout(liveResignTimer);
    liveResignTimer = window.setTimeout(() => {
      liveResignTimer = null;
      void runSignFromEditors(true);
    }, 180);
  };

  tokenInput?.addEventListener("input", () => {
    resetSignStatus();
    renderFromInput();
  });

  copyTokenBtn?.addEventListener("click", () => {
    const token = tokenInput?.value.trim() ?? "";
    if (!token) return;
    void copyTextWithFeedback(copyTokenBtn, token, "Token copied");
  });

  loadSampleBtn?.addEventListener("click", () => {
    if (!tokenInput) return;
    tokenInput.value = SAMPLE_JWT;
    if (verifySecretInput) verifySecretInput.value = SAMPLE_JWT_SECRET;
    if (verifySecretBase64) verifySecretBase64.checked = false;
    if (signSecretInput) signSecretInput.value = SAMPLE_JWT_SECRET;
    if (signSecretBase64) signSecretBase64.checked = false;
    resetSignStatus();
    renderFromInput();
    if (liveRegion) liveRegion.textContent = "Loaded sample HS256 JWT.";
  });

  clearBtn?.addEventListener("click", () => {
    if (tokenInput) tokenInput.value = "";
    if (verifySecretInput) verifySecretInput.value = "";
    if (verifyPubKeyInput) verifyPubKeyInput.value = "";
    if (signSecretInput) signSecretInput.value = "";
    if (signPrivKeyInput) signPrivKeyInput.value = "";
    if (verifyDetails) verifyDetails.open = false;
    workspaceMode = "inspect";
    syncWorkspaceMode();
    resetSignStatus();
    renderFromInput();
    tokenInput?.focus();
    if (liveRegion) liveRegion.textContent = "Cleared JWT input.";
  });

  for (const btn of modeButtons) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.jwtMode as WorkspaceMode | undefined;
      if (!next || next === workspaceMode) return;
      workspaceMode = next;
      syncWorkspaceMode();
    });
  }

  signAlgSelect?.addEventListener("change", () => {
    const nextAlg = signAlgSelect.value;
    setSignKeyVisibility(nextAlg);
    if (headerEditor) {
      const parsed = parseJwtJsonSegment(headerEditor.value, true);
      if (parsed.ok) {
        const nextHeader = { ...(parsed.value as Record<string, unknown>), alg: nextAlg };
        headerEditor.value = JSON.stringify(nextHeader, null, 2);
      }
    }
    resetSignStatus();
    scheduleLiveResign();
  });

  for (const btn of claimHelperButtons) {
    btn.addEventListener("click", () => {
      if (!payloadEditor) return;
      const parsed = parseJwtJsonSegment(payloadEditor.value, false);
      if (
        !parsed.ok ||
        !parsed.value ||
        typeof parsed.value !== "object" ||
        Array.isArray(parsed.value)
      ) {
        return;
      }
      const nextPayload = { ...(parsed.value as Record<string, unknown>) };
      const nowSec = Math.floor(Date.now() / 1000);
      const helper = btn.dataset.jwtClaimHelper;
      if (helper === "iat-now") {
        nextPayload.iat = nowSec;
      } else if (helper === "exp-1h") {
        nextPayload.exp = nowSec + 3_600;
      } else if (helper === "exp-24h") {
        nextPayload.exp = nowSec + 86_400;
      }
      payloadEditor.value = JSON.stringify(nextPayload, null, 2);
      void runSignFromEditors(false);
    });
  }

  headerEditor?.addEventListener("input", scheduleLiveResign);
  payloadEditor?.addEventListener("input", scheduleLiveResign);
  signSecretInput?.addEventListener("input", scheduleLiveResign);
  signSecretBase64?.addEventListener("change", scheduleLiveResign);
  signPrivKeyInput?.addEventListener("input", scheduleLiveResign);

  signSecretToggle?.addEventListener("click", () => {
    if (!signSecretInput) return;
    const isPassword = signSecretInput.type === "password";
    signSecretInput.type = isPassword ? "text" : "password";
    signSecretToggle.setAttribute("aria-pressed", isPassword ? "true" : "false");
    signSecretToggle.setAttribute(
      "aria-label",
      isPassword ? "Hide signing secret" : "Show signing secret",
    );
  });

  genKeyPairBtn?.addEventListener("click", () => {
    const alg = signAlgSelect?.value ?? "ES256";
    genKeyPairBtn.disabled = true;
    void import("./verify")
      .then(async ({ generateEphemeralKeyPair }) => {
        const pair = await generateEphemeralKeyPair(alg);
        if (signPrivKeyInput) signPrivKeyInput.value = pair.privateJwk;
        if (verifyPubKeyInput) verifyPubKeyInput.value = pair.publicJwks;
        if (headerEditor) {
          const parsed = parseJwtJsonSegment(headerEditor.value, true);
          if (parsed.ok) {
            const nextHeader = {
              ...(parsed.value as Record<string, unknown>),
              alg,
              kid: pair.kid,
            };
            headerEditor.value = JSON.stringify(nextHeader, null, 2);
          }
        }
        await runSignFromEditors(false);
        if (liveRegion) {
          liveRegion.textContent = `Generated ephemeral ${alg} key pair (${pair.kid}) and populated JWKS verifier.`;
        }
      })
      .catch((err: unknown) => {
        if (signStatusEl) {
          signStatusEl.hidden = false;
          signStatusEl.textContent =
            err instanceof Error ? err.message : "Could not generate key pair.";
          signStatusEl.className = "mt-3 rounded-lg px-3 py-2 text-xs font-medium dev-badge-err";
        }
      })
      .finally(() => {
        genKeyPairBtn.disabled = false;
      });
  });

  signForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    void runSignFromEditors(false);
  });

  for (const btn of tzButtons) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.tzMode as TimestampDisplayMode | undefined;
      if (!next || next === tzMode) return;
      tzMode = next;
      for (const other of tzButtons) {
        other.setAttribute("aria-pressed", other.dataset.tzMode === tzMode ? "true" : "false");
      }
      updateExpiryAndClaims();
    });
  }

  verifySecretToggle?.addEventListener("click", () => {
    if (!verifySecretInput) return;
    const isPassword = verifySecretInput.type === "password";
    verifySecretInput.type = isPassword ? "text" : "password";
    verifySecretToggle.setAttribute("aria-pressed", isPassword ? "true" : "false");
    verifySecretToggle.setAttribute("aria-label", isPassword ? "Hide secret" : "Show secret");
  });

  verifyForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!currentDecoded || !verifyStatusEl) return;

    const alg = currentDecoded.alg ?? "";
    const isHmac = alg.startsWith("HS");
    const keyInput = isHmac ? (verifySecretInput?.value ?? "") : (verifyPubKeyInput?.value ?? "");
    const secretIsBase64 = Boolean(verifySecretBase64?.checked);

    void import("./verify").then(async ({ verifyJwtSignature }) => {
      if (!currentDecoded || !verifyStatusEl) return;
      const result = await verifyJwtSignature(currentDecoded, { keyInput, secretIsBase64 });
      verifyStatusEl.hidden = false;
      verifyStatusEl.textContent = result.message;
      verifyStatusEl.className =
        result.status === "valid"
          ? "mt-3 rounded-lg px-3 py-2 text-xs font-medium dev-badge-ok"
          : result.status === "invalid" || result.status === "error"
            ? "mt-3 rounded-lg px-3 py-2 text-xs font-medium dev-badge-err"
            : "mt-3 rounded-lg border border-primary/35 bg-primary/12 px-3 py-2 text-xs font-medium text-base-content";
    });
  });

  window.addEventListener("pagehide", stopTick);
}
