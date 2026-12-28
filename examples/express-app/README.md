# express-app

Node host pass-through example composing an existing Express app (`/host-info`, `/legacy/health`) with a Trelon API (`/api`) via `toFetchHandler` from `srvx/node`, built with plain `vite build` (`dist/server/index.mjs`) and served with `srvx` (no Nitro).

## Commands

```bash
pnpm dev       # Vite dev server
pnpm build     # Builds dist/server/index.mjs
pnpm preview   # Previews dist/server/index.mjs via Vite
pnpm start     # Serves dist/server/index.mjs with srvx
pnpm typecheck # Generates the Trelon manifest and runs tsc
```
