import { describe, expect, test } from "vitest";
import {
  allocateCents,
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
} from "../../src/tools/bill-splitter/engine";
import { createSampleBillState } from "../../src/tools/bill-splitter/sample";
import { decodeBillFromHash, encodeBillToHash } from "../../src/tools/bill-splitter/share";

describe("currency and percent parsing & formatting", () => {
  test("parseCurrencyToCents parses valid amounts and rejects malformed inputs", () => {
    expect(parseCurrencyToCents("")).toBe(0);
    expect(parseCurrencyToCents("12")).toBe(1200);
    expect(parseCurrencyToCents("12.5")).toBe(1250);
    expect(parseCurrencyToCents("12.50")).toBe(1250);
    expect(parseCurrencyToCents("$1,234.56")).toBe(123456);
    expect(parseCurrencyToCents(".75")).toBe(75);
    expect(parseCurrencyToCents("0.00")).toBe(0);

    expect(parseCurrencyToCents("-5")).toBeNull();
    expect(parseCurrencyToCents("12.345")).toBeNull();
    expect(parseCurrencyToCents("abc")).toBeNull();
    expect(parseCurrencyToCents("12.3.4")).toBeNull();
    expect(parseCurrencyToCents("999999999")).toBeNull();
  });

  test("parsePercent handles decimals, percent signs, and rejects invalid inputs", () => {
    expect(parsePercent("")).toBe(0);
    expect(parsePercent("18")).toBe(18);
    expect(parsePercent("10.25%")).toBe(10.25);
    expect(parsePercent(".5")).toBe(0.5);
    expect(parsePercent("-10")).toBeNull();
    expect(parsePercent("1001")).toBeNull();
    expect(parsePercent("abc")).toBeNull();
  });

  test("formatCents, centsToInputString, formatPercent, and parseNameBatch", () => {
    expect(formatCents(0)).toBe("$0.00");
    expect(formatCents(1850)).toBe("$18.50");
    expect(formatCents(123456)).toBe("$1,234.56");
    expect(formatCents(-425)).toBe("-$4.25");

    expect(centsToInputString(0)).toBe("");
    expect(centsToInputString(0, true)).toBe("0.00");
    expect(centsToInputString(1850)).toBe("18.50");

    expect(formatPercent(0)).toBe("0%");
    expect(formatPercent(20)).toBe("20%");
    expect(formatPercent(10.254)).toBe("10.25%");

    expect(parseNameBatch("Alex, Sam,  Jordan ,\nTaylor")).toEqual([
      "Alex",
      "Sam",
      "Jordan",
      "Taylor",
    ]);
    expect(parseNameBatch("  , , ")).toEqual([]);
  });
});

describe("allocateCents (Largest Remainder method)", () => {
  test("splits indivisible amounts to the exact penny deterministically", () => {
    expect(allocateCents(1000, [1, 1, 1])).toEqual([334, 333, 333]);
    expect(allocateCents(1001, [1, 1, 1])).toEqual([334, 334, 333]);
    expect(allocateCents(100, [1, 2, 1])).toEqual([25, 50, 25]);
    expect(allocateCents(10, [1, 2, 3])).toEqual([2, 3, 5]);
    expect(allocateCents(0, [1, 1])).toEqual([0, 0]);
    expect(allocateCents(500, [0, 0])).toEqual([0, 0]);
    expect(allocateCents(500, [])).toEqual([]);
  });

  test("always sums to exact target across diverse weights", () => {
    const cases: ReadonlyArray<{ total: number; weights: number[] }> = [
      { total: 907, weights: [3150, 2650, 2200] },
      { total: 1770, weights: [1850, 950, 1700, 2150, 1550, 650] },
      { total: 1, weights: [1, 1, 1, 1, 1] },
      { total: 99999, weights: [7, 13, 19, 23, 29, 31, 37] },
      { total: 100_000_000, weights: [33_333_333, 33_333_333, 33_333_334] },
    ];
    for (const { total, weights } of cases) {
      const alloc = allocateCents(total, weights);
      expect(alloc.reduce((s, n) => s + n, 0)).toBe(total);
    }
  });

  test("preserves Hamilton quota bounds and zero-weight safety", () => {
    const weights = [0, 3, 7, 0, 11];
    const total = 1000;
    const W = weights.reduce((s, w) => s + w, 0);
    const alloc = allocateCents(total, weights);

    expect(alloc.reduce((s, n) => s + n, 0)).toBe(total);
    expect(alloc[0]).toBe(0);
    expect(alloc[3]).toBe(0);
    for (let i = 0; i < weights.length; i += 1) {
      const w = weights[i] ?? 0;
      const floor = Math.floor((total * w) / W);
      const ceil = Math.ceil((total * w) / W);
      expect(alloc[i]).toBeGreaterThanOrEqual(floor);
      expect(alloc[i]).toBeLessThanOrEqual(ceil);
    }
  });
});

