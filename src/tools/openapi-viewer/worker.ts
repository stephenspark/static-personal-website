import { parseOpenApiSpec, type OpenApiParseResult } from "./engine";

export interface OpenApiWorkerRequest {
  readonly id: number;
  readonly rawText: string;
}

export interface OpenApiWorkerResponse {
  readonly id: number;
  readonly result: OpenApiParseResult;
}

self.addEventListener("message", (event: MessageEvent<OpenApiWorkerRequest>) => {
  const { id, rawText } = event.data;
  const result = parseOpenApiSpec(rawText);
  const response: OpenApiWorkerResponse = { id, result };
  self.postMessage(response);
});
