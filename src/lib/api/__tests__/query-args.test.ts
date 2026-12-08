import { describe, expect, it } from "vitest";
import { queryToArgs } from "@/lib/api/query-args";

const schema = {
  type: "object",
  properties: {
    from: { type: "string" },
    limit: { type: "integer" },
    include_inactive: { type: "boolean" },
    status: { type: "array", items: { type: "string" } },
  },
};

describe("queryToArgs", () => {
  it("tipa según el schema e ignora lo que no está", () => {
    const p = new URLSearchParams("from=2026-12-01&limit=20&include_inactive=true&status=active&status=reserved,finished&otro=x");
    expect(queryToArgs(p, schema)).toEqual({
      from: "2026-12-01",
      limit: 20,
      include_inactive: true,
      status: ["active", "reserved", "finished"],
    });
  });

  it("los vacíos no se mandan (quedan los defaults de la herramienta)", () => {
    expect(queryToArgs(new URLSearchParams("from=&limit="), schema)).toEqual({});
  });
});
