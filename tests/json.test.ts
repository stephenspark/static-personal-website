import { describe, expect, it } from "vitest";
import { serializeJsonForScript } from "../src/lib/json";

describe("serializeJsonForScript", () => {
  it("escapes HTML-significant characters and line separators while remaining valid JSON", () => {
    const payload = {
      title: "</script><script>alert('xss')</script>",
      text: "A & B > C\u2028line\u2029para",
    };

    const serialized = serializeJsonForScript(payload);

    expect(serialized).not.toContain("</script>");
    expect(serialized).not.toContain("<");
    expect(serialized).not.toContain(">");
    expect(serialized).not.toContain("&");
    expect(serialized).not.toContain("\u2028");
    expect(serialized).not.toContain("\u2029");
    expect(JSON.parse(serialized)).toEqual(payload);
  });
});
