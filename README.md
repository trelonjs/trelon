<p align="center">
  <a href="https://trelon.dev">
    <img src="https://raw.githubusercontent.com/trelonjs/trelon/refs/heads/main/docs/src/assets/logo.svg" alt="Trelon" width="210" />
  </a>
</p>

<h3 align="center">Type-safe, file-based REST APIs, compiled to standard Hono.</h3>

<p align="center">
  Trelon brings TanStack Router's filesystem mental model to your backend.<br />
  Folder layouts cascade typed <code>state</code> into child routes, branch-scoped middleware is enforced by
  <code>tsc</code>, and <code>@trelon/client</code> infers every request and response with zero casts or OpenAPI codegen.
</p>

<p align="center">
  <a href="https://play.trelon.dev"><strong>▶ Try the Playground</strong></a>
  &nbsp;·&nbsp;
  <a href="https://trelon.dev">Documentation</a>
  &nbsp;·&nbsp;
  <a href="#quick-start">Quick Start</a>
  &nbsp;·&nbsp;
  <a href="https://discord.gg/Q3AQUBKqt">Discord</a>
  &nbsp;·&nbsp;
  <a href="https://x.com/trelonjs">X / Twitter</a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@trelon/router">
    <img alt="npm version" src="https://img.shields.io/npm/v/@trelon/router?style=for-the-badge&logo=npm&logoColor=white&label=npm" />
  </a>
  <a href="https://github.com/trelonjs/trelon/actions/workflows/scaffold-e2e.yml">
    <img alt="CI" src="https://img.shields.io/github/actions/workflow/status/trelonjs/trelon/scaffold-e2e.yml?style=for-the-badge&logo=github&label=CI" />
  </a>
  <a href="https://github.com/trelonjs/trelon/blob/main/LICENSE">
    <img alt="license" src="https://img.shields.io/npm/l/@trelon/router?style=for-the-badge&logo=open-source-initiative&logoColor=white&label=license" />
  </a>
  <a href="https://discord.gg/Q3AQUBKqt">
    <img alt="discord" src="https://img.shields.io/badge/Discord-Join%20Community-5865F2?style=for-the-badge&logo=discord&logoColor=white" />
  </a>
</p>

<br />

## Quick View

Most TypeScript backends drift over time: `Variables` generics get duplicated, `req.user as User` casts creep in, and auth middleware ends up mounted on the wrong URL branch.

Trelon makes your **filesystem** the single source of truth via a generated manifest (`src/.trelon/routes.gen.ts`):

```text
src/routes/
├── admin.ts              # Layout: authenticates & injects `state.user`
└── admin/
    └── reports.post.ts   # Route: inherits `state.user` with zero casts
```

### 1. Parent layouts cascade typed `state`

Any non-verb file in `src/routes/` acts as a layout for its entire subtree:

```ts
// src/routes/admin.ts
import { t } from "@trelon/router";
import { unauthorized } from "@trelon/router/reply";

export default t.layout("/admin/*").use(async ({ ctx, req }, next) => {
  const user = await ctx.db.verifyUser(req.headers.get("authorization"));
  if (!user) return unauthorized();

  return next({ user }); // Flows into every route under /admin/*
});
```

### 2. Scoped middleware is enforced by TypeScript

Bind reusable middleware to a layout branch. It inherits the layout's `state` and fails `tsc` if mounted anywhere else:

```ts
// src/middleware/require-active.ts
import { middleware } from "@trelon/router";
import { forbidden } from "@trelon/router/reply";

export const requireActiveUser = middleware("/admin/*", async ({ state }, next) => {
  if (!state.user.isActive) return forbidden({ message: "Account suspended" });
  return next({ userTier: state.user.tier });
});
```

### 3. Handlers get full state + validated inputs

```ts
// src/routes/admin/reports.post.ts
import { t } from "@trelon/router";
import { created } from "@trelon/router/reply";
import { z } from "zod";

import { requireActiveUser } from "../../middleware/require-active.js";

export default t
  .post("/admin/reports")
  .use(requireActiveUser) // ✅ Allowed under /admin, ❌ Compile error on /public/*
  .body(z.object({ title: z.string().min(1) }))
  .handler(({ req, state }) => {
    // state.user (from admin.ts), state.userTier (from requireActiveUser), req.body (from Zod)
    return created({ id: crypto.randomUUID(), by: state.user.id, title: req.body.title });
  });
```

