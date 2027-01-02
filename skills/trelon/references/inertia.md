# Inertia.js v3 with React

## Find the existing setup

- Read `routesDir` and the Inertia build plugin's `pagesDir` from the Trelon config. Resolve relative paths from `serverDir`. The default directories are `src/routes` and `src/pages`.
- Find a nearby page and its route. Follow the route's [layouts](routes.md) to the one that mounts `inertia()` from `@trelon/inertia`.
- Keep handlers returning `render()` or `flash()` under that middleware. Keep unrelated JSON routes outside its scope.
- For [first-time setup](https://trelon.dev/docs/reference/inertia#set-up-react-and-vite), add only the missing pieces. Keep existing plugins and entry points.

| Where             | What to look for                                                                                                                                            |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trelon config     | `inertia()` from `@trelon/inertia/plugin` for page types                                                                                                    |
| Vite config       | `trelon()` from `@trelon/plugin/vite`, `inertia({ ssr: false })` from `@inertiajs/vite`, then `react()` from `@vitejs/plugin-react`                         |
| Server entry      | `defineInertiaPlugin()` from `@trelon/inertia` in `defineTrelon`. Pass `render` for [SSR](https://trelon.dev/docs/reference/inertia#server-side-rendering). |
| React entry       | `createInertiaApp` from `@inertiajs/react` with `pages` pointing to the same directory as the build plugin                                                  |
| TypeScript config | Include the generated files in the project that checks routes and pages (default glob `src/.trelon/**/*`).                                                  |

## Add or change a page

1. Create or reuse the requested page under `pagesDir`. Derive its name from the relative path, preserving case and dropping only the extension.
2. Write the route under `routesDir`. Match its HTTP method and URL to the route file. Return `render(name, props)` from `@trelon/inertia` with the literal page name.
3. Default-export `definePage(name, component)` from the page using `@trelon/inertia/react`. Use the same name and let TypeScript infer props from the route and parent layouts.

Watch mode fills empty page files by default. A call to `render()` never creates a page.

### Example mapping

For a users list, an app with a pathless `_app` layout might use the following files. Substitute the project's layout and the requested resource.

| Example file                         | Example value                                                           |
| ------------------------------------ | ----------------------------------------------------------------------- |
| `src/pages/Users/Index.tsx`          | `definePage("Users/Index", ({ users }) => <p>{users.length} users</p>)` |
| `src/routes/_app/users/index.get.ts` | `t.get("/users").handler(() => render("Users/Index", { users }))`       |

## Choose the helper

Import the server helpers and `href` from `@trelon/inertia` unless indicated otherwise.

| Task                            | Action                                                                                                                                                                       |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Share props within a branch     | Mount `share()` after `inertia()` on the nearest common layout.                                                                                                              |
| Reuse a component across routes | Check `props.$page` against the route pattern. For example, a visit to `/users/42/edit` gives `"/users/:id/edit"`.                                                           |
| Link to a GET route             | Pass the URL pattern to `href()` with `param` and `query` as needed. Use the result with Inertia's `Link`.                                                                   |
| Load expensive data later       | Use `defer(fn)` for automatic loading or `optional(fn)` for a partial reload. Handle an initially missing value.                                                             |
| Submit a form                   | Redirect after success. Wrap the response in `flash(response, data)` for one-time messages in `props.$flash`. Read validation messages from `form.errors` or `props.errors`. |
| Redirect                        | Use `redirect()` from `@trelon/router/reply` for local redirects, including fragments. Use `location()` for a full browser visit from Inertia.                               |

## Verify the change

- Run the project’s generation script or `pnpm exec trelon generate` before typechecking. If page names or props are missing, check the [page discovery settings](https://trelon.dev/docs/reference/inertia#configure-page-discovery).
- Open the changed URL directly and follow an Inertia link to it where available. For SSR, check the initial HTML for the rendered content.
- For flash messages and validation errors across server instances, configure the same `INERTIA_SECRET` on each instance.
- When changing layout scope, check an existing JSON endpoint outside it if the app has one.
