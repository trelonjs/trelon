# create-trelon

## 0.6.2

### Patch Changes

- 7c04623: Raise minimum supported Node.js engine version (`engines.node`) to `>=22.22.0` to align with Nitro 3.
- 7c04623: `@trelon/plugin/vite` now includes Nitro 3 out of the box, so API-only and Vite SPA apps only need `plugins: [trelon()]` (no separate `nitro()` plugin or `nitro.config.ts`). Pass preset overrides via `trelon({ nitro: { preset: "..." } })`. When you add your own `nitro()` plugin or a fullstack framework, Trelon steps back and lets it own the server (and ignores `trelon({ nitro })`). API-only apps with explicit `nitro()` mount `src/server.ts` automatically; apps with a frontend or fullstack framework mount `app.fetch(request)` on an API route.

  Removed the `standalone` option, non-Nitro Vite server plumbing, and the direct `srvx` dependency. Simplified `create-trelon` API-only and Vite SPA scaffolds to use built-in Nitro directly.

## 0.6.1

No changes in this release.

## 0.6.0

### Minor Changes

- f38924a: Holistic pre-1.0 server entry and plugin refactor:

  - **`@trelon/router`**: Replace the old `defineTrelon()` builder / `t.app()` / `createTrelonApp()` with `defineTrelon(manifest, options)` in `@trelon/router/server`. Infer `notFound`'s `ctx` directly from `options.context`, expose `$Infer` on `ContextDefinition` (removing `InferContext<T>`), expose `TRELON_BASE_PATH` on returned apps for wrapper dispatch without regex scanning, remove `mountNodeHost` / `mountFetchHost`, and remove `@trelon/router/server/serve`, `@trelon/router/server/serve/node`, and the `srvx` dependency (use `srvx` / `srvx/node` directly).
  - **`@trelon/cli`**: Emit pure route/layout data and type `routes.gen.ts` manifests (no app creation, no `trelon.ts` import, no `runtimePlugins` injection, no `AppContext` or `context.ts` import). Replace `app` / `serve` config options with `server` (apps with a context register `AppContext: typeof context.$Infer` via `declare module "@trelon/router"` in `src/server.ts`).
  - **`@trelon/openapi`**: Separate build-time and runtime configuration. Move `specPath`, `docsPath`, and `scalar` out of `@trelon/openapi/plugin` (removing `assertSerializableScalarOptions`), add `pathPrefix` and `hasOnError`, emit `.trelon/openapi.json` without generating `openapi.gen.ts`, and export `defineOpenApiPlugin()` directly from `@trelon/openapi` (removing the `@trelon/openapi/runtime` subpath).
  - **`@trelon/mcp`**: Remove `@trelon/mcp/plugin` and `@trelon/mcp/runtime`; export `defineMcpPlugin()` and `McpRegistrar` directly from `@trelon/mcp` to mount in `src/server.ts`, and move `@modelcontextprotocol/server` to `dependencies`.
  - **`@trelon/plugin`**: Standardize on a universal `src/server.ts` entry across Vite and Nitro (failing loudly in Vite/Nitro production builds when missing), remove `host.ts`, `readBasePath()`, and the `standalone` option, add `mode?: "auto" | "codegen"` (auto-detecting fullstack meta-frameworks like TanStack Start, Next.js, Nuxt, SvelteKit, and React Router to stay in pure codegen mode), emit `dist/server/index.mjs` (pure Fetch handler, no `.trelon/serve.ts` shim) for plain Vite API/SPA builds served with `srvx`, and register a lightweight `basePath`-scoped Nitro middleware handler without `#nitro/virtual/app` overrides.
  - **`create-trelon`**: Scaffold `src/server.ts` + `src/context.ts`, compose hosts directly inside `src/server.ts` (importing `toFetchHandler` from `srvx/node` and adding `srvx` for Node hosts), keep TanStack Start's `src/routes/api/$.tsx` forwarding to `src/server/server.ts`, and configure Vite SPAs cleanly with Nitro or `srvx`.

## 0.5.1

No changes in this release.

## 0.5.0

No changes in this release.

## 0.4.2

No changes in this release.

## 0.4.1

### Patch Changes

- a84d532: - Consolidated framework, host, database, and logger definitions into registry modules and trimmed redundant template helpers.

## 0.4.0

### Minor Changes

- f04b50a: First Trelon release: the framework has been renamed from Taser.js
  (`@taserjs/*`) to Trelon (`@trelon/*`). The runtime is now part of
  `@trelon/router` — `createTrelonApp` ships as `@trelon/router/server`, with
  `FastResponse`/`serve`/`mountFetchHost` at `@trelon/router/server/serve` and
  `mountNodeHost`/`toNodeHandler` at `@trelon/router/server/serve/node`.
  Generated manifests and plugin entries import the new subpaths, so apps only
  install `@trelon/router`.

  The error classes, reply helpers, stream helpers, and schema execution
  formerly in utils now live in `@trelon/router` (same public specifiers: root
  error exports, `@trelon/router/reply`, `@trelon/router/stream`). The
  route-path helpers and response-format wire values shared by `@trelon/router`,
  `@trelon/openapi`, and `@trelon/client` are internal and bundled into each.

  All packages are ESM-only and require Node.js >= 22; the former CommonJS
  builds are dropped (apps are bundled by Vite or Nitro even when legacy).

