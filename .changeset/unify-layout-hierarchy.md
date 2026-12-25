---
"@trelon/cli": patch
---

Move layout parent-key derivation from `render.ts` into `paths.ts` as `deriveLayoutParentKeys` (re-exported from `@trelon/cli/codegen`), keeping generated `routes.gen.ts` output unchanged.
