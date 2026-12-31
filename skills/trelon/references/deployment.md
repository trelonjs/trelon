# Deployment

Read when building for production, choosing a Nitro preset, writing a Dockerfile, or deploying a
Trelon project inside a framework.

---

## Modes

| Mode              | When                                  | Setup                                                                                                                                                                       |
| :---------------- | :------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Standalone**    | API-only or Vite SPA (default)        | `plugins: [trelon()]` — emits `.output/server/index.mjs` (default preset: `node-server`)                                                                                    |
| **Custom Nitro**  | User needs `nitro.config.ts` / routes | `plugins: [trelon(), nitro()]`; set `serverDir: "server"` and preset in `nitro.config.ts` (API-only auto-mounts; apps with `index.html` mount `server/routes/api/[...].ts`) |
| **Nitro-only**    | Nitro project without Vite            | `nitro.config.ts` with `modules: [trelon()]` from `@trelon/plugin/nitro`                                                                                                    |
| **Fullstack app** | Next.js, Nuxt, SvelteKit, RR, Start   | Framework owns dev/build/deploy; mount `app.fetch(request)` on its API route                                                                                                |

---

## Presets

Default `node-server` needs no option. For another target, pass it to `trelon()`:

```ts title="vite.config.ts"
import { trelon } from "@trelon/plugin/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [trelon({ nitro: { preset: "cloudflare-module" } })],
});
```

Rule: an inline `preset` beats `NITRO_PRESET`. To override per build from the environment, omit
`preset` or use `process.env.NITRO_PRESET ?? "node-server"`.

When an explicit `nitro()` plugin is present, Trelon ignores `trelon({ nitro })` — put the preset
in `nitro.config.ts`.

| Preset              | Target             | Output                     | Run / Deploy                           |
| :------------------ | :----------------- | :------------------------- | :------------------------------------- |
| `node-server`       | Node.js (default)  | `.output/server/index.mjs` | `node .output/server/index.mjs`        |
| `node-cluster`      | Multi-core Node.js | `.output/server/index.mjs` | `node .output/server/index.mjs`        |
| `bun`               | Bun                | `.output/server/index.mjs` | `bun .output/server/index.mjs`         |
| `deno-server`       | Deno               | `.output/server/index.mjs` | `deno run -A .output/server/index.mjs` |
| `cloudflare-module` | Cloudflare Workers | `.output/server/index.mjs` | `npx wrangler deploy`                  |
| `vercel`            | Vercel             | `.vercel/output`           | `vercel deploy`                        |
| `aws-lambda`        | AWS Lambda         | `.output/server/index.mjs` | Handler: `index.handler`               |
| `netlify`           | Netlify            | `.netlify/v1/functions`    | `netlify deploy`                       |

---

## Node / Docker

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

## Cloudflare Workers

```jsonc title="wrangler.jsonc"
{
  "name": "my-trelon-api",
  "main": "./.output/server/index.mjs",
  "compatibility_date": "2026-08-01",
  "compatibility_flags": ["nodejs_compat"],
}
```

- Express and Fastify require Node HTTP APIs — do not use them on `cloudflare-module`. Use Hono,
  Elysia, or no host.
- Read secrets from platform bindings, not `process.env` without `nodejs_compat`.

---

## Fullstack API Routes

Never add a standalone `nitro.config.ts` to fullstack framework projects.

| Framework          | API route file                        |
| :----------------- | :------------------------------------ |
| Next.js App Router | `src/app/api/[[...slug]]/route.ts`    |
| Nuxt               | `server/api/[...slug].ts`             |
| SvelteKit          | `src/routes/api/[...path]/+server.ts` |
| React Router       | `app/routes/api.ts`                   |
| TanStack Start     | `src/routes/api/$.tsx`                |

---

## Verify

1. `pnpm build` emits `.output/server/index.mjs` (or `.vercel/output` / `.netlify/v1/functions` / the framework's output).
2. On Node, run `node .output/server/index.mjs` and confirm `curl -i localhost:3000/health` returns `200`.
3. Unauthenticated `POST` to a protected route returns `401`.
4. `NODE_ENV=production` is set in production.
