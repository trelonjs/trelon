import { t } from "@trelon/router";
import { extractRouteParamSlots, parseRouteSegments } from "@trelon/utils";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { resolveToolInputPlan, resolveToolOutputSchema } from "../src/schema.js";

function slotsFor(path: string) {
  return extractRouteParamSlots(parseRouteSegments(path));
}

describe("resolveToolInputPlan", () => {
  it("flattens non-colliding params, query, and object body into one input schema", async () => {
    const route = t
      .post("/planets/:id")
      .params(z.object({ id: z.string() }))
      .query(z.object({ search: z.string().optional() }))
      .body(z.object({ name: z.string(), moons: z.array(z.string()).optional() }), "form");
    const plan = await resolveToolInputPlan([route], slotsFor("/planets/:id"));

    expect(plan).toEqual({
      mode: "flat",
      schema: {
        type: "object",
        properties: {
          id: { type: "string" },
          search: { type: "string" },
          name: { type: "string" },
          moons: { type: "array", items: { type: "string" } },
        },
        required: ["id", "name"],
      },
      paramKeys: new Set(["id"]),
      queryKeys: new Set(["search"]),
      bodyKeys: new Set(["name", "moons"]),
      bodyMode: "form",
      hasBody: true,
    });
  });

  it("switches to faceted input when keys collide across params, query, and body", async () => {
    const paramCollision = t
      .put("/planets/:id")
      .params(z.object({ id: z.string() }))
      .query(z.object({ label: z.string().optional() }))
      .body(z.object({ id: z.number(), label: z.string() }), "urlencoded");
    const queryCollision = t
      .post("/widgets")
      .query(z.object({ name: z.string() }))
      .body(z.object({ name: z.number() }));

    expect(await resolveToolInputPlan([paramCollision], slotsFor("/planets/:id"))).toEqual({
      mode: "faceted",
      schema: {
        type: "object",
        properties: {
          params: {
            type: "object",
            properties: { id: { type: "string" } },
            required: ["id"],
          },
          query: {
            type: "object",
            properties: { label: { type: "string" } },
          },
          body: {
            type: "object",
            properties: { id: { type: "number" }, label: { type: "string" } },
            required: ["id", "label"],
          },
        },
        required: ["params", "body"],
      },
      bodyMode: "urlencoded",
      hasBody: true,
    });

    expect(await resolveToolInputPlan([queryCollision], [])).toEqual({
      mode: "faceted",
      schema: {
        type: "object",
        properties: {
          query: {
            type: "object",
            properties: { name: { type: "string" } },
            required: ["name"],
          },
          body: {
            type: "object",
            properties: { name: { type: "number" } },
            required: ["name"],
          },
        },
        required: ["query", "body"],
      },
      hasBody: true,
    });
  });

  it("wraps non-object bodies under the body key", async () => {
    const route = t
      .post("/upload-batch")
      .query(z.object({ dryRun: z.coerce.boolean().optional() }))
      .body(z.array(z.string()));
    const plan = await resolveToolInputPlan([route], []);

    expect(plan).toEqual({
      mode: "flat",
      schema: {
        type: "object",
        properties: {
          dryRun: { type: "boolean" },
          body: { type: "array", items: { type: "string" } },
        },
        required: ["body"],
      },
      paramKeys: new Set(),
      queryKeys: new Set(["dryRun"]),
      bodyKeys: new Set(),
      wrappedBodyKey: "body",
      hasBody: true,
    });
  });

  it("rewrites component refs and attaches transitive nested $defs used by the input", async () => {
    const Leaf = z.object({ value: z.string() }).meta({ ref: "Leaf" });
    const Branch = z.object({ leaf: Leaf }).meta({ ref: "Branch" });
    const Tree = z.object({ branch: Branch }).meta({ ref: "Tree" });

    const route = t.post("/trees").body(z.object({ tree: Tree, note: z.string().optional() }));
    const plan = await resolveToolInputPlan([route], []);

    expect(JSON.stringify(plan.schema)).not.toContain("#/components/schemas/");
    expect(plan).toEqual({
      mode: "flat",
      schema: {
        type: "object",
        properties: {
          tree: { $ref: "#/$defs/Tree" },
          note: { type: "string" },
        },
        required: ["tree"],
        $defs: {
          Tree: {
            type: "object",
            properties: { branch: { $ref: "#/$defs/Branch" } },
            required: ["branch"],
          },
          Branch: {
            type: "object",
            properties: { leaf: { $ref: "#/$defs/Leaf" } },
            required: ["leaf"],
          },
          Leaf: {
            type: "object",
            properties: { value: { type: "string" } },
            required: ["value"],
          },
        },
      },
      paramKeys: new Set(),
      queryKeys: new Set(),
      bodyKeys: new Set(["tree", "note"]),
      hasBody: true,
    });
  });
});

describe("resolveToolOutputSchema", () => {
  it("resolves a single 2xx object response as an object-rooted output schema", async () => {
    const route = t
      .get("/report")
      .returns({ 201: z.object({ id: z.string(), ready: z.boolean() }) })
      .handler(() => new Response());
    const schema = await resolveToolOutputSchema(route);

    expect(schema).toEqual({
      type: "object",
      properties: { id: { type: "string" }, ready: { type: "boolean" } },
      required: ["id", "ready"],
      additionalProperties: false,
    });
  });

  it("omits non-object response roots", async () => {
    const route = t
      .get("/tags")
      .returns({ 200: z.array(z.string()) })
      .handler(() => new Response());

    expect(await resolveToolOutputSchema(route)).toBeUndefined();
  });

  it("omits output schemas for 204 and 304 responses", async () => {
    const with204 = t
      .get("/jobs")
      .returns({ 200: z.object({ id: z.string() }), 204: z.null() })
      .handler(() => new Response());
    const with304 = t
      .get("/cached")
      .returns({ 200: z.object({ id: z.string() }), 304: z.null() })
      .handler(() => new Response());

    expect(await resolveToolOutputSchema(with204)).toBeUndefined();
    expect(await resolveToolOutputSchema(with304)).toBeUndefined();
  });

  it("omits output schemas when multiple 2xx responses exist", async () => {
    const route = t
      .put("/things")
      .returns({
        200: z.object({ updated: z.boolean() }),
        201: z.object({ created: z.boolean() }),
      })
      .handler(() => new Response());

    expect(await resolveToolOutputSchema(route)).toBeUndefined();
  });
});
