import { createInertiaApp } from "@inertiajs/react";
import { hydrateRoot } from "react-dom/client";

import "./app.css";

void createInertiaApp({
  pages: "./pages",
  setup({ el, App, props }) {
    if (el) hydrateRoot(el, <App {...props} />);
  },
});
