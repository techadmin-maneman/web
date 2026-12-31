// A sending of items whose answer never came (apps/ops/src/kit-templates/lost-items.ts): sent again from a drawer opened
// since, it goes under its own ID until it is seen on its way, when the next is a second one and says what went before.

import { beforeEach, expect, it } from "vitest";
import { forgetLost, keepLost, startOf } from "../../../../../apps/ops/src/kit-templates/lost-items.ts";

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse("2026-09-21T06:00:00.000Z");
const WHO = "tech-1";
/** Two bottles of glue, of 100 ml each, and one roll of tape. */
const LOST = { id: "first", units: new Map([["glue", 200], ["tape", 1]]) };
const coming = (glue: number, tape: number) => [
  { code: "glue", name: "Glue", quantity: glue },
  { code: "tape", name: "Tape", quantity: tape },
];

beforeEach(() => {
  forgetLost(WHO);
  keepLost(WHO, LOST, coming(100, 0) as never, NOW);
});

const opened = (glue: number, tape: number, at = NOW + HOUR) => startOf(WHO, coming(glue, tape) as never, at);

it("keeps the ID of one that is not all on its way", () => {
  for (const [glue, tape] of [[100, 0], [299, 1], [300, 0]] as const) {
    expect(opened(glue, tape)).toEqual({ id: "first", landed: new Set() });
  }
});

it("takes a new ID once as much more of each is on its way, and names what went", () => {
  const { id, landed } = opened(300, 1);
  expect(id).not.toBe("first");
  expect([...landed]).toEqual(["glue", "tape"]);
});

it("looks for the first still where the same one is lost twice, and for the second afresh", () => {
  keepLost(WHO, LOST, coming(300, 1) as never, NOW + HOUR);
  expect(opened(300, 1).landed.size).toBe(2);
  keepLost(WHO, { ...LOST, id: "second" }, coming(300, 1) as never, NOW + HOUR);
  expect(opened(300, 1).id).toBe("second");
  expect(opened(500, 2).landed.size).toBe(2);
});

it("knows nothing of one answered, of another technician's, or of one lost 23 hours ago", () => {
  expect(startOf("tech-2", [], NOW).id).not.toBe("first");
  expect(opened(100, 0, NOW + 23 * HOUR).id).not.toBe("first");
  forgetLost(WHO);
  expect(opened(100, 0).id).not.toBe("first");
});
