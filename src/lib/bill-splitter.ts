export type RateMode = "amount" | "percent";
export type TipBasis = "subtotal" | "after-tax";
export type ExtrasSplitMode = "proportional" | "even";
export type SummaryDetailMode = "compact" | "detailed";

export interface Person {
  id: string;
  name: string;
}

export interface ReceiptItem {
  id: string;
  name: string;
  /** Total line-item price in integer cents (>= 0). */
  priceCents: number;
  /** Positive integer share weights keyed by person ID. Omitted or <= 0 means unassigned. */
  shares: Record<string, number>;
}

export interface BillState {
  title: string;
  people: Person[];
  items: ReceiptItem[];
  paidById: string | null;
  taxMode: RateMode;
  /** Cents when taxMode === "amount", percentage (e.g. 10.25) when taxMode === "percent". */
  taxValue: number;
  tipMode: RateMode;
  /** Cents when tipMode === "amount", percentage (e.g. 20) when tipMode === "percent". */
  tipValue: number;
  tipBasis: TipBasis;
  feeCents: number;
  discountCents: number;
  extrasSplitMode: ExtrasSplitMode;
}

export interface PersonItemLine {
  itemId: string;
  itemName: string;
  amountCents: number;
  shareWeight: number;
  totalShares: number;
}

export interface PersonBreakdown {
  personId: string;
  name: string;
  isPayer: boolean;
  itemsCents: number;
  discountCents: number;
  taxCents: number;
  tipCents: number;
  feeCents: number;
  totalCents: number;
  lines: PersonItemLine[];
}

export interface BillCalculation {
  subtotalCents: number;
  assignedSubtotalCents: number;
  unassignedSubtotalCents: number;
  unassignedItemIds: string[];
  discountCents: number;
  discountedSubtotalCents: number;
  taxCents: number;
  effectiveTaxPercent: number;
  tipCents: number;
  effectiveTipPercent: number;
  feeCents: number;
  grandTotalCents: number;
  assignedGrandTotalCents: number;
  people: PersonBreakdown[];
}

const MAX_CENTS = 100_000_000; // $1,000,000.00 safety ceiling
const MAX_PERCENT = 1000; // 1000% safety ceiling
const MAX_PEOPLE = 40;
const MAX_ITEMS = 200;

export function createEmptyBillState(): BillState {
  return {
    title: "",
    people: [],
    items: [],
    paidById: null,
    taxMode: "amount",
    taxValue: 0,
    tipMode: "percent",
    tipValue: 18,
    tipBasis: "subtotal",
    feeCents: 0,
    discountCents: 0,
    extrasSplitMode: "proportional",
  };
}

export function createSampleBillState(): BillState {
  const people: Person[] = [
    { id: "p-alex", name: "Alex" },
    { id: "p-sam", name: "Sam" },
    { id: "p-jordan", name: "Jordan" },
  ];

  return {
    title: "Dinner at Din Tai Fung",
    people,
    items: [
      {
        id: "i-xlb",
        name: "Kurobuta Pork Xiao Long Bao",
        priceCents: 1850,
        shares: { "p-alex": 1, "p-sam": 1, "p-jordan": 1 },
      },
      {
        id: "i-cucumbers",
        name: "Cucumber Salad",
        priceCents: 950,
        shares: { "p-alex": 1, "p-sam": 1, "p-jordan": 1 },
      },
      {
        id: "i-noodles",
        name: "Spicy Wontons & Noodles",
        priceCents: 1700,
        shares: { "p-alex": 1 },
      },
      {
        id: "i-fried-rice",
        name: "Shrimp Fried Rice",
        priceCents: 2150,
        shares: { "p-sam": 1, "p-jordan": 1 },
      },
      {
        id: "i-beans",
        name: "Garlic String Beans",
        priceCents: 1550,
        shares: { "p-alex": 1, "p-sam": 1 },
      },
      {
        id: "i-tea",
        name: "Boba Milk Tea",
        priceCents: 650,
        shares: { "p-jordan": 1 },
      },
    ],
    paidById: "p-alex",
    taxMode: "amount",
    taxValue: 907,
    tipMode: "percent",
    tipValue: 20,
    tipBasis: "subtotal",
    feeCents: 0,
    discountCents: 0,
    extrasSplitMode: "proportional",
  };
}

/**
 * Parse a user-entered dollar amount (e.g. "12.50", "$12.5", "1,234.56") into integer cents.
 * Returns null if the input is not a valid non-negative currency value.
 */
