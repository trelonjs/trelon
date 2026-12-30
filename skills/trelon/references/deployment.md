# Deployment

Read when building for production, choosing a Nitro preset, writing a container or start script, or
deciding which deployment path applies to a fullstack project.

Trelon compiles to a Web Fetch `app`. `@trelon/plugin/vite` has two modes. **Standalone
(default):** plain `trelon()` wraps **Nitro 3** (`nitro/vite`) internally (bypassing H3 and rou3
while preserving Nitro presets, polyfills, shutdown hooks, cron runners,
`#nitro/virtual/public-assets`, and `#trelon/virtual/html-template`), emitting
`.output/server/index.mjs` and `.output/public/`; the default preset is `node-server`, and other
targets go via `trelon({ nitro: { preset: "bun" } })`. **Codegen-only (hybrid/fullstack):**
adding an explicit `nitro()` plugin or a fullstack meta-framework plugin disables internal Nitro
and stops forwarding its `nitro` option to your instance. With an explicit `nitro()` and no
`index.html`, meta-framework, `mode: "codegen"`, or existing `environments.ssr` input, Trelon
auto-registers `src/server.ts` (when it exists) as Nitro's `environments.ssr` service so Nitro
routes match first and unmatched requests fall through to Trelon. Otherwise it stays pure codegen +
watcher + HMR and you mount `app.fetch(request)` on an API route (e.g. `server/routes/api/[...].ts`
in Nitro, `src/routes/api/$.tsx` in TanStack Start). For Inertia / server-rendered HTML apps,
`spa: false` is inferred automatically from `"@inertiajs/vite"` or `"@trelon/inertia"` (omitting
`index.html` `404` fallback and enabling `build.manifest: true`).

---

## 1. Pick One Mode

| Mode                            | Produces                                              | How                                                                                                                                                                                                                                                  |
| :------------------------------ | :---------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Standalone (default)**        | A platform bundle in `.output/`                       | `plugins: [trelon()]` (or `trelon({ nitro: { preset } })` for non-default presets) — internal Nitro, default `node-server`                                                                                                                           |
| **Hybrid Nitro (codegen-only)** | A platform bundle from your Nitro instance            | `plugins: [trelon(), nitro()]`; without `index.html` / `mode: "codegen"` / custom `ssr` input, `src/server.ts` auto-mounts as `environments.ssr` (otherwise mount `app.fetch(request)` in `server/routes/api/[...].ts`); preset in `nitro.config.ts` |
| **Nitro-only**                  | A platform bundle in `.output/`                       | `nitro.config.ts` with `modules: [trelon()]` from `@trelon/plugin/nitro`                                                                                                                                                                             |
| **Fullstack framework**         | Pure codegen; API mounted as a route in the framework | The framework's own build and catch-all API route (e.g. TanStack Start's `src/routes/api/$.tsx`)                                                                                                                                                     |

---

## 2. Presets

```ts title="vite.config.ts"
import { trelon } from "@trelon/plugin/vite";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [trelon({ nitro: { preset: "cloudflare-module" } })] });
```

The default `node-server` preset needs no inline option — plain `trelon()` is the minimal
standalone config. An inline `preset` takes precedence over `NITRO_PRESET`, so
`NITRO_PRESET=cloudflare-module pnpm build` will not override a hard-coded preset; to override
per build via the environment, omit the inline preset or use
`trelon({ nitro: { preset: process.env.NITRO_PRESET ?? "node-server" } })`. If you install
`nitro` explicitly (hybrid codegen-only mode) or use `@trelon/plugin/nitro`, configure
`nitro.config.ts` on your own Nitro instance instead — Trelon does not forward its `nitro`
option to it.

