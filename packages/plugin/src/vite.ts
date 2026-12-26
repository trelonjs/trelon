import { existsSync, realpathSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";

import {
  createManifestSession,
  formatRelativeImport,
  shouldRegenerateFile,
  type ManifestSession,
} from "@trelon/cli";
import { sendNodeResponse, toNodeHandler } from "@trelon/router/server/serve/node";
import { join, resolve } from "pathe";
import { isRunnableDevEnvironment, type Plugin, type ViteBuilder, type ViteDevServer } from "vite";

import { readBasePath, type TrelonPluginOptions } from "./core.js";
import { emitServeShim, relativeHostImport } from "./entries.js";
import { detectHostServer, mountHost } from "./host.js";
import { setupTrelonNitro } from "./nitro-setup.js";

// Requests Vite itself serves (HMR client, module graph, deps, `?import`-style queries).
const VITE_OWNED_URL =
  /^\/(?:@|__vite|__open-in-editor|node_modules\/)|[?&](?:import|raw|url|worker)\b/;

export type TrelonVitePlugin = Plugin & {
  nitro: { setup: (nitro: any) => Promise<void> | void };
};

type DevMiddleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => Promise<void>;

export function hasNitroPlugin(config: unknown): boolean {
  const cfg = config as { nitro?: unknown; plugins?: readonly unknown[] } | undefined;
  return (
    Boolean(cfg?.nitro) ||
    [cfg?.plugins]
      .flat(Infinity)
      .some((p) => (p as { name?: string } | null)?.name === "nitro:init")
  );
}

const matchesBasePath = (url: string, basePath: string): boolean => {
  const pathname = url.split("?")[0] ?? "/";
  return pathname === basePath || pathname.startsWith(`${basePath}/`);
};

function hasClientEntry(root: string, config: any): boolean {
  return Boolean(
    config?.environments?.client?.build?.rolldownOptions?.input ||
    config?.environments?.client?.build?.rollupOptions?.input ||
    config?.build?.rolldownOptions?.input ||
    config?.build?.rollupOptions?.input ||
    existsSync(join(root, "index.html")),
  );
}

function invalidateManifest(server: ViteDevServer, manifestFile: string): void {
  const id = realpathSync.native(resolve(manifestFile));
  for (const environment of Object.values(server.environments)) {
    environment.moduleGraph.onFileChange(id);
  }
  server.ws.send({ type: "full-reload" });
}

export function trelon(options: TrelonPluginOptions = {}): TrelonVitePlugin {
  let root = options.cwd ? resolve(options.cwd) : process.cwd();
  let session: ManifestSession | undefined;
  let viteCommand: string | undefined;
  let viteServer: ViteDevServer | undefined;
  let nitroMode = false;
  let clientEnabled = false;
  let buildGenerated = false;
  let devHandler: Promise<DevMiddleware | undefined> | undefined;

  const getSession = () =>
    (session ??= createManifestSession({ cwd: root, configPath: options.config }));

  async function disposeSession(): Promise<void> {
    const active = session;
    session = undefined;
    await active?.dispose();
  }

  async function regenerate(isDev: boolean): Promise<void> {
    try {
      const active = getSession();
      const { paths } = await active.load();
      if (!(await active.generate({ scaffold: isDev, fix: isDev, watch: isDev }))) return;
      devHandler = undefined;
      if (viteServer) invalidateManifest(viteServer, paths.manifestFile);
    } catch (error) {
      if (!isDev) throw error;
      console.error(`[trelon] Route generation warning: ${(error as Error).message}`);
    }
  }

  async function emitShim(): Promise<string> {
    const { config, paths } = await getSession().load();
    const shimPath = join(paths.outputDir, "serve.ts");
    const host = relativeHostImport(
      detectHostServer(paths.serverDir, root, options.serverEntry),
      paths.outputDir,
      config.importExt,
    );
    emitServeShim(
      shimPath,
      formatRelativeImport(paths.outputDir, paths.manifestFile, config.importExt),
      {
        host,
        staticClient: clientEnabled,
      },
    );
    return shimPath;
  }

  async function createDevHandler(server: ViteDevServer): Promise<DevMiddleware | undefined> {
    const { paths } = await getSession().load();
    const manifest = await server.ssrLoadModule(paths.manifestFile);
    const app = manifest.createApp();
    if (typeof app?.fetch !== "function") return undefined;

    const host = detectHostServer(paths.serverDir, root, options.serverEntry);
    if (host) mountHost(app, await server.ssrLoadModule(host.path), host.type);

    const handle = toNodeHandler((request: Request) => app.fetch(request));
    const basePath = host ? "" : readBasePath(paths.appFile);
    const probeFallback = clientEnabled && !host && !manifest.trelon?.options?.notFound;

    return async (req, res, next) => {
      if (basePath && !matchesBasePath(req.url ?? "/", basePath)) {
        next();
        return;
      }
      if (!probeFallback || (req.method !== "GET" && req.method !== "HEAD")) {
        await handle(req, res);
        return;
      }
      const response = await app.fetch(
        new Request(`http://${req.headers.host ?? "localhost"}${req.url ?? "/"}`, {
          method: req.method,
          headers: req.headers as HeadersInit,
        }),
      );
      if (response.status === 404) next();
      else await sendNodeResponse(res, response);
    };
  }

  return {
    name: "trelon:plugin",

    nitro: {
      setup: (nitro: any) => setupTrelonNitro(nitro, { ...options, session: getSession() }),
    },

    async config(userConfig, env) {
      viteCommand = env.command;
      if (!options.cwd && userConfig.root && resolve(userConfig.root) !== root) {
        root = resolve(userConfig.root);
        session = undefined;
      }
      nitroMode = hasNitroPlugin(userConfig);
      clientEnabled = hasClientEntry(root, userConfig);
      if (env.command !== "build" || nitroMode) return;

      const outDir = userConfig.build?.outDir ?? "dist";
      const trelonBuild = {
        outDir: resolve(root, outDir, "server"),
        emptyOutDir: true,
        ssr: await emitShim(),
        rolldownOptions: {
          external: [/^@trelon\/router\/server(?:\/.*)?$/],
          output: { entryFileNames: "serve.mjs" },
        },
      };

      return {
        builder: {},
        // Programmatic `vite.build()` runs legacy single-env mode, so API-only apps mirror the server build at top level.
        ...(clientEnabled ? {} : { build: trelonBuild }),
        environments: {
          ...(clientEnabled
            ? {
                client: {
                  build: {
                    outDir: resolve(root, outDir, "client"),
                    emptyOutDir: true,
                    manifest: true,
                  },
                },
              }
            : {}),
          trelon: { consumer: "server", build: trelonBuild },
        },
      };
    },

    async buildApp(builder: ViteBuilder) {
      if (nitroMode || hasNitroPlugin(builder.config)) return;
      try {
        const targets = Object.entries(builder.environments)
          .filter(([name, env]) => name !== "trelon" && !env.isBuilt)
          .filter(([, env]) => clientEnabled || env.config.build.rolldownOptions?.input)
          .map(([, env]) => env);
        await Promise.all(targets.map((env) => builder.build(env)));
        if (builder.environments.trelon && !builder.environments.trelon.isBuilt) {
          await builder.build(builder.environments.trelon);
        }
      } finally {
        await disposeSession();
      }
    },

    async buildStart() {
      const isDev = viteCommand !== "build";
      if (!isDev && buildGenerated) return;
      buildGenerated = !isDev;
      await regenerate(isDev);
      if (isDev && !nitroMode) await emitShim();
    },

    async buildEnd() {
      if (viteCommand === "build" && !nitroMode) return;
      await disposeSession();
    },

    async configureServer(server) {
      viteServer = server;
      const { paths } = await getSession().load();
      const onFileEvent = async (file: string) => {
        devHandler = undefined;
        if (shouldRegenerateFile(file, paths)) await regenerate(true);
      };
      for (const event of ["add", "unlink", "change", "addDir", "unlinkDir"]) {
        server.watcher.on(event, onFileEvent);
      }
      server.watcher.add([paths.routesDir, paths.appFile]);

      nitroMode = hasNitroPlugin(server.config);
      if (nitroMode) return;

      server.middlewares.use(async (req, res, next) => {
        const ssrEnv = server.environments.ssr;
        if (
          !req.url ||
          VITE_OWNED_URL.test(req.url) ||
          !ssrEnv ||
          !isRunnableDevEnvironment(ssrEnv)
        ) {
          next();
          return;
        }
        try {
          devHandler ??= createDevHandler(server);
          const handle = await devHandler;
          if (handle) await handle(req, res, next);
          else next();
        } catch (error) {
          devHandler = undefined;
          server.ssrFixStacktrace(error as Error);
          next(error);
        }
      });
    },
  };
}

export default trelon;
export type { TrelonPluginOptions };
