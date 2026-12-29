// One campaign's spend for one day typed, brought in by a file, taken off and put back in any order, seeded runs
// (src/domain/money/spend.ts, spend-import.ts), a removal now and then landing while a file is brought in: no cost stands on the figures twice, and none is refused where nothing
// counts it. An entry is in another's place where it was entered while the other was off. A failure names its seed.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { importSpend } from "../../../src/domain/money/spend-import.ts";
import { addSpend, removeSpend, restoreSpend } from "../../../src/domain/money/spend.ts";
import { captureLogs, markDatabase, NOW } from "../basics.ts";
import { racedBy } from "../booking/raced-db.ts";

const SEEDS = 120;
const STEPS = 14;
const COST = { spent_date: "2026-09-18", city: "Gurgaon", channel: "google_ads" as const, campaign: "gurgaon-search" };
const SUMS = [500_000, 512_300] as const;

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

interface Kept {
  readonly id: string;
  readonly isFile: boolean;
  readonly amount: number;
  /** Those that were off as this one was entered. */
  readonly inPlaceOf: readonly Kept[];
  isOn: boolean;
  /** Off as a later file has its row. */
  isReplaced: boolean;
}

const isInPlaceOf = (later: Kept, earlier: Kept) =>
  later.inPlaceOf.includes(earlier) && (later.isFile || later.amount === earlier.amount);
const sameCost = (one: Kept, other: Kept) => isInPlaceOf(one, other) || isInPlaceOf(other, one);

beforeEach(async () => {
  captureLogs();
  await markDatabase();
});

it("stands on the figures once, whatever the order", { timeout: 120_000 }, async () => {
  let seconds = 0;
  const change = () => ({
    actor: { kind: "staff", id: "growth@example.com" } as const,
    requestId: "r",
    now: new Date(NOW.getTime() + (seconds += 1) * 1000),
  });
  const seen = { restored: 0, not_changeable: 0 };

  for (let seed = 1; seed <= SEEDS; seed += 1) {
    await env.DB.prepare("DELETE FROM spend_entries").run();
    const next = numbers(seed);
    const pick = <T>(from: readonly T[]) => from[Math.floor(next() * from.length)];
    const kept: Kept[] = [];
    const enter = async (isFile: boolean) => {
      const amount = pick(SUMS) ?? SUMS[0];
      const at = change();
      if (isFile) {
        const rows = [{ day: COST.spent_date, campaign: COST.campaign, amount }];
        // Taken off by another as the file's rows are about to be written, and stamped after them.
        const crossed = next() < 0.5 ? pick(kept.filter((each) => each.isFile && each.isOn)) : undefined;
        const db = racedBy(async () => {
          if (crossed === undefined) return;
          await removeSpend(env.DB, { ...at, now: new Date(at.now.getTime() + 200), id: crossed.id });
          crossed.isOn = false;
        }, "INSERT INTO spend_entries");
        if ((await importSpend(db, { ...at, platform: "google", rows })) === "already_imported") return;
      } else await addSpend(env.DB, { ...at, ...COST, amount, note: null });
      const inPlaceOf = kept.filter((each) => !each.isOn);
      if (isFile)
        for (const each of kept.filter((one) => one.isFile && one.isOn)) {
          each.isOn = false;
          each.isReplaced = true;
          inPlaceOf.push(each);
        }
      const id = await env.DB.prepare("SELECT id FROM spend_entries WHERE entered_at = ?1")
        .bind(at.now.toISOString())
        .first<string>("id");
      kept.push({ id: id ?? "", isFile, amount, inPlaceOf, isOn: true, isReplaced: false });
    };

    await enter(false);
    for (let step = 0; step < STEPS; step += 1) {
      const said = `seed ${String(seed)}, step ${String(step)}`;
      const act = next();
      if (act < 0.2) await enter(act < 0.08);
      else if (act < 0.6) {
        const one = pick(kept.filter((each) => each.isOn));
        if (one === undefined) continue;
        expect(await removeSpend(env.DB, { ...change(), id: one.id }), said).toBe(true);
        one.isOn = false;
      } else {
        const one = pick(kept.filter((each) => !each.isOn));
        if (one === undefined) continue;
        const isCounted = one.isReplaced || kept.some((other) => other.isOn && sameCost(one, other));
        const answer = isCounted ? "not_changeable" : "restored";
        expect(await restoreSpend(env.DB, { ...change(), id: one.id }), said).toBe(answer);
        seen[answer] += 1;
        one.isOn = !isCounted;
      }
      const { results } = await env.DB.prepare("SELECT id FROM spend_entries WHERE removed_at IS NULL").all<{
        id: string;
      }>();
      expect(results.map((row) => row.id).sort(), said).toEqual(
        kept.flatMap((each) => (each.isOn ? [each.id] : [])).sort(),
      );
    }
  }
  expect(seen.restored).toBeGreaterThan(100);
  expect(seen.not_changeable).toBeGreaterThan(100);
});
