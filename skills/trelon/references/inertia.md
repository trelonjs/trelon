# Inertia.js v3 with React

Use the [Inertia reference](https://trelon.dev/docs/reference/inertia) for installation and the [React example](https://github.com/trelonjs/trelon/tree/main/examples/inertia-react) for a working app.

## Configure the app

| File               | Action                                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `trelon.config.ts` | Add `inertia()` from `@trelon/inertia/plugin` to `plugins` for page types and scaffolding.                                                 |
| `vite.config.ts`   | Use `[trelon(), inertia({ ssr: false }), react()]` from `@trelon/plugin/vite`, `@inertiajs/vite`, and `@vitejs/plugin-react` respectively. |
| `src/server.ts`    | Add `defineInertiaPlugin()` from `@trelon/inertia` to the `defineTrelon` plugins.                                                          |
| `index.html`       | Mount `<div id="app"></div>` and load `/src/app.tsx` as a module.                                                                          |
| `src/app.tsx`      | Call `void createInertiaApp({ pages: "./pages" })` from `@inertiajs/react`.                                                                |
| `tsconfig.json`    | Include `src/.trelon/**/*` in the app's TypeScript project.                                                                                |

- Enable SSR with `defineInertiaPlugin({ render: renderPage })` and the [React renderer](https://github.com/trelonjs/trelon/blob/main/examples/inertia-react/src/ssr.tsx).
- Keep `ssr: false` on the Vite plugin when Nitro renders the page.
- Set the same `INERTIA_SECRET` on every server for redirects with flash data or validation errors.
- Pass `inertia({ secret })` in the layout only to override `INERTIA_SECRET`.

## Add a page

- Mount `t.layout("/_app/*").use(inertia())` in `src/routes/_app.ts` with `inertia` from `@trelon/inertia`.
- Place routes returning `render()` or `flash()` under `src/routes/_app/` and keep JSON routes outside that layout.
- Use a literal name such as `render("Users/Index", { users })` for `src/pages/Users/Index.tsx`.
- Export `definePage("Users/Index", (props) => ...)` from the page using `@trelon/inertia/react`.
- Let `definePage()` infer props from the route and parent layouts. Skip manual page declarations.
- Chain `.use(share(() => ({ siteName: "Acme" })))` after `inertia()` or on a nested layout to scope shared props.
- Narrow props with `props.$page === "/users/:id/edit"` when multiple routes render one page.
- Build GET links with `href("/users/:id/edit", { param: { id: user.id } })` from `@trelon/inertia`.
- Use `defer(fn)` for automatic follow-up requests and `optional(fn)` for explicit partial reloads.
- Return `flash(redirect("/users"), { toast: "Saved" })` and read the optional `props.$flash.toast` on the next page.
- Read Inertia validation messages from `form.errors` or `props.errors` after the redirect.

## Generate and verify

- Run Vite or `pnpm exec trelon generate --watch` to create missing pages and fill empty files under `src/pages`.
- Set `scaffold: false` to disable both actions in watch mode. Outside watch mode, scaffolding is off by default.
- When moving pages, update the build plugin’s `pagesDir` (relative to `serverDir`), the client’s `pages`, and the server plugin’s `pagesDir` (relative to the project root).
- Run `pnpm exec trelon generate` before typechecking. Leave generated files untouched.
- Run `pnpm exec vite build` and verify the first page visit, an Inertia link, and a JSON route outside `_app`.
- For SSR, check that the initial HTML includes the rendered heading before JavaScript loads.
