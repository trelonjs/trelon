import type { HostId } from "../core/types.js";
import { APP_CONTEXT_AUGMENTATION } from "../templates/base.js";
import type { HostDefinition } from "./types.js";

function nodeFetchExport(handler: string): string {
  return `const hostFetch = toFetchHandler(${handler});

export default {
  fetch(request: Request) {
    const pathname = new URL(request.url).pathname;
    if (pathname === "/api" || pathname.startsWith("/api/")) {
      return api.fetch(request);
    }
    return hostFetch(request);
  },
};
`;
}

export const HOSTS: Record<Exclude<HostId, "none">, HostDefinition> = {
  express: {
    id: "express",
    label: "Express",
    runtime: "node",
    dependencies: ["express", "srvx"],
    devDependencies: ["@types/express"],
    template: `import type { IncomingMessage, ServerResponse } from "node:http";

import { defineTrelon } from "@trelon/router/server";
import express from "express";
import { toFetchHandler } from "srvx/node";

import { routeManifest } from "./.trelon/routes.gen.js";
import { context } from "./context.js";

const api = defineTrelon(routeManifest, { context, basePath: "/api" });
const host = express();

host.use(express.json());
host.get("/host-info", (_request, response) => {
  response.json({ framework: "Express", status: "online" });
});

// Wrap as 2-arg handler so Express invokes its own 404 finalhandler instead of srvx ending unmatched 3-arg middleware with 200.
${nodeFetchExport("(request: IncomingMessage, response: ServerResponse) => host(request, response)")}
${APP_CONTEXT_AUGMENTATION}
`,
  },
  fastify: {
    id: "fastify",
    label: "Fastify",
    runtime: "node",
    dependencies: ["fastify", "srvx"],
    devDependencies: [],
    template: `import { defineTrelon } from "@trelon/router/server";
import Fastify from "fastify";
import { toFetchHandler } from "srvx/node";

import { routeManifest } from "./.trelon/routes.gen.js";
import { context } from "./context.js";

const api = defineTrelon(routeManifest, { context, basePath: "/api" });
const host = Fastify();

host.get("/host-info", async () => ({ framework: "Fastify", status: "online" }));

// Plugins and routes must be loaded before dispatching into Fastify's router.
await host.ready();

${nodeFetchExport("host.routing")}
${APP_CONTEXT_AUGMENTATION}
`,
  },
  hono: {
    id: "hono",
    label: "Hono",
    runtime: "fetch",
    dependencies: ["hono"],
    devDependencies: [],
    template: `import { defineTrelon } from "@trelon/router/server";
import { Hono } from "hono";

import { routeManifest } from "./.trelon/routes.gen.js";
import { context } from "./context.js";

const api = defineTrelon(routeManifest, { context, basePath: "/api" });
const host = new Hono();

host.get("/host-info", (c) => c.json({ framework: "Hono", status: "online" }));
host.all("/api", (c) => api.fetch(c.req.raw));
host.all("/api/*", (c) => api.fetch(c.req.raw));

export default host;

${APP_CONTEXT_AUGMENTATION}
`,
  },
  elysia: {
    id: "elysia",
    label: "Elysia",
    runtime: "fetch",
    dependencies: ["elysia"],
    devDependencies: [],
    template: `import { defineTrelon } from "@trelon/router/server";
import { Elysia } from "elysia";

import { routeManifest } from "./.trelon/routes.gen.js";
import { context } from "./context.js";

const api = defineTrelon(routeManifest, { context, basePath: "/api" });

export default new Elysia()
  .get("/host-info", () => ({ framework: "Elysia", status: "online" }))
  .all("/api", ({ request }) => api.fetch(request))
  .all("/api/*", ({ request }) => api.fetch(request));

${APP_CONTEXT_AUGMENTATION}
`,
  },
};

export const HOST_IDS: HostId[] = ["none", ...(Object.keys(HOSTS) as Array<keyof typeof HOSTS>)];

/** Returns `undefined` for `none`, so callers only deal with real hosts. */
export function getHost(id: string): HostDefinition | undefined {
  if (id === "none") return undefined;
  const definition = HOSTS[id as keyof typeof HOSTS];
  if (!definition) {
    throw new Error(`Unknown host "${id}". Available: ${HOST_IDS.join(", ")}.`);
  }
  return definition;
}
