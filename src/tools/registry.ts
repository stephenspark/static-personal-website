export interface ToolEntry {
  readonly slug: string;
  readonly title: string;
  readonly summary: string;
  readonly category: string;
  readonly capabilities: readonly string[];
}

export const TOOLS = [
  {
    slug: "bill-splitter",
    title: "Receipt Bill Splitter",
    summary:
      "Split itemized restaurant and group receipts with proportional tax, tip, fees, penny-exact rounding, and shareable summaries.",
    category: "Everyday",
    capabilities: ["Itemized", "Proportional tax & tip", "Offline"],
  },
] as const satisfies readonly ToolEntry[];

export type ToolSlug = (typeof TOOLS)[number]["slug"];