## 0.3.5

### Patch Changes

- a373b5a: Scaffold Vitest configuration, `vitest` devDependency, `test`/`test:watch` scripts, and a starter route test under `tests/` mirroring `serverDir`.

## 0.3.4

No changes in this release.

## 0.3.3

### Patch Changes

- 4654998: chore: update deps

## 0.3.2

No changes in this release.

## 0.3.1

### Patch Changes

- 7ddf99a: tweak: Playground for making route generation node independent

## 0.3.0

### Minor Changes

- 82a5bcb: feat: install the Trelon agent skill after scaffolding

  - Add `--skill` (alias `--install-skill`), enabled by default, and `--no-skill` to skip it. `--skip-install` only skips dependencies; the agent skill still installs.
  - After printing next steps, interactive mode asks once, then hands the terminal to the `skills add` CLI. Headless mode runs the non-interactive equivalent, pinned to the `trelon` skill.
  - Run the installer through the detected package manager (`npx`, `pnpm dlx`, `yarn dlx`, `bun x`) instead of a hardcoded `npx`.
  - Warn and continue when the skill install fails; the scaffold result is not affected. The `skills` CLI requires Node.js 22.20 or later.

- 82a5bcb: feat: Scaffold UI and fullstack projects, and stop choosing a runtime

  - New `--framework` option (and a "Base framework" prompt): `none` (API only), `tanstack-router`, `react-router`, `tanstack-start`, `nextjs`, `nuxt`, `sveltekit`, `vite`. UI projects run the framework's official generator and add Trelon on top (`src/server`, `/api` base path, a typed client in `src/api.ts`, and a config codemod).
  - `vite` runs `create-vite` with a TypeScript template picked through the new `--template` option or a "Vite template" prompt: `react` (default), `vue`, `svelte`, `solid` or `preact`. It replaces the earlier `vue` framework, which used `create-vue` with Vue Router.
  - Deployment is now a Nitro preset, `node-server` by default (shown as "None" in the prompt). The prompt also offers Cloudflare Workers, Vercel, Netlify and AWS Lambda; `--preset` accepts any Nitro preset. Every project installs Nitro, except Next.js, Nuxt, SvelteKit and React Router, which skip the question and deploy through their own adapter or Nitro preset.
  - Breaking: remove `--runtime`, the runtime prompt, the implied-runtime logic, and the generated `wrangler.jsonc` and platform-specific dev dependencies.
  - New `--host` option (`none`, `express`, `fastify`, `hono`, `elysia`) for API-only and Vite projects. It scaffolds `server.node.ts` or `server.ts` in the server directory, which Trelon falls through to for unmatched requests.
  - Database, logger and validator add-ons write under the project's server directory.
  - Print the exact `add` commands when `--skip-install` is used, and any config lines the codemod could not apply.

## 0.2.8

### Patch Changes

- 31995f1: refactor: Clean refactor of the dev tooling (cli, plugin, utils)

  - cli: drop the `formatting` option, always scaffold `trelon.ts`, replace `yargs`/`picocolors` with Node built-ins, export `watchRoutes`, ESM-only with a dedicated `dist/bin.js`.
  - plugin: split into focused modules, one `shouldRegenerate` check, one route watcher shared with the CLI, realpath-aware Vite invalidation (newly added routes are served without a restart), no package root export, remove `withTrelon` and `runNextTrelonGeneration`.
  - runtime: add `mountFetchHost` (`@trelon/runtime/serve`) and `mountNodeHost` (`@trelon/runtime/serve/node`), and re-export `toNodeHandler`.
  - utils: one typed-response core, shared header defaults, shared zero-trace error base, lazy 415 response, remove `validateStandardSchema`.

- f98ff9d: fix (client): remove trailing slash causing 404

## 0.2.7

### Patch Changes

