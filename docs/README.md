# Trelon Documentation Site

Marketing site and docs for [Trelon](https://trelon.dev), built with [Fumadocs](https://fumadocs.dev) and Next.js.

Content lives under `content/docs/`. Landing page components live under `src/components/landing/`.

## Development

From the monorepo root:

```bash
pnpm --filter docs dev
```

Or inside this package:

```bash
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

## Scripts

| Script           | Description                     |
| :--------------- | :------------------------------ |
| `pnpm dev`       | Start the Next.js docs app      |
| `pnpm build`     | Production build                |
| `pnpm typecheck` | `next typegen` + `tsc --noEmit` |

## LLM Resources

Generated from docs content at:

- `/llms.txt` — concise quick reference + page index
- `/llms-full.txt` — full consolidated documentation text

## Packages Documented

- `@trelon/router` — routes, layouts, middleware, reply/stream
- `@trelon/cli` — `trelon generate`, `trelon.config.ts`
- `@trelon/plugin` — Vite, Next, Nitro, and other bundlers
- `@trelon/client` — `createClient<AppManifest>()`

See the [repository README](../README.md) for scaffolding and community links.
