export type ToolIconName = "receipt" | "key" | "diff" | "globe" | "image" | "braces";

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
      "Split itemized restaurant and group receipts with uneven shares, proportional tax, tip, fees, penny-exact rounding, and shareable summaries.",
    category: "Everyday",
    icon: "receipt",
    capabilities: ["Uneven shares", "Proportional tax & tip", "Offline"],
  },
  {
    slug: "image-compressor",
    title: "Image Resizer & Compressor",
    summary:
      "Resize dimensions, convert between WebP, JPEG, and PNG, and batch-compress up to 20 images with ZIP export locally in your browser.",
    category: "Everyday",
    icon: "image",
    capabilities: ["WebP / JPEG / PNG", "Batch + ZIP", "Zero upload"],
  },
  {
    slug: "jwt-decoder",
    title: "JWT Decoder & Signer",
    summary:
      "Decode, edit, and re-sign JSON Web Tokens locally with live expiration countdowns and Web Crypto signature verification (including JWKS).",
    category: "Developer",
    icon: "key",
    capabilities: ["Edit & re-sign", "JWKS verify", "In-memory"],
  },
  {
    slug: "diff-checker",
    title: "Diff Checker",
    summary:
      "Compare text, files, JSON, and SQL side-by-side or unified in a background worker with change jumps, patch download, and virtual scrolling.",
    category: "Developer",
    icon: "diff",
    capabilities: ["Text / JSON / SQL", "File drop & jumps", "In-memory"],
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
  {
    slug: "openapi-viewer",
    title: "OpenAPI Viewer",
    summary:
      "Paste or upload an OpenAPI 3.0/3.1 JSON spec to browse endpoints, resolved schemas, sample payloads, validation notes, and copyable curl snippets locally.",
    category: "Developer",
    icon: "braces",
    capabilities: ["OpenAPI 3.x JSON", "Schema & $ref", "In-memory"],
  },
] as const satisfies readonly ToolEntry[];

export type ToolSlug = (typeof TOOLS)[number]["slug"];
