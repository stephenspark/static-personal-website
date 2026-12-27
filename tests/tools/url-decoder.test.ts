import { describe, expect, test } from "vitest";
import {
  inspectUrl,
  MAX_BASE64_CHARS,
  MAX_INSPECT_URL_CHARS,
  MAX_QUERY_PARAMS,
  MAX_URL_CODEC_CHARS,
  SAMPLE_BASE64,
  SAMPLE_OAUTH_URL,
  SAMPLE_URL_ENCODED,
  transformBase64,
  transformUrlCodec,
} from "../../src/tools/url-decoder/engine";

describe("url-decoder engine", () => {
  test("inspects a full OAuth URL with decoded nested query parameters and fragment", () => {
    const result = inspectUrl(SAMPLE_OAUTH_URL);
    expect(result.kind).toBe("valid");
    if (result.kind !== "valid") return;

    expect(result.isQueryOnly).toBe(false);
    expect(result.protocol).toBe("https:");
    expect(result.host).toBe("auth.example.com");
    expect(result.decodedPathname).toBe("/oauth2/authorize");
    expect(result.hash).toBe("#section=login");
    expect(result.params).toEqual([
      { key: "client_id", value: "web_app_42" },
      { key: "response_type", value: "code" },
      { key: "scope", value: "openid profile email" },
      { key: "redirect_uri", value: "https://app.example.com/callback?next=%2Fdashboard" },
      { key: "state", value: "eyJyZXR1cm5UbyI6Ii9zZXR0aW5ncyJ9" },
    ]);
  });

  test("inspects standalone query strings and rejects unparseable input", () => {
    const query = inspectUrl("?q=clean+energy&tag=v1&tag=v2");
    expect(query.kind).toBe("valid");
    if (query.kind === "valid") {
      expect(query.isQueryOnly).toBe(true);
      expect(query.params).toEqual([
        { key: "q", value: "clean energy" },
        { key: "tag", value: "v1" },
        { key: "tag", value: "v2" },
      ]);
    }

    expect(inspectUrl("   ")).toEqual({ kind: "empty" });
    expect(inspectUrl("not a url")).toMatchObject({ kind: "error" });
  });

  test("encodes and decodes URL components and full URIs with + handling", () => {
    const decoded = transformUrlCodec(SAMPLE_URL_ENCODED, {
      direction: "decode",
      scope: "component",
      plusAsSpace: true,
    });
    expect(decoded.kind).toBe("valid");
    if (decoded.kind === "valid") {
      expect(decoded.output).toBe(
        "https://api.example.com/v1/search?q=clean energy&region=us-west-2",
      );
    }

    const decodedKeepPlus = transformUrlCodec("a+b%20c", {
      direction: "decode",
      scope: "component",
      plusAsSpace: false,
    });
    expect(decodedKeepPlus.kind === "valid" && decodedKeepPlus.output).toBe("a+b c");

    const encodedUri = transformUrlCodec("https://example.com/a b?q=1", {
      direction: "encode",
      scope: "uri",
      plusAsSpace: false,
    });
    expect(encodedUri.kind === "valid" && encodedUri.output).toBe("https://example.com/a%20b?q=1");

    const malformed = transformUrlCodec("%E0%A4%A", {
      direction: "decode",
      scope: "component",
      plusAsSpace: true,
    });
    expect(malformed.kind).toBe("error");
  });

  test("encodes and decodes UTF-8 text in standard Base64 and Base64URL", () => {
    const decodedSample = transformBase64(SAMPLE_BASE64, {
      direction: "decode",
      urlSafe: false,
    });
    expect(decodedSample.kind).toBe("valid");
    if (decodedSample.kind !== "valid") return;
    expect(decodedSample.output).toBe('{"user":"alex","role":"engineer","note":"Hello 👋"}');

    const reencodedUrlSafe = transformBase64(decodedSample.output, {
      direction: "encode",
      urlSafe: true,
    });
    expect(reencodedUrlSafe.kind).toBe("valid");
    if (reencodedUrlSafe.kind !== "valid") return;
    expect(reencodedUrlSafe.output).not.toMatch(/[+/=]/);

    const roundTrip = transformBase64(reencodedUrlSafe.output, {
      direction: "decode",
      urlSafe: true,
    });
    expect(roundTrip.kind === "valid" && roundTrip.output).toBe(decodedSample.output);

    expect(transformBase64("not@base64!", { direction: "decode", urlSafe: false })).toMatchObject({
      kind: "error",
    });
  });

  test("enforces sensible per-input limits across inspector, URL codec, and Base64", () => {
    expect(inspectUrl(`https://example.com/?q=${"a".repeat(MAX_INSPECT_URL_CHARS)}`)).toMatchObject(
      { kind: "error" },
    );

    const manyParams = Array.from({ length: MAX_QUERY_PARAMS + 1 }, (_, i) => `k${i}=1`).join("&");
    expect(inspectUrl(`?${manyParams}`)).toMatchObject({ kind: "error" });

    expect(
      transformUrlCodec("a".repeat(MAX_URL_CODEC_CHARS + 1), {
        direction: "encode",
        scope: "component",
        plusAsSpace: false,
      }),
    ).toMatchObject({ kind: "error" });

    expect(
      transformBase64("a".repeat(MAX_BASE64_CHARS + 1), {
        direction: "encode",
        urlSafe: false,
      }),
    ).toMatchObject({ kind: "error" });
  });
});
