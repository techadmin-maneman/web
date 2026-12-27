// Callers added to a kind by hand (src/domain/calls/keeping-callers.ts), by chance and the same for each seed: two of the
// team press at once or in turn, an answer may be lost and the press made again, and the kind may be retired and brought
// back. Whoever is told it is done has their caller there as they wrote it, a name is one caller's, and none goes. Every
// word is made up.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { addCaller } from "../../../src/domain/calls/keeping-callers.ts";
import { markDatabase } from "../basics.ts";
import { chanceOf } from "./agents-by-chance.ts";
import { aKindToTry, ARJUN, DEMO, NEHA } from "./trying-a-kind.ts";

beforeEach(async () => {
  await markDatabase();
  await aKindToTry();
});

const NAMES = ["In a hurry", "in a  Hurry", "Hard of hearing", "Asks the price twice"];
const PARTS = ["You are driving.", "You are\n\nat work. "];
const asRead = (text: string) => text.split(/\s+/).join(" ").trim();
interface Card {
  readonly name: string;
  readonly part: string;
  readonly kept_by: string;
}
const cards = async () =>
  (await env.DB.prepare("SELECT name, part, kept_by FROM call_callers WHERE kind_id = ?1").bind(DEMO).all<Card>())
    .results;
const by = (id: string) => ({
  actor: { kind: "staff", id } as const,
  requestId: "11111111-1111-4111-8111-000000000001",
  now: new Date("2026-12-20T10:00:00.000Z"),
});

it.each(Array.from({ length: 40 }, (_, nth) => nth + 1))(
  "keeps each once and as it was written, seed %d",
  async (seed) => {
    const chance = chanceOf(seed);
    const pick = <T>(from: readonly T[]): T => from[Math.floor(chance() * from.length)] as T;
    const press = async (who: string, name: string, part: string) => {
      const caller = { name, part, goes_well: "It is quick." };
      const { outcome } = await addCaller(env.DB, { id: DEMO, team: "growth" }, caller, by(who));
      return { who, name: asRead(name), part, outcome };
    };
    let before = await cards();
    for (let step = 0; step < 15; step += 1) {
      if (chance() < 0.15) {
        const at = chance() < 0.5 ? null : "2026-12-20T09:00:00.000Z";
        await env.DB.prepare("UPDATE call_kinds SET retired_at = ?1, retired_by = ?2 WHERE id = ?3")
          .bind(at, at && NEHA, DEMO)
          .run();
      }
      const one = [pick([NEHA, ARJUN]), pick(NAMES), pick(PARTS)] as const;
      // The same press again, as after an answer that was lost, or somebody else's at the same moment.
      const other = chance() < 0.5 ? one : ([pick([NEHA, ARJUN]), pick(NAMES), pick(PARTS)] as const);
      const told = await Promise.all([press(...one), press(...other)]);
      const now = await cards();
      const where = [seed, step];
      if (other === one) expect([where, told[1].outcome]).toEqual([where, told[0].outcome]);
      for (const { who, name, part, outcome } of told) {
        const theirs = now.filter((each) => each.name.toLowerCase() === name.toLowerCase());
        expect([where, theirs.length <= 1]).toEqual([where, true]);
        if (outcome === "done")
          expect([where, theirs]).toMatchObject([where, [{ name, kept_by: who, part: asPart(part) }]]);
        if (outcome === "taken") expect([where, theirs.length]).toEqual([where, 1]);
        if (outcome === "nothing") expect([where, theirs.length]).toEqual([where, 0]);
      }
      expect(now).toEqual(expect.arrayContaining(before));
      before = now;
    }
  },
);

/** A part as it is kept: a line each, with none left empty. */
function asPart(part: string): string {
  const lines = part.split("\n").map(asRead);
  return lines.filter((line) => line !== "").join("\n");
}
