// How the tries of a draft are told to whoever approves it (apps/ops/src/call-kinds/ApproveTries.tsx). Every caller and
// score is made up; the example is the approved table's.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { ApproveTries } from "../../apps/ops/src/call-kinds/ApproveTries.tsx";
import type { Tries } from "../../apps/ops/src/call-kinds/kinds-api.ts";
import { NOT_TRIED } from "./kind-not-tried.ts";

type Caller = Tries["callers"][number];
const caller = (
  name: string,
  is: Caller["is"],
  now: number | null,
  next: number | null,
  more: Partial<Caller> = {},
) => ({
  ...{ id: name, name, part: "", goes_well: "", is, why: null, broken: [] },
  now: now === null ? null : { id: `${name} now`, score: now },
  next: next === null ? null : { id: `${name} next`, score: next },
  ...more,
});
const BUSY = caller("Busy, call later", "worse", 80, 70, {
  why: "It asked for a day after they said they were in a meeting.",
});
const HOME = caller("Has to ask at home", "same", 80, 80);
const PRICE = caller("Asks the price twice", "better", 75, 88);
const HINDI = caller("Speaks only Hindi", "not_rung", 75, null);

async function says(tries: Partial<Tries>): Promise<string[]> {
  const page = document.createElement("div");
  await act(async () => {
    createRoot(page).render(createElement(ApproveTries, { tries: { ...NOT_TRIED, ...tries } }));
    await Promise.resolve();
  });
  return [...page.querySelectorAll("p")].map((line) => line.textContent);
}

it("names the one that did worse before anything else, with no average", async () => {
  expect(await says({ callers: [BUSY, HOME, PRICE, HINDI], averages: { now: 78, next: 79 } })).toEqual([
    "Better in 1, worse in 1, same in 1. One not rung.",
    "Busy, call later: 70, was 80. It asked for a day after they said they were in a meeting.",
  ]);
});

it("gives the averages where none did worse", async () => {
  const callers = [
    HOME,
    PRICE,
    { ...HINDI, is: "better" as const, next: { id: "h", score: 88 } },
    { ...HOME, id: "x" },
  ];
  expect(await says({ callers, averages: { now: 78, next: 84 } })).toEqual([
    "Better in 2, same in 2.",
    "New 84, on calls now 78, over the four",
  ]);
});

it("names a rule broken with nothing to compare, and each that fell, the worst first", async () => {
  const broke = caller("Asks the price twice", "rung", null, 0, { broken: ["Say a price"] });
  expect(await says({ callers: [BUSY, broke] })).toEqual([
    "Worse in 1, 1 with nothing to compare.",
    "Asks the price twice: 0. Rule broken: Say a price.",
    "Busy, call later: 70, was 80. It asked for a day after they said they were in a meeting.",
  ]);
});

it("says why nothing is compared of a first version", async () => {
  const rung = [1, 2, 3].map((n) => caller(`Caller ${String(n)}`, "rung", null, 80));
  expect(await says({ callers: [...rung, HINDI], alone: "first" })).toEqual([
    "3 of 4 rung. The first version, so nothing to compare.",
  ]);
});
