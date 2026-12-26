import { createManifestSession, type ManifestSession } from "@trelon/cli";
import { resolve } from "pathe";

import { readBasePath, type TrelonPluginOptions } from "./core.js";
import {
  absoluteHostImport,
  NITRO_ROUTING_STUB_SOURCE,
  nitroHandlerSource,
  nitroStandaloneAppSource,
} from "./entries.js";
import { detectHostServer } from "./host.js";

const NITRO_HANDLER_ID = "#trelon/virtual/nitro-handler";
const REGISTERED_FLAG = "_trelonHookRegistered";

/** Registers Trelon on a Nitro instance exactly once, even if several integrations ask for it. */
export function setupTrelonNitro(
  nitro: any,
  options: TrelonPluginOptions & { readonly session?: ManifestSession | undefined } = {},
): Promise<void> | void {
  if (nitro.options[REGISTERED_FLAG]) return;
  nitro.options[REGISTERED_FLAG] = true;
  return applyTrelonNitro(nitro, options);
}

async function applyTrelonNitro(
  nitro: any,
  options: TrelonPluginOptions & { readonly session?: ManifestSession | undefined },
): Promise<void> {
  const cwd = resolve(nitro.options.rootDir || options.cwd || process.cwd());
  const isDev = Boolean(nitro.options.dev);
  const ownsSession = !options.session;
  const session =
    options.session ?? createManifestSession({ cwd, configPath: options.config, watch: isDev });
  const syncRouting = () => nitro.routing?.sync?.();

  if (ownsSession) nitro.hooks.hook("close", () => session.dispose());

  const { paths } = await session.load();
  const findHost = () => detectHostServer(paths.serverDir, cwd, options.serverEntry);
  const hostImport = () => absoluteHostImport(findHost());

  await session.generate({ scaffold: isDev, fix: isDev, watch: isDev });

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
    const basePath = readBasePath(paths.appFile);
    const scopeToBase = Boolean(basePath) && !findHost();
    nitro.options.handlers ??= [];
    nitro.options.handlers.unshift(
      ...(scopeToBase ? [{ route: basePath, lazy: false, handler: NITRO_HANDLER_ID }] : []),
      { route: scopeToBase ? `${basePath}/**` : "/**", lazy: false, handler: NITRO_HANDLER_ID },
    );
  }

  syncRouting();
  if (ownsSession && isDev) {
    await session.watch({ scaffold: true, fix: true, onAfterRun: syncRouting });
  }
}
