import { nitro, type NitroPluginConfig } from "nitro/vite";
import type { Plugin, PluginOption, UserConfig } from "vite";

const META_FRAMEWORK_PLUGIN_PREFIXES = [
  "tanstack-start",
  "react-router",
  "vite-plugin-sveltekit",
  "nuxt:",
  "astro:",
  "solid-start",
] as const;

const INERTIA_VITE_PLUGIN_NAME = "@inertiajs/vite";
const NON_HOOK_KEYS = new Set(["name", "enforce", "apply", "api"]);

export interface SiblingPluginFlags {
  hasExternalNitro: boolean;
  hasMetaFramework: boolean;
  hasInertiaVite: boolean;
  hasSsrInput: boolean;
}

function isNamedPlugin(value: unknown): value is Plugin {
  return (
    typeof value === "object" && value !== null && "name" in value && typeof value.name === "string"
  );
}

function flattenPlugins(plugins: readonly PluginOption[] | undefined): Plugin[] {
  const result: Plugin[] = [];
  const stack: PluginOption[] = [...(plugins ?? [])];

  while (stack.length > 0) {
    const plugin = stack.pop();
    if (!plugin) continue;
    if (Array.isArray(plugin)) {
      stack.push(...plugin);
      continue;
    }
    if (isNamedPlugin(plugin)) result.push(plugin);
  }

  return result;
}

async function resolvePlugins(plugins: readonly PluginOption[] | undefined): Promise<Plugin[]> {
  const result: Plugin[] = [];

  const visit = async (option: PluginOption | undefined): Promise<void> => {
    const resolved = await option;
    if (!resolved) return;
    if (Array.isArray(resolved)) {
      await Promise.all(resolved.map((entry) => visit(entry)));
      return;
    }
    if (isNamedPlugin(resolved)) result.push(resolved);
  };

  await Promise.all((plugins ?? []).map((entry) => visit(entry)));
  return result;
}

function hasExternalNitroPlugin(plugins: readonly Plugin[], ownNitro: WeakSet<object>): boolean {
  return plugins.some((plugin) => plugin.name.startsWith("nitro:") && !ownNitro.has(plugin));
}

function hasMetaFrameworkPlugin(plugins: readonly Plugin[]): boolean {
  return plugins.some((plugin) =>
    META_FRAMEWORK_PLUGIN_PREFIXES.some((prefix) => plugin.name.startsWith(prefix)),
  );
}

function hasExistingSsrInput(config: UserConfig): boolean {
  const ssrBuild = config.environments?.ssr?.build;
  return Boolean(
    config.build?.ssr || ssrBuild?.rolldownOptions?.input || ssrBuild?.rollupOptions?.input,
  );
}

export async function detectSiblingPlugins(
  config: UserConfig,
  ownNitro: WeakSet<object>,
): Promise<SiblingPluginFlags> {
  const plugins = await resolvePlugins(config.plugins);

  return {
    hasExternalNitro: hasExternalNitroPlugin(plugins, ownNitro),
    hasMetaFramework: hasMetaFrameworkPlugin(plugins),
    hasInertiaVite: plugins.some((plugin) => plugin.name === INERTIA_VITE_PLUGIN_NAME),
    hasSsrInput: hasExistingSsrInput(config),
  };
}

function shouldYieldSync(config: UserConfig, ownNitro: WeakSet<object>): boolean {
  if (config.build?.ssr) return true;
  const plugins = flattenPlugins(config.plugins);
  return hasExternalNitroPlugin(plugins, ownNitro) || hasMetaFrameworkPlugin(plugins);
}

// Mirrors Nitro's `_withCondition`: every hook (except `apply`, which has its own fast-path) no-ops while disabled.
function guardHooks(plugin: Plugin, enabled: () => boolean): void {
  const record = plugin as unknown as Record<string, unknown>;

  for (const [key, hook] of Object.entries(plugin)) {
    if (NON_HOOK_KEYS.has(key)) continue;

    if (typeof hook === "function") {
      const fn = hook as (this: unknown, ...args: unknown[]) => unknown;
      record[key] = function guardedHook(this: unknown, ...args: unknown[]) {
        return enabled() ? fn.apply(this, args) : undefined;
      };
    } else if (
      hook &&
      typeof hook === "object" &&
      "handler" in hook &&
      typeof hook.handler === "function"
    ) {
      const handler = hook.handler as (this: unknown, ...args: unknown[]) => unknown;
      record[key] = {
        ...hook,
        handler: function guardedHandler(this: unknown, ...args: unknown[]) {
          return enabled() ? handler.apply(this, args) : undefined;
        },
      };
    }
  }
}

export function wrapInternalNitro(
  nitroOptions: NitroPluginConfig | undefined,
  ownNitro: WeakSet<object>,
  isEnabled: () => boolean,
): Plugin[] {
  const wrapped: Plugin[] = [];

  for (const rawPlugin of nitro(nitroOptions)) {
    const plugin = rawPlugin as unknown as Plugin;
    const originalApply = plugin.apply;

    plugin.apply = function applyInternalNitro(config, env) {
      if (shouldYieldSync(config, ownNitro)) return false;
      if (typeof originalApply === "function") return originalApply.call(this, config, env);
      if (originalApply) return originalApply === env.command;
      return true;
    };

    guardHooks(plugin, isEnabled);
    ownNitro.add(plugin);
    wrapped.push(plugin);
  }

  return wrapped;
}
