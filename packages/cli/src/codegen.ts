export * from "./paths.js";
export * from "./scaffold.js";
export {
  defineConfig,
  resolveConfig,
  resolvePaths,
  type ResolvedTrelonConfig,
  type TrelonConfig,
  type TrelonConfigExport,
  type TrelonPaths,
} from "./config-shared.js";
export { renderManifest } from "./render.js";
export type {
  DiscoveredLayout,
  DiscoveredRoute,
  ExpectedExport,
  ScanDiagnostic,
  ScanResult,
} from "./scan-types.js";
