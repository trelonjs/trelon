import type { StandardSchemaV1 } from "@standard-schema/spec";
import { describe, expect, it } from "vitest";

import { UnsupportedMediaTypeError, ValidationError } from "../src/index.js";
import { unsupportedMediaType } from "../src/shared/media.js";

describe("validation errors and response validation", () => {
  it("ValidationError carries issues and the failing facet", () => {
    const issues: StandardSchemaV1.Issue[] = [
      { message: "Expected string, received number", path: ["email"] },
    ];
    const error = new ValidationError(issues, "body");

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("ValidationError");
    expect(error.facet).toBe("body");
    expect(error.issues).toBe(issues);
    expect(error.message).toContain("body");
  });

  it("unsupportedMediaType builds a 415 response", async () => {
    const res = unsupportedMediaType({ message: "Unsupported Media Type" });

    expect(res.status).toBe(415);
    expect(await res.json()).toEqual({ message: "Unsupported Media Type" });
  });

  it("UnsupportedMediaTypeError exposes status and a lazily built 415 response", async () => {
    const err = new UnsupportedMediaTypeError("Expected application/json");

    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe("UnsupportedMediaTypeError");
    expect(err.status).toBe(415);
    expect(err.message).toBe("Expected application/json");
    expect(err.response.status).toBe(415);
    expect(await err.response.json()).toEqual({ message: "Expected application/json" });
  });
});
