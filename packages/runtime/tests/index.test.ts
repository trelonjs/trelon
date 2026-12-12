import { describe, it, expect } from "vitest";

import { createTrelonApp } from "../src/index.js";

describe("@trelon/runtime", () => {
  it("exports createTrelonApp", () => {
    expect(typeof createTrelonApp).toBe("function");
  });
});
