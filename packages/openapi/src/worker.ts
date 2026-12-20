import { parentPort } from "node:worker_threads";

import { generateOpenApiFile, type OpenApiBuildRequest } from "./generate-file.js";

export type OpenApiWorkerRequest = OpenApiBuildRequest & { readonly id: number };
export type OpenApiWorkerResponse =
  | { readonly id: number; readonly ok: true }
  | { readonly id: number; readonly ok: false; readonly message: string };

const port = parentPort!;
let cachedProgram: Awaited<ReturnType<typeof generateOpenApiFile>>;
let pending: OpenApiWorkerRequest | undefined;
let running = false;

function drain(): void {
  if (running || !pending) return;
  const request = pending;
  pending = undefined;
  running = true;

  generateOpenApiFile(request, cachedProgram)
    .then((tsProgram) => {
      cachedProgram = tsProgram;
      port.postMessage({ id: request.id, ok: true } satisfies OpenApiWorkerResponse);
    })
    .catch((error: unknown) => {
      port.postMessage({
        id: request.id,
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      } satisfies OpenApiWorkerResponse);
    })
    .finally(() => {
      running = false;
      drain();
    });
}

port.on("message", (request: OpenApiWorkerRequest) => {
  if (pending) port.postMessage({ id: pending.id, ok: true } satisfies OpenApiWorkerResponse);
  pending = request;
  drain();
});
