import { initCopyButtons } from "../shared/copy";
import { renderHighlightedJson } from "../shared/json-highlight";
import {
  decodeJwt,
  formatEpochTimestamp,
  formatRelativeDelta,
  SAMPLE_JWT,
  SAMPLE_JWT_SECRET,
  type DecodedJwt,
  type TimestampDisplayMode,
} from "./engine";

const el = <T extends HTMLElement = HTMLElement>(id: string): T | null =>
  document.getElementById(id) as T | null;

export function initJwtDecoder(): void {
  const root = el("jwt-decoder-app");
  if (!root) return;

  initCopyButtons();

  const tokenInput = el<HTMLTextAreaElement>("jwt-input");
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

  const headerCode = el("jwt-header-json");
  const payloadCode = el("jwt-payload-json");
  const claimsList = el("jwt-claims-list");
  const claimsEmpty = el("jwt-claims-empty");
  const tzButtons = Array.from(root.querySelectorAll<HTMLButtonElement>("button[data-tz-mode]"));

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
  let tzMode: TimestampDisplayMode = "local";
  let tickTimer: number | null = null;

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
        verifyAlgNote.textContent = `Algorithm ${alg}: paste a SPKI PEM public key or public JWK JSON.`;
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

    updateExpiryAndClaims();
    syncVerifyKeyFields(result);
    startTickIfNeeded();
  };

  tokenInput?.addEventListener("input", renderFromInput);

  loadSampleBtn?.addEventListener("click", () => {
    if (!tokenInput) return;
    tokenInput.value = SAMPLE_JWT;
    if (verifySecretInput) verifySecretInput.value = SAMPLE_JWT_SECRET;
    if (verifySecretBase64) verifySecretBase64.checked = false;
    renderFromInput();
    if (liveRegion) liveRegion.textContent = "Loaded sample HS256 JWT.";
  });

  clearBtn?.addEventListener("click", () => {
    if (tokenInput) tokenInput.value = "";
    if (verifySecretInput) verifySecretInput.value = "";
    if (verifyPubKeyInput) verifyPubKeyInput.value = "";
    if (verifyDetails) verifyDetails.open = false;
    renderFromInput();
    tokenInput?.focus();
    if (liveRegion) liveRegion.textContent = "Cleared JWT input.";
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
