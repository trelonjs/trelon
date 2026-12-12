import type { FrameworkDefinition } from "./types.js";

export const none: FrameworkDefinition = {
  id: "none",
  label: "API only",
  group: "api",
  serverDir: "src",
  ownsDeployment: false,
  extensionlessImports: false,
  addsStartScript: true,
  dependencies: ["@trelon/router", "@trelon/runtime"],
  devDependencies: ["@trelon/cli", "@trelon/plugin", "typescript@^6.0.3", "vite"],
  layer: () => ({ files: {} }),
};
