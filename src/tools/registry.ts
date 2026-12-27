export type ToolIconName = "receipt" | "key" | "diff" | "globe" | "image";

export interface ToolEntry {
  readonly slug: string;
  readonly title: string;
  readonly summary: string;
  readonly category: "Everyday" | "Developer";
  readonly icon: ToolIconName;
  readonly capabilities: readonly string[];
}

export const TOOLS = [
  {
    slug: "bill-splitter",
    title: "Receipt Bill Splitter",
    summary:
      "Split itemized restaurant and group receipts with proportional tax, tip, fees, penny-exact rounding, and shareable summaries.",
    category: "Everyday",
    icon: "receipt",
    capabilities: ["Itemized", "Proportional tax & tip", "Offline"],
  },
  {
    slug: "image-compressor",
    title: "Image Resizer & Compressor",
    summary:
      "Resize dimensions, convert between WebP, JPEG, and PNG, and shrink image file sizes locally in your browser with zero uploads.",
    category: "Everyday",
    icon: "image",
    capabilities: ["WebP / JPEG / PNG", "Resize & presets", "Zero upload"],
  },
  {
    slug: "jwt-decoder",
    title: "JWT Decoder",
    summary:
      "Decode JSON Web Token headers, payloads, and live expiration countdowns locally, with optional Web Crypto signature verification.",
    category: "Developer",
    icon: "key",
    capabilities: ["Header & claims", "Web Crypto verify", "In-memory"],
  },
  {
    slug: "diff-checker",
    title: "Diff Checker",
    summary:
      "Compare text, code, JSON, and SQL side-by-side or unified in a background worker with format-aware normalization and virtual scrolling.",
    category: "Developer",
    icon: "diff",
    capabilities: ["Text / JSON / SQL", "Side-by-side", "In-memory"],
  },
  {
    slug: "url-decoder",
    title: "URL & Base64 Decoder",
    summary:
      "Break down URLs and query parameters, percent-encode/decode components, and convert UTF-8 Base64 or Base64URL strings locally.",
    category: "Developer",
    icon: "globe",
    capabilities: ["Query params", "URL codec", "Base64URL"],
  },
] as const satisfies readonly ToolEntry[];

export type ToolSlug = (typeof TOOLS)[number]["slug"];
