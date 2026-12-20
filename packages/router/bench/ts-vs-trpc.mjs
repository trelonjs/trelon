/**
 * TypeScript type-checking benchmark comparing Trelon (built `.d.ts`) against tRPC v11 across
 * configurable route/procedure counts, using `tsc --extendedDiagnostics --noEmit`.
 *
 * Keeps `@trpc/server` and `@trpc/client` out of the repo lockfile by resolving them from a
 * standalone cache directory (`TRPC_DIR`, defaulting to `<tmp>/trelon-ts-vs-trpc-bench`).
 *
 * Usage:
 *   pnpm bench:types --install
 *   pnpm bench:types --scales 10,50,100,200 --runs 3
 *   pnpm bench:types --only trelon --mode returns --json out.json
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const BENCH_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(BENCH_DIR, "../../..");
const TSC_BIN = path.join(REPO_ROOT, "node_modules/.bin/tsc");

const rawArgs = process.argv.slice(2);
const { values: options } = parseArgs({
  // pnpm forwards a literal `--` separator when callers run `pnpm bench:types -- --flag`.
  args: rawArgs[0] === "--" ? rawArgs.slice(1) : rawArgs,
  options: {
    scales: { type: "string", default: "10,50,100,200" },
    runs: { type: "string", default: "3" },
    only: { type: "string" },
    mode: { type: "string", default: "inferred" },
    install: { type: "boolean", default: false },
    "trpc-dir": {
      type: "string",
      default: process.env.TRPC_DIR ?? path.join(os.tmpdir(), "trelon-ts-vs-trpc-bench"),
    },
    json: { type: "string" },
  },
});

const scales = options.scales.split(",").map(Number);
const runs = Number(options.runs);
const trpcDir = path.resolve(options["trpc-dir"]);
const mode = options.mode === "returns" ? "returns" : "inferred";
const frameworks = options.only ? [options.only] : ["trelon", "trpc"];

const STANDARD_SCHEMA_DTS = path.join(
  trpcDir,
  "node_modules/@standard-schema/spec/dist/index.d.ts",
);

const SCHEMA_HELPER = `import type { StandardSchemaV1 } from "@standard-schema/spec";

export function schema<TIn, TOut = TIn>(): StandardSchemaV1<TIn, TOut> {
  return {
    "~standard": {
      version: 1,
      vendor: "bench",
      validate: (v) => ({ value: v as TOut }),
    },
  };
}
`;

function ensureTrpcDependencies() {
  const needsInstall =
    !existsSync(path.join(trpcDir, "node_modules/@trpc/server")) ||
    !existsSync(path.join(trpcDir, "node_modules/@trpc/client")) ||
    !existsSync(STANDARD_SCHEMA_DTS);

  if (!needsInstall) return;

  if (!options.install) {
    throw new Error(
      `Missing @trpc/server, @trpc/client, or @standard-schema/spec in ${trpcDir}. Re-run with --install or set TRPC_DIR.`,
    );
  }

  mkdirSync(trpcDir, { recursive: true });
  writeFileSync(
    path.join(trpcDir, "package.json"),
    JSON.stringify({ name: "trelon-ts-vs-trpc-bench", private: true, type: "module" }, null, 2),
  );
  execFileSync(
    "npm",
    ["install", "--no-audit", "--no-fund", "@trpc/server", "@trpc/client", "@standard-schema/spec"],
    { cwd: trpcDir, stdio: "inherit" },
  );
}

function baseCompilerOptions(extraPaths = {}) {
  return {
    target: "ES2022",
    lib: ["ES2022", "DOM"],
    module: "ESNext",
    moduleResolution: "bundler",
    strict: true,
    noUncheckedIndexedAccess: true,
    exactOptionalPropertyTypes: true,
    verbatimModuleSyntax: true,
    skipLibCheck: true,
    noEmit: true,
    types: [],
    paths: {
      ...extraPaths,
      "@standard-schema/spec": [STANDARD_SCHEMA_DTS],
    },
  };
}

function generateTrelon(dir, count) {
  mkdirSync(path.join(dir, "routes"), { recursive: true });
  writeFileSync(path.join(dir, "schema.ts"), SCHEMA_HELPER);

  writeFileSync(
    path.join(dir, "trelon.ts"),
    `import { createContext, defineTrelon } from "@trelon/router";

export const context = createContext({
  boot: async () => ({ env: "prod" as const, version: "1.0.0" }),
  request: async () => ({ requestId: "req-1" }),
});

export default defineTrelon().context(context);
`,
  );

  writeFileSync(
    path.join(dir, "mw.ts"),
    `import { t } from "@trelon/router";

export const rootMw = t.middleware(async (_cx, next) => {
  return next.provide({ logger: { log: (msg: string) => msg } }, { traceId: "t-1" });
});

export const authMw = t.middleware(async ({ req }, next) => {
  const token = req.headers.get("authorization");
  if (!token) {
    return new Response("Unauthorized", { status: 401 });
  }
  return next({ user: { id: "u-1", role: "admin" as "admin" | "member" } });
});
`,
  );

  writeFileSync(
    path.join(dir, "routes/root-layout.ts"),
    `import { t } from "@trelon/router";
import { authMw, rootMw } from "../mw.js";

export default t.layout("/*").use(rootMw).use(authMw);
`,
  );

  writeFileSync(
    path.join(dir, "routes/org-layout.ts"),
    `import { t } from "@trelon/router";

export default t.layout("/org/*").use(async (_cx, next) => {
  return next.provide({ perms: { canEdit: (role: string) => role === "admin" } }, { orgId: "org-1" });
});
`,
  );

  const numResources = Math.ceil(count / 5);
  const routeImports = [];
  const routeEntries = [];
  const routeLayoutEntries = [];
  const calls = [];
  const returnsSuffix = mode === "returns" ? ".returns({ 200: outSchema })" : "";

  let created = 0;
  for (let r = 0; r < numResources && created < count; r++) {
    const res = `res${r}`;
    const isOrg = r % 2 === 1;
    const prefix = isOrg ? `/org/${res}` : `/${res}`;
    const layouts = isOrg ? `["/*", "/org/*"]` : `["/*"]`;
    const base = isOrg ? `api.org.${res}` : `api.${res}`;

    const defs = [
      {
        suffix: "list",
        method: "GET",
        canonicalPath: prefix,
        call: `const r${created} = await ${base}.$get({ query: { page: "1", limit: "10" } }); const d${created}: { items: Array<{ id: string; name: string }>; total: number } = await r${created}.json();`,
        code: `import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";
import { schema } from "../schema.js";

const querySchema = schema<{ page?: string; limit?: string; q?: string }, { page: number; limit: number; q?: string }>();
const outSchema = schema<{ items: Array<{ id: string; name: string }>; total: number }>();

export default t.get("${prefix}").query(querySchema)${returnsSuffix}.handler(({ req, state, logger }) => {
  logger.log(state.traceId);
  return json({ items: [{ id: "1", name: req.query.q ?? "${res}" }], total: req.query.page + req.query.limit });
});
`,
      },
      {
        suffix: "get",
        method: "GET",
        canonicalPath: `${prefix}/:id`,
        call: `const r${created + 1} = await ${base}._id.$get({ param: { id: "1" } }); const d${created + 1}: { id: string; name: string; createdAt: string } = await r${created + 1}.json();`,
        code: `import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";
import { schema } from "../schema.js";

const paramsSchema = schema<{ id: string }, { id: string }>();
const outSchema = schema<{ id: string; name: string; createdAt: string }>();

export default t.get("${prefix}/:id").params(paramsSchema)${returnsSuffix}.handler(({ req, state }) => {
  return json({ id: req.params.id, name: state.user.id, createdAt: "2026-01-01" });
});
`,
      },
      {
        suffix: "create",
        method: "POST",
        canonicalPath: prefix,
        call: `const r${created + 2} = await ${base}.$post({ body: { name: "a", tags: ["x"] } }); const d${created + 2}: { id: string; name: string; created: boolean } = await r${created + 2}.json();`,
        code: `import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";
import { schema } from "../schema.js";

const bodySchema = schema<{ name: string; description?: string; tags: string[] }>();
const outSchema = schema<{ id: string; name: string; created: boolean }>();

export default t.post("${prefix}").body(bodySchema)${returnsSuffix}.handler(({ req }) => {
  return json({ id: "new-1", name: req.body.name, created: true });
});
`,
      },
      {
        suffix: "update",
        method: "PUT",
        canonicalPath: `${prefix}/:id`,
        call: `const r${created + 3} = await ${base}._id.$put({ param: { id: "1" }, body: { active: true } }); const d${created + 3}: { id: string; updated: boolean } = await r${created + 3}.json();`,
        code: `import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";
import { schema } from "../schema.js";

const paramsSchema = schema<{ id: string }>();
const bodySchema = schema<{ name?: string; active?: boolean }>();
const outSchema = schema<{ id: string; updated: boolean }>();

export default t.put("${prefix}/:id").params(paramsSchema).body(bodySchema)${returnsSuffix}.handler(({ req, state }) => {
  return json({ id: req.params.id, updated: Boolean(req.body.active ?? state.user.role) });
});
`,
      },
      {
        suffix: "delete",
        method: "DELETE",
        canonicalPath: `${prefix}/:id`,
        call: `const r${created + 4} = await ${base}._id.$delete({ param: { id: "1" } }); const d${created + 4}: { id: string; deleted: boolean } = await r${created + 4}.json();`,
        code: `import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";
import { schema } from "../schema.js";

const paramsSchema = schema<{ id: string }>();
const outSchema = schema<{ id: string; deleted: boolean }>();

export default t.delete("${prefix}/:id").params(paramsSchema)${returnsSuffix}.handler(({ req }) => {
  return json({ id: req.params.id, deleted: true });
});
`,
      },
    ];

    const grouped = new Map();
    for (const def of defs) {
      if (created >= count) break;
      const idx = created++;
      const file = `routes/${res}-${def.suffix}.ts`;
      writeFileSync(path.join(dir, file), def.code);
      routeImports.push(`import route_${idx} from "./${file.replace(/\.ts$/, ".js")}";`);
      calls.push(def.call);
      const list = grouped.get(def.canonicalPath) ?? [];
      list.push({ method: def.method, idx });
      grouped.set(def.canonicalPath, list);
    }

    for (const [p, methods] of grouped) {
      routeEntries.push(
        `    "${p}": { ${methods.map((m) => `${m.method}: route_${m.idx}`).join(", ")} },`,
      );
      routeLayoutEntries.push(
        `  "${p}": { ${methods.map((m) => `${m.method}: ${layouts}`).join(", ")} },`,
      );
    }
  }

  writeFileSync(
    path.join(dir, "routes.gen.ts"),
    `import { createTrelonApp } from "@trelon/router/server";
import trelon from "./trelon.js";
import layout_0 from "./routes/root-layout.js";
import layout_1 from "./routes/org-layout.js";
${routeImports.join("\n")}

const layoutParents = {
  "/*": [],
  "/org/*": ["/*"],
} as const;

const routeLayouts = {
${routeLayoutEntries.join("\n")}
} as const;

export const routeManifest = {
  layouts: {
    "/*": layout_0,
    "/org/*": layout_1,
  },
  routes: {
${routeEntries.join("\n")}
  },
  routeLayouts,
} as const;

export type RouteManifest = typeof routeManifest;
export type AppManifest = RouteManifest;
export { trelon };
export const app = createTrelonApp(routeManifest, trelon);

declare module "@trelon/router" {
  interface RouterRegister {
    AppContext: typeof trelon.$Infer.Context;
    LayoutTree: {
      "/*": typeof layout_0;
      "/org/*": typeof layout_1;
    };
    LayoutHierarchy: typeof layoutParents;
    RouteByPathMethod: typeof routeLayouts;
    RoutePath: keyof typeof routeLayouts;
  }
}
`,
  );

  writeFileSync(
    path.join(dir, "client.ts"),
    `import { createClient } from "@trelon/client";
import type { AppManifest } from "./routes.gen.js";

export const api = createClient<AppManifest>({ baseUrl: "http://localhost:3000" });

export async function runAll() {
  ${calls.join("\n  ")}
  return [${Array.from({ length: created }, (_, i) => `d${i}`).join(", ")}];
}
`,
  );

  const compilerOptions = baseCompilerOptions({
    "@trelon/router": [path.join(REPO_ROOT, "packages/router/dist/index.d.ts")],
    "@trelon/router/reply": [path.join(REPO_ROOT, "packages/router/dist/reply.d.ts")],
    "@trelon/router/server": [path.join(REPO_ROOT, "packages/router/dist/server/index.d.ts")],
    "@trelon/client": [path.join(REPO_ROOT, "packages/client/dist/index.d.ts")],
    "@trelon/utils": [path.join(REPO_ROOT, "packages/utils/dist/index.d.ts")],
  });

  writeFileSync(
    path.join(dir, "tsconfig.server.json"),
    JSON.stringify(
      {
        compilerOptions,
        include: ["schema.ts", "trelon.ts", "mw.ts", "routes/*.ts", "routes.gen.ts"],
      },
      null,
      2,
    ),
  );
  writeFileSync(
    path.join(dir, "tsconfig.full.json"),
    JSON.stringify(
      {
        compilerOptions,
        include: ["schema.ts", "trelon.ts", "mw.ts", "routes/*.ts", "routes.gen.ts", "client.ts"],
      },
      null,
      2,
    ),
  );
}

function generateTrpc(dir, count) {
  mkdirSync(path.join(dir, "routers"), { recursive: true });
  writeFileSync(path.join(dir, "schema.ts"), SCHEMA_HELPER);

  writeFileSync(
    path.join(dir, "trpc.ts"),
    `import { initTRPC, TRPCError } from "@trpc/server";

export type Context = {
  env: "prod";
  version: string;
  requestId: string;
  headers: Headers;
};

const trpc = initTRPC.context<Context>().create();

export const router = trpc.router;

const loggerMw = trpc.middleware(({ next }) => {
  return next({
    ctx: {
      logger: { log: (msg: string) => msg },
      traceId: "t-1",
    },
  });
});

const authMw = trpc.middleware(({ ctx, next }) => {
  const token = ctx.headers.get("authorization");
  if (!token) {
    throw new TRPCError({ code: "UNAUTHORIZED" });
  }
  return next({
    ctx: {
      user: { id: "u-1", role: "admin" as "admin" | "member" },
    },
  });
});

const orgMw = trpc.middleware(({ next }) => {
  return next({
    ctx: {
      perms: { canEdit: (role: string) => role === "admin" },
      orgId: "org-1",
    },
  });
});

export const authedProcedure = trpc.procedure.use(loggerMw).use(authMw);
export const orgProcedure = authedProcedure.use(orgMw);
`,
  );

  const numResources = Math.ceil(count / 5);
  const rootEntries = [];
  const orgEntries = [];
  const routerImports = [];
  const calls = [];
  const outputLine = (shape) => (mode === "returns" ? `.output(schema<${shape}>())` : "");

  let created = 0;
  for (let r = 0; r < numResources && created < count; r++) {
    const res = `res${r}`;
    const isOrg = r % 2 === 1;
    const proc = isOrg ? "orgProcedure" : "authedProcedure";
    const base = isOrg ? `api.org.${res}` : `api.${res}`;
    const procs = [];

    if (created < count) {
      procs.push(`  list: ${proc}
    .input(schema<{ page?: string; limit?: string; q?: string }, { page: number; limit: number; q?: string }>())
    ${outputLine("{ items: Array<{ id: string; name: string }>; total: number }")}
    .query(({ input, ctx }) => {
      ctx.logger.log(ctx.traceId);
      return { items: [{ id: "1", name: input.q ?? "${res}" }], total: input.page + input.limit };
    }),`);
      calls.push(
        `const d${created}: { items: Array<{ id: string; name: string }>; total: number } = await ${base}.list.query({ page: "1", limit: "10" });`,
      );
      created++;
    }
    if (created < count) {
      procs.push(`  get: ${proc}
    .input(schema<{ id: string }>())
    ${outputLine("{ id: string; name: string; createdAt: string }")}
    .query(({ input, ctx }) => {
      return { id: input.id, name: ctx.user.id, createdAt: "2026-01-01" };
    }),`);
      calls.push(
        `const d${created}: { id: string; name: string; createdAt: string } = await ${base}.get.query({ id: "1" });`,
      );
      created++;
    }
    if (created < count) {
      procs.push(`  create: ${proc}
    .input(schema<{ name: string; description?: string; tags: string[] }>())
    ${outputLine("{ id: string; name: string; created: boolean }")}
    .mutation(({ input }) => {
      return { id: "new-1", name: input.name, created: true };
    }),`);
      calls.push(
        `const d${created}: { id: string; name: string; created: boolean } = await ${base}.create.mutate({ name: "a", tags: ["x"] });`,
      );
      created++;
    }
    if (created < count) {
      procs.push(`  update: ${proc}
    .input(schema<{ id: string; name?: string; active?: boolean }>())
    ${outputLine("{ id: string; updated: boolean }")}
    .mutation(({ input, ctx }) => {
      return { id: input.id, updated: Boolean(input.active ?? ctx.user.role) };
    }),`);
      calls.push(
        `const d${created}: { id: string; updated: boolean } = await ${base}.update.mutate({ id: "1", active: true });`,
      );
      created++;
    }
    if (created < count) {
      procs.push(`  delete: ${proc}
    .input(schema<{ id: string }>())
    ${outputLine("{ id: string; deleted: boolean }")}
    .mutation(({ input }) => {
      return { id: input.id, deleted: true };
    }),`);
      calls.push(
        `const d${created}: { id: string; deleted: boolean } = await ${base}.delete.mutate({ id: "1" });`,
      );
      created++;
    }

    writeFileSync(
      path.join(dir, `routers/${res}.ts`),
      `import { schema } from "../schema.js";
import { ${proc}, router } from "../trpc.js";

export const ${res}Router = router({
${procs.join("\n")}
});
`,
    );
    routerImports.push(`import { ${res}Router } from "./routers/${res}.js";`);
    (isOrg ? orgEntries : rootEntries).push(`  ${res}: ${res}Router,`);
  }

  writeFileSync(
    path.join(dir, "app-router.ts"),
    `import { router } from "./trpc.js";
${routerImports.join("\n")}

const orgRouter = router({
${orgEntries.join("\n")}
});

export const appRouter = router({
${rootEntries.join("\n")}
  org: orgRouter,
});

export type AppRouter = typeof appRouter;
`,
  );

  writeFileSync(
    path.join(dir, "client.ts"),
    `import { createTRPCClient, httpBatchLink } from "@trpc/client";
import type { AppRouter } from "./app-router.js";

export const api = createTRPCClient<AppRouter>({
  links: [httpBatchLink({ url: "http://localhost:3000" })],
});

export async function runAll() {
  ${calls.join("\n  ")}
  return [${Array.from({ length: created }, (_, i) => `d${i}`).join(", ")}];
}
`,
  );

  const compilerOptions = baseCompilerOptions();
  writeFileSync(
    path.join(dir, "tsconfig.server.json"),
    JSON.stringify(
      { compilerOptions, include: ["schema.ts", "trpc.ts", "routers/*.ts", "app-router.ts"] },
      null,
      2,
    ),
  );
  writeFileSync(
    path.join(dir, "tsconfig.full.json"),
    JSON.stringify(
      {
        compilerOptions,
        include: ["schema.ts", "trpc.ts", "routers/*.ts", "app-router.ts", "client.ts"],
      },
      null,
      2,
    ),
  );
}

function parseDiag(output) {
  const num = (re) => {
    const match = output.match(re);
    return match ? Number(match[1].replace(/,/g, "")) : NaN;
  };
  return {
    types: num(/Types:\s+([\d,]+)/),
    instantiations: num(/Instantiations:\s+([\d,]+)/),
    memoryKB: num(/Memory used:\s+([\d,]+)K/),
    checkMs: num(/Check time:\s+([\d.]+)s/) * 1000,
    totalMs: num(/Total time:\s+([\d.]+)s/) * 1000,
  };
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function runTsc(tsconfigPath) {
  const samples = [];
  for (let i = 0; i < runs; i++) {
    const out = execFileSync(TSC_BIN, ["-p", tsconfigPath, "--extendedDiagnostics", "--noEmit"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    samples.push(parseDiag(out));
  }
  return {
    types: samples[0].types,
    instantiations: samples[0].instantiations,
    memoryMB: Math.round(median(samples.map((s) => s.memoryKB)) / 1024),
    checkMs: Math.round(median(samples.map((s) => s.checkMs))),
    totalMs: Math.round(median(samples.map((s) => s.totalMs))),
  };
}

ensureTrpcDependencies();

const workRoot = path.join(trpcDir, "generated");
rmSync(workRoot, { recursive: true, force: true });

const results = [];
for (const count of scales) {
  for (const fw of frameworks) {
    const dir = path.join(workRoot, `${fw}-${mode}-${count}`);
    if (fw === "trelon") generateTrelon(dir, count);
    else generateTrpc(dir, count);

    for (const scope of ["server", "full"]) {
      const stats = runTsc(path.join(dir, `tsconfig.${scope}.json`));
      results.push({ framework: fw, mode, routes: count, scope, ...stats });
      console.log(
        `${fw.padEnd(6)} ${String(count).padStart(3)} ${scope.padEnd(6)}  inst=${String(stats.instantiations).padStart(8)}  types=${String(stats.types).padStart(6)}  mem=${String(stats.memoryMB).padStart(4)}MB  check=${String(stats.checkMs).padStart(5)}ms  total=${String(stats.totalMs).padStart(5)}ms`,
      );
    }
  }
}

if (options.json) {
  writeFileSync(options.json, `${JSON.stringify(results, null, 2)}\n`);
}
