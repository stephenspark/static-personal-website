import { describe, expect, test } from "vitest";
import { base64ToBytes, bytesToBase64 } from "../../src/tools/shared/base64";

describe("shared base64 codec", () => {
  test("encodes and decodes standard Base64 and Base64URL round-trips", () => {
    const sample = new Uint8Array([0xfb, 0xff, 0xbf, 0x00, 0x41, 0x42]);
    const standard = bytesToBase64(sample);
    const urlSafe = bytesToBase64(sample, { urlSafe: true });

    expect(standard).toBe("+/+/AEFC");
    expect(urlSafe).toBe("-_-_AEFC");
    expect(base64ToBytes(standard)).toEqual(sample);
    expect(base64ToBytes(urlSafe, { allowStandard: false, allowPadding: false })).toEqual(sample);
    expect(bytesToBase64(new Uint8Array(0))).toBe("");
    expect(bytesToBase64(new Uint8Array(0), { urlSafe: true })).toBe("");
  });

  test("handles empty inputs and padding-only inputs according to allowEmpty", () => {
    expect(base64ToBytes("", { allowEmpty: true })).toEqual(new Uint8Array(0));
    expect(base64ToBytes("", { allowEmpty: false })).toBeNull();
    expect(base64ToBytes("   ", { stripWhitespace: true, allowEmpty: false })).toBeNull();
    expect(base64ToBytes("   ", { stripWhitespace: true, allowEmpty: true })).toEqual(
      new Uint8Array(0),
    );
    expect(base64ToBytes("===", { allowPadding: true, allowEmpty: true })).toBeNull();
    expect(base64ToBytes("=", { allowPadding: true, allowEmpty: true })).toBeNull();
  });

  test("strips whitespace only when stripWhitespace is enabled", () => {
    const expected = new TextEncoder().encode("hello");
    const withSpaces = " aGVs \n bG8= ";

    expect(base64ToBytes(withSpaces, { stripWhitespace: true, allowPadding: true })).toEqual(
      expected,
    );
    expect(base64ToBytes(withSpaces, { stripWhitespace: false, allowPadding: true })).toBeNull();
  });

  test("rejects standard Base64 characters when allowStandard is false", () => {
    expect(base64ToBytes("+/+/", { allowStandard: false, allowPadding: false })).toBeNull();
    expect(base64ToBytes("ab+c", { allowStandard: false, allowPadding: true })).toBeNull();
    expect(base64ToBytes("ab/c", { allowStandard: false, allowPadding: true })).toBeNull();
    expect(base64ToBytes("+/+/", { allowStandard: true, allowPadding: false })).toEqual(
      new Uint8Array([0xfb, 0xff, 0xbf]),
    );
  });

  test("rejects trailing and internal padding when disallowed", () => {
    expect(base64ToBytes("YQ==", { allowPadding: false })).toBeNull();
    expect(base64ToBytes("YQ==", { allowPadding: true })).toEqual(new TextEncoder().encode("a"));
    expect(base64ToBytes("YQ=A", { allowPadding: true })).toBeNull();
  });

  test("rejects invalid length % 4 === 1 and non-Base64 characters", () => {
    expect(base64ToBytes("a")).toBeNull();
    expect(base64ToBytes("abcde")).toBeNull();
    expect(base64ToBytes("a===")).toBeNull();
    expect(base64ToBytes("not@valid!")).toBeNull();
  });

  test("encodes and decodes inputs larger than 32,768 bytes across multiple chunks", () => {
    const large = new Uint8Array(70_000);
    for (let i = 0; i < large.length; i += 1) {
      large[i] = i & 0xff;
    }

    const standard = bytesToBase64(large);
    expect(base64ToBytes(standard)).toEqual(large);

    const urlSafe = bytesToBase64(large, { urlSafe: true });
    expect(urlSafe).not.toMatch(/[+/=]/);
    expect(base64ToBytes(urlSafe, { allowStandard: false, allowPadding: false })).toEqual(large);
  });
});
