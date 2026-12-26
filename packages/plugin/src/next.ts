import { createManifestSession, type ManifestSession } from "@trelon/cli";
import { resolve } from "pathe";

import { trelonUnplugin } from "./core.js";

export interface NextTrelonOptions {
  cwd?: string | undefined;
  config?: string | undefined;
}

// Next evaluates `next.config` repeatedly within one process; reuse one session per project/config.
const sessions = new Map<string, ManifestSession>();

const sessionKey = (cwd: string, configPath: string | undefined): string =>
  `${cwd}\0${configPath ? resolve(cwd, configPath) : ""}`;

const logNextError = (error: unknown): void => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[trelon/next] Route generation error: ${message}`);
};

async function startSession(cwd: string, configPath: string | undefined): Promise<void> {
  const isDev = process.env.NODE_ENV !== "production";
  const key = sessionKey(cwd, configPath);
  let active = sessions.get(key);
  if (!active) {
    active = createManifestSession({
      cwd,
      configPath,
      watch: isDev,
      onError: logNextError,
    });
    sessions.set(key, active);
  }

  // A broken route must not prevent the watcher from starting, or fixing it would never regenerate.
  await active.generate({ watch: isDev, fix: isDev });

  // Turbopack never runs webpack plugins and native file events are unreliable under it, so poll.
  if (isDev) await active.watch({ poll: true, scaffold: true, fix: true });
}

export async function closeTrelonWatcher(): Promise<void> {
  const active = [...sessions.values()];
  sessions.clear();
  await Promise.all(active.map((session) => session.dispose()));
}

/**
 * Next.js config wrapper that keeps the route manifest fresh under both Turbopack and webpack.
 *
 * Config load generates the manifest and (outside production) starts the watcher for Turbopack.
 * The webpack plugin additionally guarantees the manifest exists before webpack compiles,
 * which the asynchronous generation at config load cannot promise.
 */
export function createTrelon(options: NextTrelonOptions = {}) {
  /** Next also accepts `(phase, { defaultConfig }) => config`, sync or async. */
  type NextConfigFunction<TNextConfig> = (
    phase: string,
    context: { defaultConfig: TNextConfig },
  ) => TNextConfig | Promise<TNextConfig>;

  // The function overload comes first: a function is also assignable to `Record<string, any>`.
  function withTrelon<TNextConfig extends Record<string, any>>(
    nextConfig: NextConfigFunction<TNextConfig>,
  ): NextConfigFunction<TNextConfig>;
  function withTrelon<TNextConfig extends Record<string, any>>(
    nextConfig?: TNextConfig,
  ): TNextConfig;
  function withTrelon<TNextConfig extends Record<string, any>>(
    nextConfig: TNextConfig | NextConfigFunction<TNextConfig> = {} as TNextConfig,
  ): TNextConfig | NextConfigFunction<TNextConfig> {
    const cwd = options.cwd ? resolve(options.cwd) : process.cwd();
    const pluginOptions = { cwd, ...(options.config ? { config: options.config } : {}) };

    void startSession(cwd, options.config).catch(logNextError);

    const enhance = (userConfig: TNextConfig): TNextConfig => ({
      ...userConfig,
      turbopack: userConfig.turbopack ?? {},
      webpack(config: any, webpackOptions: any) {
        config.plugins = [...(config.plugins ?? []), trelonUnplugin.webpack(pluginOptions)];
        return userConfig.webpack?.(config, webpackOptions) ?? config;
      },
    });

    return typeof nextConfig === "function"
      ? async (phase, context) => enhance(await nextConfig(phase, context))
      : enhance(nextConfig);
  }

  return withTrelon;
}

export default createTrelon;
