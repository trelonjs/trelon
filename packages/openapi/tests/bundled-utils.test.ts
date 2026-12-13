import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * `@trelon/utils` is a devDependency bundled into `dist` by tsdown, never published.
 * A leaked import would break every consumer. The root `test` script builds
 * packages first, so `dist` exists here; a direct vitest run without a build skips.
 */
describe("dist bundles @trelon/utils", () => {
  it("no dist output imports @trelon/utils", () => {
    const dist = join(process.cwd(), "dist");
    if (!existsSync(dist)) return;

    const offenders: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(path);
        } else if (/\.(js|cjs|d\.ts|d\.cts)$/.test(entry.name)) {
          if (readFileSync(path, "utf-8").includes("@trelon/utils")) offenders.push(path);
        }
      }
    };
    walk(dist);

    expect(offenders).toEqual([]);
  });
});