> **Why is `"/admin/reports"` written inside the file?** The literal path is what lets TypeScript
> resolve ancestor layout types from `routes.gen.ts` — the same pattern TanStack Router uses. You never
> maintain it by hand: creating `src/routes/admin/reports.post.ts` scaffolds the synced path under the
> Vite/Nitro dev watcher (or `trelon generate --watch`); a plain `trelon generate` only checks that the
> path and filename agree.

### 4. End-to-end typed client

`@trelon/client` infers paths, inputs, and return payloads straight from your handlers:

```ts
// src/client.ts
import { createClient } from "@trelon/client";

import type { AppManifest } from "./.trelon/routes.gen.js";

const api = createClient<AppManifest>({ baseUrl: "http://localhost:3000" });

const res = await api.post("/admin/reports", { body: { title: "Q4 Metrics" } });
const data = await res.json();
//    ^? { id: string; by: string; title: string }
```

> Want compile-time response contracts, with runtime checks in dev/staging only? Chain an optional
> `.returns({ 201: Schema })`. It tightens `tsc` everywhere; the runtime check is hard-disabled when
> `NODE_ENV` is `production`.

---

## Why Developers Switch to Trelon

| What You Get                | Why It Matters                                                                                                                                    |
| :-------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Cascading Layout State**  | Folder hierarchy defines middleware order and flows typed `state` downward with zero `as` casts or global `Variables` generics.                   |
| **Compile-Time Guardrails** | Branch-bound middleware fails `tsc` on the wrong route, and `.use()` is locked out after schemas so middleware order can't break.                 |
| **End-to-End Typed Client** | Verb-first REST autocomplete and response inference straight from `AppManifest` with no OpenAPI codegen step, plus opt-in `.returns()` contracts. |
| **Batteries Included**      | Standard Schema validation (**Zod**, **Valibot**, **ArkType**) plus built-in `cors`, `jwt`/`jwk`, signed `cookie`, `csrf`, `etag`, and more.      |
| **Facet-Split Handlers**    | `{ req, ctx, state, ...services }` cleanly separates HTTP inputs, `createContext()` boot/request singletons, and middleware state.                |
| **Built for AI Agents**     | Filesystem routing + `trelon generate && tsc --noEmit` catches route collisions and missing auth boundaries before code lands.                    |

---

## Adopt Without Rewriting

Because Trelon compiles to a standard **Hono / Web Fetch** handler, you can adopt it at your own pace:

- **Standalone API**: Vite-native HMR in dev; deploy anywhere via Nitro presets (Node, Bun, Deno, Cloudflare Workers, Vercel, Netlify, AWS Lambda) or Docker.
- **Side-by-Side Drop-In**: Mount Trelon in front of **Express, Fastify, Hono, or Elysia** via host pass-through. New file-based routes run through Trelon; unmatched requests fall straight through to your existing server.
- **Inside Full-Stack Frameworks**: Mount under `/api` with end-to-end typed clients in **Next.js, TanStack Start, Nuxt, SvelteKit, or React Router**.

