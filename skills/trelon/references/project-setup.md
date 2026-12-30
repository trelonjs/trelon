# Project Setup & Configuration

Read when scaffolding a project, adding Trelon to an existing app by hand, configuring
`trelon.config.ts`, or wiring dev/build/typecheck scripts.

---

## 1. Scaffold

```bash
pnpm create trelon@latest my-api
```

Non-interactive (CI, agents, reproducible bug reports):

```bash
pnpm create trelon@latest my-api \
  --framework none \
  --preset node-server \
  --validator zod \
  --db drizzle \
  --driver postgres \
  --logger pino \
  -y
```

| Flag              | Values                                                                                             | Default       | Notes                                                                       |
| :---------------- | :------------------------------------------------------------------------------------------------- | :------------ | :-------------------------------------------------------------------------- |
| `-f, --framework` | `none`, `vite`, `nextjs`, `nuxt`, `sveltekit`, `react-router`, `tanstack-start`, `tanstack-router` | prompted      | `none` is a standalone API                                                  |
| `-t, --template`  | `react`, `vue`, `svelte`, `solid`, `preact`                                                        | prompted      | Only for `--framework vite`                                                 |
| `-p, --preset`    | `node-server`, `cloudflare-module`, `vercel`, `netlify`, `aws-lambda`, any Nitro preset            | `node-server` | Nitro target; interactive prompt labels `node-server` as **None (Node.js)** |
| `--host`          | `none`, `express`, `fastify`, `hono`, `elysia`                                                     | `none`        | Host pass-through entry; API-only and Vite projects                         |
| `-v, --validator` | `zod`, `valibot`, `arktype`, `none`                                                                | `none`        | Standard Schema library plus a sample schema                                |
| `--db`            | `drizzle`, `prisma`, `kysely`, `none`                                                              | `none`        | Writes a client module and starter schema, wired into boot                  |
| `--driver`        | `sqlite`, `postgres`, `mysql`                                                                      | `sqlite`      | Database driver used by the `--db` addon                                    |
| `-l, --logger`    | `pino`, `winston`, `none`                                                                          | `none`        | Wired into `ctx.logger`                                                     |
| `--skill`         | boolean                                                                                            | `true`        | Installs the agent skill; `--no-skill` skips it                             |
| `--skip-install`  | boolean                                                                                            | `false`       | Skips dependency install, not the skill                                     |
| `-y, --yes`       | boolean                                                                                            | `false`       | Accept defaults for anything unset                                          |

`--yes` never blocks, but an omitted flag falls back to a default rather than prompting. Pin every flag
that matters if a scaffold must be reproducible.

---

## 2. Generated Layouts

**API-only** (`--framework none`):

```text
my-api/
├── trelon.config.ts        # serverDir / routesDir / outputDir / server
├── vite.config.ts           # trelon() (built-in Nitro 3; preset overrides go in trelon({ nitro }))
├── tsconfig.json
└── src/
    ├── server.ts            # export default defineTrelon(routeManifest, { context }) + AppContext augmentation
    ├── context.ts           # createContext({ boot, request })
    ├── routes/
    │   ├── index.get.ts
    │   └── $.ts
    └── .trelon/routes.gen.ts   # generated; git-ignored
```

**Fullstack & SPAs** (`nextjs`, `tanstack-start`, `tanstack-router`, `vite`, `sveltekit`, `react-router`):
server code lives in `src/server` with `serverDir: "src/server"` (`"app/server"` for React Router).

**Nuxt**: `serverDir: "api"`, because Nuxt owns `server/` and `app/`.

---

## 3. Configuration Files

```ts title="trelon.config.ts"
import { defineConfig } from "@trelon/cli";

export default defineConfig({
  serverDir: "src", // relative to the project root
  routesDir: "routes", // relative to serverDir
  outputDir: ".trelon", // relative to serverDir
  server: "server.ts", // relative to serverDir
  // extension: true, // true (".js"), false (Next.js/extensionless), or a custom string
});
```

The CLI and every bundler plugin read this one file, so route discovery behaves identically in dev,
build, and CI. Change paths here — never in plugin options. URL prefixes belong in
`defineTrelon(routeManifest, { basePath: "/api" })`.

