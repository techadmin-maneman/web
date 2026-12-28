// A try ends once and for good, on its own call, and no approval goes by a test call nobody read (./tries-by-chance.ts).

import { beforeEach, expect, it } from "vitest";
import { captureLogs, markDatabase } from "../basics.ts";
import { reached, wrongIn } from "./tries-by-chance.ts";

beforeEach(async () => {
  captureLogs();
  await markDatabase();
});

it.each(Array.from({ length: 24 }, (_, seed) => seed + 1))(
  "holds in the world of seed %i",
  { timeout: 60_000 },
  async (seed) => {
    expect(await wrongIn(seed)).toEqual([]);
  },
);

it("comes to every end, and to approvals given and refused, in those worlds", () => {
  const ends = ["scored", "not_scored", "nobody", "not_placed", "not_known", "approval done", "approval conflict"];
  expect(ends.filter((end) => (reached.get(end) ?? 0) < 3)).toEqual([]);
});
