import { existsSync, rmSync } from "node:fs";
import { Worker } from "node:worker_threads";

import type { TrelonBuildPlugin } from "@trelon/cli";
import type { OpenAPIV3_1 } from "openapi-types";
import { join } from "pathe";
import type ts from "typescript";

import { DEFAULT_API_TITLE, DEFAULT_API_VERSION } from "./constants.js";
import { generateOpenApiFile, type OpenApiBuildRequest } from "./generate-file.js";
import type { OpenApiWorkerRequest, OpenApiWorkerResponse } from "./worker.js";

export interface OpenApiOptions {
  /** Enable/disable OpenAPI artifact generation. Defaults to `true`. */
  readonly enabled?: boolean | (() => boolean) | undefined;
  /** Route prefix baked into generated OpenAPI paths (unless already present in `servers`). */
  readonly pathPrefix?: string | undefined;
  /** Document a default 500 error response when the app configures a custom `onError` handler. */
  readonly hasOnError?: boolean | undefined;
  /** Shorthand for `info.title`. */
  readonly title?: string | undefined;
  /** Shorthand for `info.version`. */
  readonly version?: string | undefined;
  /** Shorthand for `info.description`. */
  readonly description?: string | undefined;
  /** Full OpenAPI 3.1 `info` object (merged with top-level `title`, `version`, `description`). */
  readonly info?: Partial<OpenAPIV3_1.InfoObject> | undefined;
  readonly servers?: readonly OpenAPIV3_1.ServerObject[] | undefined;
  readonly securitySchemes?: Readonly<Record<string, OpenAPIV3_1.SecuritySchemeObject>> | undefined;
  readonly security?: readonly OpenAPIV3_1.SecurityRequirementObject[] | undefined;
  readonly tsconfigPath?: string | undefined;
}

function isEnabled(option: OpenApiOptions["enabled"]): boolean {
  if (typeof option === "function") return Boolean(option());
  if (typeof option === "boolean") return option;
  return true;
}

function resolveInfo(options: OpenApiOptions): OpenAPIV3_1.InfoObject {
  const description = options.description ?? options.info?.description;
  return {
    ...options.info,
    title: options.title ?? options.info?.title ?? DEFAULT_API_TITLE,
    version: options.version ?? options.info?.version ?? DEFAULT_API_VERSION,
    ...(description !== undefined ? { description } : {}),
  };
}

function resolveWorkerUrl(): URL {
  const sibling = new URL("./worker.js", import.meta.url);
  return existsSync(sibling) ? sibling : new URL("../dist/worker.js", import.meta.url);
}

function createWorkerClient() {
  let worker: Worker | undefined;
  let nextId = 1;
  const pending = new Map<number, { resolve: () => void; reject: (error: Error) => void }>();

  const rejectAll = (error: Error) => {
    for (const entry of pending.values()) entry.reject(error);
    pending.clear();
  };

  const ensureWorker = (): Worker => {
    if (worker) return worker;

    const instance = new Worker(resolveWorkerUrl());
    instance.on("message", (response: OpenApiWorkerResponse) => {
      const entry = pending.get(response.id);
      if (!entry) return;
      pending.delete(response.id);
      if (response.ok) entry.resolve();
      else entry.reject(new Error(response.message));
    });
    instance.on("error", (error) => {
      if (worker !== instance) return;
      rejectAll(error instanceof Error ? error : new Error(String(error)));
      worker = undefined;
    });
    instance.on("exit", (code) => {
      if (worker !== instance) return;
      rejectAll(new Error(`[trelon/openapi] Worker exited unexpectedly with code ${code}.`));
      worker = undefined;
    });

    worker = instance;
    return instance;
  };

  return {
    run(request: OpenApiBuildRequest): Promise<void> {
      const id = nextId++;
      const instance = ensureWorker();
      return new Promise<void>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        instance.postMessage({ ...request, id } satisfies OpenApiWorkerRequest);
      });
    },

    async close(): Promise<void> {
      const instance = worker;
      worker = undefined;
      for (const entry of pending.values()) entry.resolve();
      pending.clear();
      if (instance) await instance.terminate();
    },
  };
}

/**
 * Creates the `@trelon/openapi` `TrelonBuildPlugin` for `trelon.config.ts`.
 */
export function openapi(options: OpenApiOptions = {}): TrelonBuildPlugin {
  let cachedProgram: ts.Program | undefined;
  let active = false;
  const workerClient = createWorkerClient();

  return {
    name: "@trelon/openapi",

    buildStart(ctx) {
      const jsonFile = join(ctx.paths.outputDir, "openapi.json");

      active = isEnabled(options.enabled);
      if (!active) {
        rmSync(jsonFile, { force: true });
      }
    },

    async generate(ctx) {
      if (!active) return;
      const jsonFile = join(ctx.paths.outputDir, "openapi.json");

      const request: OpenApiBuildRequest = {
        jsonFile,
        manifestFile: ctx.paths.manifestFile,
        serverFile: ctx.paths.serverFile,
        cwd: ctx.cwd,
        pathPrefix: options.pathPrefix,
        hasOnError: options.hasOnError,
        tsconfigPath: options.tsconfigPath,
        info: resolveInfo(options),
        servers: options.servers,
        securitySchemes: options.securitySchemes,
        security: options.security,
      };

      if (ctx.watch) {
        await workerClient.run(request);
        return;
      }

      cachedProgram = await generateOpenApiFile(request, cachedProgram);
    },

    async buildEnd() {
      await workerClient.close();
    },
  };
}