describe("calculateBill", () => {
  test("sample Din Tai Fung receipt sums to exact grand total with zero unassigned items", () => {
    const sample = createSampleBillState();
    const calc = calculateBill(sample);

    expect(calc.subtotalCents).toBe(8850);
    expect(calc.unassignedSubtotalCents).toBe(0);
    expect(calc.unassignedItemIds).toEqual([]);
    expect(calc.taxCents).toBe(907);
    expect(calc.tipCents).toBe(1770); // 20% of $88.50 pre-tax
    expect(calc.grandTotalCents).toBe(11527);

    const sumItems = calc.people.reduce((s, p) => s + p.itemsCents, 0);
    const sumTax = calc.people.reduce((s, p) => s + p.taxCents, 0);
    const sumTip = calc.people.reduce((s, p) => s + p.tipCents, 0);
    const sumTotals = calc.people.reduce((s, p) => s + p.totalCents, 0);

    expect(sumItems).toBe(calc.subtotalCents);
    expect(sumTax).toBe(calc.taxCents);
    expect(sumTip).toBe(calc.tipCents);
    expect(sumTotals).toBe(calc.grandTotalCents);
    expect(calc.assignedGrandTotalCents).toBe(calc.grandTotalCents);
    expect(calc.people.find((p) => p.personId === "p-alex")?.isPayer).toBe(true);
  });

  test("supports percent tax, after-tax tip, fees, discounts, and even extras split", () => {
    const state: BillState = {
      ...createEmptyBillState(),
      title: "Pizza Night",
      people: [
        { id: "a", name: "Alex" },
        { id: "b", name: "Sam" },
      ],
      items: [
        { id: "1", name: "Large Pizza", priceCents: 3000, shares: { a: 2, b: 1 } },
        { id: "2", name: "Soda", priceCents: 1000, shares: { a: 1 } },
      ],
      taxMode: "percent",
      taxValue: 10,
      tipMode: "percent",
      tipValue: 20,
      tipBasis: "after-tax",
      feeCents: 400,
      discountCents: 500,
      extrasSplitMode: "even",
    };

    const calc = calculateBill(state);
    // Subtotal $40.00 - $5.00 discount = $35.00
    // Tax 10% of $35.00 = $3.50
    // After-tax tip 20% of $38.50 = $7.70
    // Fee $4.00 -> Grand total = $35.00 + $3.50 + $7.70 + $4.00 = $50.20
    expect(calc.subtotalCents).toBe(4000);
    expect(calc.discountCents).toBe(500);
    expect(calc.discountedSubtotalCents).toBe(3500);
    expect(calc.taxCents).toBe(350);
    expect(calc.tipCents).toBe(770);
    expect(calc.feeCents).toBe(400);
    expect(calc.grandTotalCents).toBe(5020);

    // Weighted shares: Alex gets 2/3 of $30 ($20) + $10 = $30; Sam gets 1/3 of $30 ($10)
    const alex = calc.people[0];
    const sam = calc.people[1];
    expect(alex?.itemsCents).toBe(3000);
    expect(sam?.itemsCents).toBe(1000);

    // Even split of extras across 2 people: each gets -$2.50 discount, $1.75 tax, $3.85 tip, $2.00 fee
    expect(alex?.taxCents).toBe(175);
    expect(sam?.taxCents).toBe(175);
    expect(alex?.tipCents).toBe(385);
    expect(sam?.tipCents).toBe(385);
    expect(alex?.feeCents).toBe(200);
    expect(sam?.feeCents).toBe(200);
    expect((alex?.totalCents ?? 0) + (sam?.totalCents ?? 0)).toBe(calc.grandTotalCents);
  });

  test("tracks unassigned items and does not overcharge assigned people for unassigned tax/tip", () => {
    const state: BillState = {
      ...createEmptyBillState(),
      people: [{ id: "a", name: "Alex" }],
      items: [
        { id: "1", name: "Assigned", priceCents: 1000, shares: { a: 1 } },
        { id: "2", name: "Unassigned", priceCents: 1000, shares: {} },
      ],
      taxMode: "amount",
      taxValue: 200,
      tipMode: "amount",
      tipValue: 400,
    };

    const calc = calculateBill(state);
    expect(calc.unassignedSubtotalCents).toBe(1000);
    expect(calc.unassignedItemIds).toEqual(["2"]);
    expect(calc.people[0]?.itemsCents).toBe(1000);
    expect(calc.people[0]?.taxCents).toBe(100);
    expect(calc.people[0]?.tipCents).toBe(200);
    expect(calc.people[0]?.totalCents).toBe(1300);
  });
});

