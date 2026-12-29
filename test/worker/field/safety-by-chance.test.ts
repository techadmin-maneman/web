// The technician's SOS on the server in any order (src/domain/field/safety.ts, docs/decisions/0248-safety.md, item 4):
// seeded sequences of holds, some come late or twice, "I'm safe", some said of an SOS raised or held again since, ops
// handling it, and the phone asking; some two at once, one of which may have stalled on its way in. After every step the
// answer is the one the rule gives, worked out beside it in memory: of two at once, what it gives in one order or the
// other. A failure names its seed: put it alone in SEEDS to run it again.

import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { handleSos, raiseSos, sayingSafe, sosOf } from "../../../src/domain/field/safety.ts";
import { NOW } from "../basics.ts";
import { aTechnician } from "../fixtures/index.ts";

const SEEDS = [...Array(30).keys()];
const STEPS = 25;

/** An SOS as the rule has it. */
interface Kept {
  readonly sent: number;
  readonly safe: boolean;
  readonly handled: boolean;
  readonly holds: readonly string[];
}

/** What one asks for, and when it says it began. */
type Act =
  | { readonly act: "hold"; readonly hold: string; readonly now: number }
  | {
      readonly act: "safe";
      readonly id: string;
      readonly sent: number;
      readonly holds: readonly string[];
      readonly now: number;
    };

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed + 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const isIn = (all: readonly Kept[], hold: string): boolean => all.some((sos) => sos.holds.includes(hold));

/** What an act makes of what there was, and the answer due: whether ops are paged, or what became of "I'm safe". */
function ruled(all: readonly Kept[], one: Act): { readonly all: readonly Kept[]; readonly answer: string } {
  const open = all.find((sos) => !sos.handled);
  const others = all.filter((sos) => sos !== open);
  if (one.act === "safe") {
    const isOfIt = open?.sent === one.sent && open.holds.every((hold) => one.holds.includes(hold));
    if (!isOfIt) return { all, answer: "not_found" };
    const holds = [...open.holds, ...one.holds.filter((hold) => !isIn(all, hold))];
    return { all: [...others, { ...open, safe: true, holds }], answer: open.safe ? "already" : "said" };
  }
  if (isIn(all, one.hold)) return { all, answer: "known" };
  // The one written later is the later one, whenever it began.
  const sent = Math.max(one.now, ...all.map((sos) => sos.sent + 1));
  if (open?.safe === false) return { all: [...others, { ...open, holds: [...open.holds, one.hold] }], answer: "known" };
  const holds = [...(open?.holds ?? []), one.hold];
  return { all: [...others, { sent, safe: false, handled: false, holds }], answer: "raised" };
}

/** What the technician's SOS are in the database, the newest last. */
async function written(technicianId: string): Promise<readonly Kept[]> {
  const { results } = await env.DB.prepare(
    "SELECT sent_at, safe_at, handled_at, holds FROM sos_alerts WHERE technician_id = ?1 ORDER BY sent_at",
  )
    .bind(technicianId)
    .all<{ sent_at: string; safe_at: string | null; handled_at: string | null; holds: string }>();
  return results.map((row) => ({
    sent: Date.parse(row.sent_at),
    safe: row.safe_at !== null,
    handled: row.handled_at !== null,
    holds: JSON.parse(row.holds) as string[],
  }));
}

const inOrder = (all: readonly Kept[]) =>
  all
    .toSorted((one, other) => one.sent - other.sent)
    .map(({ sent, safe, handled, holds }) => ({ sent, safe: safe && !handled, handled, holds: holds.toSorted() }));

it.each(SEEDS)("answers by each hold's key, whatever comes when (seed %i)", async (seed) => {
  const next = numbers(seed);
  const oneOf = <T>(all: readonly T[]): T | undefined => all[Math.floor(next() * all.length)];
  const technicianId = `technician-${String(seed)}`;
  await aTechnician({ id: technicianId });
  let all: readonly Kept[] = [];
  /** Every key a phone made, whether or not it has reached us. */
  const keys: string[] = [];
  /** What each "I'm safe" could be said of: an SOS as it was answered. */
  const answers: { id: string; sent: number }[] = [];
  const newKey = (): string => {
    keys.push(`hold-${String(seed)}-${String(keys.length)}`);
    return keys.at(-1) ?? "";
  };

  const anAct = (now: number): Act => {
    const of = oneOf(answers.slice(-3));
    if (of !== undefined && next() < 0.4)
      return { act: "safe", ...of, holds: next() < 0.6 ? [...keys] : keys.filter(() => next() < 0.8), now };
    return { act: "hold", hold: (next() < 0.3 ? oneOf(keys) : undefined) ?? newKey(), now };
  };
  const done = async (one: Act): Promise<string> => {
    const now = new Date(one.now);
    if (one.act === "safe") {
      const of = { sent_at: new Date(one.sent).toISOString(), holds: one.holds };
      return sayingSafe(env.DB, { id: one.id, technicianId, of, now });
    }
    const raised = await raiseSos(env.DB, { technicianId, hold: one.hold, appointmentId: null, position: null, now });
    answers.push({ id: raised.id, sent: Date.parse(raised.sent_at) });
    return raised.fresh ? "raised" : "known";
  };

  for (let step = 0; step < STEPS; step += 1) {
    const now = NOW.getTime() + step * 60_000;
    const kind = oneOf(["one", "one", "one", "two", "two", "lost", "handled"]);
    const at = `seed ${String(seed)}, step ${String(step)}, ${String(kind)}`;
    if (kind === "lost") newKey();
    if (kind === "one" || kind === "two") {
      // One that stalled on its way in bears the time it began.
      const acts = Array.from({ length: kind === "two" ? 2 : 1 }, () =>
        anAct(now - (oneOf([0, 0, 90_000, 200_000]) ?? 0)),
      );
      const became = await Promise.all(acts.map(done));
      const due = [acts, acts.toReversed()].map((order) => {
        const said = new Map<Act, string>();
        let stands = all;
        for (const one of order) {
          const { all: after, answer } = ruled(stands, one);
          stands = after;
          said.set(one, answer);
        }
        return { stands, became: acts.map((one) => said.get(one)) };
      });
      const kept = { became, stands: inOrder(await written(technicianId)) };
      const orders = due.map((order) => ({ became: order.became, stands: inOrder(order.stands) }));
      expect(orders, `${at}: ${JSON.stringify(acts)}`).toContainEqual(kept);
      all = await written(technicianId);
    }
    const standing = kind === "handled" ? await sosOf(env.DB, technicianId, null) : null;
    if (standing !== null) {
      expect(await handleSos(env.DB, { id: standing.id, by: "ops@example.test", now: new Date(now) }), at).toBe(
        "handled",
      );
      all = all.map((sos) => ({ ...sos, handled: true }));
    }
    for (const hold of [null, ...keys]) {
      const answer = await sosOf(env.DB, technicianId, hold);
      const open = all.find((sos) => !sos.handled);
      const isKnown = hold === null || open?.safe === false || isIn(all, hold);
      const due = isKnown ? (open ?? all.find((sos) => sos.holds.includes(hold ?? ""))) : undefined;
      const told = answer && { sent: Date.parse(answer.sent_at), safe: answer.safe, handled: answer.handled };
      expect(told, `${at}: asked by ${String(hold)}`).toEqual(
        due === undefined ? null : { sent: due.sent, safe: due.safe, handled: due.handled },
      );
      expect(new Set(answer?.holds), `${at}: the keys it stands for`).toEqual(new Set(due?.holds));
    }
  }
});
