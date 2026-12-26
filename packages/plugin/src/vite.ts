import { existsSync, realpathSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { pathToFileURL } from "node:url";

import {
  createManifestSession,
  formatRelativeImport,
  shouldRegenerateFile,
  type ManifestSession,
} from "@trelon/cli";
import { sendNodeResponse, toNodeHandler } from "@trelon/router/server/serve/node";
import { join, relative, resolve } from "pathe";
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

function getEnvInput(config: any): string | undefined {
  const input =
    config?.build?.rolldownOptions?.input ??
    config?.build?.rollupOptions?.input ??
    config?.build?.ssr;
  if (typeof input === "string") return input;
  if (Array.isArray(input) && typeof input[0] === "string") return input[0];
  return undefined;
}

function hasEnvInput(config: any): boolean {
  return Boolean(
    config?.build?.rolldownOptions?.input ||
    config?.build?.rollupOptions?.input ||
    config?.build?.ssr,
  );
}

function hasClientEntry(root: string, config: any): boolean {
  return Boolean(
    hasEnvInput(config?.environments?.client) ||
    hasEnvInput(config) ||
    existsSync(join(root, "index.html")),
  );
}

const isServerEnv = (name: string, config: any): boolean =>
  name !== "trelon" &&
  (config?.consumer === "server" || (config?.consumer === undefined && name !== "client"));

function hasServerEnvEntry(config: any): boolean {
  const envs = config?.environments;
  if (!envs || typeof envs !== "object") return false;
  return Object.entries(envs).some(([name, env]) => isServerEnv(name, env) && hasEnvInput(env));
}

function toPosixRelative(fromDir: string, toFile: string): string {
  const rel = relative(fromDir, toFile).replaceAll("\\", "/");
  return rel.startsWith(".") ? rel : `./${rel}`;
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
  let apiOnly = false;
  let buildOutDir = "dist";
  let buildGenerated = false;
  let ssrImport: string | undefined;
  const builtServerEntries = new Map<string, string>();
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

  async function emitShim(
    overrides: { staticClient?: boolean; ssrEntry?: string | undefined } = {},
  ): Promise<string> {
    const { config, paths } = await getSession().load();
    const shimPath = join(paths.outputDir, "serve.ts");
    const hostInfo = detectHostServer(paths.serverDir, root, options.serverEntry);
    const host = relativeHostImport(hostInfo, paths.outputDir, config.importExt);
    const staticClient = overrides.staticClient ?? clientEnabled;
    const basePath = hostInfo ? "" : readBasePath(paths.appFile);
    emitServeShim(
      shimPath,
      formatRelativeImport(paths.outputDir, paths.manifestFile, config.importExt),
      {
        host,
        staticClient,
        ssrEntry: overrides.ssrEntry,
        basePath: basePath || undefined,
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

    config: {
      order: "post",
      async handler(userConfig, env) {
        viteCommand = env.command;
        if (!options.cwd && userConfig.root && resolve(userConfig.root) !== root) {
          root = resolve(userConfig.root);
          session = undefined;
        }
        nitroMode = hasNitroPlugin(userConfig);
        clientEnabled = hasClientEntry(root, userConfig);
        apiOnly = !clientEnabled && !hasServerEnvEntry(userConfig);
        buildOutDir = userConfig.build?.outDir ?? "dist";
        ssrImport = undefined;
        builtServerEntries.clear();
        if (env.command !== "build" || nitroMode) return;

        const trelonBuild = {
          outDir: resolve(root, buildOutDir, "server"),
          emptyOutDir: true,
          ssr: await emitShim(),
          rolldownOptions: {
            external: [/^@trelon\/router\/server(?:\/.*)?$/],
            output: { entryFileNames: "serve.mjs" },
          },
        };

        return {
          builder: { sharedConfigBuild: true },
          // Programmatic `vite.build()` runs legacy single-env mode, so API-only apps mirror the server build at top level.
          ...(apiOnly ? { build: trelonBuild } : {}),
          environments: {
            ...(clientEnabled
              ? {
                  client: {
                    build: {
                      outDir: resolve(root, buildOutDir, "client"),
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
    },

    configEnvironment: {
      order: "post",
      handler(name, envConfig) {
        if (viteCommand !== "build" || nitroMode || apiOnly || !isServerEnv(name, envConfig)) {
          return;
        }
        return {
          build: {
            outDir: resolve(root, buildOutDir, name),
            emptyOutDir: true,
          },
        };
      },
    },

    resolveId: {
      order: "pre",
      handler(id) {
        if (this.environment.name === "trelon" && ssrImport && id === ssrImport) {
          return { id, external: true };
        }
      },
    },

    generateBundle(_options, bundle) {
      if (viteCommand !== "build" || nitroMode || apiOnly) return;
      const env = this.environment;
      if (!isServerEnv(env.name, env.config)) return;

      const chunks = Object.values(bundle).filter(
        (item): item is Extract<typeof item, { type: "chunk" }> =>
          item.type === "chunk" && item.isEntry,
      );
      if (chunks.length === 0) return;

      const configured = getEnvInput(env.config);
      const configuredAbs = configured ? resolve(env.config.root, configured) : undefined;
      const entry =
        (configuredAbs
          ? chunks.find(
              (chunk) => chunk.facadeModuleId && resolve(chunk.facadeModuleId) === configuredAbs,
            )
          : undefined) ?? chunks[0]!;
      builtServerEntries.set(
        env.name,
        resolve(env.config.root, env.config.build.outDir, entry.fileName),
      );
    },

    buildApp: {
      order: "post",
      async handler(builder: ViteBuilder) {
        if (nitroMode || hasNitroPlugin(builder.config)) return;
        try {
          const remaining = apiOnly
            ? []
            : Object.entries(builder.environments)
                .filter(([name, env]) => name !== "trelon" && !env.isBuilt)
                .filter(
                  ([name, env]) => (name === "client" && clientEnabled) || hasEnvInput(env.config),
                );
          const ordered = [
            ...remaining.filter(([name, env]) => !isServerEnv(name, env.config)),
            ...remaining.filter(([name, env]) => isServerEnv(name, env.config)),
          ];
          await ordered.reduce(
            (chain, [, env]) =>
              chain.then(async () => {
                await builder.build(env);
              }),
            Promise.resolve(),
          );

          const trelonEnv = builder.environments.trelon;
          if (trelonEnv && !trelonEnv.isBuilt) {
            const ssrEntryAbs =
              builtServerEntries.get("ssr") ?? builtServerEntries.values().next().value;
            const trelonOutDir = resolve(trelonEnv.config.root, trelonEnv.config.build.outDir);
            ssrImport = ssrEntryAbs ? toPosixRelative(trelonOutDir, ssrEntryAbs) : undefined;
            const hasBuiltClient = Boolean(builder.environments.client?.isBuilt);
            await emitShim({ staticClient: hasBuiltClient, ssrEntry: ssrImport });
            await builder.build(trelonEnv);
          }
        } finally {
          await disposeSession();
        }
      },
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

    async configurePreviewServer(server) {
      if (hasNitroPlugin(server.config)) return;
      const outDir = server.config.build?.outDir ?? "dist";
      const entryPath = resolve(server.config.root, outDir, "server", "serve.mjs");
      if (!existsSync(entryPath)) return;

      const mod = await import(pathToFileURL(entryPath).href);
      const target = mod.default ?? mod.app;
      const fetchFn =
        typeof target === "function"
          ? target
          : typeof target?.fetch === "function"
            ? target.fetch.bind(target)
            : undefined;
      if (!fetchFn) {
        throw new Error(
          `[trelon] Built server entry "${entryPath}" does not export a Fetch handler.`,
        );
      }

      const handle = toNodeHandler(fetchFn);
      server.middlewares.use(async (req, res, next) => {
        try {
          await handle(req, res);
        } catch (error) {
          next(error);
        }
      });
    },
  };
}

export default trelon;
export type { TrelonPluginOptions };
