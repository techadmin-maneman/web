// A list's older pages beneath its latest, which is read again in place (apps/ops/src/lib/older-pages.ts).

import { describe, expect, it } from "vitest";
import { withOlder } from "../../../../apps/ops/src/lib/older-pages.ts";

const page = (ids: string, next: string | null = "next") => ({ rows: Array.from(ids, (id) => ({ id })), next });
const shown = (latest: string, before: string | null) => {
  const { rows, next } = withOlder(page(latest, "latest"), before === null ? null : page(before, "before"));
  return [rows.map((row) => row.id).join(""), next];
};

describe("the latest page with the older ones beneath", () => {
  it("is the latest page alone until older ones are asked for", () => {
    expect(shown("abc", null)).toEqual(["abc", "latest"]);
  });

  it("keeps the rows beneath, those that new ones pushed off the latest page among them", () => {
    expect(shown("abc", "abcdef")).toEqual(["abcdef", "before"]);
    expect(shown("yza", "abcdef")).toEqual(["yzabcdef", "before"]);
  });

  it("draws one that moved up once, where it is now, and one that has gone not at all", () => {
    expect(shown("eab", "abcdef")).toEqual(["eabcdf", "before"]);
    expect(shown("acd", "abcdef")).toEqual(["acdef", "before"]);
  });

  it("asks for the older ones again once more is new than the latest page holds", () => {
    expect(shown("xyz", "abcdef")).toEqual(["xyz", "latest"]);
  });
});
