# Contributing to Trelon

Thanks for contributing! Keep changes focused, follow [`CODING_STANDARDS.md`](CODING_STANDARDS.md), and make sure the verification checks below pass before opening a pull request.

For security reports, see [`SECURITY.md`](SECURITY.md).

## Prerequisites

- Node.js `>= 22.0.0` (CI runs Node 24)
- `pnpm` matching `packageManager` in [`package.json`](package.json) (use Corepack: `corepack enable`)

## Setup

```bash
pnpm install --frozen-lockfile
pnpm build-packages
```

## Common Commands

See [`package.json`](package.json) for the full script list. The core verification checks matching [`.github/workflows/publish-check.yml`](.github/workflows/publish-check.yml) are:

```bash
pnpm build        # Build all packages, examples, and docs
pnpm test         # Build packages and run all package/example tests
pnpm typecheck    # Build packages, run tsc across workspaces, and run attw
pnpm lint         # oxlint
pnpm format:check # oxfmt
```

For targeted work:

- `pnpm --filter @trelon/router test` — run one package's tests
- `pnpm --filter docs dev` — run the docs site locally
- `pnpm --filter create-trelon e2e` — run workspace-linked scaffold E2E (pass `-- --release` to test published npm packages)
- `pnpm bench:check` — verify `@trelon/router` performance against `packages/router/bench/baseline.json`

## Workflow

1. **Read context first**: check [`docs/content/docs/how-it-works/architecture.mdx`](docs/content/docs/how-it-works/architecture.mdx), [`docs/content/docs/guides/api-design.mdx`](docs/content/docs/guides/api-design.mdx), and [`CODING_STANDARDS.md`](CODING_STANDARDS.md).
2. **Make minimal, focused changes**: keep refactors, bug fixes, and feature work easy to review. If you change generated manifest output or CLI/plugin behavior, regenerate affected examples and snapshots.
3. **Update docs and skills when behavior changes**: keep `docs/` and `skills/trelon/` accurate for any changed public API, flag, or default.
4. **Add a changeset for package changes**: run `pnpm changeset` for user-facing changes under `packages/*` (public packages use a fixed version group in [`.changeset/config.json`](.changeset/config.json)). Skip changesets for docs-only, test-only, or internal changes.
5. **Verify before pushing**: run `pnpm build`, `pnpm test`, `pnpm typecheck`, `pnpm lint`, and `pnpm format:check`. Note that `.oxlintrc.json` excludes `docs/` and `examples/`, so run `pnpm --filter docs build` when touching docs.
6. **Dry-run publish (for package/export changes)**: `pnpm -r publish --dry-run --no-git-checks`.

## Pull Requests

- Describe **what** changed, **why**, and which checks you ran.
- Link related issues where applicable.
- Keep unrelated formatting or cleanup out of feature/fix PRs.
