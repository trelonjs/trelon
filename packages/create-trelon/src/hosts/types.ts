import type { HostId } from "../core/types.js";

export type HostRuntime = "node" | "fetch";

export interface HostDefinition {
  id: Exclude<HostId, "none">;
  label: string;
  /** Host runtime model; hosts are composed inside `src/server.ts`. */
  runtime: HostRuntime;
  dependencies: string[];
  devDependencies: string[];
  /** Host setup snippet composed into `src/server.ts` so unmatched requests fall through to it. */
  template: string;
}