- 9b61c25: perf: Runtime performance pass

  - Benchmark: replace the vitest bench with a node harness that runs against the built `dist` and reports paired Trelon/Hono ratios, with `bench:node`, `bench:check` (fails on a >25% ratio regression against `bench/baseline.json`) and `bench:update`
  - Cookies: rewrite the cookie jar on top of the request's `Cookie` header and a single flush of `Set-Cookie` headers instead of routing every read and write through Hono's `Context`. `cookies.get()` always reflects the request header and returns a copy. Cookie scenario went from ~2.1x to ~1.35x of Hono
  - Cookies: `cookie()` writes `Set-Cookie` to returned and thrown `Response`s and to the default error response (500, or 422 for validation failures). A custom `onError` owns its own cookies. Documented in the cookies guide
  - Cookies: `hono()` middleware adapter re-adds downstream cookies only when both sides have some, instead of merging on every `next()`
  - Query: add a single-pass query string parser that matches Hono's decoding (`+` as space, empty names skipped, `#` fragment stripped, repeated keys become arrays, `__proto__` ignored) and share one frozen empty object for requests without a query string
  - Validation: report failures as a result instead of throwing on routes without middleware, so the 422 rejection no longer pays for an exception unwind. Invalid-body requests went from ~1.35x to ~1.05x of Hono. `ValidationError` is still thrown to middleware that wraps `next()`
  - Validation: stages that validate a subset keep the input later stages need. Each stage writes back its validated values merged over the original `params`, `query` and `body`
  - Pipeline: remove redundant promise hops from dispatch, `next`, `next.provide` and middleware execution, and build handler arguments only after validation. Middleware routes are 0.3 to 1.0 us faster
  - Context: create the boot promise once and reuse it, with a shared resolved result for apps without a boot
  - Prune dead code: unreachable branches in the pipeline, body parsing, `hono()` response handling and env detection, plus unused internal helpers
  - Remove unused exports: `mergeResponseCookies` from `@trelon/utils`, the unused `Extract*FromLayout` and `ExtractServices/StateFromMiddleware` type helpers from `@trelon/router`, and the unused type re-exports from `@trelon/runtime`. Internal helpers (`isStandardSchema`, `JsonResponse`, `createReply`, `createTypedResponse`) are removed or made module-private
  - Remove `LayoutBuilder.schemas` and `LayoutDefinition.schemas`. Layout schemas already travel as a schema middleware in `middlewares`, so validation behavior is unchanged
  - Export `executeSchema` from `@trelon/utils`

## 0.2.6

### Patch Changes

- d7d2985: feat: Optional Path Params Support
  fix: Optimize router types and builder immutability

## 0.2.5

### Patch Changes

- ff53de8: Remove Duplicate and Unused Exports, use standard json in scaffold

## 0.2.4

### Patch Changes

- 66b4561: Smart Merge State, Service and Strict Return Types

## 0.2.3

### Patch Changes

- 6333a73: feat: Support Breakout Segment Routing

## 0.2.2

### Patch Changes

- c5fe1b6: Fix Vite Watch & HMR Create / Delete Routes

## 0.2.1

### Patch Changes

- 4516b29: Plugin & Runtime Fixes and Improvements

## 0.2.0

### Minor Changes

- 06b544f: 0.2.0: Architectural Rewrite

  - Refactored the entire routing system to be more modular and flexible.
  - Renamed packages to be more consistent and descriptive.
  - Segregated ctx and state into request, state, and context facets.
  - Trelon is now a Router-Only package and can have many runtimes.
  - It is not trying to be a Backend Framework beyond the scope of the router.

## 0.1.12

### Patch Changes

- 0cf6eaa: fix: Windows Posix Path Resolve Error

## 0.1.11

### Patch Changes

- e07eeb0: fix: Deterministic CLI Generate Command

## 0.1.10

### Patch Changes

- d35ce2f: feat: Performance improment and minor fixes

## 0.1.9

### Patch Changes

- 70cf32a: fix: Layout tree relationship
  feat: Added skills, install via `npx skills add trelonjs/trelon`

## 0.1.8

### Patch Changes

- e4aa72d: fix: Layout Type Inference Cyclic Reference Issue

## 0.1.7

### Patch Changes

- c31d57a: feat: Strict handler middleware registration
  feat: Add `QUERY` http handler

## 0.1.6

### Patch Changes

- 8ff9b40: fix: State inference from stateless middlewares from layout

## 0.1.5

### Patch Changes

- 80b24e4: feat: Unified Fluent Architecture

  - Should reduce friction of adoption, ambient types for everything, less manual setup
  - All trelon routes and app now explicitly export default instead of named export
  - Avoid mistakes of inferring context from Route named export
  - Clear difference between layout and middleware
  - Fluent middleware syntax with validation only pattern
  - Client supports multiple service instances
  - Better docs

## 0.1.4

### Patch Changes

- 90091a4: feat: Performance Improvements in watcher and router
  feat: Consistent middleware fluent API
  feat: Short middleware syntax with `.use(callback)`
  remove: Unnecessary defineHandler API
  fix: `stream.file()` path traversal protection

## 0.1.3

### Patch Changes

- 73bd632: fix: Next.js dev phase detection and add auto-scaffolding for new
  routes

## 0.1.2

### Patch Changes

- bcea945: fix: Next.js Plugin

## 0.1.1

### Patch Changes

- e5609c2: Minor fixes and Feature Additions

## 0.1.0

### Minor Changes

- b5eab15: Fluent API, Nitro Deployments, Vite Base. All New Trelon

## 0.0.6

### Patch Changes

- fa0f18c: feat: Perf Improvements and Web Standard Response

## 0.0.5

### Patch Changes

- a0c7c58: feat: Additional Replies and Scoped Middlewares

## 0.0.4

### Patch Changes

- c6790d4: Generator Fixes & Performance Improvements with Rou3 Matcher

## 0.0.3

### Patch Changes

- e7b55e9: Additional Runtime and Project Types

## 0.0.2

### Patch Changes

- c8d2b57: Create trelon fix and bundle size optimization

## 0.0.1

### Patch Changes

- ae450cf: Fix Internal var exposure and add validator picker while create
  trelon project