👉 See the **[Deployment Docs](https://trelon.dev/docs/guides/deployment-and-testing/deployment)** and **[Host Pass-Through & Migration Guide](https://trelon.dev/docs/ecosystem/host-passthrough-migration)** for setup details.

---

## Quick Start

**Option 1: Zero-setup Playground.** Test cascading layout types and compile-time checks right in your browser at **[play.trelon.dev](https://play.trelon.dev)**.

**Option 2: Scaffold locally.**

```bash
pnpm create trelon@latest my-api
# or: npm create trelon@latest my-api
# or: bun create trelon@latest my-api
```

<details>
<summary><strong>Non-interactive CI flags &amp; manual installation</strong></summary>

**Non-interactive setup:**

```bash
pnpm create trelon@latest my-api \
  --framework none \
  --preset node-server \
  --db drizzle \
  --driver postgres \
  --validator zod \
  --logger pino \
  -y
```

**Add to an existing project:**

```bash
pnpm add @trelon/router @trelon/client zod
pnpm add -D @trelon/plugin @trelon/cli vite
```

</details>

---

## AI Agent Setup

Equip Claude Code, Cursor, Codex, Windsurf, Gemini CLI, or any skill-aware agent with Trelon conventions:

```bash
npx skills add trelonjs/trelon
```

LLM-friendly docs: [`/llms.txt`](https://trelon.dev/llms.txt) · [`/llms-full.txt`](https://trelon.dev/llms-full.txt)

---

## Packages

| Package                                                                          | Purpose                                                                                                                                                                                            |
| :------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@trelon/router`](https://www.npmjs.com/package/@trelon/router)                 | Route & layout builders (`t`), scoped `middleware()`, `createContext()`, reply & stream helpers, and the Hono server runtime (`defineTrelon()` and `TRELON_BASE_PATH` via `@trelon/router/server`) |
| [`@trelon/client`](https://www.npmjs.com/package/@trelon/client)                 | Lightweight typed REST client inferred from `AppManifest`                                                                                                                                          |
| [`@trelon/tanstack-query`](https://www.npmjs.com/package/@trelon/tanstack-query) | TanStack Query adapter: inferred `queryKey`, `queryOptions`, and `mutationOptions`                                                                                                                 |
| [`@trelon/plugin`](https://www.npmjs.com/package/@trelon/plugin)                 | Bundler plugins for Vite, Next.js, Nitro, Webpack, Rspack, Rollup, Rolldown, and Esbuild                                                                                                           |
| [`@trelon/inertia`](https://trelon.dev/docs/reference/inertia)                   | Inertia.js v3 integration for typed React pages and server-side rendering with Nitro                                                                                                               |
| [`@trelon/openapi`](https://www.npmjs.com/package/@trelon/openapi)               | OpenAPI 3.1.0 spec generation and Scalar API reference plugin                                                                                                                                      |
| [`@trelon/mcp`](https://www.npmjs.com/package/@trelon/mcp)                       | Model Context Protocol (MCP) tool exposure and Streamable HTTP plugin                                                                                                                              |
| [`@trelon/cli`](https://www.npmjs.com/package/@trelon/cli)                       | Route scaffolding and standalone `trelon generate` for CI/typechecking                                                                                                                             |
| [`create-trelon`](https://www.npmjs.com/package/create-trelon)                   | Interactive project scaffolding CLI                                                                                                                                                                |

---

## Documentation

- **[Quickstart Tutorial](https://trelon.dev/docs/tutorials/quickstart)**: Scaffold and run your first API.
- **[Architecture & Lifecycle](https://trelon.dev/docs/how-it-works/architecture)**: Layouts, routes, state, and the request lifecycle.
- **[Cascading Layouts](https://trelon.dev/docs/guides/pipeline/layouts)** & **[Reusable Middleware](https://trelon.dev/docs/guides/pipeline/middlewares)**: Cascading state, scoped middleware, and compile-time preconditions.
- **[Typed Client](https://trelon.dev/docs/guides/client/typed-client)**: Inference, path conventions, and response typing.
- **[Deployments](https://trelon.dev/docs/guides/deployment-and-testing/deployment)**: Nitro presets for every major runtime.
- **[CLI & Config](https://trelon.dev/docs/reference/cli)**: `trelon generate`, `trelon.config.ts`, scaffolding, and CI typechecking.

---

## Community & Support

Contributions, bug reports, and ideas are welcome via [GitHub Issues](https://github.com/trelonjs/trelon/issues), [Discussions](https://github.com/trelonjs/trelon/discussions), and [Discord](https://discord.gg/Q3AQUBKqt). See [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`CODING_STANDARDS.md`](CODING_STANDARDS.md) to get started.

<table>
  <tr>
    <td align="center" width="100">
      <a href="https://github.com/tzsk">
        <img src="https://github.com/tzsk.png" width="76" height="76" alt="Kazi Ahmed" />
      </a>
    </td>
    <td>
      <strong>Kazi Ahmed</strong> · <em>Creator &amp; Maintainer</em><br />
      <a href="https://github.com/tzsk">GitHub</a> ·
      <a href="https://x.com/KaziAhmedDev">X (@KaziAhmedDev)</a> ·
      <a href="https://github.com/sponsors/tzsk">Sponsor on GitHub</a>
    </td>
  </tr>
</table>

[ISC License](LICENSE) · [Trademark Policy](TRADEMARK.md) · Copyright (c) 2026, [Kazi Ahmed](https://github.com/tzsk) & Trelon contributors.