export function parseCurrencyToCents(raw: string): number | null {
  const cleaned = raw.trim().replaceAll(/[$,\s]/g, "");
  if (cleaned === "") return 0;
  if (!/^\d+(?:\.\d{0,2})?$/.test(cleaned)) {
    // Also allow leading decimal like ".50"
    if (!/^\.\d{1,2}$/.test(cleaned)) return null;
  }
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value < 0) return null;
  const cents = Math.round(value * 100);
  if (cents > MAX_CENTS) return null;
  return cents;
}

/**
 * Parse a user-entered percentage (e.g. "10.25", "18%", "0") into a finite non-negative number.
 */
export function parsePercent(raw: string): number | null {
  const cleaned = raw.trim().replaceAll(/[%\s]/g, "");
  if (cleaned === "") return 0;
  if (!/^(?:\d+(?:\.\d{0,4})?|\.\d{1,4})$/.test(cleaned)) return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value < 0 || value > MAX_PERCENT) return null;
  return value;
}

/** Format integer cents as USD (e.g. 1250 -> "$12.50", -500 -> "-$5.00"). */
export function formatCents(cents: number): string {
  const safe = Number.isFinite(cents) ? Math.round(cents) : 0;
  const sign = safe < 0 ? "-" : "";
  const abs = Math.abs(safe);
  const dollars = Math.floor(abs / 100);
  const remainder = abs % 100;
  return `${sign}$${dollars.toLocaleString("en-US")}.${String(remainder).padStart(2, "0")}`;
}

/** Format integer cents as an editable decimal string (e.g. 1250 -> "12.50", 0 -> ""). */
export function centsToInputString(cents: number, showZero = false): string {
  const safe = Math.max(0, Math.round(cents));
  if (safe === 0 && !showZero) return "";
  return (safe / 100).toFixed(2);
}

/** Format a percentage cleanly without trailing zeros (e.g. 10.25 -> "10.25%", 20 -> "20%"). */
export function formatPercent(percent: number): string {
  if (!Number.isFinite(percent) || percent <= 0) return "0%";
  const rounded = Math.round(percent * 100) / 100;
  return `${rounded}%`;
}

/**
 * Allocate an integer number of cents across buckets proportional to non-negative weights
 * using the Largest Remainder (Hamilton) method so allocations always sum to exact `totalCents`.
 * Ties break deterministically by earliest index.
 */
export function allocateCents(totalCents: number, weights: readonly number[]): number[] {
  const count = weights.length;
  if (count === 0) return [];
  const target = Math.round(totalCents);
  if (target === 0) return Array.from({ length: count }, () => 0);

  const sanitized = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 0));
  const totalWeight = sanitized.reduce((sum, w) => sum + w, 0);
  if (totalWeight <= 0) return Array.from({ length: count }, () => 0);

  const sign = target < 0 ? -1 : 1;
  const absTarget = Math.abs(target);

  const exactShares = sanitized.map((w) => (absTarget * w) / totalWeight);
  const floors = exactShares.map((s) => Math.floor(s));
  const remainder = absTarget - floors.reduce((sum, f) => sum + f, 0);

  const ranked = exactShares
    .map((share, index) => ({
      index,
      fraction: share - (floors[index] ?? 0),
      weight: sanitized[index] ?? 0,
    }))
    .filter((entry) => entry.weight > 0)
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);

  for (let i = 0; i < remainder && i < ranked.length; i += 1) {
    const entry = ranked[i];
    if (entry) {
      floors[entry.index] = (floors[entry.index] ?? 0) + 1;
    }
  }

  return floors.map((v) => (v === 0 ? 0 : sign * v));
}

