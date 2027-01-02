import type { TrelonRuntimePlugin } from "@trelon/router/server";

import { escapeJsonForHtml, stringifyPage } from "./json.js";
import { INERTIA_RUNTIME_KEY, type InertiaEnv, type InertiaRuntimeAdapter } from "./middleware.js";
import type { InertiaPageObject, InertiaSsrResult, ViteManifest } from "./types.js";

const TRELON_VITE_ASSETS = Symbol.for("trelon.viteAssets");

interface AttachedViteAssets {
  readonly base?: string | undefined;
  readonly template?: string | undefined;
  readonly manifest?: ViteManifest | undefined;
}

type HtmlTemplateSource = string | (() => string | Promise<string>);

export interface DefineInertiaPluginOptions {
  /** HTML template override. Auto-injected by `@trelon/plugin/vite` when `index.html` exists. */
  readonly template?: HtmlTemplateSource | undefined;
  /** Vite client manifest override. Auto-injected by `@trelon/plugin/vite` in production builds. */
  readonly manifest?: ViteManifest | undefined;
  /** Public Vite base URL for page styles. Defaults to the app's Vite base or `"/"`. */
  readonly assetBase?: string | undefined;
  /** Base path prefix of page files in the Vite manifest (default `"src/pages"`). */
  readonly pagesDir?: string | undefined;
  /** Enable SSR with a renderer returning `{ head, body }` (e.g. from `@inertiajs/react`'s `createInertiaApp`). */
  readonly render?:
    | ((page: InertiaPageObject) => InertiaSsrResult | Promise<InertiaSsrResult>)
    | undefined;
  /** Root element id used for `<div id="...">` and `data-page="..."` (default `"app"`). */
  readonly rootId?: string | undefined;
}

const PAGE_EXTENSIONS = [".tsx", ".jsx", ".vue", ".svelte"] as const;

function hashManifest(manifest: ViteManifest | undefined): string {
  if (!manifest || Object.keys(manifest).length === 0) return "";
  const input = JSON.stringify(manifest);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ code, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

function collectCss(manifest: ViteManifest, key: string): Set<string> {
  const seen = new Set<string>();
  const styles = new Set<string>();

  function visit(id: string) {
    const chunk = manifest[id];
    if (!chunk || seen.has(id)) return;
    seen.add(id);
    chunk.imports?.forEach(visit);
    chunk.css?.forEach((href) => styles.add(href));
  }

  visit(key);
  return styles;
}

function pageStyles(manifest: ViteManifest, dir: string, base = "/") {
  const prefix = base && !base.endsWith("/") ? base + "/" : base;
  const entry = collectCss(manifest, "index.html");
  const cache = new Map<string, string>();

  return (component: string) => {
    const cached = cache.get(component);
    if (cached !== undefined) return cached;

    const key = PAGE_EXTENSIONS.map((ext) => `${dir}/${component}${ext}`).find(
      (id) => id in manifest,
    );
    if (!key) return "";

    const tags = [...collectCss(manifest, key)]
      .filter((href) => !entry.has(href))
      .map(
        (href) =>
          `<link rel="stylesheet" crossorigin href="${href.startsWith("/") ? href : prefix + href}">`,
      )
      .join("\n    ");
    cache.set(component, tags);
    return tags;
  };
}

function injectHead(template: string, headHtml: string): string {
  const placeholder = "<!--inertia-head-->";
  if (template.includes(placeholder)) {
    return template.replace(placeholder, () => headHtml);
  }
  if (!headHtml) return template;
  return template.replace("</head>", () => `${headHtml}\n  </head>`);
}

function injectBody(template: string, marker: RegExp, bodyHtml: string): string {
  if (marker.test(template)) {
    return template.replace(marker, () => bodyHtml);
  }
  return template.replace("</body>", () => `${bodyHtml}\n  </body>`);
}

export function defineInertiaPlugin(options: DefineInertiaPluginOptions = {}): TrelonRuntimePlugin {
  const pagesDir = (options.pagesDir ?? "src/pages").replace(/^\/+|\/+$/g, "");
  const rootId = options.rootId ?? "app";
  const escapedId = rootId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const root = new RegExp(String.raw`<div\b[^>]*?\sid\s*=\s*(["'])${escapedId}\1[^>]*>\s*</div>`);
  const { render } = options;

  return {
    name: "@trelon/inertia",
    mount(app, { basePath }) {
      // Nitro attaches the assets after defineTrelon has mounted its plugins.
      const server: typeof app & { [TRELON_VITE_ASSETS]?: AttachedViteAssets } = app;
      let manifest: ViteManifest | undefined;
      let version: string | undefined;
      let styles: ReturnType<typeof pageStyles> | undefined;

      function resolveManifest() {
        const current = options.manifest ?? server[TRELON_VITE_ASSETS]?.manifest;
        if (manifest !== current) {
          manifest = current;
          version = undefined;
          styles = undefined;
        }
        return manifest;
      }

      const runtime: InertiaRuntimeAdapter = {
        basePath,
        version() {
          const current = resolveManifest();
          return (version ??= hashManifest(current));
        },
        async renderHtml(page) {
          const source = options.template ?? server[TRELON_VITE_ASSETS]?.template;
          if (source === undefined) {
            throw new Error(
              "[trelon/inertia] Missing HTML template. Add index.html or pass `template` to defineInertiaPlugin().",
            );
          }
          const template = typeof source === "function" ? await source() : source;
          const current = resolveManifest();
          if (current) {
            const base = options.assetBase ?? server[TRELON_VITE_ASSETS]?.base;
            styles ??= pageStyles(current, pagesDir, base);
          }
          const css = styles?.(page.component) ?? "";
          const ssr = render ? await render(page) : undefined;
          const head = ssr ? [...ssr.head, css].filter(Boolean).join("\n    ") : css;
          const body =
            ssr?.body ??
            `<script data-page="${rootId}" type="application/json">${escapeJsonForHtml(stringifyPage(page))}</script><div id="${rootId}"></div>`;
          return injectBody(injectHead(template, head), root, body);
        },
      };

      app.use<InertiaEnv>((c, next) => {
        c.set(INERTIA_RUNTIME_KEY, runtime);
        return next();
      });
    },
  };
}
