import { DEFAULT_NITRO_PRESET } from "../core/presets.js";
import type { FrameworkId, ResolvedScaffold } from "../core/types.js";
import {
  patchNextConfig,
  patchNuxtConfig,
  patchReactRouterRoutes,
  patchViteConfig,
} from "./config-patch.js";
import type { ConfigPatch, FrameworkDefinition, FrameworkTemplate } from "./types.js";

const CONFIG_EXTS = [".ts", ".mts", ".js", ".mjs"] as const;
const configCandidates = (stem: string) => CONFIG_EXTS.map((ext) => `${stem}${ext}`);

const UI_DEPS = ["@trelon/router", "@trelon/client"];
const UI_DEV_DEPS = ["@trelon/cli", "@trelon/plugin"];

function viteConfigPatch(
  scaffold: ResolvedScaffold,
  options: { trelonOptions?: Record<string, unknown>; explicitNitro?: boolean } = {},
): ConfigPatch {
  const nitro = Boolean(options.explicitNitro && scaffold.preset !== undefined);
  const presetOption =
    !nitro &&
    scaffold.preset &&
    (scaffold.presetExplicit || scaffold.preset !== DEFAULT_NITRO_PRESET)
      ? { nitro: { preset: scaffold.preset } }
      : undefined;
  const trelonOptions =
    options.trelonOptions || presetOption
      ? { ...options.trelonOptions, ...presetOption }
      : undefined;
  const args = trelonOptions ? JSON.stringify(trelonOptions) : "";
  const lines = [
    `import { trelon } from "@trelon/plugin/vite";`,
    ...(nitro ? [`import { nitro } from "nitro/vite";`] : []),
    `plugins: [trelon(${args}), /* ...your plugins */${nitro ? " nitro()" : ""}]`,
  ];
  return {
    candidates: configCandidates("vite.config"),
    patch: (source) => patchViteConfig(source, { trelonOptions, nitro }),
    manualStep: `Add Trelon to your Vite config:\n${lines.map((line) => `  ${line}`).join("\n")}`,
  };
}

const spaLayer = (scaffold: ResolvedScaffold) => ({
  files: {},
  config: viteConfigPatch(scaffold),
});

function defineFramework(
  spec: Omit<
    FrameworkDefinition,
    "serverDir" | "extensionlessImports" | "dependencies" | "devDependencies"
  > &
    Partial<
      Pick<
        FrameworkDefinition,
        "serverDir" | "extensionlessImports" | "dependencies" | "devDependencies"
      >
    >,
): FrameworkDefinition {
  return {
    serverDir: "src/server",
    extensionlessImports: false,
    dependencies: UI_DEPS,
    devDependencies: UI_DEV_DEPS,
    ...spec,
  };
}

export const VITE_TEMPLATES: readonly FrameworkTemplate[] = [
  { id: "react", label: "React" },
  { id: "vue", label: "Vue" },
  { id: "svelte", label: "Svelte" },
  { id: "solid", label: "Solid" },
  { id: "preact", label: "Preact" },
];

const NEXT_API_ROUTE = `import app from "@/server/server";

const handle = (request: Request) => app.fetch(request);

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
export const OPTIONS = handle;
export const HEAD = handle;
`;

const NUXT_API_ROUTE = `import app from "../../api/server";

export default defineEventHandler((event) => app.fetch(toWebRequest(event)));
`;

const REACT_ROUTER_API_ROUTE = `import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";

import app from "../server/server";

const handle = ({ request }: LoaderFunctionArgs | ActionFunctionArgs) => app.fetch(request);

export const loader = handle;
export const action = handle;
`;

const SVELTEKIT_API_ROUTE = `import type { RequestHandler } from "./$types";

import app from "../../../server/server";

export const fallback: RequestHandler = ({ request }) => app.fetch(request);
`;

const TANSTACK_START_API_ROUTE = `import { createFileRoute } from "@tanstack/react-router";

import app from "../../server/server";

export const Route = createFileRoute("/api/$")({
  server: {
    handlers: {
      ANY: ({ request }) => app.fetch(request),
    },
  },
});
`;

