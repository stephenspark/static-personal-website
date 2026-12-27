export type ToolIconName = "receipt" | "key" | "braces" | "globe";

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
    slug: "jwt-decoder",
    title: "JWT Decoder",
    summary:
      "Decode JSON Web Token headers, payloads, and live expiration countdowns locally, with optional Web Crypto signature verification.",
    category: "Developer",
    icon: "key",
    capabilities: ["Header & claims", "Web Crypto verify", "In-memory"],
  },
  {
    slug: "json-formatter",
    title: "JSON Formatter",
    summary:
      "Validate, pretty-print, minify, recursively sort keys, and unwrap double-escaped JSON log strings with syntax line/column errors.",
    category: "Developer",
    icon: "braces",
    capabilities: ["Pretty & minify", "Sort keys", "Unescape logs"],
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
