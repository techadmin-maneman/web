// Every agent ends in step whatever happened on the way, and no call ever goes by words nobody approved
// (./agents-by-chance.ts).

import { beforeEach, expect, it } from "vitest";
import { captureLogs, markDatabase } from "../basics.ts";
import { wrongIn } from "./agents-by-chance.ts";

beforeEach(async () => {
  captureLogs();
  await markDatabase();
});

it.each(Array.from({ length: 12 }, (_, seed) => seed + 1))(
  "holds in the world of seed %i",
  { timeout: 60_000 },
  async (seed) => {
    expect(await wrongIn(seed)).toEqual([]);
  },
);
