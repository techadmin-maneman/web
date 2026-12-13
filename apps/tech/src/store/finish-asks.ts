// How a technician suggested finishing a visit left partly done, kept on the phone until it reaches ops
// (docs/decisions/0246-closed-and-sent-back.md): sent at once with signal, and otherwise once the outbox has sent
// the visit's close, which the suggestion needs to land on.

import { api, unreachable, type FinishAsk } from "../api.ts";
import { update } from "./db.ts";
import type { DeviceRecord } from "./records.ts";
import type { Queued } from "./replay.ts";
import { oneOfTheirs, settled, stillFor } from "./settled.ts";

type Asks = Readonly<Record<string, FinishAsk>>;

const asksIn = (kept: DeviceRecord | null): Asks => (kept?.key === "finish_asks" ? kept.asks : {});

const held = async (): Promise<Asks> => asksIn(await oneOfTheirs("device", "finish_asks"));

/**
 * Keeps a suggestion that could not go yet, in the place of any kept for the visit before, while the phone is in the
 * hands it was tapped in (`theirs`).
 */
export async function keepFinishAsk(jobId: string, ask: FinishAsk, theirs: () => boolean): Promise<void> {
  await settled();
  stillFor(theirs);
  await update("device", "finish_asks", (kept) => ({
    key: "finish_asks",
    asks: { ...asksIn(kept), [jobId]: ask },
  }));
}

/** Lets go of the visit's kept suggestion: one sent since, or only `sent`, where another was kept meanwhile. */
export async function dropFinishAsk(jobId: string, sent?: FinishAsk): Promise<void> {
  await update("device", "finish_asks", (kept) => {
    const asks = asksIn(kept);
    if (asks[jobId] === undefined || (sent !== undefined && asks[jobId] !== sent)) return null;
    return { key: "finish_asks", asks: Object.fromEntries(Object.entries(asks).filter(([visit]) => visit !== jobId)) };
  });
}

/**
 * Sends each suggestion kept: one the API takes goes, as does one it refuses for good. One it cannot take yet stays:
 * with no signal, or while the visit's close is still among the writes on the phone, read only when one is kept. Each
 * is read again before it goes, so one replaced or sent straight meanwhile is never sent over the newer.
 */
export async function sendFinishAsks(onThePhone: () => Promise<readonly Queued[]>): Promise<void> {
  const kept = await held();
  if (Object.keys(kept).length === 0) return;
  const writes = await onThePhone();
  const closing = new Set(writes.filter((event) => event.kind === "outcome").map((event) => event.job_id));
  for (const [jobId, ask] of Object.entries(kept)) {
    if ((await held())[jobId] !== ask) continue;
    const answer = await api.finishAsk(jobId, ask);
    if (answer.ok || !(unreachable(answer) || closing.has(jobId))) await dropFinishAsk(jobId, ask);
  }
}
