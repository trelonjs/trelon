import type { HostId } from "../core/types.js";
import type { HostDefinition } from "./types.js";

export const HOSTS: Record<Exclude<HostId, "none">, HostDefinition> = {
  express: {
    id: "express",
    label: "Express",
    runtime: "node",
    dependencies: ["express"],
    devDependencies: ["@types/express"],
    template: `import express from "express";

const app = express();

app.use(express.json());

app.get("/host-info", (_request, response) => {
  response.json({ framework: "Express", status: "online" });
});

export default app;
`,
  },
  fastify: {
    id: "fastify",
    label: "Fastify",
    runtime: "node",
    dependencies: ["fastify"],
    devDependencies: [],
    template: `import Fastify from "fastify";

const app = Fastify();

app.get("/host-info", async () => ({ framework: "Fastify", status: "online" }));

// Plugins and routes must be loaded before Trelon can call into Fastify's router.
await app.ready();

export default app.routing;
`,
  },
  hono: {
    id: "hono",
    label: "Hono",
    runtime: "fetch",
    dependencies: ["hono"],
    devDependencies: [],
    template: `import { Hono } from "hono";

const app = new Hono();

app.get("/host-info", (context) => context.json({ framework: "Hono", status: "online" }));

export default app;
`,
  },
  elysia: {
    id: "elysia",
    label: "Elysia",
    runtime: "fetch",
    dependencies: ["elysia"],
    devDependencies: [],
    template: `import { Elysia } from "elysia";

const app = new Elysia().get("/host-info", () => ({ framework: "Elysia", status: "online" }));

export default app;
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
