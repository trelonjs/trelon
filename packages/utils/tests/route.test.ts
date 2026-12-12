import { describe, expect, it } from "vitest";

import {
  DEFAULT_HTTP_METHODS,
  HTTP_METHODS,
  joinRoutePath,
  normalizeBasePath,
} from "../src/route.js";

describe("normalizeBasePath", () => {
  it("returns empty for missing or root base paths", () => {
    expect(normalizeBasePath()).toBe("");
    expect(normalizeBasePath("")).toBe("");
    expect(normalizeBasePath("/")).toBe("");
  });

  it("adds a leading slash and strips a trailing slash", () => {
    expect(normalizeBasePath("api")).toBe("/api");
    expect(normalizeBasePath("/api/")).toBe("/api");
    expect(normalizeBasePath(" /api/v1/ ")).toBe("/api/v1");
  });
});

describe("joinRoutePath", () => {
  it("joins base and route paths", () => {
    expect(joinRoutePath("", "/users")).toBe("/users");
    expect(joinRoutePath("/api", "/users")).toBe("/api/users");
    expect(joinRoutePath("/api/", "users")).toBe("/api/users");
    expect(joinRoutePath("/api", "/")).toBe("/api");
  });
});

describe("HTTP_METHODS", () => {
  it("lists every routable method, including OPTIONS and QUERY", () => {
    expect(HTTP_METHODS).toEqual([
      "GET",
      "POST",
      "PUT",
      "DELETE",
      "PATCH",
      "OPTIONS",
      "QUERY",
    ]);
  });
});

describe("DEFAULT_HTTP_METHODS", () => {
  it("lists the default methods used for ANY routes without an explicit list", () => {
    expect(DEFAULT_HTTP_METHODS).toEqual(["GET", "POST", "PUT", "DELETE", "PATCH"]);
  });
});
