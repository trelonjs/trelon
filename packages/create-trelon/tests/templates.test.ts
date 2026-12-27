import { renderManifest, resolveConfig, type ScanResult } from "@trelon/cli/codegen";
import { describe, expect, it } from "vitest";

import { staticRoutesGenTemplate } from "../src/templates/base.js";

// The scaffold's static manifest must stay byte-identical to what the CLI
// renders for the starter project, so generated projects match a real scan.
const STARTER_SCAN: ScanResult = {
  routes: [
    {
      filePath: "src/routes/index.get.ts",
      absolutePath: "/proj/src/routes/index.get.ts",
      method: "GET",
      canonicalPath: "/",
      segmentHierarchy: [""],
    },
  ],
  layouts: [
    {
      filePath: "src/routes/$.ts",
      absolutePath: "/proj/src/routes/$.ts",
      layoutId: "/*",
      targetSegment: "",
    },
  ],
  diagnostics: [],
};

describe("staticRoutesGenTemplate", () => {
  it("matches @trelon/cli renderManifest for the starter scan", () => {
    const rendered = renderManifest(
      STARTER_SCAN,
      resolveConfig({ serverDir: "src" }),
      "/proj",
      true,
    );
    expect(staticRoutesGenTemplate()).toBe(rendered);
  });
});
