// A message that waits while a call nobody has read may hold a wish that we stop, and what is asked of it again as it is
// let go (src/queues/messaging.ts, docs/decisions/0457-an-agent-for-each-kind-of-call.md). What its words rest on is read
// again where they are composed; here is the rest.

import { waitsForCalls, type MessageKind } from "../../config/message-kinds.ts";
import type { Logger } from "../../log.ts";
import { hasVisitSince } from "../clients/fitted.ts";
import type { OwnSend } from "./own-sends.ts";
import { waitsForCall } from "./promotion-hours.ts";
import { stillGoes } from "./still-goes.ts";

/** A message queued, as the sender reads it. */
interface Queued {
  readonly id: string;
  readonly kind: MessageKind;
  readonly person_id: string;
  readonly created_at: string;
  /** When it was left to go; null for one that never waited. */
  readonly due_at: string | null;
  readonly flow_id: string | null;
  readonly flow_run_id: string | null;
  readonly flow_step: string | null;
  /** The one of ops' own it goes in the words of; null for one of the code's. */
  readonly own: OwnSend | null;
}

/** Why the step that wrote one of the code's would not go now; null while it would, or where no flow wrote it. */
async function stepRefused(db: D1Database, queued: Queued, now: Date): Promise<string | null> {
  const { kind, flow_id: flow, flow_run_id: runId, flow_step: step, created_at: writtenAt } = queued;
  // One of ops' own is asked that wherever it goes (./own-sends.ts).
  if (kind === "flow_message" || flow === null || runId === null || step === null) return null;
  return stillGoes(db, { flow, runId, step, writtenAt }, now);
}

/**
 * Whether a message waits for a call, or, having waited, is not to go for what came to be since it was written: Care who
 * reached them may have booked them, and what it was written for may be so no longer.
 */
export async function lateOf(
  { db, log }: { readonly db: D1Database; readonly log: Logger },
  queued: Queued,
  now: Date,
): Promise<"waits" | { readonly skip: string } | null> {
  if (!waitsForCalls(queued.kind, queued.own?.kind)) return null;
  const { id: messageId, person_id: personId } = queued;
  if (await hasVisitSince(db, personId, queued.created_at)) return { skip: "they booked since it was written" };
  if (await waitsForCall({ db, log }, { messageId, personId }, now)) return "waits";
  const refused = queued.due_at === null ? null : await stepRefused(db, queued, now);
  return refused === null ? null : { skip: refused };
}
