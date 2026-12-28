import { fileURLToPath } from "node:url";

import { resolve } from "pathe";
import type { Plugin, ViteBuilder } from "vite";

import { assertServerEntry, normalizeBasePath, resolveServerFile } from "../core.js";
import { disposeSession, getSession, syncViteMode, type VitePluginContext } from "./context.js";

const VIRTUAL_SERVER_ENTRY = "virtual:trelon-server-entry";
const RESOLVED_VIRTUAL_SERVER_ENTRY = "\0trelon:server-entry";

function renderClientServerEntry(
  serverFile: string,
  srvxStaticPath: string,
  basePath: string,
): string {
  const explicitBase = basePath ? JSON.stringify(basePath) : "undefined";
  return [
    "// @ts-nocheck",
    'import { readFileSync } from "node:fs";',
    'import { fileURLToPath } from "node:url";',
    `import { staticMiddleware } from ${JSON.stringify(srvxStaticPath.replaceAll("\\", "/"))};`,
    `import app from ${JSON.stringify(serverFile.replaceAll("\\", "/"))};`,
    "",
    `const explicitBase = ${explicitBase};`,
    'const appBase = app[Symbol.for("trelon.basePath")];',
    'const basePath = explicitBase || (typeof appBase === "string" ? appBase : undefined);',
    'const clientDir = fileURLToPath(new URL("../client", import.meta.url));',
    'const indexHtmlUrl = new URL("../client/index.html", import.meta.url);',
    "const serveStatic = staticMiddleware({ dir: clientDir });",
    "let cachedSpaHtml;",
    'const spaResponse = (req) => new Response(req.method === "HEAD" ? null : (cachedSpaHtml ??= readFileSync(indexHtmlUrl, "utf8")), { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });',
    "",
    "const fetch = async (req) => {",
    '  const isRead = req.method === "GET" || req.method === "HEAD";',
    "  if (basePath) {",
    "    const { pathname } = new URL(req.url);",
    "    if (pathname === basePath || pathname.startsWith(`${basePath}/`)) return app.fetch(req);",
    "    const staticRes = await serveStatic(req, () => undefined);",
    "    if (staticRes) return staticRes;",
    "    if (isRead) return spaResponse(req);",
    '    return new Response("Not Found", { status: 404 });',
    "  }",
    "  const staticRes = await serveStatic(req, () => undefined);",
    "  if (staticRes) return staticRes;",
    "  const res = await app.fetch(req);",
    "  return isRead && res.status === 404 ? spaResponse(req) : res;",
    "};",
    "",
    "const handler = {",
    "  fetch,",
    '  ...(basePath ? { [Symbol.for("trelon.basePath")]: basePath } : {}),',
    "};",
    "export default handler;",
    "",
  ].join("\n");
}

export function trelonBuild(ctx: VitePluginContext): Plugin {
  let serverFile: string | undefined;

  return {
    name: "trelon:build",
    apply: (_config, env) => env.command === "build" && !env.isPreview,

    resolveId(id) {
      if (id === VIRTUAL_SERVER_ENTRY) return RESOLVED_VIRTUAL_SERVER_ENTRY;
      return null;
    },

    load(id) {
      if (id !== RESOLVED_VIRTUAL_SERVER_ENTRY || !serverFile) return null;
      const srvxStaticPath = fileURLToPath(import.meta.resolve("srvx/static"));
      return renderClientServerEntry(
        serverFile,
        srvxStaticPath,
        normalizeBasePath(ctx.options.basePath),
      );
    },

    config: {
      order: "post",
      async handler(userConfig) {
        syncViteMode(ctx, userConfig);
        if (ctx.nitroMode || ctx.codegenOnly) return;

        const { paths } = await getSession(ctx).load();
        serverFile = resolveServerFile(paths, ctx.root, ctx.options);
        assertServerEntry(serverFile);

        const serverBuild = {
          outDir: resolve(ctx.root, ctx.buildOutDir, "server"),
          emptyOutDir: true,
          ssr: ctx.clientEnabled ? true : serverFile,
          rolldownOptions: {
            ...(ctx.clientEnabled ? { input: VIRTUAL_SERVER_ENTRY } : {}),
            output: { entryFileNames: "index.mjs" },
          },
        };

        if (!ctx.clientEnabled) {
          return {
            builder: { sharedConfigBuild: true },
            build: serverBuild,
            environments: {
              trelon: { consumer: "server", build: serverBuild },
            },
          };
        }

        return {
          builder: { sharedConfigBuild: true },
          environments: {
            client: {
              build: {
                outDir: resolve(ctx.root, ctx.buildOutDir, "client"),
                emptyOutDir: true,
                manifest: true,
              },
            },
            trelon: {
              consumer: "server",
              resolve: { noExternal: ["srvx", /^srvx\//] },
              build: serverBuild,
            },
          },
        };
      },
    },

    buildApp: {
      order: "post",
      async handler(builder: ViteBuilder) {
        if (ctx.nitroMode || ctx.codegenOnly) return;
        ctx.usingBuildApp = true;
        try {
          const clientEnv = builder.environments.client;
          if (ctx.clientEnabled && clientEnv && !clientEnv.isBuilt) {
            await builder.build(clientEnv);
          }
          const trelonEnv = builder.environments.trelon;
          if (trelonEnv && !trelonEnv.isBuilt) {
            await builder.build(trelonEnv);
          }
        } finally {
          ctx.usingBuildApp = false;
          await disposeSession(ctx);
        }
      },
    },
  };
}
