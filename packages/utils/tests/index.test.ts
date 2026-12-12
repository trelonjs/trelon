import { describe, it, expect } from "vitest";

import { isResponseFormat, joinRoutePath, RESPONSE_FORMAT_HEADER } from "../src/index.js";

describe("@trelon/utils", () => {
  it("exports the shared route-path and response-format primitives", () => {
    expect(typeof joinRoutePath).toBe("function");
    expect(typeof isResponseFormat).toBe("function");
    expect(RESPONSE_FORMAT_HEADER).toBe("x-trelon-format");
  });
});
