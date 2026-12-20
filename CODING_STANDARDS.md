# Coding Standards

Conventions for `packages/*`, `examples/*`, `docs/*`, and `skills/*` that tooling does not enforce on its own.

Tool-enforced rules live in [`.oxlintrc.json`](.oxlintrc.json), [`.oxfmtrc.json`](.oxfmtrc.json), [`tsconfig.base.json`](tsconfig.base.json), and [`tsdown.base.ts`](tsdown.base.ts) — do not restate them in reviews or PRs.

## Reference Docs

- Use terminology and mental models from [`docs/content/docs/how-it-works/architecture.mdx`](docs/content/docs/how-it-works/architecture.mdx), [`docs/content/docs/how-it-works/type-safety-model.mdx`](docs/content/docs/how-it-works/type-safety-model.mdx), and [`docs/content/docs/reference/file-conventions.mdx`](docs/content/docs/reference/file-conventions.mdx).
- Follow the REST and route-design conventions in [`docs/content/docs/guides/api-design.mdx`](docs/content/docs/guides/api-design.mdx) (plural noun resources, HTTP methods carry operations, `:id` path parameters, filters/pagination in query strings, `201`/`204`/`404`/`409`/`422` status codes).

## Code Aesthetics & Naming

Write code that is short, expressive, and reads like plain English prose:

- **Crisp domain nouns:** Prefer `Route`, `Manifest`, `Token` over `RouteDTO`, `ManifestManager`, `TokenHelper`. Drop redundant suffixes (`Service`, `Util`, `Handler`, `Impl`) unless an existing contract establishes them (for example `RouteHandler`, `MiddlewareHandler`).
- **Sentence-like functions:** Use active verbs (`ensure`, `resolve`, `prune`, `flush`) and spoken boolean prefixes (`is`, `has`, `can`, `should`).
- **Flat, happy-path structure:** Return early on edge cases to avoid deep nesting.
- **Visual breathing room:** Separate logical steps (setup, derivation, return) with blank lines.
- **Self-documenting code:** Rely on clear naming over comments; add doc comments only for non-obvious rules, edge-case workarounds, or public SDK contracts.

## Types, Errors & Reuse

- **Strict types, zero casual escape hatches:** Avoid `any`, `@ts-ignore`, and blind `as` assertions. Narrow types properly or validate untrusted data at boundaries via Standard Schema. (Inside low-level generic/inference internals, keep unavoidable type erasure strictly internal and out of public signatures.)
- **No defensive bloat:** Trust internal TypeScript contracts. Validate untrusted input once at system boundaries — skip redundant null/shape checks inside internal functions.
- **Fail loudly, never swallow errors:** Avoid empty `catch {}` blocks or fake fallback values on failure. Let errors bubble or handle them explicitly with actionable context (name the file or segment, what was expected, and what was received).
- **Reuse before creating:** Check existing helpers across `packages/*` before adding new ones. Avoid generic wrappers, factories, or layers until a second real use case demands them. Delete dead code and unused imports your change orphans; report pre-existing dead code instead of deleting it mid-task.
- **Protect secrets:** Never commit, log, or embed tokens, credentials, or `.env` values. Reference secret keys by name only.

## React (`docs/` & Templates)

- Compute derived values during render; never use `useEffect` to sync derived state or trigger state cascades.
- Keep server state in the data-fetching layer (`@trelon/tanstack-query` or equivalent) rather than mirroring it into `useState`/`useEffect`.
- Reserve `useState`/`useReducer` for genuine UI state; run side effects in event handlers or the data-fetching layer.

## Package Boundaries & Publishing

- Packages ship ESM-only with `"sideEffects": false` and plain `.js`/`.d.ts` output via `definePackageBuild` ([`tsdown.base.ts`](tsdown.base.ts)). Every package must pass `publint` (during build) and `attw --pack . --profile esm-only` (during `typecheck`).
- Use explicit `.js` extensions on relative imports inside `packages/*/src` and `packages/*/tests`.
- Prefer `import type` / inline `type` modifiers (enforced by `verbatimModuleSyntax`).
- Keep `@trelon/router` subpath boundaries intact:
  - `@trelon/router` (root): builders, `defineTrelon`, `createContext`, `hono`, error classes, and types. Never import server runtime code here.
  - `@trelon/router/server`: `createTrelonApp` and runtime dispatch.
  - `@trelon/router/server/serve` and `@trelon/router/server/serve/node`: Fetch and Node host pass-through helpers.
  - `@trelon/router/reply`, `@trelon/router/stream`, `@trelon/router/middleware/*`: tree-shakeable leaf helpers.
- `@trelon/utils` is `"private": true` and stays in consumers' `devDependencies` (bundled at build time), never in runtime `dependencies`.
- Use `"catalog:"` for shared dependency versions in `pnpm-workspace.yaml` and `"workspace:*"` for internal packages.
- Public packages share a single `fixed` version group in [`.changeset/config.json`](.changeset/config.json). Add a changeset for user-facing changes under `packages/*`.
- Never hand-edit generated artifacts (`.trelon/`, `*.gen.ts`, `examples/*/.trelon/*`). When changing manifest rendering in `packages/cli`, regenerate affected examples and snapshots in the same commit.
- Keep `docs/` and `skills/trelon/` aligned when public APIs, CLI flags, or scaffold defaults change.

## Type-Level Code

- Avoid circular self-references in generated `routes.gen.ts` types (keep `LayoutTree` / `LayoutHierarchy` / `RouteByPathMethod` free of TS2502/TS7022 cycles).
- Export only the types and runtime symbols consumed by end users or sibling packages; keep internal inference helpers unexported.

## Testing

- Test observable behavior at public seams (`app.request`, `app.fetch`, `createClient`, `executeGenerate`, `scaffoldProject`, CLI commands) rather than private helpers, internal call counts, or mock wiring.
- Derive expected values from independent sources of truth (known-good literals, worked examples, or specs) — never recompute the expected value the same way production code does.
- Consolidate edge cases of one contract into its existing suite instead of adding single-assertion files or duplicating branches across suites.
- When removing or merging tests, keep every distinct failure mode and type-level contract covered.

## Performance

- `@trelon/router` tracks overhead against raw Hono in `packages/router/bench/baseline.json`. Run `pnpm bench:check` when modifying request dispatch, middleware composition, header/query/body parsing, or reply helpers.
- Do not trade away hot-path allocations or add per-request reflection in `@trelon/router` without measuring.
- In `@trelon/openapi`, keep the `ts.Program` rooted at the generated manifest plus ambient declarations rather than every file in the user's `tsconfig.json`.
