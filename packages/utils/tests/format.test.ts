import { describe, expect, it } from "vitest";

import {
  isResponseFormat,
  mediaTypeFor,
  RESPONSE_FORMAT_HEADER,
  sniffResponseFormat,
  type ResponseFormat,
} from "../src/format.js";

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

describe("mediaTypeFor", () => {
  it("maps each format to its served media type", () => {
    expect(mediaTypeFor("json")).toBe("application/json");
    expect(mediaTypeFor("text")).toBe("text/plain");
    expect(mediaTypeFor("html")).toBe("text/html");
    expect(mediaTypeFor("binary")).toBe("application/octet-stream");
    expect(mediaTypeFor("stream")).toBe("application/octet-stream");
    expect(mediaTypeFor("redirect")).toBeUndefined();
  });
});

describe("sniffResponseFormat", () => {
  it("classifies by content type", () => {
    expect(sniffResponseFormat("text/event-stream")).toBe("stream");
    expect(sniffResponseFormat("text/html; charset=utf-8")).toBe("html");
    expect(sniffResponseFormat("text/plain")).toBe("text");
    expect(sniffResponseFormat("application/vnd.api+json")).toBe("json");
    expect(sniffResponseFormat("image/png")).toBe("binary");
    expect(sniffResponseFormat("application/octet-stream")).toBe("binary");
  });

  it("defaults to json for missing or unknown types", () => {
    expect(sniffResponseFormat(null)).toBe("json");
    expect(sniffResponseFormat(undefined)).toBe("json");
    expect(sniffResponseFormat("application/xml")).toBe("json");
  });
});