describe("summary formatting & URL hash serialization", () => {
  test("formatBillSummary outputs compact and detailed text breakdowns", () => {
    const sample = createSampleBillState();
    const calc = calculateBill(sample);

    const compact = formatBillSummary(sample, calc, "compact");
    expect(compact).toContain("Dinner at Din Tai Fung");
    expect(compact).toContain("Total: $115.27");
    expect(compact).toContain("Paid by Alex");
    expect(compact).toContain("• Alex:");
    expect(compact).toContain("(paid)");
    expect(compact).not.toContain("Kurobuta Pork Xiao Long Bao");

    const detailed = formatBillSummary(sample, calc, "detailed");
    expect(detailed).toContain("Kurobuta Pork Xiao Long Bao (1/3)");
    expect(detailed).toContain("Tax ");
    expect(detailed).toContain("Tip ");
  });

  test("encodeBillToHash and decodeBillFromHash round-trip UTF-8 bill states safely", () => {
    const sample = createSampleBillState();
    sample.title = "Ramen 🍜 & Café";
    const token = encodeBillToHash(sample);
    const decoded = decodeBillFromHash(token);

    expect(decoded).toEqual(sample);
    expect(decodeBillFromHash("not-valid-base64!!!")).toBeNull();
    expect(decodeBillFromHash("")).toBeNull();
  });

  test("sanitizeBillState strips unknown person references and out-of-range values", () => {
    const sanitized = sanitizeBillState({
      title: "Test",
      people: [{ id: "p1", name: "Alex" }],
      items: [
        {
          id: "i1",
          name: "Soup",
          priceCents: 1200,
          shares: { p1: 1, ghost: 1, bad: -5 },
        },
      ],
      paidById: "ghost",
      taxMode: "percent",
      taxValue: 99999,
      tipMode: "invalid",
      tipValue: -10,
      feeCents: 500,
      discountCents: -100,
      extrasSplitMode: "even",
    });

    expect(sanitized).not.toBeNull();
    expect(sanitized?.paidById).toBeNull();
    expect(sanitized?.items[0]?.shares).toEqual({ p1: 1 });
    expect(sanitized?.taxValue).toBe(0);
    expect(sanitized?.tipMode).toBe("percent");
    expect(sanitized?.tipValue).toBe(18);
    expect(sanitized?.discountCents).toBe(0);
    expect(sanitized?.extrasSplitMode).toBe("even");
  });
});
