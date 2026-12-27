import type { IncomingMessage, ServerResponse } from "node:http";

import { notFound } from "@trelon/router/reply";
import { defineTrelon } from "@trelon/router/server";
import express from "express";
import { toFetchHandler } from "srvx/node";

import { routeManifest } from "./.trelon/routes.gen.js";
import { context } from "./context.js";

const api = defineTrelon(routeManifest, {
  basePath: "/api",
  context,
  notFound: () => notFound({ message: "Not Found" }),
});

const host = express();

host.use(express.json());
host.get("/host-info", (_request, response) => {
  response.json({ framework: "Express", status: "online" });
});
host.get("/legacy/health", (_request, response) => {
  response.json({ status: "ok", source: "express" });
});

// Wrap as 2-arg handler so Express invokes its own 404 finalhandler instead of srvx ending unmatched 3-arg middleware with 200.
const hostFetch = toFetchHandler((request: IncomingMessage, response: ServerResponse) =>
  host(request, response),
);

export default {
  fetch(request: Request) {
    const pathname = new URL(request.url).pathname;

    if (pathname === "/api" || pathname.startsWith("/api/")) {
      return api.fetch(request);
    }

    return hostFetch(request);
  },
};

declare module "@trelon/router" {
  interface RouterRegister {
    AppContext: typeof context.$Infer;
  }
}
