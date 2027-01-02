---
name: trelon
description: Builds and migrates type-safe REST APIs with Trelon. Use when scaffolding a Trelon project, planning a route tree or resourceful REST URLs, deciding where a guard or pre-check belongs, adding routes, layouts, pathless groups, breakout routes or middleware, validating schemas and response contracts, streaming replies or SSE, connecting typed RPC clients, wiring TanStack Query, building Inertia.js v3 pages with React, documenting APIs with OpenAPI/Scalar, exposing routes as MCP tools, testing in-process, integrating with Next.js, TanStack Start, React Router, Nuxt, SvelteKit, Vite, or Express/Fastify/Hono/Elysia hosts, deploying with Nitro, or migrating existing APIs.
license: ISC
compatibility: node >=22.22.0
---

# Trelon

Trelon maps TypeScript route files to HTTP endpoints. A route can return an API response or render an Inertia page. Layouts apply middleware to the routes beneath them.

## Start with the project

- Read the app's package scripts, Trelon config, server entry, and a nearby route before choosing paths or commands.
- Treat names, paths, and data in examples as illustrations. Reuse existing files and adapt the example to the requested feature.
- For a new app, follow [project setup](references/project-setup.md) and choose the framework and dependencies the task calls for.
- For an existing app, keep its package manager, directory structure, plugins, and middleware.

## Add or change a route

1. Identify the HTTP method, public URL, and layouts that should apply. Check [route conventions](references/routes.md) for the matching filename.
2. For [Inertia](references/inertia.md), create or locate the page file first, write its route, then use the inferred props in the page.
3. Match the route’s verb and path to the file. Chain `.use()` before schemas and finish with `.handler()`.
4. Run the project's generation and typecheck scripts. With pnpm, the equivalent commands are `pnpm exec trelon generate` and `pnpm exec tsc --noEmit`.
5. Test the changed route and its failure cases. Check the status and body for an API, or the rendered page and any redirects for Inertia.

## Task Router

Read the references that match the task.

| When you need to...                                                                                                   | Read                                                                             |
| :-------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------- |
| Plan a route tree, name resource URLs, place guards, decide when to extract or inline, avoid fragmentation            | [references/structure.md](references/structure.md)                               |
| Name route files, define parameters, optional segments, splats, layouts, pathless groups, breakout routes             | [references/routes.md](references/routes.md)                                     |
| Validate params, query, or body, declare `.returns()` contracts, send typed replies, map errors and statuses          | [references/validation-and-responses.md](references/validation-and-responses.md) |
| Define boot/request context, author layouts, cascade `state`, provide services, mount built-in middleware             | [references/context-and-middleware.md](references/context-and-middleware.md)     |
| Return Web streams, binary buffers, blobs, or Server-Sent Events (SSE)                                                | [references/streaming.md](references/streaming.md)                               |
| Call routes from a frontend or test suite with typed RPC (`@trelon/client`), upload `FormData`                        | [references/client.md](references/client.md)                                     |
| Wire routes into TanStack Query: `createQueryUtils`, `queryOptions`/`mutationOptions`, cache keys, invalidation, SSR  | [references/tanstack-query.md](references/tanstack-query.md)                     |
| Document APIs with OpenAPI: enable the plugin in `trelon.config.ts`, annotate routes/layouts/middleware, serve Scalar | [references/openapi.md](references/openapi.md)                                   |
| Expose routes as MCP tools: mount `defineMcpPlugin()` in `server.ts`, annotate/hide routes, connect MCP clients       | [references/mcp.md](references/mcp.md)                                           |
| Build typed Inertia.js v3 pages with React, share props, handle form errors, or enable server rendering               | [references/inertia.md](references/inertia.md)                                   |
| Mount Trelon in Next.js, TanStack Start, React Router, Nuxt, SvelteKit, Vite SPA, Express, Fastify, Hono, Elysia      | [references/integrations.md](references/integrations.md)                         |
| Build for production, configure Nitro presets (`node-server`, `cloudflare-module`, `vercel`), write start scripts     | [references/deployment.md](references/deployment.md)                             |
| Configure a database ORM (Drizzle, Prisma, Kysely), logger (Pino, Winston), or validator (Zod, Valibot, ArkType)      | [references/addons.md](references/addons.md)                                     |
| Test routes in-process with `app.request`/`app.fetch` or `@trelon/client`, without opening a port                     | [references/testing.md](references/testing.md)                                   |
| Scaffold with CLI flags, read generated folder layouts, configure `trelon.config.ts`, set CI scripts                  | [references/project-setup.md](references/project-setup.md)                       |
| Migrate Express, Hono, Fastify, or Next.js codebases incrementally with zero downtime                                 | [references/migration.md](references/migration.md)                               |

## Route and layout rules

- Design [REST API URLs](references/structure.md) around resources. Use plural nouns for collections and query parameters for filters, sorting, and pagination.
- Keep access checks in middleware. Use inline middleware for one route, shared middleware for several routes, and a layout for an entire branch.
- Use a pathless group when routes need their own middleware without a shared URL prefix.
- Keep domain logic in services. Extract repeated logic at the third use, or sooner for a shared security check.
- Export the app from the configured server entry. Import it from there in tests and framework routes.
- Regenerate types after changing files. Leave generated files untouched.

## Handler arguments

| Read           | For                                                                                               |
| -------------- | ------------------------------------------------------------------------------------------------- |
| `req`          | HTTP inputs such as `req.params`, `req.query`, and `req.body`                                     |
| `ctx`          | Boot and request services registered with [`createContext`](references/context-and-middleware.md) |
| `state`        | Values passed by parent layouts or middleware through `next({ key: value })`                      |
| Named services | Helpers supplied by `next.provide(...)`, such as `cookies`                                        |

## Documentation Map

- **Concise Index**: [`https://trelon.dev/llms.txt`](https://trelon.dev/llms.txt)
- **Per-Page Markdown**: `https://trelon.dev/llms.mdx/docs/<slug>/content.md`, where `<slug>` drops the
  `/docs` prefix — `/docs/guides/api-design` becomes
  `https://trelon.dev/llms.mdx/docs/guides/api-design/content.md`. The path segment is `content.md`
  (`.md` included); `https://trelon.dev/docs/<slug>/content.md` is **not** a route.
- **API Design guide**: [`/docs/guides/api-design`](https://trelon.dev/llms.mdx/docs/guides/api-design/content.md)
  covers the same ground as `references/structure.md` in more depth, with rendered tables and callouts.
- **Full Reference (large, use as a last resort)**: [`https://trelon.dev/llms-full.txt`](https://trelon.dev/llms-full.txt)