| Preset              | Target                                       | Output                     | Run / deploy                           |
| :------------------ | :------------------------------------------- | :------------------------- | :------------------------------------- |
| `node-server`       | Node on Docker, Fly.io, Render, Railway, VPS | `.output/server/index.mjs` | `node .output/server/index.mjs`        |
| `node-cluster`      | Multi-core Node                              | `.output/server/index.mjs` | `node .output/server/index.mjs`        |
| `bun`               | Bun                                          | `.output/server/index.mjs` | `bun .output/server/index.mjs`         |
| `deno-server`       | Deno                                         | `.output/server/index.mjs` | `deno run -A .output/server/index.mjs` |
| `cloudflare-module` | Cloudflare Workers                           | `.output/server/index.mjs` | `npx wrangler deploy`                  |
| `vercel`            | Vercel                                       | `.output/`                 | `vercel deploy`                        |
| `netlify`           | Netlify                                      | `.output/`                 | `netlify deploy`                       |
| `aws-lambda`        | AWS Lambda                                   | `.output/server/index.mjs` | Zip / SAM / Serverless                 |

Prefer the `bun` preset over running `node-server` output on Bun: it targets Bun's native HTTP server
instead of the Node compatibility layer.

---

## 3. Node / Docker

The `node-server` preset listens on `PORT` (default `3000`).

```dockerfile title="Dockerfile"
FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
COPY --from=builder /app/.output .output
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
```

---

## 4. Cloudflare Workers

```jsonc title="wrangler.jsonc"
{
  "name": "my-trelon-api",
  "main": "./.output/server/index.mjs",
  "compatibility_date": "2026-08-01",
  "compatibility_flags": ["nodejs_compat"],
}
```

```bash
pnpm build && npx wrangler deploy
```

Express and Fastify hosts rely on Node HTTP APIs and cannot run on `workerd`. Use the Fetch-native hosts
(`hono`, `elysia`) or no host. Read secrets from platform bindings; a boot function that touches
`process.env` under a non-Node runtime without `nodejs_compat` fails with `process is not defined`.

---

## 5. Vercel, Netlify, AWS Lambda

Set the preset, then let the platform's own tooling deploy `.output/` — no `vercel.json` is required for
Vercel. For Lambda, the build emits a standard handler at `.output/server/index.mjs`; point the function
at `index.handler`.

---

## 6. Fullstack Projects

When Trelon is mounted inside Next.js, Nuxt, SvelteKit, React Router, or TanStack Start — or next
to an explicit `nitro()` plugin in a hybrid Nitro setup — `@trelon/plugin/vite` yields server
ownership to the framework or your Nitro instance (with an explicit `nitro()` and no `index.html`,
`mode: "codegen"`, meta-framework, or custom `ssr` input, `src/server.ts` auto-mounts as
`environments.ssr`; otherwise mount `app.fetch(request)` on the API route below, or
`server/routes/api/[...].ts` for a hybrid `nitro()` setup). Do not add a standalone `nitro.config.ts`
in fullstack projects; it competes with the framework's build.

| Framework          | API route file                        |
| :----------------- | :------------------------------------ |
| Next.js App Router | `src/app/api/[[...slug]]/route.ts`    |
| Nuxt               | `server/api/[...slug].ts`             |
| SvelteKit          | `src/routes/api/[...path]/+server.ts` |
| React Router       | `app/routes/api.ts`                   |
| TanStack Start     | `src/routes/api/$.tsx`                |

---

## 7. Post-Deploy Checklist

- **Health endpoint**: keep `health_.get.ts` (a root breakout, so it answers without auth) and make it
  touch a real dependency — a DB ping or cache read — so probes exercise the actual path.
- **Secrets**: read them once in `boot`; declare them in the platform dashboard, not the image.
- **Response validation**: `response.validate` is off in production by design and only applies to routes
  with `.returns()`. Validate inputs, not every outgoing byte.
- **Cookies**: `cookie({ secret })` works best with a stable secret of at least 32 random bytes per
  environment. Rotating it invalidates every signed cookie.
- **Manifest**: `routes.gen.ts` is generated at build time; if a deploy ships a stale one, routes 404
  while `tsc` still passes locally.

---

## Verify

1. `pnpm build` succeeds and `.output/server/index.mjs` exists (or the framework's own output does).
2. `node .output/server/index.mjs` then `curl -i localhost:3000/health` returns `200`.
3. A `POST` with an unauthenticated caller returns `401` — proving the guard survived the build.
4. The deployed environment serves `NODE_ENV=production`, so response validation is off and stack traces
   are not leaked.
