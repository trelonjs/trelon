# express-app

Node host pass-through example composing an existing Express app (`/host-info`, `/legacy/health`) with a Trelon API (`/api`) via `toFetchHandler` from `srvx/node`, built with `@trelon/plugin/vite` (internal Nitro 3) into `.output/server/index.mjs`.

## Commands

```bash
pnpm dev       # Vite dev server
pnpm build     # Builds .output/server/index.mjs
pnpm preview   # Previews via Vite
pnpm start     # Serves .output/server/index.mjs with Node
pnpm typecheck # Generates the Trelon manifest and runs tsc
```
