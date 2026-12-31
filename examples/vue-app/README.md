# Vue + Trelon

A Vue 3 single-page app (Vue Router) with a Trelon API under `/api`. `trelon()` wraps Nitro 3 internally (standalone mode), serving the built UI and the API together — no explicit `nitro()` plugin, `nitro.config.ts`, or `nitro` dependency.

Created with `create-trelon --framework vite --template vue` (the default `node-server` preset emits plain `trelon()`).

## Structure

- `src/server/`: Trelon app (`server.ts`, `context.ts`, `routes/`). `serverDir` in `trelon.config.ts` points here.
- `src/api.ts`: typed `@trelon/client` bound to the generated route manifest.
- `vite.config.ts`: `trelon()` mounts the Hono-backed API under `/api` via its internal Nitro alongside the built SPA.

## Scripts

- `pnpm dev`: Vite dev server with the API mounted at `/api`.
- `pnpm build`: Vue type-check plus production build into `.output/`.
- `pnpm start`: Run the built server.