export const FRAMEWORKS: Record<FrameworkId, FrameworkDefinition> = {
  none: defineFramework({
    id: "none",
    label: "API only",
    group: "api",
    serverDir: "src",
    ownsDeployment: false,
    dependencies: ["@trelon/router"],
    devDependencies: [...UI_DEV_DEPS, "typescript@^6.0.3", "vite"],
    layer: () => ({ files: {} }),
  }),
  "tanstack-router": defineFramework({
    id: "tanstack-router",
    label: "TanStack Router",
    group: "spa",
    ownsDeployment: false,
    generator: ({ projectName, packageManager }) => ({
      pkg: "@tanstack/cli@latest",
      args: [
        "create",
        projectName,
        "--router-only",
        "--blank",
        "--no-install",
        "--no-git",
        "--no-toolchain",
        "--yes",
        "--package-manager",
        packageManager,
      ],
    }),
    layer: spaLayer,
  }),
  "react-router": defineFramework({
    id: "react-router",
    label: "React Router",
    group: "fullstack",
    serverDir: "app/server",
    ownsDeployment: true,
    clientFile: "app/api.ts",
    generator: ({ projectName, packageManager }) => ({
      pkg: "create-react-router@latest",
      args: [
        projectName,
        "--yes",
        "--no-install",
        "--no-git-init",
        "--no-agent-skills",
        "--package-manager",
        packageManager,
      ],
    }),
    layer: (scaffold) => ({
      files: { "app/routes/api.ts": REACT_ROUTER_API_ROUTE },
      config: [
        viteConfigPatch(scaffold),
        {
          candidates: ["app/routes.ts"],
          patch: patchReactRouterRoutes,
          manualStep:
            'Register the API in app/routes.ts: import { route } from "@react-router/dev/routes"; and add route("api/*", "routes/api.ts") to the exported array.',
        },
      ],
    }),
  }),
  "tanstack-start": defineFramework({
    id: "tanstack-start",
    label: "TanStack Start",
    group: "fullstack",
    ownsDeployment: false,
    generator: ({ projectName, packageManager }) => ({
      pkg: "@tanstack/cli@latest",
      args: [
        "create",
        projectName,
        "--blank",
        "--no-install",
        "--no-git",
        "--no-toolchain",
        "--yes",
        "--package-manager",
        packageManager,
      ],
    }),
    layer: (scaffold) => ({
      files: { "src/routes/api/$.tsx": TANSTACK_START_API_ROUTE },
      config: viteConfigPatch(scaffold, { explicitNitro: true }),
    }),
  }),
  nextjs: defineFramework({
    id: "nextjs",
    label: "Next.js",
    group: "fullstack",
    ownsDeployment: true,
    extensionlessImports: true,
    clientBaseUrl: "http://localhost:3000/api",
    generator: ({ projectName, packageManager }) => ({
      pkg: "create-next-app@latest",
      args: [
        projectName,
        "--ts",
        "--app",
        "--src-dir",
        "--eslint",
        "--no-tailwind",
        "--import-alias",
        "@/*",
        "--skip-install",
        "--disable-git",
        "--yes",
        `--use-${packageManager}`,
      ],
    }),
    layer: () => ({
      files: { "src/app/api/[[...slug]]/route.ts": NEXT_API_ROUTE },
      config: {
        candidates: configCandidates("next.config"),
        patch: patchNextConfig,
        manualStep:
          'Wrap your Next.js config: import { createTrelon } from "@trelon/plugin/next"; export default createTrelon()(nextConfig);',
      },
    }),
  }),
  nuxt: defineFramework({
    id: "nuxt",
    label: "Nuxt",
    group: "fullstack",
    serverDir: "api",
    ownsDeployment: true,
    clientFile: "app/api.ts",
    clientBaseUrl: "http://localhost:3000/api",
    generator: ({ projectName, packageManager }) => ({
      pkg: "create-nuxt@latest",
      args: [
        projectName,
        "--template",
        "minimal",
        "--no-install",
        "--no-gitInit",
        "--no-modules",
        "--packageManager",
        packageManager,
      ],
    }),
    layer: () => ({
      files: {
        "server/api/[...slug].ts": NUXT_API_ROUTE,
        "server/api/index.ts": 'export { default } from "./[...slug]";\n',
      },
      config: {
        candidates: configCandidates("nuxt.config"),
        patch: patchNuxtConfig,
        manualStep:
          'Add Trelon to your Nuxt config: import { trelon } from "@trelon/plugin/vite"; export default defineNuxtConfig({ vite: { plugins: [trelon({ cwd: process.cwd() })] } });',
      },
    }),
  }),
  sveltekit: defineFramework({
    id: "sveltekit",
    label: "SvelteKit",
    group: "fullstack",
    ownsDeployment: true,
    generator: ({ projectName }) => ({
      pkg: "sv@latest",
      args: [
        "create",
        projectName,
        "--template",
        "minimal",
        "--types",
        "ts",
        "--no-add-ons",
        "--no-install",
      ],
    }),
    layer: (scaffold) => ({
      files: { "src/routes/api/[...path]/+server.ts": SVELTEKIT_API_ROUTE },
      config: viteConfigPatch(scaffold),
    }),
  }),
  vite: defineFramework({
    id: "vite",
    label: "Vite",
    group: "spa",
    ownsDeployment: false,
    devDependencies: [...UI_DEV_DEPS, "typescript@^6.0.3"],
    templates: VITE_TEMPLATES,
    generator: ({ projectName, template }) => ({
      pkg: "create-vite@latest",
      args: [projectName, "--template", `${template}-ts`, "--no-interactive", "--no-immediate"],
    }),
    layer: spaLayer,
  }),
};

export const FRAMEWORK_IDS: FrameworkId[] = Object.keys(FRAMEWORKS) as FrameworkId[];

export function getFramework(id: string): FrameworkDefinition {
  const definition = FRAMEWORKS[id as FrameworkId];
  if (!definition) {
    throw new Error(`Unknown framework "${id}". Available: ${FRAMEWORK_IDS.join(", ")}.`);
  }
  return definition;
}
