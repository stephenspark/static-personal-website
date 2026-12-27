import {
  calculateBill,
  centsToInputString,
  createEmptyBillState,
  createSampleBillState,
  decodeBillFromHash,
  encodeBillToHash,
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
} from "./bill-splitter";
import { createToolStore } from "./tool-storage";

const LEGACY_STORAGE_KEYS = ["stephenpark:bill-splitter:v1"] as const;
const TIP_PRESETS = [0, 15, 18, 20, 22] as const;

interface CommandEventLike extends Event {
  readonly command: string;
  readonly source: HTMLElement | null;
}

function createId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function cloneState(state: BillState): BillState {
  return structuredClone(state);
}

function loadFromHash(): BillState | null {
  const hash = window.location.hash;
  if (!hash.startsWith("#s=")) return null;
  const token = hash.slice(3);
  return decodeBillFromHash(token);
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

export function initBillSplitter(): void {
  const root = document.getElementById("bill-splitter-app");
  if (!root) return;

  // Query key DOM elements
  const titleInput = document.getElementById("bill-title-input") as HTMLInputElement | null;
  const paidBySelect = document.getElementById("paid-by-select") as HTMLSelectElement | null;
  const loadSampleBtn = document.getElementById("load-sample-btn") as HTMLButtonElement | null;
  const resetBillBtn = document.getElementById("reset-bill-btn") as HTMLButtonElement | null;
  const undoBtn = document.getElementById("undo-action-btn") as HTMLButtonElement | null;
  const sharedBanner = document.getElementById("shared-bill-banner");
  const saveStatusEl = document.getElementById("bill-save-status");
  const liveRegion = document.getElementById("bill-live-region");

  // People controls
  const addPersonForm = document.getElementById("add-person-form") as HTMLFormElement | null;
  const personNameInput = document.getElementById("person-name-input") as HTMLInputElement | null;
  const personErrorEl = document.getElementById("person-name-error");
  const peopleListEl = document.getElementById("people-list");
  const peopleEmptyEl = document.getElementById("people-empty");
  const peopleCountEl = document.getElementById("people-count");

  // Items controls
  const addItemForm = document.getElementById("add-item-form") as HTMLFormElement | null;
  const itemNameInput = document.getElementById("item-name-input") as HTMLInputElement | null;
  const itemPriceInput = document.getElementById("item-price-input") as HTMLInputElement | null;
  const itemErrorEl = document.getElementById("item-form-error");
  const itemsListEl = document.getElementById("items-list");
  const itemsEmptyEl = document.getElementById("items-empty");
  const itemsCountEl = document.getElementById("items-count");

  // Tax, tip, fees & options controls
  const taxInput = document.getElementById("tax-value-input") as HTMLInputElement | null;
  const taxUnitPrefix = document.getElementById("tax-unit-prefix");
  const taxUnitSuffix = document.getElementById("tax-unit-suffix");
  const taxEquivalentEl = document.getElementById("tax-equivalent");
  const taxModeButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("button[data-tax-mode]"),
  );

  const tipInput = document.getElementById("tip-value-input") as HTMLInputElement | null;
  const tipUnitPrefix = document.getElementById("tip-unit-prefix");
  const tipUnitSuffix = document.getElementById("tip-unit-suffix");
  const tipEquivalentEl = document.getElementById("tip-equivalent");
  const tipModeButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("button[data-tip-mode]"),
  );
  const tipPresetButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("button[data-tip-preset]"),
  );
  const tipBasisButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("button[data-tip-basis]"),
  );

  const feeInput = document.getElementById("fee-value-input") as HTMLInputElement | null;
  const discountInput = document.getElementById("discount-value-input") as HTMLInputElement | null;
  const extrasBadgeEl = document.getElementById("extras-active-badge");
  const splitModeRadios = Array.from(
    root.querySelectorAll<HTMLInputElement>('input[name="extras-split-mode"]'),
  );

  // Summary controls
  const summaryTitleEl = document.getElementById("summary-title");
  const summaryMetaEl = document.getElementById("summary-meta");
  const summarySubtotalEl = document.getElementById("summary-subtotal");
  const summaryDiscountRow = document.getElementById("summary-discount-row");
  const summaryDiscountEl = document.getElementById("summary-discount");
  const summaryTaxLabelEl = document.getElementById("summary-tax-label");
  const summaryTaxEl = document.getElementById("summary-tax");
  const summaryTipLabelEl = document.getElementById("summary-tip-label");
  const summaryTipEl = document.getElementById("summary-tip");
  const summaryFeeRow = document.getElementById("summary-fee-row");
  const summaryFeeEl = document.getElementById("summary-fee");
  const summaryGrandTotalEl = document.getElementById("summary-grand-total");

  const unassignedAlert = document.getElementById("unassigned-alert");
  const unassignedMessageEl = document.getElementById("unassigned-message");
  const splitUnassignedBtn = document.getElementById(
    "split-unassigned-btn",
  ) as HTMLButtonElement | null;

  const breakdownListEl = document.getElementById("person-breakdown-list");
  const breakdownEmptyEl = document.getElementById("person-breakdown-empty");
  const showItemizedToggle = document.getElementById(
    "show-itemized-toggle",
  ) as HTMLButtonElement | null;

  const summaryDetailButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("button[data-summary-detail]"),
  );
  const summaryTextEl = document.getElementById("bill-summary-text");
  const copySummaryBtn = document.getElementById("copy-summary-btn") as HTMLButtonElement | null;
  const copyLinkBtn = document.getElementById("copy-link-btn") as HTMLButtonElement | null;

  const billStore = createToolStore<BillState>({
    slug: "bill-splitter",
    version: 1,
    fallback: createEmptyBillState,
    sanitize: sanitizeBillState,
    legacyKeys: LEGACY_STORAGE_KEYS,
  });

  // Hydrate initial state (URL share hash takes precedence over local draft)
  const sharedState = loadFromHash();
  const storedRead = sharedState ? null : billStore.read();
  let state: BillState = sharedState ?? storedRead?.data ?? createEmptyBillState();
  let undoSnapshot: BillState | null = null;
  let showItemizedCards = false;
  let summaryDetail: SummaryDetailMode = "compact";
  let loadedFromShare = sharedState !== null;

  if (sharedBanner) {
    sharedBanner.hidden = !loadedFromShare;
  }

  if (saveStatusEl) {
    saveStatusEl.textContent =
      loadedFromShare || storedRead?.source === "fallback" ? "Auto-saves locally" : "Saved locally";
  }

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
    if (!undoBtn) return;
    undoBtn.hidden = undoSnapshot === null;
  };

  const persist = (): void => {
    if (loadedFromShare) {
      loadedFromShare = false;
      clearHashIfPresent();
      if (sharedBanner) sharedBanner.hidden = true;
    }
    const result = billStore.write(state);
    if (saveStatusEl) {
      if (result.ok) {
        saveStatusEl.textContent = "Saved locally";
      } else if (result.reason === "quota") {
        saveStatusEl.textContent = "Storage full — session only";
      } else {
        saveStatusEl.textContent = "Session only";
      }
    }
  };

  const clearPersistedDraft = (): void => {
    if (loadedFromShare) {
      loadedFromShare = false;
      clearHashIfPresent();
      if (sharedBanner) sharedBanner.hidden = true;
    }
    billStore.clear();
    if (saveStatusEl) {
      saveStatusEl.textContent = "Cleared";
    }
  };

  // Sync static form inputs from state (called on init, sample load, reset, undo)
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
      const mode = btn.dataset.taxMode as RateMode | undefined;
      btn.setAttribute("aria-pressed", mode === state.taxMode ? "true" : "false");
    }
    if (taxUnitPrefix) taxUnitPrefix.hidden = state.taxMode !== "amount";
    if (taxUnitSuffix) taxUnitSuffix.hidden = state.taxMode !== "percent";
    if (taxInput) {
      taxInput.placeholder = state.taxMode === "amount" ? "0.00" : "10.25";
    }

    for (const btn of tipModeButtons) {
      const mode = btn.dataset.tipMode as RateMode | undefined;
      btn.setAttribute("aria-pressed", mode === state.tipMode ? "true" : "false");
    }
    if (tipUnitPrefix) tipUnitPrefix.hidden = state.tipMode !== "amount";
    if (tipUnitSuffix) tipUnitSuffix.hidden = state.tipMode !== "percent";
    if (tipInput) {
      tipInput.placeholder = state.tipMode === "amount" ? "0.00" : "18";
    }

    for (const btn of tipPresetButtons) {
      const preset = Number(btn.dataset.tipPreset);
      const isActive = state.tipMode === "percent" && Math.abs(state.tipValue - preset) < 0.001;
      btn.setAttribute("aria-pressed", isActive ? "true" : "false");
    }

    for (const btn of tipBasisButtons) {
      const basis = btn.dataset.tipBasis as TipBasis | undefined;
      btn.setAttribute("aria-pressed", basis === state.tipBasis ? "true" : "false");
    }

    for (const btn of summaryDetailButtons) {
      const mode = btn.dataset.summaryDetail as SummaryDetailMode | undefined;
      btn.setAttribute("aria-pressed", mode === summaryDetail ? "true" : "false");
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
    paidBySelect.replaceChildren();

    const noneOpt = document.createElement("option");
    noneOpt.value = "";
    noneOpt.textContent = state.people.length === 0 ? "Add people first" : "Not specified";
    paidBySelect.append(noneOpt);

    for (const person of state.people) {
      const opt = document.createElement("option");
      opt.value = person.id;
      opt.textContent = person.name;
      paidBySelect.append(opt);
    }

    paidBySelect.value = state.paidById ?? "";
    paidBySelect.disabled = state.people.length === 0;
  };

  const renderPeople = (): void => {
    if (peopleCountEl) {
      peopleCountEl.textContent = String(state.people.length);
    }
    if (peopleEmptyEl) {
      peopleEmptyEl.hidden = state.people.length > 0;
    }
    if (!peopleListEl) return;
    peopleListEl.replaceChildren();

    for (const person of state.people) {
      const li = document.createElement("li");
      li.className =
        "inline-flex items-center gap-1.5 rounded-full border border-base-content/14 bg-base-100/80 py-1 pr-1.5 pl-3 text-sm text-base-content";

      const nameSpan = document.createElement("span");
      nameSpan.className = "max-w-36 truncate font-medium";
      nameSpan.textContent = person.name;

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className =
        "inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-base-content/65 transition-colors hover:bg-base-content/10 hover:text-base-content focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary";
      removeBtn.setAttribute("aria-label", `Remove ${person.name}`);
      removeBtn.append(createSvgIcon(CLOSE_PATHS, 13));
      removeBtn.addEventListener("click", () => {
        removePerson(person.id);
      });

      li.append(nameSpan, removeBtn);
      peopleListEl.append(li);
    }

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
      const only = assignedPeople[0];
      hintEl.textContent = `${only?.name ?? ""} · ${formatCents(item.priceCents)}`;
      hintEl.className = "font-mono text-xs text-base-content/65 tabular-nums";
    } else {
      const perPerson = Math.round(item.priceCents / assignedPeople.length);
      hintEl.textContent = `~${formatCents(perPerson)} each · ${assignedPeople.length} people`;
      hintEl.className = "font-mono text-xs text-base-content/65 tabular-nums";
    }

    if (allBtn) {
      const allSelected = state.people.length > 0 && assignedPeople.length === state.people.length;
      allBtn.setAttribute("aria-pressed", allSelected ? "true" : "false");
    }
  };

  const renderItems = (): void => {
    if (itemsCountEl) {
      itemsCountEl.textContent = String(state.items.length);
    }
    if (itemsEmptyEl) {
      itemsEmptyEl.hidden = state.items.length > 0;
    }
    if (!itemsListEl) return;
    itemsListEl.replaceChildren();

    for (const item of state.items) {
      const li = document.createElement("li");
      li.dataset.itemId = item.id;
      li.className = "rounded-xl border border-base-content/10 bg-base-100/70 p-3.5 sm:p-4";

      // Top row: editable name, editable price, duplicate & delete buttons
      const topRow = document.createElement("div");
      topRow.className = "flex flex-wrap items-center gap-2 sm:flex-nowrap";

      const nameField = document.createElement("input");
      nameField.type = "text";
      nameField.value = item.name;
      nameField.placeholder = "Item name";
      nameField.maxLength = 120;
      nameField.setAttribute("aria-label", `Item name for ${item.name || "untitled item"}`);
      nameField.className =
        "bill-input min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 py-1.5 font-medium text-base-content transition-colors hover:border-base-content/12 focus:border-primary/50 focus:bg-base-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary";
      nameField.addEventListener("input", () => {
        item.name = nameField.value;
        nameField.setAttribute("aria-label", `Item name for ${item.name || "untitled item"}`);
        persist();
        renderCalculation();
      });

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
      priceField.setAttribute("aria-label", `Price for ${item.name || "untitled item"}`);
      priceField.className =
        "bill-input w-full rounded-lg border border-base-content/12 bg-base-200/45 py-1.5 pr-2.5 pl-6 text-right font-mono text-base-content tabular-nums transition-colors hover:border-base-content/22 focus:border-primary focus:bg-base-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary";

      priceField.addEventListener("input", () => {
        const parsed = parseCurrencyToCents(priceField.value);
        if (parsed !== null) {
          priceField.removeAttribute("aria-invalid");
          item.priceCents = parsed;
          persist();
          updateItemRowHint(item.id);
          renderCalculation();
        }
      });

      priceField.addEventListener("blur", () => {
        const parsed = parseCurrencyToCents(priceField.value);
        if (parsed === null) {
          priceField.setAttribute("aria-invalid", "true");
        } else {
          priceField.removeAttribute("aria-invalid");
          item.priceCents = parsed;
          priceField.value = centsToInputString(parsed, true);
          persist();
          updateItemRowHint(item.id);
          renderCalculation();
        }
      });

      priceWrap.append(dollarSign, priceField);

      const actionGroup = document.createElement("div");
      actionGroup.className = "flex shrink-0 items-center gap-1";

      const dupBtn = document.createElement("button");
      dupBtn.type = "button";
      dupBtn.title = "Duplicate item";
      dupBtn.setAttribute("aria-label", `Duplicate ${item.name || "item"}`);
      dupBtn.className =
        "inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-base-content/60 transition-colors hover:bg-base-content/8 hover:text-base-content focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary";
      dupBtn.append(createSvgIcon(DUPLICATE_PATHS, 15));
      dupBtn.addEventListener("click", () => {
        duplicateItem(item.id);
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.title = "Remove item";
      delBtn.setAttribute("aria-label", `Remove ${item.name || "item"}`);
      delBtn.className =
        "inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-base-content/60 transition-colors hover:bg-base-content/8 hover:text-base-content focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary";
      delBtn.append(createSvgIcon(TRASH_PATHS, 15));
      delBtn.addEventListener("click", () => {
        removeItem(item.id);
      });

      actionGroup.append(dupBtn, delBtn);
      topRow.append(nameField, priceWrap, actionGroup);

      // Bottom row: person assignment chips + split hint
      const assignRow = document.createElement("div");
      assignRow.className = "mt-2.5 flex flex-wrap items-center justify-between gap-2";

      const chipGroup = document.createElement("div");
      chipGroup.setAttribute("role", "group");
      chipGroup.setAttribute("aria-label", `Assign ${item.name || "item"} to people`);
      chipGroup.className = "flex flex-wrap items-center gap-1.5";

      if (state.people.length === 0) {
        const noPeopleHint = document.createElement("span");
        noPeopleHint.className = "text-xs text-base-content/65";
        noPeopleHint.textContent = "Add people above to assign this item";
        chipGroup.append(noPeopleHint);
      } else {
        const allBtn = document.createElement("button");
        allBtn.type = "button";
        allBtn.dataset.itemAll = item.id;
        const allSelected = state.people.every((p) => (item.shares[p.id] ?? 0) > 0);
        allBtn.setAttribute("aria-pressed", allSelected ? "true" : "false");
        allBtn.setAttribute("aria-label", `All — split ${item.name || "item"} evenly`);
        allBtn.className =
          "inline-flex min-h-7 cursor-pointer items-center rounded-md border px-2 py-0.5 font-mono text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary aria-pressed:border-primary/45 aria-pressed:bg-primary/14 aria-pressed:font-medium aria-pressed:text-primary aria-[pressed=false]:border-base-content/14 aria-[pressed=false]:text-base-content/70 aria-[pressed=false]:hover:border-base-content/25 aria-[pressed=false]:hover:text-base-content";
        allBtn.textContent = "All";
        allBtn.addEventListener("click", () => {
          const currentlyAll = state.people.every((p) => (item.shares[p.id] ?? 0) > 0);
          if (currentlyAll) {
            item.shares = {};
          } else {
            const nextShares: Record<string, number> = {};
            for (const p of state.people) {
              nextShares[p.id] = 1;
            }
            item.shares = nextShares;
          }
          persist();
          syncItemPersonChips(li, item.id);
          updateItemRowHint(item.id);
          renderCalculation();
        });
        chipGroup.append(allBtn);

        for (const person of state.people) {
          const assigned = (item.shares[person.id] ?? 0) > 0;
          const personBtn = document.createElement("button");
          personBtn.type = "button";
          personBtn.dataset.personId = person.id;
          personBtn.setAttribute("aria-pressed", assigned ? "true" : "false");
          personBtn.setAttribute("aria-label", `${person.name} — ${item.name || "item"}`);
          personBtn.className =
            "inline-flex min-h-7 cursor-pointer items-center rounded-md border px-2.5 py-0.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary aria-pressed:border-primary/45 aria-pressed:bg-primary/14 aria-pressed:font-medium aria-pressed:text-primary aria-[pressed=false]:border-base-content/14 aria-[pressed=false]:text-base-content/70 aria-[pressed=false]:hover:border-base-content/25 aria-[pressed=false]:hover:text-base-content";
          personBtn.textContent = person.name;
          personBtn.addEventListener("click", () => {
            if ((item.shares[person.id] ?? 0) > 0) {
              delete item.shares[person.id];
            } else {
              item.shares[person.id] = 1;
            }
            persist();
            syncItemPersonChips(li, item.id);
            updateItemRowHint(item.id);
            renderCalculation();
          });
          chipGroup.append(personBtn);
        }
      }

      const hintEl = document.createElement("span");
      hintEl.dataset.itemHint = item.id;

      assignRow.append(chipGroup, hintEl);
      li.append(topRow, assignRow);
      itemsListEl.append(li);
      updateItemRowHint(item.id);
    }
  };

  const syncItemPersonChips = (rowEl: HTMLElement, itemId: string): void => {
    const item = state.items.find((entry) => entry.id === itemId);
    if (!item) return;
    for (const btn of rowEl.querySelectorAll<HTMLButtonElement>("button[data-person-id]")) {
      const pid = btn.dataset.personId ?? "";
      const active = (item.shares[pid] ?? 0) > 0;
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    }
  };

  const renderCalculation = (): void => {
    const calc = calculateBill(state);

    // Update live equivalent hints beside tax & tip inputs
    if (taxEquivalentEl) {
      if (state.taxMode === "amount") {
        taxEquivalentEl.textContent =
          calc.taxCents > 0 && calc.discountedSubtotalCents > 0
            ? `≈ ${formatPercent(calc.effectiveTaxPercent)}`
            : "";
      } else {
        taxEquivalentEl.textContent = `= ${formatCents(calc.taxCents)}`;
      }
    }

    if (tipEquivalentEl) {
      if (state.tipMode === "percent") {
        tipEquivalentEl.textContent = `= ${formatCents(calc.tipCents)}`;
      } else {
        tipEquivalentEl.textContent =
          calc.tipCents > 0 && calc.discountedSubtotalCents > 0
            ? `≈ ${formatPercent(calc.effectiveTipPercent)}`
            : "";
      }
    }

    // Update receipt header & totals
    if (summaryTitleEl) {
      summaryTitleEl.textContent = state.title.trim() || "Receipt Summary";
    }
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

    // Unassigned warning banner
    const hasUnassigned = calc.unassignedItemIds.length > 0;
    if (unassignedAlert && unassignedMessageEl) {
      unassignedAlert.hidden = !hasUnassigned;
      if (hasUnassigned) {
        const count = calc.unassignedItemIds.length;
        const noun = count === 1 ? "item" : "items";
        unassignedMessageEl.textContent = `${formatCents(calc.unassignedSubtotalCents)} across ${count} unassigned ${noun}`;
      }
    }
    if (splitUnassignedBtn) {
      splitUnassignedBtn.hidden = state.people.length === 0;
    }

    // Per-person breakdown list
    if (breakdownEmptyEl) {
      breakdownEmptyEl.hidden = calc.people.length > 0;
    }
    if (breakdownListEl) {
      breakdownListEl.replaceChildren();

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

        breakdownListEl.append(li);
      }
    }

    // Update plain-text summary preview (also the commandfor target for Copy summary)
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
    if (personErrorEl) {
      personErrorEl.textContent = "";
      personErrorEl.hidden = true;
    }

    const added: string[] = [];
    for (const rawName of names) {
      if (state.people.length >= 40) break;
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
    for (const item of state.items) {
      delete item.shares[personId];
    }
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
    const idx = state.items.findIndex((entry) => entry.id === itemId);
    if (idx < 0) return;
    const original = state.items[idx];
    if (!original) return;
    const copy = {
      id: createId("i"),
      name: original.name,
      priceCents: original.priceCents,
      shares: { ...original.shares },
    };
    state.items.splice(idx + 1, 0, copy);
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

  // --- Event listeners ---
  titleInput?.addEventListener("input", () => {
    state.title = titleInput.value.slice(0, 120);
    persist();
    renderCalculation();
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
    if (itemPriceInput.getAttribute("aria-invalid") === "true") {
      const parsed = parseCurrencyToCents(itemPriceInput.value);
      if (parsed !== null) {
        itemPriceInput.removeAttribute("aria-invalid");
        if (itemErrorEl) {
          itemErrorEl.textContent = "";
          itemErrorEl.hidden = true;
        }
      }
    }
  });

  // Tax controls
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

  taxInput?.addEventListener("input", () => {
    const parsed =
      state.taxMode === "amount"
        ? parseCurrencyToCents(taxInput.value)
        : parsePercent(taxInput.value);
    if (parsed !== null) {
      taxInput.removeAttribute("aria-invalid");
      state.taxValue = parsed;
      persist();
      renderCalculation();
    }
  });

  taxInput?.addEventListener("blur", () => {
    const parsed =
      state.taxMode === "amount"
        ? parseCurrencyToCents(taxInput.value)
        : parsePercent(taxInput.value);
    if (parsed === null) {
      taxInput.setAttribute("aria-invalid", "true");
    } else {
      taxInput.removeAttribute("aria-invalid");
      state.taxValue = parsed;
      if (state.taxMode === "amount") {
        taxInput.value = centsToInputString(parsed);
      }
      persist();
      renderCalculation();
    }
  });

  // Tip controls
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

  tipInput?.addEventListener("input", () => {
    const parsed =
      state.tipMode === "amount"
        ? parseCurrencyToCents(tipInput.value)
        : parsePercent(tipInput.value);
    if (parsed !== null) {
      tipInput.removeAttribute("aria-invalid");
      state.tipValue = parsed;
      persist();
      renderCalculation();
    }
  });

  tipInput?.addEventListener("blur", () => {
    const parsed =
      state.tipMode === "amount"
        ? parseCurrencyToCents(tipInput.value)
        : parsePercent(tipInput.value);
    if (parsed === null) {
      tipInput.setAttribute("aria-invalid", "true");
    } else {
      tipInput.removeAttribute("aria-invalid");
      state.tipValue = parsed;
      if (state.tipMode === "amount") {
        tipInput.value = centsToInputString(parsed);
      }
      persist();
      renderCalculation();
    }
  });

  for (const btn of tipBasisButtons) {
    btn.addEventListener("click", () => {
      const basis = btn.dataset.tipBasis as TipBasis | undefined;
      if (!basis || basis === state.tipBasis) return;
      state.tipBasis = basis;
      persist();
      renderCalculation();
    });
  }

  // Fees, discounts, split mode
  feeInput?.addEventListener("input", () => {
    const parsed = parseCurrencyToCents(feeInput.value);
    if (parsed !== null) {
      feeInput.removeAttribute("aria-invalid");
      state.feeCents = parsed;
      persist();
      renderCalculation();
    }
  });

  feeInput?.addEventListener("blur", () => {
    const parsed = parseCurrencyToCents(feeInput.value);
    if (parsed === null) {
      feeInput.setAttribute("aria-invalid", "true");
    } else {
      feeInput.removeAttribute("aria-invalid");
      state.feeCents = parsed;
      feeInput.value = centsToInputString(parsed);
      persist();
      renderCalculation();
    }
  });

  discountInput?.addEventListener("input", () => {
    const parsed = parseCurrencyToCents(discountInput.value);
    if (parsed !== null) {
      discountInput.removeAttribute("aria-invalid");
      state.discountCents = parsed;
      persist();
      renderCalculation();
    }
  });

  discountInput?.addEventListener("blur", () => {
    const parsed = parseCurrencyToCents(discountInput.value);
    if (parsed === null) {
      discountInput.setAttribute("aria-invalid", "true");
    } else {
      discountInput.removeAttribute("aria-invalid");
      state.discountCents = parsed;
      discountInput.value = centsToInputString(parsed);
      persist();
      renderCalculation();
    }
  });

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

  // Quick actions: split unassigned, itemized cards toggle, summary detail, sample, reset, undo
  splitUnassignedBtn?.addEventListener("click", () => {
    if (state.people.length === 0) return;
    let updated = 0;
    for (const item of state.items) {
      const hasAny = state.people.some((p) => (item.shares[p.id] ?? 0) > 0);
      if (!hasAny) {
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

  loadSampleBtn?.addEventListener("click", () => {
    if (state.people.length > 0 || state.items.length > 0 || state.title.trim().length > 0) {
      undoSnapshot = cloneState(state);
    }
    state = createSampleBillState();
    persist();
    renderAll();
    announce("Loaded sample Din Tai Fung receipt.");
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

  // Copy feedback helper (Modern Web Guidance copy-button pattern)
  const copyTimers = new WeakMap<HTMLButtonElement, number>();
  let lastCopyFeedback = "";

  const reportCopy = (button: HTMLButtonElement, ok: boolean, successLabel = "Copied"): void => {
    const tip = button.parentElement?.querySelector<HTMLElement>("[data-copy-tip]");
    const prevTimer = copyTimers.get(button);
    if (prevTimer !== undefined) window.clearTimeout(prevTimer);

    button.removeAttribute("data-copied");
    button.removeAttribute("data-failed");

    let message = ok ? successLabel : "Copy failed";
    if (message === lastCopyFeedback) message += "\u00A0";
    lastCopyFeedback = message;

    if (tip) {
      tip.textContent = "";
      tip.dataset.visible = "true";
    }
    button.getBoundingClientRect();
    button.setAttribute(ok ? "data-copied" : "data-failed", "");

    if (tip) {
      requestAnimationFrame(() => {
        tip.textContent = message;
      });
    }

    const timer = window.setTimeout(() => {
      button.removeAttribute("data-copied");
      button.removeAttribute("data-failed");
      if (tip) {
        tip.dataset.visible = "false";
        tip.textContent = "";
      }
    }, 2200);
    copyTimers.set(button, timer);
  };

  const copyElementText = async (button: HTMLButtonElement, target: HTMLElement): Promise<void> => {
    const text =
      target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
        ? target.value
        : (target.innerText || target.textContent || "").trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      reportCopy(button, true, "Summary copied");
    } catch {
      reportCopy(button, false);
    }
  };

  // Use Invoker Commands (`command="--copy"`) when supported, with single-path click fallback
  if ("CommandEvent" in window) {
    document.addEventListener(
      "command",
      (event: Event) => {
        const cmdEvent = event as CommandEventLike;
        if (
          cmdEvent.command === "--copy" &&
          cmdEvent.source instanceof HTMLButtonElement &&
          cmdEvent.target instanceof HTMLElement
        ) {
          void copyElementText(cmdEvent.source, cmdEvent.target);
        }
      },
      true,
    );
  } else {
    copySummaryBtn?.addEventListener("click", (event) => {
      if (event.defaultPrevented) return;
      const targetId = copySummaryBtn.getAttribute("commandfor");
      const target = targetId ? document.getElementById(targetId) : null;
      if (target) {
        void copyElementText(copySummaryBtn, target);
      }
    });
  }

  copyLinkBtn?.addEventListener("click", () => {
    const token = encodeBillToHash(state);
    const shareUrl = `${window.location.origin}${window.location.pathname}#s=${token}`;
    void navigator.clipboard
      .writeText(shareUrl)
      .then(() => {
        reportCopy(copyLinkBtn, true, "Link copied");
      })
      .catch(() => {
        reportCopy(copyLinkBtn, false);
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

  // Initial render
  renderAll();
}
