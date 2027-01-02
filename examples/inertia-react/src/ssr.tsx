import type { Page } from "@inertiajs/core";
import { createInertiaApp, type ResolvedComponent } from "@inertiajs/react";
import type { InertiaPageObject, InertiaSsrResult } from "@trelon/inertia";
import { renderToString } from "react-dom/server";

const pages = import.meta.glob<ResolvedComponent>("./pages/**/*.tsx", {
  eager: true,
  import: "default",
});

export async function renderPage(page: InertiaPageObject): Promise<InertiaSsrResult> {
  return createInertiaApp({
    page: page as Page,
    render: renderToString,
    resolve: (name) => {
      const component = pages[`./pages/${name}.tsx`];
      if (!component) throw new Error(`Inertia page not found: ${name}`);
      return component;
    },
    setup: ({ App, props }) => <App {...props} />,
  });
}
