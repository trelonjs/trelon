# tanstack-router-app

Plain Vite SPA using TanStack Router and a co-located Trelon REST API under `/api`, built with `vite build` (`dist/client/` + `dist/server/index.mjs`) and served in production with `srvx` (no Nitro).

## Commands

```bash
pnpm dev       # Vite dev server with client HMR and /api routes
pnpm build     # Builds dist/client and dist/server/index.mjs
pnpm preview   # Previews the built client and server via Vite
pnpm start     # Serves dist/client and dist/server/index.mjs with srvx
pnpm typecheck # Generates the Trelon manifest and runs tsc
```