/** Parse comma- or newline-separated person names, trimming whitespace and skipping empties. */
export function parseNameBatch(raw: string): string[] {
  return raw
    .split(/[,\n]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/** Calculate the full penny-accurate breakdown for a BillState. */
export function calculateBill(state: BillState): BillCalculation {
  const personItemCents = state.people.map(() => 0);
  const personLines: PersonItemLine[][] = state.people.map(() => []);

  let subtotalCents = 0;
  let assignedSubtotalCents = 0;
  let unassignedSubtotalCents = 0;
  const unassignedItemIds: string[] = [];

  for (const item of state.items) {
    const price = Math.max(0, Math.round(item.priceCents));
    subtotalCents += price;

    const activeWeights = state.people.map((person) => {
      const weight = item.shares[person.id] ?? 0;
      return Number.isFinite(weight) && weight > 0 ? weight : 0;
    });

    const totalShares = activeWeights.reduce((sum, w) => sum + w, 0);
    if (totalShares <= 0) {
      unassignedSubtotalCents += price;
      unassignedItemIds.push(item.id);
      continue;
    }

    assignedSubtotalCents += price;
    const allocated = allocateCents(price, activeWeights);
    for (let i = 0; i < state.people.length; i += 1) {
      const weight = activeWeights[i] ?? 0;
      const shareCents = allocated[i] ?? 0;
      if (weight > 0) {
        personItemCents[i] = (personItemCents[i] ?? 0) + shareCents;
        personLines[i]?.push({
          itemId: item.id,
          itemName: item.name.trim() || "Untitled item",
          amountCents: shareCents,
          shareWeight: weight,
          totalShares,
        });
      }
    }
  }

  const discountCents = Math.min(subtotalCents, Math.max(0, Math.round(state.discountCents)));
  const discountedSubtotalCents = Math.max(0, subtotalCents - discountCents);

  const taxCents =
    state.taxMode === "amount"
      ? Math.max(0, Math.round(state.taxValue))
      : Math.round((discountedSubtotalCents * Math.max(0, state.taxValue)) / 100);

  const effectiveTaxPercent =
    discountedSubtotalCents > 0 ? (taxCents / discountedSubtotalCents) * 100 : 0;

  const tipBaseCents =
    state.tipBasis === "after-tax" ? discountedSubtotalCents + taxCents : discountedSubtotalCents;

  const tipCents =
    state.tipMode === "amount"
      ? Math.max(0, Math.round(state.tipValue))
      : Math.round((tipBaseCents * Math.max(0, state.tipValue)) / 100);

  const effectiveTipPercent = tipBaseCents > 0 ? (tipCents / tipBaseCents) * 100 : 0;
  const feeCents = Math.max(0, Math.round(state.feeCents));
  const grandTotalCents = discountedSubtotalCents + taxCents + tipCents + feeCents;

  // Determine how extras (discount, tax, tip, fee) distribute across people.
  // If any items are assigned, proportional weights follow each person's item subtotal.
  // For "even" mode, split across people who have at least one item (or all people if no items yet).
  const hasAssignedItems = assignedSubtotalCents > 0;
  const peopleWithLines = state.people.map((_, i) => (personLines[i]?.length ?? 0) > 0);
  const anyPersonHasLines = peopleWithLines.some(Boolean);

  const extrasWeights = state.people.map((_, i) => {
    if (state.extrasSplitMode === "even") {
      if (anyPersonHasLines) return peopleWithLines[i] ? 1 : 0;
      return 1;
    }
    if (hasAssignedItems) return personItemCents[i] ?? 0;
    if (anyPersonHasLines) return peopleWithLines[i] ? 1 : 0;
    return state.people.length > 0 && subtotalCents === 0 ? 1 : 0;
  });

  // When part of the receipt is unassigned, only allocate the assigned portion of extras
  // if splitting proportionally, OR allocate the full extras across active people?
  // Allocating full extras across assigned people while showing the unassigned warning keeps
  // person totals transparent when all items are assigned, and avoids confusing phantom tax gaps
  // once items are assigned. Even better: scale extras by (assigned / subtotal) when unassigned
  // items exist so assigned people aren't billed for unassigned items' tax/tip!
  const assignedRatio =
    subtotalCents > 0 && unassignedSubtotalCents > 0 ? assignedSubtotalCents / subtotalCents : 1;

  const allocatableDiscount = Math.round(discountCents * assignedRatio);
  const allocatableTax = Math.round(taxCents * assignedRatio);
  const allocatableTip = Math.round(tipCents * assignedRatio);
  const allocatableFee = Math.round(feeCents * assignedRatio);

  const canAllocateExtras = extrasWeights.some((w) => w > 0);
  const perPersonDiscount = canAllocateExtras
    ? allocateCents(allocatableDiscount, extrasWeights)
    : state.people.map(() => 0);
  const perPersonTax = canAllocateExtras
    ? allocateCents(allocatableTax, extrasWeights)
    : state.people.map(() => 0);
  const perPersonTip = canAllocateExtras
    ? allocateCents(allocatableTip, extrasWeights)
    : state.people.map(() => 0);
  const perPersonFee = canAllocateExtras
    ? allocateCents(allocatableFee, extrasWeights)
    : state.people.map(() => 0);

  const people: PersonBreakdown[] = state.people.map((person, i) => {
    const itemsCents = personItemCents[i] ?? 0;
    const pDiscount = perPersonDiscount[i] ?? 0;
    const pTax = perPersonTax[i] ?? 0;
    const pTip = perPersonTip[i] ?? 0;
    const pFee = perPersonFee[i] ?? 0;
    const totalCents = Math.max(0, itemsCents - pDiscount + pTax + pTip + pFee);

    return {
      personId: person.id,
      name: person.name,
      isPayer: state.paidById === person.id,
      itemsCents,
      discountCents: pDiscount,
      taxCents: pTax,
      tipCents: pTip,
      feeCents: pFee,
      totalCents,
      lines: personLines[i] ?? [],
    };
  });

  const assignedGrandTotalCents = people.reduce((sum, p) => sum + p.totalCents, 0);

  return {
    subtotalCents,
    assignedSubtotalCents,
    unassignedSubtotalCents,
    unassignedItemIds,
    discountCents,
    discountedSubtotalCents,
    taxCents,
    effectiveTaxPercent,
    tipCents,
    effectiveTipPercent,
    feeCents,
    grandTotalCents,
    assignedGrandTotalCents,
    people,
  };
}

/** Build a clean plain-text breakdown ready to paste into iMessage, Slack, or Venmo. */
export function formatBillSummary(
  state: BillState,
  calc: BillCalculation,
  detail: SummaryDetailMode = "compact",
): string {
  const lines: string[] = [];
  const heading = state.title.trim() || "Receipt Split";
  lines.push(heading);

  const metaParts: string[] = [`Subtotal ${formatCents(calc.subtotalCents)}`];
  if (calc.discountCents > 0) metaParts.push(`Discount -${formatCents(calc.discountCents)}`);
  if (calc.taxCents > 0) metaParts.push(`Tax ${formatCents(calc.taxCents)}`);
  if (calc.tipCents > 0) {
    const tipLabel =
      calc.effectiveTipPercent > 0
        ? `Tip (${formatPercent(calc.effectiveTipPercent)}) ${formatCents(calc.tipCents)}`
        : `Tip ${formatCents(calc.tipCents)}`;
    metaParts.push(tipLabel);
  }
  if (calc.feeCents > 0) metaParts.push(`Fees ${formatCents(calc.feeCents)}`);

  lines.push(metaParts.join(" · "));
  lines.push(`Total: ${formatCents(calc.grandTotalCents)}`);

  const payer = state.paidById ? state.people.find((p) => p.id === state.paidById) : undefined;
  if (payer) {
    lines.push(`Paid by ${payer.name}`);
  }

  if (calc.people.length > 0) {
    lines.push("");
    for (const person of calc.people) {
      const suffix = person.isPayer ? " (paid)" : "";
      lines.push(`• ${person.name}: ${formatCents(person.totalCents)}${suffix}`);

      if (detail === "detailed") {
        for (const item of person.lines) {
          const shareNote =
            item.totalShares > 1 ? ` (${item.shareWeight}/${item.totalShares})` : "";
          lines.push(`    - ${item.itemName}${shareNote}: ${formatCents(item.amountCents)}`);
        }
        const extras: string[] = [];
        if (person.discountCents > 0) extras.push(`Discount -${formatCents(person.discountCents)}`);
        if (person.taxCents > 0) extras.push(`Tax ${formatCents(person.taxCents)}`);
        if (person.tipCents > 0) extras.push(`Tip ${formatCents(person.tipCents)}`);
        if (person.feeCents > 0) extras.push(`Fees ${formatCents(person.feeCents)}`);
        if (extras.length > 0) {
          lines.push(`    - ${extras.join(" · ")}`);
        }
      }
    }
  }

  if (calc.unassignedSubtotalCents > 0) {
    lines.push("");
    lines.push(
      `Note: ${formatCents(calc.unassignedSubtotalCents)} in items not yet assigned to anyone.`,
    );
  }

  return lines.join("\n");
}

/** Validate and normalize arbitrary untrusted JSON (from localStorage or URL hash) into a BillState. */
export function sanitizeBillState(input: unknown): BillState | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  const defaults = createEmptyBillState();

  const title = typeof raw.title === "string" ? raw.title.slice(0, 120) : defaults.title;

  const people: Person[] = [];
  const validPersonIds = new Set<string>();
  if (Array.isArray(raw.people)) {
    for (const entry of raw.people.slice(0, MAX_PEOPLE)) {
      if (!entry || typeof entry !== "object") continue;
      const p = entry as Record<string, unknown>;
      const id = typeof p.id === "string" && p.id.trim().length > 0 ? p.id.slice(0, 48) : null;
      const name =
        typeof p.name === "string" && p.name.trim().length > 0 ? p.name.trim().slice(0, 60) : null;
      if (!id || !name || validPersonIds.has(id)) continue;
      validPersonIds.add(id);
      people.push({ id, name });
    }
  }

  const items: ReceiptItem[] = [];
  const seenItemIds = new Set<string>();
  if (Array.isArray(raw.items)) {
    for (const entry of raw.items.slice(0, MAX_ITEMS)) {
      if (!entry || typeof entry !== "object") continue;
      const it = entry as Record<string, unknown>;
      const id = typeof it.id === "string" && it.id.trim().length > 0 ? it.id.slice(0, 48) : null;
      if (!id || seenItemIds.has(id)) continue;
      seenItemIds.add(id);

      const name = typeof it.name === "string" ? it.name.slice(0, 120) : "";
      const priceCents =
        typeof it.priceCents === "number" &&
        Number.isFinite(it.priceCents) &&
        it.priceCents >= 0 &&
        it.priceCents <= MAX_CENTS
          ? Math.round(it.priceCents)
          : 0;

      const shares: Record<string, number> = {};
      if (it.shares && typeof it.shares === "object") {
        for (const [personId, weight] of Object.entries(it.shares as Record<string, unknown>)) {
          if (
            validPersonIds.has(personId) &&
            typeof weight === "number" &&
            Number.isFinite(weight) &&
            weight > 0 &&
            weight <= 99
          ) {
            shares[personId] = Math.round(weight);
          }
        }
      }

      items.push({ id, name, priceCents, shares });
    }
  }

  const paidById =
    typeof raw.paidById === "string" && validPersonIds.has(raw.paidById) ? raw.paidById : null;

  const taxMode: RateMode =
    raw.taxMode === "percent" || raw.taxMode === "amount" ? raw.taxMode : defaults.taxMode;
  const taxMax = taxMode === "amount" ? MAX_CENTS : MAX_PERCENT;
  const taxValue =
    typeof raw.taxValue === "number" &&
    Number.isFinite(raw.taxValue) &&
    raw.taxValue >= 0 &&
    raw.taxValue <= taxMax
      ? taxMode === "amount"
        ? Math.round(raw.taxValue)
        : raw.taxValue
      : defaults.taxValue;

  const tipMode: RateMode =
    raw.tipMode === "percent" || raw.tipMode === "amount" ? raw.tipMode : defaults.tipMode;
  const tipMax = tipMode === "amount" ? MAX_CENTS : MAX_PERCENT;
  const tipValue =
    typeof raw.tipValue === "number" &&
    Number.isFinite(raw.tipValue) &&
    raw.tipValue >= 0 &&
    raw.tipValue <= tipMax
      ? tipMode === "amount"
        ? Math.round(raw.tipValue)
        : raw.tipValue
      : defaults.tipValue;

  const tipBasis: TipBasis =
    raw.tipBasis === "subtotal" || raw.tipBasis === "after-tax" ? raw.tipBasis : defaults.tipBasis;

  const feeCents =
    typeof raw.feeCents === "number" &&
    Number.isFinite(raw.feeCents) &&
    raw.feeCents >= 0 &&
    raw.feeCents <= MAX_CENTS
      ? Math.round(raw.feeCents)
      : defaults.feeCents;

  const discountCents =
    typeof raw.discountCents === "number" &&
    Number.isFinite(raw.discountCents) &&
    raw.discountCents >= 0 &&
    raw.discountCents <= MAX_CENTS
      ? Math.round(raw.discountCents)
      : defaults.discountCents;

  const extrasSplitMode: ExtrasSplitMode =
    raw.extrasSplitMode === "proportional" || raw.extrasSplitMode === "even"
      ? raw.extrasSplitMode
      : defaults.extrasSplitMode;

  return {
    title,
    people,
    items,
    paidById,
    taxMode,
    taxValue,
    tipMode,
    tipValue,
    tipBasis,
    feeCents,
    discountCents,
    extrasSplitMode,
  };
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll(/=+$/g, "");
}

function base64UrlToBytes(encoded: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) return null;
  const padded = encoded.replaceAll("-", "+").replaceAll("_", "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  try {
    const binary = atob(padded + "=".repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

/** Encode a BillState into a compact URL-safe token for hash-based sharing. */
export function encodeBillToHash(state: BillState): string {
  const json = JSON.stringify(state);
  const bytes = new TextEncoder().encode(json);
  return bytesToBase64Url(bytes);
}

/** Decode a URL hash token back into a validated BillState, or null if malformed. */
export function decodeBillFromHash(token: string): BillState | null {
  if (!token || token.length > 32_000) return null;
  const bytes = base64UrlToBytes(token);
  if (!bytes) return null;
  try {
    const json = new TextDecoder().decode(bytes);
    const parsed: unknown = JSON.parse(json);
    return sanitizeBillState(parsed);
  } catch {
    return null;
  }
}
