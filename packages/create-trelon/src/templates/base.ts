import type { BootBinding } from "../addons/types.js";
import { DEFAULT_NITRO_PRESET } from "../core/presets.js";

export function packageJsonTemplate(
  projectName: string,
  scripts: Record<string, string> = {},
): string {
  const pkg = {
    name: projectName,
    version: "0.0.1",
    private: true,
    type: "module",
    scripts: {
      dev: "vite",
      build: "vite build",
      ...scripts,
    },
  };

  return `${JSON.stringify(pkg, null, 2)}\n`;
}

export function tsconfigTemplate(): string {
  return `${JSON.stringify(
    {
      compilerOptions: {
        target: "ES2022",
        module: "NodeNext",
        moduleResolution: "NodeNext",
        strict: true,
        skipLibCheck: true,
        esModuleInterop: true,
      },
      include: [
        "src/**/*",
        "src/.trelon/**/*",
        "tests/**/*",
        "trelon.config.ts",
        "vite.config.ts",
        "vitest.config.ts",
      ],
    },
    null,
    2,
  )}\n`;
}

export function gitignoreTemplate(): string {
  return `node_modules/
dist/
.output/
.nitro/
.env
.env.*
!.env.example
*.log
local.db
drizzle/
`;
}

export const APP_CONTEXT_AUGMENTATION = `declare module "@trelon/router" {
  interface RouterRegister {
    AppContext: typeof context.$Infer;
  }
}`;

export function trelonConfigTemplate(serverDir: string, extensionless = false): string {
  const extension = extensionless ? "\n  extension: false," : "";
  return `import { defineConfig } from "@trelon/cli";

export default defineConfig({
  serverDir: "${serverDir}",
  routesDir: "routes",
  outputDir: ".trelon",
  server: "server.ts",${extension}
});
`;
}

export function viteConfigTemplate(preset?: string, explicit = false): string {
  const includePreset = preset && (explicit || preset !== DEFAULT_NITRO_PRESET);
  const pluginCall = includePreset ? `trelon({ nitro: { preset: "${preset}" } })` : "trelon()";
  return `import { defineConfig } from "vite";
import { trelon } from "@trelon/plugin/vite";

export default defineConfig({
  plugins: [${pluginCall}],
});
`;
}

export function vitestConfigTemplate(): string {
  return `import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    dir: "./tests",
    environment: "node",
  },
});
`;
}

export function nitroConfigTemplate(preset: string): string {
  return `import { defineConfig } from "nitro/config";

export default defineConfig({
  preset: "${preset}",
});
`;
}

export function contextTemplate(bindings: BootBinding[]): string {
  const imports = bindings.map((b) => `import { ${b.factoryName} } from "${b.importPath}";`);

  const bootBlock =
    bindings.length > 0
      ? `  boot: () => ({\n${bindings.map((b) => `    ${b.key}: ${b.factoryName}(),`).join("\n")}\n  }),\n`
      : "";
  const importBlock = imports.length > 0 ? `${imports.join("\n")}\n\n` : "";

  return `${importBlock}import { createContext } from "@trelon/router";

export const context = createContext({
${bootBlock}  request: () => ({
    requestId: crypto.randomUUID(),
  }),
});
`;
}

/** `basePath` is set when the API shares an origin with a UI, so unmatched URLs fall through to the UI. */
export function serverTsTemplate(basePath?: string, extensionless = false): string {
  const ext = extensionless ? "" : ".js";
  const options = [...(basePath ? [`  basePath: "${basePath}",`] : []), `  context,`].join("\n");
  return `import { defineTrelon } from "@trelon/router/server";
import { routeManifest } from "./.trelon/routes.gen${ext}";
import { context } from "./context${ext}";

export default defineTrelon(routeManifest, {
${options}
});

${APP_CONTEXT_AUGMENTATION}
`;
}

export function rootLayoutTemplate(): string {
  return `import { t } from "@trelon/router";

export default t.layout("/*").use(async ({ req }, next) => {
  return await next({ segment: req.params._splat });
});
`;
}

export function indexRouteTemplate(): string {
  return `import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";

export default t.get("/").handler(({ req }) => {
  return json({ message: \`Welcome to Trelon! \${req.path}\` });
});
`;
}

export function indexTestTemplate({
  serverImport,
  basePath,
  useFetch = false,
  expectedMessage,
}: {
  serverImport: string;
  basePath?: string | undefined;
  useFetch?: boolean | undefined;
  expectedMessage: string;
}): string {
  const routePath = basePath ?? "/";
  const unknownPath = basePath ? `${basePath}/nope` : "/nope";
  const request = (path: string) =>
    useFetch ? `app.fetch(new Request("http://localhost${path}"))` : `app.request("${path}")`;

  return `import { describe, expect, it } from "vitest";

import app from "${serverImport}";

describe("GET ${routePath}", () => {
  it("returns 200", async () => {
    const res = await ${request(routePath)};

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      message: "${expectedMessage}",
    });
  });

  it("returns 404 for an unknown path", async () => {
    const res = await ${request(unknownPath)};
    expect(res.status).toBe(404);
  });
});
`;
}

export function staticRoutesGenTemplate(extensionless = false): string {
  const ext = extensionless ? "" : ".js";
  return `// Generated by @trelon/cli. Do not edit directly.
import layout_0 from "../routes/$${ext}";
import route_0 from "../routes/index.get${ext}";

const layoutParents = {
  "/*": [],
} as const;

const routeLayouts = {
  "/": { GET: ["/*"] },
} as const;

export const routeManifest = {
  layouts: {
    "/*": layout_0,
  },
  routes: {
    "/": { GET: route_0 },
  },
  routeLayouts,
} as const;

export type RouteManifest = typeof routeManifest;
export type AppManifest = RouteManifest;

declare module "@trelon/router" {
  interface RouterRegister {
    LayoutTree: {
      "/*": typeof layout_0;
    };
    LayoutHierarchy: typeof layoutParents;
    RouteByPathMethod: typeof routeLayouts;
    RoutePath: keyof typeof routeLayouts;
  }
}
`;
}

/** Typed client starter for UI projects; routes come from the generated manifest. */
export function apiClientTemplate({
  serverDir,
  manifestImport,
  baseUrl,
}: {
  serverDir: string;
  manifestImport: string;
  baseUrl: string;
}): string {
  return `import { createClient } from "@trelon/client";

import type { AppManifest } from "${manifestImport}";

export const api = createClient<AppManifest>({
  baseUrl: "${baseUrl}",
});

// Call routes with the same shape as the files under ${serverDir}/routes:
//
//   const response = await api.get("/"); // GET /api
//   if (response.ok) console.log(await response.json());
`;
}