```ts title="vite.config.ts"
import { trelon } from "@trelon/plugin/vite";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [trelon()] });
```

Two modes. **Standalone (default):** plain `trelon()` wraps Nitro 3 internally (default preset
`node-server`, so no option needed); pass other targets via
`trelon({ nitro: { preset: "cloudflare-module" } })` (no separate `nitro.config.ts` or `nitro()`
plugin needed). An inline `preset` takes precedence over `NITRO_PRESET`, so to override per build
via the environment omit the inline preset or use
`trelon({ nitro: { preset: process.env.NITRO_PRESET ?? "node-server" } })`.
**Hybrid Nitro (codegen-only):** if you install `nitro` explicitly and add `nitro()` to
`vite.config.ts` (in either order), `trelon()` yields server ownership to it and does not
forward its `nitro` option; set the preset in `nitro.config.ts`. Without `index.html`,
`mode: "codegen"`, a meta-framework, or an existing `environments.ssr` input, `src/server.ts`
(when it exists) auto-mounts as Nitro's `environments.ssr` service so Nitro routes match first
and unmatched requests fall through to Trelon. Otherwise mount `app.fetch(request)` in
`server/routes/api/[...].ts`:

```ts title="vite.config.ts"
import { trelon } from "@trelon/plugin/vite";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [trelon(), nitro()] });
```

A minimal `tsconfig.json` — the `.trelon` glob is mandatory, or `ctx` and `state` degrade to `{}`:

```json title="tsconfig.json"
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "skipLibCheck": true,
    "noEmit": true
  },
  "include": ["src/**/*", "src/.trelon/**/*", "trelon.config.ts", "vite.config.ts"]
}
```

Use `.js` extensions on relative imports inside server code (`import { context } from "./context.js"`),
because the generated manifest is ESM.

---

## 4. CI Scripts

`routes.gen.ts` is generated and git-ignored, so a clean checkout has no manifest. Generate before
typechecking, and do it in a `pretypecheck` hook so nobody can forget:

```json title="package.json"
{
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "start": "node .output/server/index.mjs",
    "pretypecheck": "trelon generate",
    "typecheck": "tsc --noEmit -p tsconfig.json",
    "test": "trelon generate && vitest run"
  }
}
```

The CI gate for this repo's shape is `trelon generate && tsc --noEmit && vitest run`. Because
`@trelon/plugin/vite` wraps Nitro 3 internally, `vite build` emits `.output/server/index.mjs` (run
with `node .output/server/index.mjs`, or `bun .output/server/index.mjs` with
`trelon({ nitro: { preset: "bun" } })`).

---

## 5. Manual Installation

```bash
pnpm add @trelon/router zod
pnpm add -D @trelon/cli @trelon/plugin vite typescript
```

Add `@trelon/client` when a frontend in the same repo calls the API, and `nitro` (dev) when you need a
platform build. `hono` arrives as a dependency of `@trelon/router`; do not install it directly.

Then create, in order: `trelon.config.ts`, `vite.config.ts`, `tsconfig.json` (with `.trelon` included),
`src/context.ts`, `src/server.ts`, and a first route.

---

## 6. `trelon generate`

```bash
trelon generate                  # write the manifest once
trelon generate --watch          # watch routes and scaffold empty files
trelon generate -c trelon.config.ts
```

`--watch` also fills empty route/layout files with the matching builder boilerplate, which is what makes
"create an empty file" a valid workflow. Without it, the CLI only reports mismatches.

---

## Verify

1. `trelon generate` exits clean (no collisions, no path mismatches).
2. `${serverDir}/.trelon/routes.gen.ts` exports pure `routeManifest`, `RouteManifest`, `AppManifest`, and ambient `RouterRegister` route/layout types (`LayoutTree`, `LayoutHierarchy`, `RouteByPathMethod`, `RoutePath`) — no `app` or `AppContext` export.
3. `${serverDir}/server.ts` default-exports `defineTrelon(routeManifest, { ... })` and registers `AppContext: typeof context.$Infer` via `declare module "@trelon/router"` when using a context.
4. `tsc --noEmit` passes; `ctx.db` and `state.user` autocomplete in a handler.
5. `pnpm dev` serves a route over HTTP, and `basePath` (if set) prefixes it.
