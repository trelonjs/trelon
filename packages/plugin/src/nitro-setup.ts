import { createManifestSession } from "@trelon/cli";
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
  const isDev = Boolean(nitro.options.dev);
  const syncRouting = () => nitro.routing?.sync?.();
  const session = createManifestSession({ cwd, configPath: options.config, watch: isDev });

  nitro.hooks.hook("close", () => session.dispose());
  const { paths } = await session.load();

  // Host detection is deferred to render time so a server file added later is picked up.
  const hostImport = () =>
    absoluteHostImport(detectHostServer(paths.serverDir, cwd, options.serverEntry));

  await session.generate({ scaffold: isDev, fix: isDev });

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
  if (isDev) await session.watch({ scaffold: true, fix: true, onAfterRun: syncRouting });
}
