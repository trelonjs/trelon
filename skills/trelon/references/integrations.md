# Framework & Host Integrations

Read when mounting a Trelon API inside a fullstack framework (Next.js, TanStack Start, React Router,
Nuxt, SvelteKit, Vite SPA) or in front of an existing Express, Fastify, Hono, or Elysia server.

Two shapes, one rule:

- **Inside a fullstack framework**: Trelon owns a URL prefix (`basePath: "/api"`) and the framework
  forwards that prefix to `app.fetch(request)`. `@trelon/plugin/vite` auto-detects meta-frameworks
  (or pass `mode: "codegen"`) and stays in pure codegen mode without touching dev, SSR, build,
  preview, or Nitro.
- **In front of an existing server**: Trelon answers the routes it knows and forwards everything else to
  the host, so you can migrate endpoint by endpoint.

`trelon()` goes first in the Vite plugin array; the framework's plugin or `nitro()` follows it, so the
compiled Trelon app is what they wrap.

---

## 1. Next.js (App Router)

```ts title="next.config.ts"
import { createTrelon } from "@trelon/plugin/next";
import type { NextConfig } from "next";

const withTrelon = createTrelon();
const nextConfig: NextConfig = {};

export default withTrelon(nextConfig);
```

```ts title="src/server/server.ts"
import { defineTrelon } from "@trelon/router/server";

import { routeManifest } from "./.trelon/routes.gen";
import { context } from "./context";

export default defineTrelon(routeManifest, { basePath: "/api", context });
```

```ts title="src/app/api/[[...slug]]/route.ts"
import app from "@/server/server";

const handler = (req: Request) => app.fetch(req);

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
export const OPTIONS = handler;
```

```ts title="src/client.ts"
import { createClient } from "@trelon/client";

import type { AppManifest } from "@/server/.trelon/routes.gen";

export const api = createClient<AppManifest>({ baseUrl: "/api" });
```

---

## 2. TanStack Start

```ts title="vite.config.ts"
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { trelon } from "@trelon/plugin/vite";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [trelon(), tanstackStart()] });
```

```tsx title="src/routes/api/$.tsx"
import { createFileRoute } from "@tanstack/react-router";

import app from "../../server/server.js";

export const Route = createFileRoute("/api/$")({
  server: {
    handlers: {
      ANY: ({ request }) => app.fetch(request),
    },
  },
});
```

`ANY` forwards every verb, including `PATCH` and `DELETE`, which a `GET`-only handler silently drops.

---

## 3. React Router (framework mode)

```ts title="vite.config.ts"
import { reactRouter } from "@react-router/dev/vite";
import { trelon } from "@trelon/plugin/vite";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [trelon(), reactRouter()] });
```

```ts title="app/routes/api.ts"
import app from "../server/server.js";
import type { Route } from "./+types/api";

export const loader = ({ request }: Route.LoaderArgs) => app.fetch(request);
export const action = ({ request }: Route.ActionArgs) => app.fetch(request);
```

```ts title="app/routes.ts"
import { type RouteConfig, route } from "@react-router/dev/routes";

export default [route("api/*", "routes/api.ts")] satisfies RouteConfig;
```

`loader` covers `GET`, `action` covers the mutating verbs.

---

## 4. Nuxt

Nuxt owns `server/` and `app/`, so Trelon lives under `api/`:

```ts title="trelon.config.ts"
import { defineConfig } from "@trelon/cli";

export default defineConfig({ serverDir: "api" });
```

```ts title="nuxt.config.ts"
import { trelon } from "@trelon/plugin/vite";

export default defineNuxtConfig({
  vite: { plugins: [trelon({ cwd: process.cwd() })] },
});
```

```ts title="server/api/[...slug].ts"
import { fromWebHandler } from "h3";

import app from "../../api/server";

export default fromWebHandler((request) => app.fetch(request));
```

```ts title="server/api/index.ts"
export { default } from "./[...slug]";
```

The second file is required: a splat route does not match bare `/api`.

---

## 5. SvelteKit

```ts title="vite.config.ts"
import { sveltekit } from "@sveltejs/kit/vite";
import { trelon } from "@trelon/plugin/vite";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [trelon(), sveltekit()] });
```

```ts title="src/routes/api/[...path]/+server.ts"
import app from "../../../server/server";
import type { RequestHandler } from "./$types";

const handle: RequestHandler = ({ request }) => app.fetch(request);

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
```

---

## 6. Vite SPA

The API and the SPA share one Vite dev server, backed by `@trelon/plugin/vite`'s internal Nitro 3:

```ts title="vite.config.ts"
import { trelon } from "@trelon/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [trelon(), react()],
});
```

