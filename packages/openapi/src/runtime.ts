import { Scalar, type ApiReferenceConfiguration } from "@scalar/hono-api-reference";
import type { TrelonRuntimePlugin } from "@trelon/router/server";
import { joinRoutePath } from "@trelon/utils";

import { DEFAULT_DOCS_PATH, DEFAULT_DOCS_TITLE, DEFAULT_SPEC_PATH } from "./constants.js";

export type ScalarOptions = Omit<ApiReferenceConfiguration, "url">;
export type OpenApiDocumentLoader = () => Promise<unknown>;

export interface ServeOpenApiOptions {
  readonly specPath?: string | undefined;
  readonly docsPath?: string | undefined;
  readonly scalar?: ScalarOptions | undefined;
}

/**
 * Creates a `TrelonRuntimePlugin` that serves the OpenAPI JSON spec and Scalar API docs
 * under the application's configured `basePath`.
 */
export function serveOpenApi(
  document: unknown | OpenApiDocumentLoader,
  options: ServeOpenApiOptions = {},
): TrelonRuntimePlugin {
  const specPath = options.specPath ?? DEFAULT_SPEC_PATH;
  const docsPath = options.docsPath ?? DEFAULT_DOCS_PATH;

  return {
    name: "@trelon/openapi",
    mount(app, ctx) {
      const fullSpecPath = joinRoutePath(ctx.basePath, specPath);
      const fullDocsPath = joinRoutePath(ctx.basePath, docsPath);

      app.get(fullSpecPath, async (c) => {
        if (typeof document !== "function") {
          return c.json(document);
        }
        try {
          const loaded = await (document as OpenApiDocumentLoader)();
          const resolved =
            loaded && typeof loaded === "object" && "default" in loaded
              ? (loaded as { default: unknown }).default
              : loaded;
          return c.json(resolved);
        } catch (error) {
          console.error("[trelon/openapi] Failed to load OpenAPI document:", error);
          return c.json({ error: "OpenAPI document is not generated yet." }, 503);
        }
      });
      app.get(
        fullDocsPath,
        Scalar({
          pageTitle: DEFAULT_DOCS_TITLE,
          ...options.scalar,
          url: fullSpecPath,
        }),
      );
    },
  };
}

/**
 * Returns a factory that configures `serveOpenApi()` with typed runtime options inside `server.ts`.
 */
export function defineOpenApiPlugin(document: unknown | OpenApiDocumentLoader) {
  return (options: ServeOpenApiOptions = {}): TrelonRuntimePlugin =>
    serveOpenApi(document, options);
}
