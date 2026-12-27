# Vue + Trelon

A Vue 3 single-page app (Vue Router) with a Trelon API under `/api`. Nitro serves the built UI and the API together.

Created with `create-trelon --framework vue --preset node-server`.

## Structure

- `src/server/`: Trelon app (`server.ts`, `context.ts`, `routes/`). `serverDir` in `trelon.config.ts` points here.
- `src/api.ts`: typed `@trelon/client` bound to the generated route manifest.
- `vite.config.ts`: `trelon()` runs standalone on Hono + `srvx` with zero `h3`/`rou3` alongside the built SPA.

## Scripts

- `pnpm dev`: Vite dev server with the API mounted at `/api`.
- `pnpm build`: Vue type-check plus production build into `.output/`.
- `pnpm start`: Run the built server.
