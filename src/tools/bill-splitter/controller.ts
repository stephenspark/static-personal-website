import {
  calculateBill,
  centsToInputString,
  createEmptyBillState,
  formatBillSummary,
  formatCents,
  formatPercent,
  parseCurrencyToCents,
  parseNameBatch,
  parsePercent,
  sanitizeBillState,
  type BillState,
  type ExtrasSplitMode,
  type RateMode,
  type SummaryDetailMode,
  type TipBasis,
} from "./engine";
import { copyTextWithFeedback, initCopyButtons, reportCopyFeedback } from "../shared/copy";
import { createToolStore } from "../storage";

const LEGACY_STORAGE_KEYS = ["stephenpark:bill-splitter:v1"] as const;
const TIP_PRESETS = [0, 15, 18, 20, 22] as const;
const MAX_PEOPLE = 40;
const MAX_ITEMS = 200;

function createId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function cloneState(state: BillState): BillState {
  return structuredClone(state);
}

function clearHashIfPresent(): void {
  if (window.location.hash.startsWith("#s=")) {
    const cleanUrl = `${window.location.pathname}${window.location.search}`;
    window.history.replaceState(null, "", cleanUrl);
  }
}

function createSvgIcon(paths: readonly string[], size = 14): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  for (const d of paths) {
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

const CLOSE_PATHS = ["M18 6 6 18", "m6 6 12 12"] as const;
const TRASH_PATHS = [
  "M3 6h18",
  "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6",
  "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2",
] as const;
const DUPLICATE_PATHS = [
  "M8 8m0 2a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2z",
  "M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2",
] as const;

const el = <T extends HTMLElement = HTMLElement>(id: string): T | null =>
  document.getElementById(id) as T | null;

export function initBillSplitter(): void {
  const root = el("bill-splitter-app");
  if (!root) return;

  const titleInput = el<HTMLInputElement>("bill-title-input");
  const paidBySelect = el<HTMLSelectElement>("paid-by-select");
  const loadSampleBtn = el<HTMLButtonElement>("load-sample-btn");
  const resetBillBtn = el<HTMLButtonElement>("reset-bill-btn");
  const undoBtn = el<HTMLButtonElement>("undo-action-btn");
  const sharedBanner = el("shared-bill-banner");
  const saveStatusEl = el("bill-save-status");
  const liveRegion = el("bill-live-region");

  const addPersonForm = el<HTMLFormElement>("add-person-form");
  const personNameInput = el<HTMLInputElement>("person-name-input");
  const personErrorEl = el("person-name-error");
  const peopleListEl = el("people-list");
  const peopleEmptyEl = el("people-empty");
  const peopleCountEl = el("people-count");

  const addItemForm = el<HTMLFormElement>("add-item-form");
  const itemNameInput = el<HTMLInputElement>("item-name-input");
  const itemPriceInput = el<HTMLInputElement>("item-price-input");
  const itemErrorEl = el("item-form-error");
  const itemsListEl = el("items-list");
  const itemsEmptyEl = el("items-empty");
  const itemsCountEl = el("items-count");

  const taxInput = el<HTMLInputElement>("tax-value-input");
  const taxUnitPrefix = el("tax-unit-prefix");
  const taxUnitSuffix = el("tax-unit-suffix");
  const taxEquivalentEl = el("tax-equivalent");
  const taxModeButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("button[data-tax-mode]"),
  );

  const tipInput = el<HTMLInputElement>("tip-value-input");
  const tipUnitPrefix = el("tip-unit-prefix");
  const tipUnitSuffix = el("tip-unit-suffix");
  const tipEquivalentEl = el("tip-equivalent");
  const tipModeButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("button[data-tip-mode]"),
  );
  const tipPresetButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("button[data-tip-preset]"),
  );
  const tipBasisButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("button[data-tip-basis]"),
  );

  const feeInput = el<HTMLInputElement>("fee-value-input");
  const discountInput = el<HTMLInputElement>("discount-value-input");
  const extrasBadgeEl = el("extras-active-badge");
  const splitModeRadios = Array.from(
    root.querySelectorAll<HTMLInputElement>('input[name="extras-split-mode"]'),
  );

  const summaryTitleEl = el("summary-title");
  const summaryMetaEl = el("summary-meta");
  const summarySubtotalEl = el("summary-subtotal");
  const summaryDiscountRow = el("summary-discount-row");
  const summaryDiscountEl = el("summary-discount");
  const summaryTaxLabelEl = el("summary-tax-label");
  const summaryTaxEl = el("summary-tax");
  const summaryTipLabelEl = el("summary-tip-label");
  const summaryTipEl = el("summary-tip");
  const summaryFeeRow = el("summary-fee-row");
  const summaryFeeEl = el("summary-fee");
  const summaryGrandTotalEl = el("summary-grand-total");

  const unassignedAlert = el("unassigned-alert");
  const unassignedMessageEl = el("unassigned-message");
  const splitUnassignedBtn = el<HTMLButtonElement>("split-unassigned-btn");

  const breakdownListEl = el("person-breakdown-list");
  const breakdownEmptyEl = el("person-breakdown-empty");
  const showItemizedToggle = el<HTMLButtonElement>("show-itemized-toggle");

  const summaryDetailButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("button[data-summary-detail]"),
  );
  const summaryTextEl = el("bill-summary-text");
  const copyLinkBtn = el<HTMLButtonElement>("copy-link-btn");

  const billStore = createToolStore<BillState>({
    slug: "bill-splitter",
    version: 1,
    fallback: createEmptyBillState,
    sanitize: sanitizeBillState,
    legacyKeys: LEGACY_STORAGE_KEYS,
  });

  const hasShareHash = window.location.hash.startsWith("#s=");
  const storedRead = hasShareHash ? null : billStore.read();
  let state: BillState = storedRead?.data ?? createEmptyBillState();
  let undoSnapshot: BillState | null = null;
  let showItemizedCards = false;
  let summaryDetail: SummaryDetailMode = "compact";
  let loadedFromShare = false;
  let persistTimer: number | null = null;

  // Centralized polite live region announcer (dedupes repeats for VoiceOver)
  let lastAnnouncement = "";
  const announce = (message: string): void => {
    if (!liveRegion) return;
    let text = message;
    if (text === lastAnnouncement) text += "\u00A0";
    lastAnnouncement = text;
    liveRegion.textContent = "";
    requestAnimationFrame(() => {
      liveRegion.textContent = text;
    });
  };

  const syncUndoButton = (): void => {
    if (undoBtn) undoBtn.hidden = undoSnapshot === null;
  };

  const flushPersist = (): void => {
    if (persistTimer !== null) {
      window.clearTimeout(persistTimer);
      persistTimer = null;
    }
    if (loadedFromShare) {
      loadedFromShare = false;
      clearHashIfPresent();
      if (sharedBanner) sharedBanner.hidden = true;
    }
    const result = billStore.write(state);
    if (saveStatusEl) {
      saveStatusEl.textContent = result.ok
        ? "Saved locally"
        : result.reason === "quota"
          ? "Storage full — session only"
          : "Session only";
    }
  };

  const persist = (immediate = true): void => {
    if (immediate) {
      flushPersist();
      return;
    }
    if (persistTimer !== null) window.clearTimeout(persistTimer);
    persistTimer = window.setTimeout(flushPersist, 150);
  };

  const clearPersistedDraft = (): void => {
    if (persistTimer !== null) {
      window.clearTimeout(persistTimer);
      persistTimer = null;
    }
    if (loadedFromShare) {
      loadedFromShare = false;
      clearHashIfPresent();
      if (sharedBanner) sharedBanner.hidden = true;
    }
    billStore.clear();
    if (saveStatusEl) saveStatusEl.textContent = "Cleared";
  };

  window.addEventListener("pagehide", () => {
    if (persistTimer !== null) flushPersist();
  });

  const syncStaticInputsFromState = (): void => {
    if (titleInput) titleInput.value = state.title;
    if (taxInput) {
      taxInput.value =
        state.taxMode === "amount"
          ? centsToInputString(state.taxValue)
          : state.taxValue > 0
            ? String(state.taxValue)
            : "";
    }
    if (tipInput) {
      tipInput.value =
        state.tipMode === "amount"
          ? centsToInputString(state.tipValue)
          : state.tipValue > 0
            ? String(state.tipValue)
            : "";
    }
    if (feeInput) feeInput.value = centsToInputString(state.feeCents);
    if (discountInput) discountInput.value = centsToInputString(state.discountCents);
    for (const radio of splitModeRadios) {
      radio.checked = radio.value === state.extrasSplitMode;
    }
  };

  const syncModeControls = (): void => {
    for (const btn of taxModeButtons) {
      btn.setAttribute("aria-pressed", btn.dataset.taxMode === state.taxMode ? "true" : "false");
    }
    if (taxUnitPrefix) taxUnitPrefix.hidden = state.taxMode !== "amount";
    if (taxUnitSuffix) taxUnitSuffix.hidden = state.taxMode !== "percent";
    if (taxInput) taxInput.placeholder = state.taxMode === "amount" ? "0.00" : "10.25";

    for (const btn of tipModeButtons) {
      btn.setAttribute("aria-pressed", btn.dataset.tipMode === state.tipMode ? "true" : "false");
    }
    if (tipUnitPrefix) tipUnitPrefix.hidden = state.tipMode !== "amount";
    if (tipUnitSuffix) tipUnitSuffix.hidden = state.tipMode !== "percent";
    if (tipInput) tipInput.placeholder = state.tipMode === "amount" ? "0.00" : "18";

    for (const btn of tipPresetButtons) {
      const preset = Number(btn.dataset.tipPreset);
      const isActive = state.tipMode === "percent" && Math.abs(state.tipValue - preset) < 0.001;
      btn.setAttribute("aria-pressed", isActive ? "true" : "false");
    }

    for (const btn of tipBasisButtons) {
      btn.setAttribute("aria-pressed", btn.dataset.tipBasis === state.tipBasis ? "true" : "false");
    }

    for (const btn of summaryDetailButtons) {
      btn.setAttribute(
        "aria-pressed",
        btn.dataset.summaryDetail === summaryDetail ? "true" : "false",
      );
    }

    if (extrasBadgeEl) {
      const activeExtras: string[] = [];
      if (state.feeCents > 0) activeExtras.push(`Fee ${formatCents(state.feeCents)}`);
      if (state.discountCents > 0) activeExtras.push(`-${formatCents(state.discountCents)}`);
      if (state.extrasSplitMode === "even") activeExtras.push("Even split");
      extrasBadgeEl.textContent = activeExtras.join(" · ");
      extrasBadgeEl.hidden = activeExtras.length === 0;
    }
  };

  const renderPaidBySelect = (): void => {
    if (!paidBySelect) return;
    const frag = document.createDocumentFragment();

    const noneOpt = document.createElement("option");
    noneOpt.value = "";
    noneOpt.textContent = state.people.length === 0 ? "Add people first" : "Not specified";
    frag.append(noneOpt);

    for (const person of state.people) {
      const opt = document.createElement("option");
      opt.value = person.id;
      opt.textContent = person.name;
      frag.append(opt);
    }

    paidBySelect.replaceChildren(frag);
    paidBySelect.value = state.paidById ?? "";
    paidBySelect.disabled = state.people.length === 0;
  };

  const renderPeople = (): void => {
    if (peopleCountEl) peopleCountEl.textContent = String(state.people.length);
    if (peopleEmptyEl) peopleEmptyEl.hidden = state.people.length > 0;
    if (!peopleListEl) return;

    const frag = document.createDocumentFragment();
    for (const person of state.people) {
      const li = document.createElement("li");
      li.className = "bill-person-pill";

      const nameSpan = document.createElement("span");
      nameSpan.className = "max-w-36 truncate font-medium";
      nameSpan.textContent = person.name;

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.dataset.removePerson = person.id;
      removeBtn.className = "bill-person-remove";
      removeBtn.setAttribute("aria-label", `Remove ${person.name}`);
      removeBtn.append(createSvgIcon(CLOSE_PATHS, 13));

      li.append(nameSpan, removeBtn);
      frag.append(li);
    }

    peopleListEl.replaceChildren(frag);
    renderPaidBySelect();
  };

  const updateItemRowHint = (itemId: string): void => {
    const item = state.items.find((entry) => entry.id === itemId);
    const hintEl = itemsListEl?.querySelector<HTMLElement>(`[data-item-hint="${itemId}"]`);
    const allBtn = itemsListEl?.querySelector<HTMLButtonElement>(`[data-item-all="${itemId}"]`);
    if (!item || !hintEl) return;

    const assignedPeople = state.people.filter((p) => (item.shares[p.id] ?? 0) > 0);
    if (assignedPeople.length === 0) {
      hintEl.textContent = "Unassigned";
      hintEl.className =
        "rounded-md bg-primary/14 px-2 py-0.5 font-mono text-[11px] font-medium text-primary";
    } else if (assignedPeople.length === 1) {
      hintEl.textContent = `${assignedPeople[0]?.name ?? ""} · ${formatCents(item.priceCents)}`;
      hintEl.className = "font-mono text-xs text-base-content/65 tabular-nums";
    } else {
      const weights = assignedPeople.map((p) => item.shares[p.id] ?? 1);
      const firstWeight = weights[0] ?? 1;
      const isEven = weights.every((w) => w === firstWeight);
      if (isEven) {
        const perPerson = Math.round(item.priceCents / assignedPeople.length);
        hintEl.textContent = `~${formatCents(perPerson)} each · ${assignedPeople.length} people`;
      } else {
        const totalShares = weights.reduce((sum, w) => sum + w, 0);
        hintEl.textContent = `${totalShares} shares · ${assignedPeople.length} people (uneven)`;
      }
      hintEl.className = "font-mono text-xs text-base-content/65 tabular-nums";
    }

    if (allBtn) {
      const allSelectedEven =
        state.people.length > 0 && state.people.every((p) => (item.shares[p.id] ?? 0) === 1);
      allBtn.setAttribute("aria-pressed", allSelectedEven ? "true" : "false");
    }
  };

  const buildItemChipGroupContent = (
    chipGroup: HTMLElement,
    item: BillState["items"][number],
  ): void => {
    const frag = document.createDocumentFragment();
    if (state.people.length === 0) {
      const noPeopleHint = document.createElement("span");
      noPeopleHint.className = "text-xs text-base-content/65";
      noPeopleHint.textContent = "Add people above to assign this item";
      frag.append(noPeopleHint);
      chipGroup.replaceChildren(frag);
      return;
    }

    const itemLabel = item.name || "item";
    const allBtn = document.createElement("button");
    allBtn.type = "button";
    allBtn.dataset.itemAll = item.id;
    const allSelectedEven = state.people.every((p) => (item.shares[p.id] ?? 0) === 1);
    allBtn.setAttribute("aria-pressed", allSelectedEven ? "true" : "false");
    allBtn.setAttribute("aria-label", `All — split ${itemLabel} evenly`);
    allBtn.className = "bill-chip-btn font-mono";
    allBtn.textContent = "All";
    frag.append(allBtn);

    for (const person of state.people) {
      const weight = item.shares[person.id] ?? 0;
      const assigned = weight > 0;

      const pill = document.createElement("div");
      pill.className = "bill-share-pill";
      pill.dataset.assigned = assigned ? "true" : "false";

      const personBtn = document.createElement("button");
      personBtn.type = "button";
      personBtn.dataset.personId = person.id;
      personBtn.setAttribute("aria-pressed", assigned ? "true" : "false");
      personBtn.setAttribute("aria-label", `${person.name} — ${itemLabel}`);
      personBtn.className = "bill-chip-btn";
      personBtn.textContent = person.name;
      pill.append(personBtn);

      if (assigned) {
        if (weight > 1) {
          const decBtn = document.createElement("button");
          decBtn.type = "button";
          decBtn.dataset.sharePerson = person.id;
          decBtn.dataset.shareDelta = "-1";
          decBtn.className = "bill-share-step";
          decBtn.setAttribute(
            "aria-label",
            `Decrease shares for ${person.name} on ${itemLabel} (currently ${weight})`,
          );
          const minus = document.createElement("span");
          minus.setAttribute("aria-hidden", "true");
          minus.textContent = "−";
          decBtn.append(minus);
          pill.append(decBtn);

          const countEl = document.createElement("span");
          countEl.className = "bill-share-count";
          countEl.title = `${weight} shares`;
          countEl.textContent = `${weight}×`;
          pill.append(countEl);
        }

        const incBtn = document.createElement("button");
        incBtn.type = "button";
        incBtn.dataset.sharePerson = person.id;
        incBtn.dataset.shareDelta = "1";
        incBtn.disabled = weight >= 99;
        incBtn.className = "bill-share-step";
        incBtn.setAttribute(
          "aria-label",
          `Increase shares for ${person.name} on ${itemLabel} (currently ${weight})`,
        );
        const plus = document.createElement("span");
        plus.setAttribute("aria-hidden", "true");
        plus.textContent = "+";
        incBtn.append(plus);
        pill.append(incBtn);
      }

      frag.append(pill);
    }

    chipGroup.replaceChildren(frag);
  };

  const renderItems = (): void => {
    if (itemsCountEl) itemsCountEl.textContent = String(state.items.length);
    if (itemsEmptyEl) itemsEmptyEl.hidden = state.items.length > 0;
    if (!itemsListEl) return;

    const frag = document.createDocumentFragment();
    for (const item of state.items) {
      const li = document.createElement("li");
      li.dataset.itemId = item.id;
      li.className = "rounded-xl border border-base-content/10 bg-base-100/70 p-3.5 sm:p-4";

      const topRow = document.createElement("div");
      topRow.className = "flex flex-wrap items-center justify-between gap-2 sm:flex-nowrap";

      const nameField = document.createElement("input");
      nameField.type = "text";
      nameField.value = item.name;
      nameField.placeholder = "Item name";
      nameField.maxLength = 120;
      nameField.dataset.itemField = "name";
      nameField.setAttribute("aria-label", `Item name for ${item.name || "untitled item"}`);
      nameField.className = "bill-input bill-inline-name";

      const priceWrap = document.createElement("div");
      priceWrap.className = "relative flex w-28 shrink-0 items-center";

      const dollarSign = document.createElement("span");
      dollarSign.setAttribute("aria-hidden", "true");
      dollarSign.className =
        "pointer-events-none absolute left-2.5 font-mono text-xs text-base-content/55";
      dollarSign.textContent = "$";

      const priceField = document.createElement("input");
      priceField.type = "text";
      priceField.inputMode = "decimal";
      priceField.value = centsToInputString(item.priceCents, true);
      priceField.dataset.itemField = "price";
      priceField.setAttribute("aria-label", `Price for ${item.name || "untitled item"}`);
      priceField.className = "bill-input bill-inline-price";
      priceWrap.append(dollarSign, priceField);

      const actionGroup = document.createElement("div");
      actionGroup.className = "flex shrink-0 items-center gap-1";

      const dupBtn = document.createElement("button");
      dupBtn.type = "button";
      dupBtn.title = "Duplicate item";
      dupBtn.dataset.itemAction = "duplicate";
      dupBtn.setAttribute("aria-label", `Duplicate ${item.name || "item"}`);
      dupBtn.className = "bill-icon-btn";
      dupBtn.append(createSvgIcon(DUPLICATE_PATHS, 15));

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.title = "Remove item";
      delBtn.dataset.itemAction = "remove";
      delBtn.setAttribute("aria-label", `Remove ${item.name || "item"}`);
      delBtn.className = "bill-icon-btn";
      delBtn.append(createSvgIcon(TRASH_PATHS, 15));

      actionGroup.append(dupBtn, delBtn);
      topRow.append(nameField, priceWrap, actionGroup);

      const assignRow = document.createElement("div");
      assignRow.className = "mt-2.5 flex flex-wrap items-center justify-between gap-2";

      const chipGroup = document.createElement("div");
      chipGroup.dataset.itemChips = item.id;
      chipGroup.setAttribute("role", "group");
      chipGroup.setAttribute("aria-label", `Assign ${item.name || "item"} to people`);
      chipGroup.className = "flex flex-wrap items-center gap-1.5";
      buildItemChipGroupContent(chipGroup, item);

      const hintEl = document.createElement("span");
      hintEl.dataset.itemHint = item.id;

      assignRow.append(chipGroup, hintEl);
      li.append(topRow, assignRow);
      frag.append(li);
    }

    itemsListEl.replaceChildren(frag);
    for (const item of state.items) updateItemRowHint(item.id);
  };

  const syncItemPersonChips = (rowEl: HTMLElement, itemId: string): void => {
    const item = state.items.find((entry) => entry.id === itemId);
    const chipGroup = rowEl.querySelector<HTMLElement>(`[data-item-chips="${itemId}"]`);
    if (!item || !chipGroup) return;
    buildItemChipGroupContent(chipGroup, item);
  };

  const renderCalculation = (): void => {
    const calc = calculateBill(state);

    if (taxEquivalentEl) {
      taxEquivalentEl.textContent =
        state.taxMode === "amount"
          ? calc.taxCents > 0 && calc.discountedSubtotalCents > 0
            ? `≈ ${formatPercent(calc.effectiveTaxPercent)}`
            : ""
          : `= ${formatCents(calc.taxCents)}`;
    }

    if (tipEquivalentEl) {
      tipEquivalentEl.textContent =
        state.tipMode === "percent"
          ? `= ${formatCents(calc.tipCents)}`
          : calc.tipCents > 0 && calc.discountedSubtotalCents > 0
            ? `≈ ${formatPercent(calc.effectiveTipPercent)}`
            : "";
    }

    if (summaryTitleEl) summaryTitleEl.textContent = state.title.trim() || "Receipt Summary";
    if (summaryMetaEl) {
      const itemWord = state.items.length === 1 ? "item" : "items";
      const peopleWord = state.people.length === 1 ? "person" : "people";
      summaryMetaEl.textContent = `${state.items.length} ${itemWord} · ${state.people.length} ${peopleWord}`;
    }

    if (summarySubtotalEl) summarySubtotalEl.textContent = formatCents(calc.subtotalCents);
    if (summaryDiscountRow && summaryDiscountEl) {
      summaryDiscountRow.hidden = calc.discountCents <= 0;
      summaryDiscountEl.textContent = `-${formatCents(calc.discountCents)}`;
    }
    if (summaryTaxLabelEl) {
      summaryTaxLabelEl.textContent =
        calc.taxCents > 0 && calc.effectiveTaxPercent > 0
          ? `Tax (${formatPercent(calc.effectiveTaxPercent)})`
          : "Tax";
    }
    if (summaryTaxEl) summaryTaxEl.textContent = formatCents(calc.taxCents);

    if (summaryTipLabelEl) {
      summaryTipLabelEl.textContent =
        calc.tipCents > 0 && calc.effectiveTipPercent > 0
          ? `Tip (${formatPercent(calc.effectiveTipPercent)})`
          : "Tip";
    }
    if (summaryTipEl) summaryTipEl.textContent = formatCents(calc.tipCents);

    if (summaryFeeRow && summaryFeeEl) {
      summaryFeeRow.hidden = calc.feeCents <= 0;
      summaryFeeEl.textContent = formatCents(calc.feeCents);
    }
    if (summaryGrandTotalEl) summaryGrandTotalEl.textContent = formatCents(calc.grandTotalCents);

    const hasUnassigned = calc.unassignedItemIds.length > 0;
    if (unassignedAlert && unassignedMessageEl) {
      unassignedAlert.hidden = !hasUnassigned;
      if (hasUnassigned) {
        const count = calc.unassignedItemIds.length;
        unassignedMessageEl.textContent = `${formatCents(calc.unassignedSubtotalCents)} across ${count} unassigned ${count === 1 ? "item" : "items"}`;
      }
    }
    if (splitUnassignedBtn) splitUnassignedBtn.hidden = state.people.length === 0;

    if (breakdownEmptyEl) breakdownEmptyEl.hidden = calc.people.length > 0;
    if (breakdownListEl) {
      const frag = document.createDocumentFragment();
      for (const person of calc.people) {
        const li = document.createElement("li");
        li.className = "py-3 first:pt-0 last:pb-0";

        const header = document.createElement("div");
        header.className = "flex items-baseline justify-between gap-2";

        const nameWrap = document.createElement("div");
        nameWrap.className = "flex min-w-0 items-center gap-1.5";

        const nameEl = document.createElement("span");
        nameEl.className = "truncate font-medium text-base-content";
        nameEl.textContent = person.name;
        nameWrap.append(nameEl);

        if (person.isPayer) {
          const badge = document.createElement("span");
          badge.className =
            "shrink-0 rounded-md bg-primary/14 px-1.5 py-0.5 font-mono text-[10px] font-medium text-primary";
          badge.textContent = "Paid";
          nameWrap.append(badge);
        }

        const totalEl = document.createElement("span");
        totalEl.className =
          "shrink-0 font-mono text-base font-semibold text-base-content tabular-nums";
        totalEl.textContent = formatCents(person.totalCents);

        header.append(nameWrap, totalEl);
        li.append(header);

        const parts: string[] = [`Items ${formatCents(person.itemsCents)}`];
        if (person.discountCents > 0) parts.push(`-${formatCents(person.discountCents)}`);
        if (person.taxCents > 0) parts.push(`Tax ${formatCents(person.taxCents)}`);
        if (person.tipCents > 0) parts.push(`Tip ${formatCents(person.tipCents)}`);
        if (person.feeCents > 0) parts.push(`Fee ${formatCents(person.feeCents)}`);

        const meta = document.createElement("p");
        meta.className = "mt-0.5 font-mono text-[11px] text-base-content/65 tabular-nums";
        meta.textContent = parts.join(" · ");
        li.append(meta);

        if (showItemizedCards && person.lines.length > 0) {
          const itemUl = document.createElement("ul");
          itemUl.className =
            "mt-2 space-y-1 border-l border-base-content/12 pl-2.5 text-xs text-base-content/75";
          for (const line of person.lines) {
            const itemLi = document.createElement("li");
            itemLi.className = "flex items-baseline justify-between gap-2";

            const label = document.createElement("span");
            label.className = "truncate";
            label.textContent =
              line.totalShares > 1
                ? `${line.itemName} (${line.shareWeight}/${line.totalShares})`
                : line.itemName;

            const amt = document.createElement("span");
            amt.className = "shrink-0 font-mono tabular-nums";
            amt.textContent = formatCents(line.amountCents);

            itemLi.append(label, amt);
            itemUl.append(itemLi);
          }
          li.append(itemUl);
        }

        frag.append(li);
      }
      breakdownListEl.replaceChildren(frag);
    }

    if (summaryTextEl) {
      summaryTextEl.textContent = formatBillSummary(state, calc, summaryDetail);
    }

    syncModeControls();
  };

  const renderAll = (): void => {
    syncStaticInputsFromState();
    renderPeople();
    renderItems();
    renderCalculation();
    syncUndoButton();
  };

  // --- Mutations ---
  const addPeopleFromInput = (): void => {
    if (!personNameInput) return;
    const names = parseNameBatch(personNameInput.value);
    if (names.length === 0) {
      personNameInput.setAttribute("aria-invalid", "true");
      if (personErrorEl) {
        personErrorEl.textContent = "Enter at least one name (comma-separated for multiple).";
        personErrorEl.hidden = false;
      }
      personNameInput.focus();
      return;
    }

    personNameInput.removeAttribute("aria-invalid");
    if (state.people.length >= MAX_PEOPLE) {
      personNameInput.setAttribute("aria-invalid", "true");
      if (personErrorEl) {
        personErrorEl.textContent = `Maximum of ${MAX_PEOPLE} people reached.`;
        personErrorEl.hidden = false;
      }
      return;
    }

    if (personErrorEl) {
      personErrorEl.textContent = "";
      personErrorEl.hidden = true;
    }

    const added: string[] = [];
    for (const rawName of names) {
      if (state.people.length >= MAX_PEOPLE) break;
      const trimmed = rawName.slice(0, 60);
      state.people.push({ id: createId("p"), name: trimmed });
      added.push(trimmed);
    }

    personNameInput.value = "";
    persist();
    renderPeople();
    renderItems();
    renderCalculation();
    announce(added.length === 1 ? `Added ${added[0]}.` : `Added ${added.length} people.`);
    personNameInput.focus();
  };

  const removePerson = (personId: string): void => {
    const target = state.people.find((p) => p.id === personId);
    state.people = state.people.filter((p) => p.id !== personId);
    if (state.paidById === personId) state.paidById = null;
    for (const item of state.items) delete item.shares[personId];
    persist();
    renderPeople();
    renderItems();
    renderCalculation();
    if (target) announce(`Removed ${target.name}.`);
  };

  const addItemFromInput = (): void => {
    if (!itemNameInput || !itemPriceInput) return;
    const rawPrice = itemPriceInput.value.trim();
    const parsedCents = rawPrice === "" ? null : parseCurrencyToCents(rawPrice);

    if (parsedCents === null) {
      itemPriceInput.setAttribute("aria-invalid", "true");
      if (itemErrorEl) {
        itemErrorEl.textContent = "Enter a valid price such as 14.50.";
        itemErrorEl.hidden = false;
      }
      itemPriceInput.focus();
      return;
    }

    if (state.items.length >= MAX_ITEMS) {
      itemNameInput.setAttribute("aria-invalid", "true");
      if (itemErrorEl) {
        itemErrorEl.textContent = `Maximum of ${MAX_ITEMS} receipt items reached.`;
        itemErrorEl.hidden = false;
      }
      return;
    }

    itemPriceInput.removeAttribute("aria-invalid");
    if (itemErrorEl) {
      itemErrorEl.textContent = "";
      itemErrorEl.hidden = true;
    }

    const name = itemNameInput.value.trim() || `Item ${state.items.length + 1}`;
    state.items.push({
      id: createId("i"),
      name: name.slice(0, 120),
      priceCents: parsedCents,
      shares: {},
    });

    itemNameInput.value = "";
    itemPriceInput.value = "";
    persist();
    renderItems();
    renderCalculation();
    announce(`Added ${name} for ${formatCents(parsedCents)}.`);
    itemNameInput.focus();
  };

  const duplicateItem = (itemId: string): void => {
    if (state.items.length >= MAX_ITEMS) {
      if (itemErrorEl) {
        itemErrorEl.textContent = `Maximum of ${MAX_ITEMS} receipt items reached.`;
        itemErrorEl.hidden = false;
      }
      return;
    }
    const idx = state.items.findIndex((entry) => entry.id === itemId);
    const original = idx >= 0 ? state.items[idx] : undefined;
    if (!original) return;
    state.items.splice(idx + 1, 0, {
      id: createId("i"),
      name: original.name,
      priceCents: original.priceCents,
      shares: { ...original.shares },
    });
    persist();
    renderItems();
    renderCalculation();
    announce(`Duplicated ${original.name || "item"}.`);
  };

  const removeItem = (itemId: string): void => {
    const target = state.items.find((entry) => entry.id === itemId);
    state.items = state.items.filter((entry) => entry.id !== itemId);
    persist();
    renderItems();
    renderCalculation();
    if (target) announce(`Removed ${target.name || "item"}.`);
  };

  // --- Delegated list listeners (one listener per list instead of per-row closures) ---
  peopleListEl?.addEventListener("click", (event) => {
    const btn = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>(
      "button[data-remove-person]",
    );
    const personId = btn?.dataset.removePerson;
    if (personId) removePerson(personId);
  });

  itemsListEl?.addEventListener("click", (event) => {
    const target = event.target as HTMLElement | null;
    const row = target?.closest<HTMLLIElement>("li[data-item-id]");
    const itemId = row?.dataset.itemId;
    if (!row || !itemId) return;
    const item = state.items.find((entry) => entry.id === itemId);
    if (!item) return;

    const actionBtn = target?.closest<HTMLButtonElement>("button[data-item-action]");
    if (actionBtn) {
      if (actionBtn.dataset.itemAction === "duplicate") duplicateItem(itemId);
      else if (actionBtn.dataset.itemAction === "remove") removeItem(itemId);
      return;
    }

    const allBtn = target?.closest<HTMLButtonElement>("button[data-item-all]");
    if (allBtn) {
      const currentlyAllEven = state.people.every((p) => (item.shares[p.id] ?? 0) === 1);
      if (currentlyAllEven) {
        item.shares = {};
      } else {
        const nextShares: Record<string, number> = {};
        for (const p of state.people) nextShares[p.id] = 1;
        item.shares = nextShares;
      }
      persist();
      syncItemPersonChips(row, itemId);
      updateItemRowHint(itemId);
      renderCalculation();
      row.querySelector<HTMLButtonElement>(`button[data-item-all="${itemId}"]`)?.focus();
      return;
    }

    const shareStepBtn = target?.closest<HTMLButtonElement>("button[data-share-delta]");
    if (shareStepBtn) {
      const pid = shareStepBtn.dataset.sharePerson;
      const delta = Number(shareStepBtn.dataset.shareDelta ?? "0");
      if (pid && (delta === 1 || delta === -1)) {
        const current = item.shares[pid] ?? 0;
        const next = Math.min(99, Math.max(0, current + delta));
        if (next <= 0) delete item.shares[pid];
        else item.shares[pid] = next;
        persist();
        syncItemPersonChips(row, itemId);
        updateItemRowHint(itemId);
        renderCalculation();
        const person = state.people.find((p) => p.id === pid);
        if (person) {
          announce(
            `${person.name} set to ${next} ${next === 1 ? "share" : "shares"} on ${item.name || "item"}.`,
          );
        }
        const focusTarget =
          row.querySelector<HTMLButtonElement>(
            `button[data-share-person="${pid}"][data-share-delta="${delta}"]`,
          ) ?? row.querySelector<HTMLButtonElement>(`button[data-person-id="${pid}"]`);
        focusTarget?.focus();
      }
      return;
    }

    const personBtn = target?.closest<HTMLButtonElement>("button[data-person-id]");
    const pid = personBtn?.dataset.personId;
    if (pid) {
      if ((item.shares[pid] ?? 0) > 0) delete item.shares[pid];
      else item.shares[pid] = 1;
      persist();
      syncItemPersonChips(row, itemId);
      updateItemRowHint(itemId);
      renderCalculation();
      row.querySelector<HTMLButtonElement>(`button[data-person-id="${pid}"]`)?.focus();
    }
  });

  itemsListEl?.addEventListener("input", (event) => {
    const input = event.target as HTMLInputElement | null;
    const field = input?.dataset.itemField;
    const row = input?.closest<HTMLLIElement>("li[data-item-id]");
    const item = row?.dataset.itemId
      ? state.items.find((entry) => entry.id === row.dataset.itemId)
      : undefined;
    if (!input || !field || !item) return;

    if (field === "name") {
      item.name = input.value;
      input.setAttribute("aria-label", `Item name for ${item.name || "untitled item"}`);
      persist(false);
      renderCalculation();
    } else if (field === "price") {
      const parsed = parseCurrencyToCents(input.value);
      if (parsed !== null) {
        input.removeAttribute("aria-invalid");
        item.priceCents = parsed;
        persist(false);
        updateItemRowHint(item.id);
        renderCalculation();
      }
    }
  });

  itemsListEl?.addEventListener("focusout", (event) => {
    const input = event.target as HTMLInputElement | null;
    if (input?.dataset.itemField !== "price") return;
    const row = input.closest<HTMLLIElement>("li[data-item-id]");
    const item = row?.dataset.itemId
      ? state.items.find((entry) => entry.id === row.dataset.itemId)
      : undefined;
    if (!item) return;

    const parsed = parseCurrencyToCents(input.value);
    if (parsed === null) {
      input.setAttribute("aria-invalid", "true");
    } else {
      input.removeAttribute("aria-invalid");
      item.priceCents = parsed;
      input.value = centsToInputString(parsed, true);
      persist();
      updateItemRowHint(item.id);
      renderCalculation();
    }
  });

  // --- Shared numeric input binder for tax, tip, fee, and discount ---
  const bindNumericInput = (
    input: HTMLInputElement | null,
    parse: (raw: string) => number | null,
    apply: (value: number) => void,
    formatOnBlur?: (value: number) => string,
  ): void => {
    if (!input) return;
    input.addEventListener("input", () => {
      const parsed = parse(input.value);
      if (parsed !== null) {
        input.removeAttribute("aria-invalid");
        apply(parsed);
        persist(false);
        renderCalculation();
      }
    });
    input.addEventListener("blur", () => {
      const parsed = parse(input.value);
      if (parsed === null) {
        input.setAttribute("aria-invalid", "true");
      } else {
        input.removeAttribute("aria-invalid");
        apply(parsed);
        if (formatOnBlur) input.value = formatOnBlur(parsed);
        persist();
        renderCalculation();
      }
    });
  };

  // --- Form & control listeners ---
  titleInput?.addEventListener("input", () => {
    state.title = titleInput.value.slice(0, 120);
    persist(false);
    renderCalculation();
  });
  titleInput?.addEventListener("blur", () => {
    if (persistTimer !== null) flushPersist();
  });

  paidBySelect?.addEventListener("change", () => {
    state.paidById = paidBySelect.value || null;
    persist();
    renderCalculation();
  });

  addPersonForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    addPeopleFromInput();
  });

  personNameInput?.addEventListener("input", () => {
    if (personNameInput.getAttribute("aria-invalid") === "true") {
      personNameInput.removeAttribute("aria-invalid");
      if (personErrorEl) {
        personErrorEl.textContent = "";
        personErrorEl.hidden = true;
      }
    }
  });

  addItemForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    addItemFromInput();
  });

  itemPriceInput?.addEventListener("input", () => {
    if (
      itemPriceInput.getAttribute("aria-invalid") === "true" &&
      parseCurrencyToCents(itemPriceInput.value) !== null
    ) {
      itemPriceInput.removeAttribute("aria-invalid");
      if (itemErrorEl) {
        itemErrorEl.textContent = "";
        itemErrorEl.hidden = true;
      }
    }
  });

  for (const btn of taxModeButtons) {
    btn.addEventListener("click", () => {
      const nextMode = btn.dataset.taxMode as RateMode | undefined;
      if (!nextMode || nextMode === state.taxMode) return;
      const calc = calculateBill(state);
      state.taxMode = nextMode;
      state.taxValue =
        nextMode === "amount" ? calc.taxCents : Math.round(calc.effectiveTaxPercent * 100) / 100;
      persist();
      syncStaticInputsFromState();
      renderCalculation();
    });
  }

  bindNumericInput(
    taxInput,
    (raw) => (state.taxMode === "amount" ? parseCurrencyToCents(raw) : parsePercent(raw)),
    (value) => {
      state.taxValue = value;
    },
    (value) => (state.taxMode === "amount" ? centsToInputString(value) : String(value || "")),
  );

  for (const btn of tipModeButtons) {
    btn.addEventListener("click", () => {
      const nextMode = btn.dataset.tipMode as RateMode | undefined;
      if (!nextMode || nextMode === state.tipMode) return;
      const calc = calculateBill(state);
      state.tipMode = nextMode;
      state.tipValue =
        nextMode === "amount" ? calc.tipCents : Math.round(calc.effectiveTipPercent * 100) / 100;
      persist();
      syncStaticInputsFromState();
      renderCalculation();
    });
  }

  for (const btn of tipPresetButtons) {
    btn.addEventListener("click", () => {
      const preset = Number(btn.dataset.tipPreset);
      if (!TIP_PRESETS.includes(preset as (typeof TIP_PRESETS)[number])) return;
      state.tipMode = "percent";
      state.tipValue = preset;
      persist();
      syncStaticInputsFromState();
      renderCalculation();
      announce(`Tip set to ${preset}%.`);
    });
  }

  bindNumericInput(
    tipInput,
    (raw) => (state.tipMode === "amount" ? parseCurrencyToCents(raw) : parsePercent(raw)),
    (value) => {
      state.tipValue = value;
    },
    (value) => (state.tipMode === "amount" ? centsToInputString(value) : String(value || "")),
  );

  for (const btn of tipBasisButtons) {
    btn.addEventListener("click", () => {
      const basis = btn.dataset.tipBasis as TipBasis | undefined;
      if (!basis || basis === state.tipBasis) return;
      state.tipBasis = basis;
      persist();
      renderCalculation();
    });
  }

  bindNumericInput(
    feeInput,
    parseCurrencyToCents,
    (value) => {
      state.feeCents = value;
    },
    (value) => centsToInputString(value),
  );

  bindNumericInput(
    discountInput,
    parseCurrencyToCents,
    (value) => {
      state.discountCents = value;
    },
    (value) => centsToInputString(value),
  );

  for (const radio of splitModeRadios) {
    radio.addEventListener("change", () => {
      if (!radio.checked) return;
      const mode = radio.value as ExtrasSplitMode;
      if (mode === "proportional" || mode === "even") {
        state.extrasSplitMode = mode;
        persist();
        renderCalculation();
      }
    });
  }

  splitUnassignedBtn?.addEventListener("click", () => {
    if (state.people.length === 0) return;
    let updated = 0;
    for (const item of state.items) {
      if (!state.people.some((p) => (item.shares[p.id] ?? 0) > 0)) {
        const shares: Record<string, number> = {};
        for (const p of state.people) shares[p.id] = 1;
        item.shares = shares;
        updated += 1;
      }
    }
    if (updated > 0) {
      persist();
      renderItems();
      renderCalculation();
      announce(`Split ${updated} unassigned ${updated === 1 ? "item" : "items"} evenly.`);
    }
  });

  showItemizedToggle?.addEventListener("click", () => {
    showItemizedCards = !showItemizedCards;
    showItemizedToggle.setAttribute("aria-pressed", showItemizedCards ? "true" : "false");
    renderCalculation();
  });

  for (const btn of summaryDetailButtons) {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.summaryDetail as SummaryDetailMode | undefined;
      if (!mode || mode === summaryDetail) return;
      summaryDetail = mode;
      renderCalculation();
    });
  }

  // Lazy-load the sample Din Tai Fung dataset only when requested
  loadSampleBtn?.addEventListener("click", () => {
    void import("./sample").then(({ createSampleBillState }) => {
      if (state.people.length > 0 || state.items.length > 0 || state.title.trim().length > 0) {
        undoSnapshot = cloneState(state);
      }
      state = createSampleBillState();
      persist();
      renderAll();
      announce("Loaded sample Din Tai Fung receipt.");
    });
  });

  resetBillBtn?.addEventListener("click", () => {
    if (state.people.length > 0 || state.items.length > 0 || state.title.trim().length > 0) {
      undoSnapshot = cloneState(state);
    }
    state = createEmptyBillState();
    clearPersistedDraft();
    renderAll();
    announce("Bill cleared. You can undo this reset.");
  });

  undoBtn?.addEventListener("click", () => {
    if (!undoSnapshot) return;
    state = cloneState(undoSnapshot);
    undoSnapshot = null;
    persist();
    renderAll();
    announce("Restored previous bill.");
  });

  initCopyButtons();

  // Lazy-load URL hash serialization only when Copy link is clicked
  copyLinkBtn?.addEventListener("click", () => {
    void import("./share")
      .then(({ encodeBillToHash }) => {
        const token = encodeBillToHash(state);
        const shareUrl = `${window.location.origin}${window.location.pathname}#s=${token}`;
        return copyTextWithFeedback(copyLinkBtn, shareUrl, "Link copied");
      })
      .catch(() => {
        reportCopyFeedback(copyLinkBtn, false);
      });
  });

  // Sync edits made in another browser tab
  billStore.subscribe((next) => {
    if (loadedFromShare) return;
    state = next ?? createEmptyBillState();
    renderAll();
    if (saveStatusEl) {
      saveStatusEl.textContent = next ? "Synced from another tab" : "Cleared";
    }
  });

  const hydrateFromHash = (fallbackToStore: boolean): void => {
    const hash = window.location.hash;
    if (!hash.startsWith("#s=")) return;
    const token = hash.slice(3);
    void import("./share").then(({ decodeBillFromHash }) => {
      const decoded = decodeBillFromHash(token);
      if (decoded) {
        state = decoded;
        loadedFromShare = true;
        if (sharedBanner) sharedBanner.hidden = false;
        renderAll();
      } else if (fallbackToStore) {
        const fallbackRead = billStore.read();
        if (fallbackRead.source !== "fallback") {
          state = fallbackRead.data;
          if (saveStatusEl) saveStatusEl.textContent = "Saved locally";
          renderAll();
        }
      }
    });
  };

  window.addEventListener("hashchange", () => {
    hydrateFromHash(false);
  });

  // Hydrate initial state with zero DOM churn on clean empty visits (preserves initial LCP)
  if (hasShareHash) {
    hydrateFromHash(true);
  } else if (storedRead && storedRead.source !== "fallback") {
    if (saveStatusEl) saveStatusEl.textContent = "Saved locally";
    renderAll();
  }
}
