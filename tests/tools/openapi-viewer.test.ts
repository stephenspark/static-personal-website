import { describe, expect, it } from "vitest";
import {
  buildCurlSnippet,
  MAX_SPEC_BYTES,
  parseOpenApiSpec,
  resolveJsonPointer,
  validateSpecFile,
} from "../../src/tools/openapi-viewer/engine";
import { SAMPLE_OPENAPI_JSON } from "../../src/tools/openapi-viewer/sample";

describe("openapi-viewer engine", () => {
  it("parses the bundled OpenAPI 3.1 sample cleanly with resolved $refs and zero diagnostics", () => {
    const result = parseOpenApiSpec(SAMPLE_OPENAPI_JSON);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.doc.title).toBe("Trail Notes API");
    expect(result.doc.version).toBe("1.4.0");
    expect(result.doc.openapiVersion).toBe("3.1.0");
    expect(result.doc.servers).toHaveLength(2);
    expect(result.doc.securitySchemes).toHaveLength(1);
    expect(result.doc.operations).toHaveLength(4);
    expect(result.doc.tags.map((t) => t.name)).toEqual(["Trails", "Reports"]);
    expect(result.doc.diagnostics).toEqual([]);

    const createReport = result.doc.operations.find((op) => op.operationId === "createTripReport");
    expect(createReport?.requestBody?.required).toBe(true);
    const bodyContent = createReport?.requestBody?.contents[0];
    expect(bodyContent?.schema?.refName).toBe("CreateTripReport");
    expect(bodyContent?.schema?.properties.map((p) => p.name)).toEqual([
      "trailId",
      "summary",
      "hikedOn",
    ]);
    expect(bodyContent?.sampleJson).toContain('"trailId"');

    const deleteReport = result.doc.operations.find((op) => op.operationId === "deleteTripReport");
    expect(deleteReport?.deprecated).toBe(true);
  });

  it("rejects empty input, invalid JSON, non-objects, oversize payloads, and Swagger 2.0", () => {
    expect(parseOpenApiSpec("   ")).toMatchObject({ ok: false });
    expect(parseOpenApiSpec("{bad")).toMatchObject({
      ok: false,
      error: expect.stringContaining("Invalid JSON"),
    });
    expect(parseOpenApiSpec("[]")).toMatchObject({
      ok: false,
      error: expect.stringContaining("object"),
    });
    expect(
      parseOpenApiSpec(
        JSON.stringify({ swagger: "2.0", info: { title: "Legacy", version: "1.0" }, paths: {} }),
      ),
    ).toMatchObject({
      ok: false,
      error: expect.stringContaining("Swagger 2.0"),
    });
    expect(parseOpenApiSpec(JSON.stringify({ info: { title: "No version" } }))).toMatchObject({
      ok: false,
      error: expect.stringContaining('"openapi"'),
    });

    const oversize = "x".repeat(MAX_SPEC_BYTES + 1);
    expect(parseOpenApiSpec(oversize)).toMatchObject({
      ok: false,
      error: expect.stringContaining("5 MB"),
    });
  });

  it("validates uploaded spec files by size and type", () => {
    expect(validateSpecFile({ name: "api.json", size: 1024, type: "application/json" })).toBeNull();
    expect(validateSpecFile({ name: "api.yaml", size: 1024, type: "application/yaml" })).toContain(
      "YAML",
    );
    expect(validateSpecFile({ name: "big.json", size: MAX_SPEC_BYTES + 1, type: "" })).toContain(
      "5 MB",
    );
    expect(validateSpecFile({ name: "notes.pdf", size: 100, type: "application/pdf" })).toContain(
      "Unsupported",
    );
  });

  it("resolves RFC 6901 local pointers safely and blocks prototype traversal and external refs", () => {
    const doc = {
      components: {
        schemas: {
          "a/b~c": { type: "string" },
        },
      },
      arr: ["zero", "one"],
    };

    expect(resolveJsonPointer(doc, "#/components/schemas/a~1b~0c")).toEqual({
      ok: true,
      value: { type: "string" },
    });
    expect(resolveJsonPointer(doc, "#/arr/1")).toEqual({ ok: true, value: "one" });
    expect(resolveJsonPointer(doc, "#/arr/notanindex")).toEqual({ ok: false, reason: "missing" });
    expect(resolveJsonPointer(doc, "#/__proto__/polluted")).toEqual({
      ok: false,
      reason: "forbidden",
    });
    expect(resolveJsonPointer(doc, "#/constructor/prototype")).toEqual({
      ok: false,
      reason: "forbidden",
    });
    expect(resolveJsonPointer(doc, "https://evil.example/spec.json#/foo")).toEqual({
      ok: false,
      reason: "external",
    });
    expect(resolveJsonPointer(doc, "./other.json")).toEqual({
      ok: false,
      reason: "external",
    });
    expect(resolveJsonPointer(doc, "#")).toEqual({ ok: true, value: doc });
  });

  it("handles circular $refs and external $refs without throwing or looping", () => {
    const spec = JSON.stringify({
      openapi: "3.0.3",
      info: { title: "Graph API", version: "1.0.0" },
      components: {
        schemas: {
          Node: {
            type: "object",
            properties: {
              id: { type: "string" },
              parent: { $ref: "#/components/schemas/Node" },
              ext: { $ref: "https://example.com/shared.json#/Thing" },
              missing: { $ref: "#/components/schemas/DoesNotExist" },
            },
          },
        },
      },
      paths: {
        "/nodes/{id}": {
          get: {
            parameters: [{ name: "id", in: "path", schema: { type: "string" } }],
            responses: {
              "200": {
                description: "OK",
                content: {
                  "application/json": {
                    schema: { $ref: "#/components/schemas/Node" },
                  },
                },
              },
            },
          },
        },
      },
    });

    const result = parseOpenApiSpec(spec);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const schema = result.doc.operations[0]?.responses[0]?.contents[0]?.schema;
    const parentProp = schema?.properties.find((p) => p.name === "parent");
    const extProp = schema?.properties.find((p) => p.name === "ext");
    const missingProp = schema?.properties.find((p) => p.name === "missing");

    expect(parentProp?.circular).toBe(true);
    expect(extProp?.externalRef).toBe("https://example.com/shared.json#/Thing");
    expect(missingProp?.unresolvedRef).toBe("#/components/schemas/DoesNotExist");
    expect(result.doc.diagnostics.some((d) => d.message.includes("not fetched"))).toBe(true);
    expect(result.doc.diagnostics.some((d) => d.message.includes("Unresolved $ref"))).toBe(true);
    expect(result.doc.diagnostics.some((d) => d.message.includes('"required": true'))).toBe(true);
  });

  it("reports structural warnings for duplicate operationId, missing path param, and invalid methods", () => {
    const spec = JSON.stringify({
      openapi: "3.1.0",
      info: { title: "Warn API", version: "0.1.0" },
      paths: {
        "/items/{itemId}": {
          get: {
            operationId: "dupOp",
            responses: { "200": { description: "ok" } },
          },
          post: {
            operationId: "dupOp",
            responses: { "201": { description: "created" } },
          },
          bogus: {},
        },
      },
    });

    const result = parseOpenApiSpec(spec);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const messages = result.doc.diagnostics.map((d) => d.message);
    expect(messages.some((m) => m.includes('Duplicate operationId "dupOp"'))).toBe(true);
    expect(messages.some((m) => m.includes('"{itemId}"'))).toBe(true);
    expect(messages.some((m) => m.includes('unrecognized HTTP method "bogus"'))).toBe(true);
  });

  it("builds shell-safe copyable curl snippets with auth, headers, query params, and JSON body", () => {
    const result = parseOpenApiSpec(SAMPLE_OPENAPI_JSON);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const postOp = result.doc.operations.find((op) => op.operationId === "createTripReport");
    expect(postOp).toBeDefined();
    if (!postOp) return;

    const snippet = buildCurlSnippet(
      postOp,
      "https://api.example.com/v1/",
      result.doc.securitySchemes,
    );
    expect(snippet).toContain("curl -X POST 'https://api.example.com/v1/reports'");
    expect(snippet).toContain("-H 'Authorization: Bearer <token>'");
    expect(snippet).toContain("-H 'Content-Type: application/json'");
    expect(snippet).toContain("-d '{");

    // Escapes single quotes and strips control characters to prevent shell injection
    const injected = buildCurlSnippet(
      {
        ...postOp,
        method: "GET",
        path: "/o'reilly\r\n/{id}",
        parameters: [],
        requestBody: null,
      },
      "https://api.example.com",
      result.doc.securitySchemes,
    );
    expect(injected).toContain("'https://api.example.com/o'\\''reilly/<id>'");
    expect(injected).not.toContain("\r");
  });
});
