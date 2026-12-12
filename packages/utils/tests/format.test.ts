import { describe, expect, it } from "vitest";

import { isResponseFormat, RESPONSE_FORMAT_HEADER, type ResponseFormat } from "../src/format.js";

describe("RESPONSE_FORMAT_HEADER", () => {
  it("is the header reply helpers stamp and clients read", () => {
    expect(RESPONSE_FORMAT_HEADER).toBe("x-trelon-format");
  });
});

describe("isResponseFormat", () => {
  it("accepts every stamped format", () => {
    const formats: ResponseFormat[] = ["json", "text", "html", "binary", "stream", "redirect"];
    for (const format of formats) {
      expect(isResponseFormat(format)).toBe(true);
    }
  });

  it("rejects unknown or non-string values", () => {
    expect(isResponseFormat("xml")).toBe(false);
    expect(isResponseFormat("")).toBe(false);
    expect(isResponseFormat(undefined)).toBe(false);
    expect(isResponseFormat(null)).toBe(false);
    expect(isResponseFormat(200)).toBe(false);
  });
});
