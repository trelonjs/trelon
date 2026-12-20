import { createManifestRunner, loadConfig, resolvePaths, watchRoutes } from "@trelon/cli";
import { resolve } from "pathe";

import {
  absoluteHostImport,
  NITRO_ROUTING_STUB_SOURCE,
  nitroHandlerSource,
  nitroStandaloneAppSource,
} from "./entries.js";
import { detectHostServer } from "./host.js";
import type { TrelonPluginOptions } from "./plugin.js";

const NITRO_HANDLER_ID = "#trelon/virtual/nitro-handler";
const REGISTERED_FLAG = "_trelonHookRegistered";

/** Registers Trelon on a Nitro instance exactly once, even if several integrations ask for it. */
export function setupTrelonNitro(
  nitro: any,
  options: TrelonPluginOptions = {},
): Promise<void> | void {
  if (nitro.options[REGISTERED_FLAG]) return;
  nitro.options[REGISTERED_FLAG] = true;

  return applyTrelonNitro(nitro, options);
}

async function applyTrelonNitro(nitro: any, options: TrelonPluginOptions): Promise<void> {
  const cwd = resolve(nitro.options.rootDir || options.cwd || process.cwd());
  const config = await loadConfig(cwd, options.config);
  const paths = resolvePaths(config, cwd);
  const isDev = Boolean(nitro.options.dev);
  const syncRouting = () => nitro.routing?.sync?.();
  const runner = createManifestRunner();

  // Host detection is deferred to render time so a server file added later is picked up.
  const hostImport = () =>
    absoluteHostImport(detectHostServer(paths.serverDir, cwd, options.serverEntry));

  await runner.run({ cwd, config, scaffold: isDev, watch: isDev });

  nitro.options.virtual ??= {};
  nitro.options.virtual[NITRO_HANDLER_ID] = () =>
    nitroHandlerSource(paths.manifestFile, hostImport());

  if (options.standalone !== false) {
    nitro.options.virtual["#nitro/virtual/app"] = () =>
      nitroStandaloneAppSource(paths.manifestFile, hostImport());
    nitro.options.virtual["#nitro/virtual/routing"] = () => NITRO_ROUTING_STUB_SOURCE;

    nitro.options.routes ??= {};
    nitro.options.routes["/**"] = NITRO_HANDLER_ID;
  } else {
    nitro.options.handlers ??= [];
    nitro.options.handlers.unshift({ route: "/**", lazy: false, handler: NITRO_HANDLER_ID });
  }

  syncRouting();

  let watcher: ReturnType<typeof watchRoutes> | undefined;
  nitro.hooks.hook("close", async () => {
    await runner.dispose();
    await watcher?.close();
  });

  if (!isDev) return;

  watcher = watchRoutes(config, cwd, () => {
    void runner
      .run({ cwd, config, scaffold: true, watch: true })
      .then(() => syncRouting())
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`[trelon] Route generation warning: ${message}`);
      });
  });
}
