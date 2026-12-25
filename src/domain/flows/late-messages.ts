// A message that waits while a call nobody has read may hold a wish that we stop, and what is asked of it again as it is
// let go (src/queues/messaging.ts, docs/decisions/0457-an-agent-for-each-kind-of-call.md). What its words rest on is read
// again where they are composed; here is the rest. One that no call held goes as ever, however late.

import { waitsForCalls, type MessageKind } from "../../config/message-kinds.ts";
import { HOUR_MS } from "../../lib/durations.ts";
import type { Logger } from "../../log.ts";
import { isPromotionTime, lastPromotionTime, nextPromotionTime } from "../../policy/promotion-times.ts";
import { hasVisitSince } from "../clients/fitted.ts";
import { heldByCallSql } from "../messages/calls-that-hold.ts";
import { holdUntil } from "../messages/send-claim.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import type { OwnSend } from "./own-sends.ts";
import { stillGoes } from "./still-goes.ts";

/** A message queued, as the sender reads it. */
interface Queued {
  readonly id: string;
  readonly kind: MessageKind;
  readonly person_id: string;
  readonly created_at: string;
  /** When a call first held it; null for one no call held. */
  readonly held_since: string | null;
  readonly flow_id: string | null;
  readonly flow_run_id: string | null;
  readonly flow_step: string | null;
  /** The one of ops' own it goes in the words of; null for one of the code's. */
  readonly own: OwnSend | null;
}

/**
 * Whether a call holds a message now. Asked before consent is read: a wish read from the call ends the hold and takes
 * back the consent in one write, so whoever finds the hold over then finds the consent gone.
 */
export async function isHeldByCall(
  db: D1Database,
  { kind, person_id }: Pick<Queued, "kind" | "person_id">,
): Promise<boolean> {
  if (!waitsForCalls(kind)) return false;
  const held = await db
    .prepare(`SELECT ${heldByCallSql("?1")} AS held`)
    .bind(person_id)
    .first<number>("held");
  return held === 1;
}

/**
 * Leaves it queued, to be looked at an hour on, or once more just before the hours for promotions close, as some say
 * "today"; and then as they open, so that it never goes at night.
 */
async function waitForCall(
  { db, log }: { readonly db: D1Database; readonly log: Logger },
  messageId: string,
  now: Date,
): Promise<void> {
  const { promotionTimes } = await readOpsInputs(db, now, log);
  const next = new Date(now.getTime() + HOUR_MS);
  const last = lastPromotionTime(promotionTimes, now);
  const beforeNight = last > now ? last : nextPromotionTime(promotionTimes, next);
  const due = isPromotionTime(promotionTimes, next) ? next : beforeNight;
  await holdUntil(db, messageId, { due, now });
  log.info("message_waits_for_call", { until: due.toISOString() });
}

/**
 * Why the step that wrote one of the code's would not go, with every fact as it stands now but by the clock as it was
 * written: the time a call held it is not its lateness. Null while it would, or where no flow wrote it.
 */
async function stepRefused(db: D1Database, queued: Queued): Promise<string | null> {
  const { kind, flow_id: flow, flow_run_id: runId, flow_step: step, created_at: writtenAt } = queued;
  // One of ops' own is asked that wherever it goes (./own-sends.ts).
  if (kind === "flow_message" || flow === null || runId === null || step === null) return null;
  return stillGoes(db, { flow, runId, step, writtenAt }, new Date(writtenAt));
}

/**
 * Whether a message waits for a call, or, having waited for one, is not to go for what came to be since it was written:
 * Care who reached them may have booked them, and what it was written for may be so no longer.
 */
export async function lateOf(
  { db, log }: { readonly db: D1Database; readonly log: Logger },
  { isHeld, ...queued }: Queued & { readonly isHeld: boolean },
  now: Date,
): Promise<"waits" | { readonly skip: string } | null> {
  if (!waitsForCalls(queued.kind, queued.own?.kind) || (!isHeld && queued.held_since === null)) return null;
  if (await hasVisitSince(db, queued.person_id, queued.created_at)) return { skip: "they booked since it was written" };
  if (isHeld) {
    await waitForCall({ db, log }, queued.id, now);
    return "waits";
  }
  const refused = await stepRefused(db, queued);
  return refused === null ? null : { skip: refused };
}
