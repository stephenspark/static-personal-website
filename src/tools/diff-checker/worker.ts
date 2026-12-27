import { computeDiff, type DiffOptions, type DiffResult } from "./engine";

export interface DiffWorkerRequest {
  readonly id: number;
  readonly rawLeft: string;
  readonly rawRight: string;
  readonly options: DiffOptions;
}

export interface DiffWorkerResponse {
  readonly id: number;
  readonly result: DiffResult;
}

self.addEventListener("message", (event: MessageEvent<DiffWorkerRequest>) => {
  const { id, rawLeft, rawRight, options } = event.data;
  const result = computeDiff(rawLeft, rawRight, options);
  const response: DiffWorkerResponse = { id, result };
  self.postMessage(response);
});
