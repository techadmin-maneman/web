// The technician's SOS on the server in any order (src/domain/field/safety.ts, docs/decisions/0248-safety.md, item 4):
// seeded sequences of holds, some come late or twice, "I'm safe", some said of an SOS raised or held again since, ops
// handling it, and the phone asking. After every step the answer is the one the rule gives, worked out beside it in
// memory. A failure names its seed: put it alone in SEEDS to run it again.

import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { handleSos, raiseSos, sayingSafe, sosOf } from "../../../src/domain/field/safety.ts";
import { NOW } from "../basics.ts";
import { aTechnician } from "../fixtures/index.ts";

const SEEDS = [...Array(30).keys()];
const STEPS = 25;

/** An SOS as the rule has it. */
interface Kept {
  sent: string;
  safe: boolean;
  handled: boolean;
  holds: string[];
}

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

it.each(SEEDS)("answers by each hold's key, whatever comes when (seed %i)", async (seed) => {
  const next = numbers(seed);
  const oneOf = <T>(all: readonly T[]): T | undefined => all[Math.floor(next() * all.length)];
  const technicianId = `technician-${String(seed)}`;
  await aTechnician({ id: technicianId });
  const all: Kept[] = [];
  const open = () => all.find((sos) => !sos.handled);
  const known = (hold: string) => all.find((sos) => sos.holds.includes(hold));
  /** Every key a phone made, whether or not it has reached us. */
  const keys: string[] = [];
  /** What each "I'm safe" could be said of: an SOS as it was answered. */
  const answers: { id: string; sent_at: string }[] = [];

  for (let step = 0; step < STEPS; step += 1) {
    const now = new Date(NOW.getTime() + step * 60_000);
    const act = oneOf(["hold", "hold", "late", "lost", "safe", "safe", "handled", "ask"]);
    const at = `seed ${String(seed)}, step ${String(step)}, ${String(act)}`;
    if (act === "lost") keys.push(`hold-${String(seed)}-${String(step)}`);
    if (act === "hold" || act === "late") {
      const hold = (act === "late" ? oneOf(keys) : undefined) ?? `hold-${String(seed)}-${String(step)}`;
      if (!keys.includes(hold)) keys.push(hold);
      const [was, standing] = [known(hold), open()];
      const isFresh = was === undefined && standing?.safe !== false;
      if (was === undefined && standing === undefined)
        all.push({ sent: now.toISOString(), safe: false, handled: false, holds: [hold] });
      else if (was === undefined && standing !== undefined) {
        if (standing.safe) Object.assign(standing, { safe: false, sent: now.toISOString() });
        standing.holds.push(hold);
      }
      const raised = await raiseSos(env.DB, { technicianId, hold, appointmentId: null, position: null, now });
      expect(raised.fresh, `${at}: pages ops`).toBe(isFresh);
      answers.push({ id: raised.id, sent_at: raised.sent_at });
    }
    const said = act === "safe" ? oneOf(answers.slice(-3)) : undefined;
    if (said !== undefined) {
      const holds = next() < 0.6 ? [...keys] : keys.filter(() => next() < 0.8);
      const standing = open();
      const current = await sosOf(env.DB, technicianId, null);
      const isOfIt =
        standing !== undefined &&
        current?.id === said.id &&
        standing.sent === said.sent_at &&
        standing.holds.every((hold) => holds.includes(hold));
      const due = !isOfIt ? "not_found" : standing.safe ? "already" : "said";
      expect(await sayingSafe(env.DB, { id: said.id, technicianId, of: { ...said, holds }, now }), at).toBe(due);
      if (isOfIt) {
        standing.safe = true;
        standing.holds.push(...holds.filter((hold) => known(hold) === undefined));
      }
    }
    const standing = act === "handled" ? await sosOf(env.DB, technicianId, null) : null;
    if (standing !== null) {
      expect(await handleSos(env.DB, { id: standing.id, by: "ops@example.test", now }), at).toBe("handled");
      Object.assign(open() ?? {}, { handled: true });
    }
    for (const hold of [null, ...keys]) {
      const answer = await sosOf(env.DB, technicianId, hold);
      const due = hold === null || open()?.safe === false ? open() : known(hold);
      const told = answer && { sent: answer.sent_at, safe: answer.safe, handled: answer.handled };
      expect(told, `${at}: asked by ${String(hold)}`).toEqual(
        due === undefined ? null : { sent: due.sent, safe: due.safe, handled: due.handled },
      );
      expect(new Set(answer?.holds), `${at}: the keys it stands for`).toEqual(new Set(due?.holds));
    }
  }
});
