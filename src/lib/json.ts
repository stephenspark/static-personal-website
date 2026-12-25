const HTML_ESCAPE_MAP: Record<string, string> = {
  "<": "\\u003c",
  ">": "\\u003e",
  "&": "\\u0026",
  "\u2028": "\\u2028",
  "\u2029": "\\u2029",
};

/**
 * Serializes a value for safe embedding inside an HTML `<script type="application/json">` tag
 * by escaping `<`, `>`, `&`, and line/paragraph separators so content cannot break out of the tag.
 */
export function serializeJsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(
    /[<>&\u2028\u2029]/g,
    (ch) => HTML_ESCAPE_MAP[ch] ?? ch,
  );
}