`vite build` emits `.output/public/` and `.output/server/index.mjs` (standalone mode: Trelon
wraps Nitro 3 internally, bypassing H3 and rou3, with automatic SPA fallback for `index.html`).
Start in production with:

```bash
node .output/server/index.mjs
```

Pass Nitro overrides in standalone mode via `trelon({ nitro: { preset: "bun" } })`. Adding an
explicit `nitro()` plugin instead switches `trelon()` to codegen-only mode (it is not forwarded
your options and does not activate internal Nitro), so your Nitro owns the server and you mount
`app.fetch(request)` in `server/routes/api/[...].ts`:

```ts title="vite.config.ts"
import { trelon } from "@trelon/plugin/vite";
import react from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [trelon(), react(), nitro()],
});
```

Trelon reads `basePath` from `defineTrelon(..., { basePath })` (`TRELON_BASE_PATH`) automatically. In standalone mode (the default, plain `trelon()`), it overrides `#nitro/virtual/app` and `#nitro/virtual/routing` to bypass H3 and rou3 while preserving Nitro presets, polyfills, shutdown hooks, cron runners, and `#trelon/virtual/html-template`. In codegen-only mode — auto-detected from an explicit `nitro()` or a fullstack plugin (`tanstack-start`, `react-router`, `vite-plugin-sveltekit`, `nuxt:`, `astro:`, `solid-start`), from `build.ssr`, or via `mode: "codegen"` — it never activates internal Nitro. With an explicit `nitro()` and no `index.html`, meta-framework, `mode: "codegen"`, or existing `environments.ssr` input, it auto-registers `src/server.ts` (your configured `server` entry, when it exists) as Nitro's `environments.ssr` service; otherwise (including Vite SPA with `index.html` and TanStack Start's `src/routes/api/$.tsx`), it stays pure codegen + watcher + HMR and the external Nitro/framework owns the mount.

---

## 7. Host Pass-Through

Compose an existing server framework directly inside `src/server.ts` alongside `defineTrelon`:

```ts title="src/server.ts (Hono)"
import { defineTrelon } from "@trelon/router/server";
import { Hono } from "hono";

import { routeManifest } from "./.trelon/routes.gen.js";
import { context } from "./context.js";

const api = defineTrelon(routeManifest, { basePath: "/api", context });
const host = new Hono();

host.get("/legacy/health", (c) => c.json({ host: "hono" }));
host.all("/api", (c) => api.fetch(c.req.raw));
host.all("/api/*", (c) => api.fetch(c.req.raw));

export default host;
```

```ts title="src/server.ts (Express)"
import type { IncomingMessage, ServerResponse } from "node:http";

import { defineTrelon } from "@trelon/router/server";
import express from "express";
import { toFetchHandler } from "srvx/node";

import { routeManifest } from "./.trelon/routes.gen.js";
import { context } from "./context.js";

const api = defineTrelon(routeManifest, { basePath: "/api", context });
const host = express();
host.use(express.json());
host.get("/legacy/health", (_req, res) => res.json({ host: "express" }));

const hostFetch = toFetchHandler((request: IncomingMessage, response: ServerResponse) =>
  host(request, response),
);

export default {
  fetch(request: Request) {
    const pathname = new URL(request.url).pathname;
    if (pathname === "/api" || pathname.startsWith("/api/")) return api.fetch(request);
    return hostFetch(request);
  },
};
```

For Fastify, call `await host.ready()` and pass `host.routing` to `toFetchHandler(host.routing)`.

Migration order that keeps production stable: compose the host in `src/server.ts`, move new endpoints into `routes/`
first, translate `app.use("/admin", auth)` into `src/routes/admin.ts`, then remove the host wrapper when the
last legacy route is gone. See [migration.md](migration.md).

Node hosts (Express, Fastify) cannot run on `cloudflare-module`; use `node-server` or a Fetch-native
host for edge targets.

---

## 8. Client Base URL

The client needs the same prefix the framework mounts:

| Mount                  | `baseUrl`                                                  |
| :--------------------- | :--------------------------------------------------------- |
| Standalone server      | `"http://localhost:3000"` in dev, or `""` when same-origin |
| Framework under `/api` | `"/api"`                                                   |

Server Components on the same host need an absolute URL, or should call the service layer directly.

---

## Verify

1. `pnpm dev` and request a Trelon route through the framework's prefix: `curl -i localhost:3000/api/health`.
2. `tsc --noEmit`: the client's `AppManifest` import resolves from the server directory.
3. A method other than `GET` reaches the API (`curl -X POST`), proving the mount forwards all verbs.
4. With pass-through enabled, a legacy path still answers from the host app.
