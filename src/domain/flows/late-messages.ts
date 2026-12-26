// A message that waits while a call nobody has read may hold a wish that we stop, and what is asked of it again as it is
// let go (src/queues/messaging.ts, docs/decisions/0457-an-agent-for-each-kind-of-call.md). What its words rest on is read
// again where they are composed; here is the rest. One that no call held goes as ever, however late.

import { invitesToBook, waitsForCalls, type MessageKind } from "../../config/message-kinds.ts";
import { stopLinkPurpose } from "../../config/message-templates.ts";
import type { Logger } from "../../log.ts";
import { consentOfMessage, type MessageConsent } from "../../policy/consents.ts";
import { consentOfOwn } from "../../policy/own-messages.ts";
import { isPromotionTime, nextPromotionTime } from "../../policy/promotion-times.ts";
import type { UntrueNow } from "../../policy/time-words.ts";
import { UNDER_LAUNCHES } from "../../policy/timed-messages.ts";
import { hasVisitSince } from "../clients/fitted.ts";
import { heldByCallSql } from "../messages/calls-that-hold.ts";
import { claimSend, holdUntil } from "../messages/send-claim.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import type { OwnSend } from "./own-sends.ts";
import { stillGoes } from "./still-goes.ts";

/** A message queued, as the sender reads it. */
interface Queued {
  readonly id: string;
  readonly kind: MessageKind;
  readonly person_id: string;
  readonly created_at: string;
  /** Set once a call held it; null for one no call held. */
  readonly late_from: string | null;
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

/** Leaves it queued until the hours for promotions next open. The sweeper sends it before, once no call holds it. */
async function waitForCall(
  { db, log }: { readonly db: D1Database; readonly log: Logger },
  messageId: string,
  now: Date,
): Promise<void> {
  const { promotionTimes } = await readOpsInputs(db, now, log);
  const opens = nextPromotionTime(promotionTimes, now);
  await holdUntil(db, messageId, opens);
  log.info("message_waits_for_call", { until: opens.toISOString() });
}

/** Why the step that wrote one of the code's would not go, as things stand; null while it would, or where no flow wrote it. */
async function stepRefused(db: D1Database, queued: Queued, now: Date): Promise<string | null> {
  const { kind, flow_id: flow, flow_run_id: runId, flow_step: step, created_at: writtenAt } = queued;
  // One of ops' own is asked that wherever it goes (./own-sends.ts).
  if (kind === "flow_message" || flow === null || runId === null || step === null) return null;
  const stands = await stillGoes(db, { flow, runId, step, writtenAt, wasHeld: queued.late_from !== null }, now);
  return "skip" in stands ? stands.skip : null;
}

/**
 * What the words of one of the code's promotional messages may not say, ops having changed them, where it waited for the
 * hours and goes the day after it fell due. Those of ops' own are asked with their step (./own-sends.ts).
 */
export async function untrueOnceCarried(
  db: D1Database,
  queued: Omit<Queued, "id" | "own">,
  now: Date,
): Promise<UntrueNow> {
  const { kind, flow_id: flow, flow_run_id: runId, flow_step: step, created_at: writtenAt } = queued;
  if (!UNDER_LAUNCHES.has(kind) || flow === null || runId === null || step === null) return {};
  const stands = await stillGoes(db, { flow, runId, step, writtenAt, wasHeld: queued.late_from !== null }, now);
  return "skip" in stands ? {} : stands.untrue;
}

/**
 * Whether a message waits for a call, or for the hours to open once it is let go, or is not to go for what came to be
 * since it was written: Care who reached them may have booked them, and what it was written for may be so no longer.
 */
export async function lateOf(
  { db, log }: { readonly db: D1Database; readonly log: Logger },
  { isHeld, ...queued }: Queued & { readonly isHeld: boolean },
  now: Date,
): Promise<"waits" | { readonly skip: string } | null> {
  const { kind, own } = queued;
  if (!waitsForCalls(kind, own) || (!isHeld && queued.late_from === null)) return null;
  if (invitesToBook(kind, own) && (await hasVisitSince(db, queued.person_id, queued.created_at)))
    return { skip: "they booked since it was written" };
  if (isHeld || !isPromotionTime((await readOpsInputs(db, now, log)).promotionTimes, now)) {
    await waitForCall({ db, log }, queued.id, now);
    return "waits";
  }
  const refused = await stepRefused(db, queued, now);
  return refused === null ? null : { skip: refused };
}

/** The consent a message goes under. A cohort's is the one its link withdraws, which its template does not say. */
function consentOf({ kind, own }: Pick<Queued, "kind" | "own">, template: string): MessageConsent | null {
  if (kind === "flow_message" && own !== null) return consentOfOwn(own.kind);
  const consent = consentOfMessage(template);
  return consent === "whatsapp_visits" ? (stopLinkPurpose(kind) ?? consent) : consent;
}

/**
 * Claims a message as it goes, one that waits for calls asked again in the same write; null where another delivery has it,
 * or a call holds it anew. A stop ends a promotion of ops' own, as where it is composed, and any that a call held.
 */
export async function claimAsked(
  { db, log }: { readonly db: D1Database; readonly log: Logger },
  queued: Pick<Queued, "id" | "kind" | "own" | "late_from"> & { readonly template: string },
  now: Date,
): Promise<{ readonly attempts: number } | { readonly skip: string } | null> {
  const consent = consentOf(queued, queued.template);
  const isPromotion = consent === "whatsapp_launches" || consent === "launches_if_asked";
  const endsAtStop = isPromotion && (queued.kind === "flow_message" || queued.late_from !== null);
  const asked = waitsForCalls(queued.kind, queued.own) ? { consent, endsAtStop } : null;
  const claim = await claimSend(db, queued.id, now, asked);
  if (claim === null || !("refused" in claim)) return claim;
  if (claim.refused !== "held") return { skip: claim.refused };
  await waitForCall({ db, log }, queued.id, now);
  return null;
}
