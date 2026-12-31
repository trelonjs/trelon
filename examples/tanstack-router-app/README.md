# tanstack-router-app

Vite SPA using TanStack Router and a co-located Trelon REST API under `/api`, built with `@trelon/plugin/vite` (internal Nitro 3) into `.output/public/` and `.output/server/index.mjs`.

## Commands

```bash
pnpm dev       # Vite dev server with client HMR and /api routes
pnpm build     # Builds .output/public and .output/server/index.mjs
pnpm preview   # Previews via Vite
pnpm start     # Serves .output/public and .output/server/index.mjs with Node
pnpm typecheck # Generates the Trelon manifest and runs tsc
```
