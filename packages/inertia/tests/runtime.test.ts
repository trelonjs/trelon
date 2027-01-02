import { t } from "@trelon/router";
import { defineTrelon } from "@trelon/router/server";
import { describe, expect, it } from "vitest";

import {
  defineInertiaPlugin,
  inertia,
  render,
  type DefineInertiaPluginOptions,
  type ViteManifest,
} from "../src/index.js";

const MANIFEST: ViteManifest = {
  "index.html": {
    file: "assets/index.js",
    isEntry: true,
    css: ["assets/app.css"],
  },
  "src/pages/Home.tsx": {
    file: "assets/Home.js",
    isDynamicEntry: true,
    imports: ["index.html", "_shared.js"],
    css: ["assets/Home.css", "assets/app.css"],
  },
  "_shared.js": {
    file: "assets/shared.js",
    css: ["assets/shared.css"],
  },
};

const TEMPLATE =
  '<!doctype html><html><head><!--inertia-head--><link rel="stylesheet" href="/assets/app.css"></head><body><div id="app"></div></body></html>';

function createApp(options: DefineInertiaPluginOptions = {}, version?: () => string) {
  const home = t
    .get("/")
    .use(inertia({ version }))
    .handler(() => render("Home", { raw: "</script><img onerror=1>" }));
  return defineTrelon(
    { routes: { "/": { GET: home } } },
    { plugins: [defineInertiaPlugin(options)] },
  );
}

describe("defineInertiaPlugin", () => {
  it("renders SSR with transitive styles once, in dependency order", async () => {
    const app = createApp({
      template: TEMPLATE,
      manifest: MANIFEST,
      render: (page) => ({
        head: [`<title data-inertia="">${page.component}</title>`],
        body: '<div data-server-rendered="true" id="app"><h1>Hi</h1></div>',
      }),
    });
    const res = await app.request("/");
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toContain('<title data-inertia="">Home</title>');
    expect(html.match(/href="[^"]+"/g)).toEqual([
      'href="/assets/shared.css"',
      'href="/assets/Home.css"',
      'href="/assets/app.css"',
    ]);
    expect(html).toContain('data-server-rendered="true"');

    const mismatch = await app.request("/", {
      headers: { "x-inertia": "true", "x-inertia-version": "wrong" },
    });
    expect(mismatch.status).toBe(409);
  });

  it.each(["<div id='app'></div>", '<div id="app">\n</div>'])(
    "replaces the empty SSR root %s",
    async (marker) => {
      const app = createApp({
        template: TEMPLATE.replace('<div id="app"></div>', marker),
        render: () => ({ head: [], body: '<div id="app">Rendered</div>' }),
      });
      expect(await (await app.request("/")).text()).toContain(
        '<body><div id="app">Rendered</div></body>',
      );
    },
  );

  it("escapes CSR JSON and reevaluates the template and middleware version callbacks", async () => {
    let version = "one";
    const app = createApp(
      {
        template: () => TEMPLATE.replace("<head>", `<head><meta content="${version}">`),
        manifest: MANIFEST,
      },
      () => version,
    );
    const first = await (await app.request("/")).text();
    version = "two";
    const second = await (await app.request("/")).text();
    expect(first).toContain('content="one"');
    expect(first).toContain('"version":"one"');
    expect(second).toContain('content="two"');
    expect(second).toContain('"version":"two"');
    expect(first).not.toContain("</script><img");
    expect(first).toContain("\\u003c\\/script>\\u003cimg");
  });

  it("reads late Nitro assets and refreshes styles and version when the manifest changes", async () => {
    const app = createApp();
    const assets = Symbol.for("trelon.viteAssets");
    Object.assign(app, { [assets]: { template: TEMPLATE, manifest: MANIFEST } });
    const initial = await (await app.request("/")).text();
    expect(initial).toContain('href="/assets/Home.css"');
    expect(initial).toContain('<script data-page="app" type="application/json">');
    expect(await (await app.request("/")).text()).toBe(initial);

    const manifest = { "src/pages/Home.tsx": { file: "other.js", css: ["other.css"] } };
    Object.assign(app, { [assets]: { template: TEMPLATE, manifest, base: "/portal/" } });
    const next = await (await app.request("/")).text();
    expect(next).toContain('href="/portal/other.css"');
    expect(next).not.toContain('href="/assets/Home.css"');
    const version = initial.match(/"version":"([^"]+)"/)![1]!;
    expect(next).not.toContain(version);
  });

  it("uses the configured asset base with an explicit template and manifest", async () => {
    const app = createApp({ template: TEMPLATE, manifest: MANIFEST, assetBase: "/portal" });
    const html = await (await app.request("/")).text();
    expect(html).toContain('href="/portal/assets/Home.css"');
    expect(html).not.toContain('href="/assets/Home.css"');
  });

  it("uses an empty asset version without a manifest", async () => {
    const app = createApp({ template: TEMPLATE });
    const res = await app.request("/", { headers: { "x-inertia": "true" } });
    expect(res.status).toBe(200);
    expect((await res.json()).version).toBe("");
  });
});
