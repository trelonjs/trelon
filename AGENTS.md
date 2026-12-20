# AGENTS.md

Trelon is a TypeScript monorepo providing type-safe, file-based REST routing backed by Hono (`packages/*`), with public documentation in `docs/` and agent skill references in `skills/trelon/`.

## Context Pointers

- **Coding standards**: Read [`CODING_STANDARDS.md`](CODING_STANDARDS.md) when writing, refactoring, or reviewing code.
- **Setup, verification & PRs**: Read [`CONTRIBUTING.md`](CONTRIBUTING.md) for install, build/test/typecheck/lint commands, changesets, and release checks.
- **Architecture & terminology**: Read [`docs/content/docs/how-it-works/architecture.mdx`](docs/content/docs/how-it-works/architecture.mdx), [`docs/content/docs/how-it-works/type-safety-model.mdx`](docs/content/docs/how-it-works/type-safety-model.mdx), and [`docs/content/docs/reference/file-conventions.mdx`](docs/content/docs/reference/file-conventions.mdx) when changing routing, manifest generation, runtime dispatch, or client types.
- **API design**: Read [`docs/content/docs/guides/api-design.mdx`](docs/content/docs/guides/api-design.mdx) when adding or changing endpoints or REST examples.
- **Published agent skill**: Keep [`skills/trelon/`](skills/trelon/) aligned when public APIs, CLI flags, or scaffold defaults change.
