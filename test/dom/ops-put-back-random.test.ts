// An Undo pressed until it is settled, seeded runs (apps/ops/src/lib/put-back.ts): each try kept, refused, or its answer
// lost before or after it was carried out, with a colleague taking the thing off or putting it back in between. It is said
// to be back only while it is, said not to go back only while it does not stand, and offered again only where the answer
// leaves that open. A failure names its seed.

import { expect, it } from "vitest";
import type { Answer } from "../../apps/ops/src/api.ts";
import { PUT_BACK } from "../../apps/ops/src/content/put-back.ts";
import { undoOf } from "../../apps/ops/src/lib/put-back.ts";

const SEEDS = 400;

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

type Code = Extract<Answer<unknown>, { ok: false }>["code"];
const no = (code: Code) => ({ ok: false, code }) as Extract<Answer<never>, { ok: false }>;
const yes = <T>(body: T) => ({ ok: true, body }) as Extract<Answer<T>, { ok: true }>;

const reached = { "back at once": 0, "found back after a lost answer": 0, "gone after a lost answer": 0, refused: 0 };

it.each(Array.from({ length: SEEDS }, (_, seed) => seed + 1))("says what the list holds, seed %i", async (seed) => {
  const next = numbers(seed);
  const did: string[] = [];
  let isOn = false;
  let lost = 0;
  /** Whether it can no longer go back: from the start, or from some moment on. */
  let isSpent = next() < 0.2;
  const restore = (): Promise<Answer<unknown>> => {
    const roll = next();
    if (roll < 0.2) {
      did.push("never sent");
      return Promise.resolve(no("offline"));
    }
    const carriedOut = roll >= 0.35;
    const isLost = roll < 0.65;
    if (isLost) lost += 1;
    did.push(`${isLost ? "lost" : "answered"}${carriedOut ? "" : ", not carried out"}`);
    if (!carriedOut) return Promise.resolve(no("unconfirmed"));
    const answer = isOn ? no("not_found") : isSpent ? no("not_changeable") : yes(null);
    if (!isOn && !isSpent) isOn = true;
    return Promise.resolve(isLost ? no("unconfirmed") : answer);
  };
  const read = () => {
    const fails = next() < 0.2;
    did.push(fails ? "list not read" : "list read");
    return Promise.resolve(fails ? no("offline") : yes({ isOn }));
  };

  let undo = undoOf(restore, read, (list) => list.isOn);
  for (let tries = 1; tries <= 30; tries += 1) {
    const before = lost;
    const said = await undo();
    const why = did.join("; ");
    if (said === null) {
      expect(isOn, why).toBe(true);
      reached[before > 0 ? "found back after a lost answer" : "back at once"] += 1;
      return;
    }
    if (typeof said === "string") {
      expect(said, why).toBe(PUT_BACK.not_changeable);
      // The first try reads no list: a colleague may have put it back already.
      if (tries > 1) expect(isOn, why).toBe(false);
      reached[before > 0 ? "gone after a lost answer" : "refused"] += 1;
      return;
    }
    expect([PUT_BACK.offline, PUT_BACK.unconfirmed], why).toContain(said.words);
    ({ undo } = said);
    const roll = next();
    if (roll < 0.2) isOn = !isOn;
    else if (roll < 0.35 && !isOn) isSpent = true;
    if (roll < 0.35) did.push(`a colleague: ${isOn ? "on" : isSpent ? "spent" : "off"}`);
  }
  throw new Error(`never settled: ${did.join("; ")}`);
});

it("reached each end, many times", () => {
  expect(Math.min(...Object.values(reached)), JSON.stringify(reached)).toBeGreaterThan(10);
});
