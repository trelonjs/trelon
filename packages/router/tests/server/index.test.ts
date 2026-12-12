import { describe, it, expect } from "vitest";

import { createTrelonApp } from "../../src/server/index.js";

describe("@trelon/router/server", () => {
  it("exports createTrelonApp", () => {
    expect(typeof createTrelonApp).toBe("function");
  });
});
