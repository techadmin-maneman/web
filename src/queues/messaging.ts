// The messaging consumer: the WhatsApp provider's caller for every message but a login code, which src/http/send-code.ts
// hands the provider once the response has gone (ADR 0030), and the word that an account is deleted, which goes the
// same way to a number the erasure has just blanked. Each message is composed where its subject lives.
//
// Skipped, never sent: messaging off, a person erased, an automatic kind to a number outside the staging allowlist (a
// kind that answers the person who just acted reaches any number there, ADR 0097) or a test record one of our own
// scripts made off the allowlist, the daily cap reached, a reminder or arrival notice whose moment has passed, or a move
// a later move's message tells.
//
// A transient failure is retried three times; then the message fails and an alert names it, which ops may send again
// from Tasks. A bridge that cannot send at all leaves the message queued: the sweeper sends it again once the bridge is
// open, and fails it if it is still unsent a day on (src/scheduled/unsent-messages.ts).

import { CLIENT_ORIGIN, PUBLIC_ORIGIN } from "../config/environments.ts";
import {
  messageClass,
  sendsToApp,
  stopLinkPurpose,
  type TemplateName,
  type Wording,
} from "../config/message-templates.ts";
import { messageWording } from "../domain/words/message-wording.ts";
import type { ChatLanguage } from "../config/whatsapp-menu.ts";
import type { HindiParams } from "../policy/hindi-messages.ts";
import type { UntrueNow } from "../policy/time-words.ts";
import type { ImageType } from "../lib/image-bytes.ts";
import { MAX_SEND_ATTEMPTS } from "../config/pipeline.ts";
import { type MessagingSettings } from "../config/settings.ts";
import type { Dependencies } from "../dependencies.ts";
import type { StaticConfig } from "../guard.ts";
import type { MessageKind } from "../config/message-kinds.ts";
import { isMessageHeldBack } from "../policy/staging-test-records.ts";

import { composeBookingRefunded } from "../domain/money/auto-refunds.ts";
import { composeCreditsExpiring } from "../domain/money/credit-reminders.ts";
import { composeDeletionRejected } from "../domain/privacy/deletion.ts";
import { composeConcernAnswered, composeConcernReceived } from "../domain/ops/grievances.ts";
import { composeNextServiceReminder } from "../domain/visits/next-visit.ts";
import { composeFitRefunded, composeLinkPaid } from "../domain/money/payment-links-paid.ts";
import {
  composeFriendCredited,
  composeFriendFitted,
  composeReferralRejected,
} from "../domain/referrals/referral-messages.ts";
import { composeSiteNotice, isSiteNoticeKind } from "../domain/booking/site-notices.ts";
import { afterConfirmation } from "../domain/whatsapp/after-booking.ts";
import { composeMessagesStopped, stopLink } from "../domain/messages/stop-messages.ts";
import { composeCohortMessage } from "../domain/analytics/cohort-sends.ts";
import { cohortMessageUsageEvent } from "../domain/attribution/usage-events.ts";
import { composeLaunchAlert, composeWaitlistConfirmation } from "../domain/booking/waitlist.ts";
import { stalenessOf, VISIT_MESSAGE_KINDS, type VisitMessageKind } from "../domain/messages/visit-messages.ts";
import { composeVisitMessage, paidInApp } from "../domain/messages/visit-message-text.ts";
import { composeTechnicianUpdate } from "../domain/messages/technician-updates.ts";
import { alertFailed } from "./message-failed.ts";
import { resultContent } from "./result-message.ts";
import { friendErased, inItsTemplate, sendInItsWords, type Said } from "./send-content.ts";
import { messageInChat } from "../domain/care/automatic-messages.ts";
import { chatLeavesNumber } from "../domain/care/chat-opened.ts";
import { composeMoveProposed } from "../domain/messages/move-proposal-text.ts";
import type { ButtonsMessage } from "../providers/messaging/index.ts";
import { takesPaymentsOnline } from "../providers/payments/index.ts";
import { scrubString, type Logger } from "../log.ts";
import { MINUTE_MS } from "../lib/durations.ts";
import { isOneOf } from "../lib/one-of.ts";
import { MessagingMessageSchema } from "../config/pipeline.ts";
import { runConsumer, type Settle } from "./consumer.ts";
import { composeRecallNotice } from "../domain/inventory/recall-notice.ts";
import { isSwitchedOff } from "../domain/flows/switched-off.ts";
import { composeFollowUp } from "../domain/visits/follow-ups.ts";
import { composeNudge } from "../domain/visits/nudges.ts";
import { composeOwnPatchMessage } from "../domain/visits/own-patch-messages.ts";
import { hasNumber } from "../lib/has-number.ts";
import { composeUpiReceived } from "../domain/money/upi-payments.ts";
import { composeCustomOrderPaid } from "../domain/money/custom-order-payments.ts";
import { composeCustomOrderRefunded } from "../domain/money/custom-order-refunds.ts";
import { composePaymentLink } from "../domain/money/pay-links.ts";
import type { TemplateForm } from "../config/approved-templates.ts";

const RETRY_DELAY_SECONDS = 30;
/** A send claimed longer ago than this is taken to have died, and may be claimed again. */
export const SENDING_LEASE_MS = 2 * MINUTE_MS;

type Next = Settle;

/** Each message sent; one whose every try threw is failed, and ops told, so the sweeper does not send it for ever. */
export function handleMessagingBatch({
  batch,
  db,
  config,
  deps,
  log,
}: {
  batch: MessageBatch;
  db: D1Database;
  config: StaticConfig;
  deps: Dependencies;
  log: Logger;
}): Promise<void> {
  return runConsumer(batch, {
    name: "messaging",
    schema: MessagingMessageSchema,
    log,
    logFor: (data) => log.child({ request_id: data.request_id, outbound_message_id: data.message_id }),
    handle: (data, _attempts, messageLog) =>
      sendMessage({ db, config, deps, log: messageLog, messageId: data.message_id }),
    onError: async (data, attempts, error, messageLog) =>
      attempts < MAX_SEND_ATTEMPTS
        ? { retryAfterSeconds: RETRY_DELAY_SECONDS }
        : failAfterErrors({ db, deps, log: messageLog, messageId: data.message_id, error }),
  });
}

/** A message whose every delivery threw: failed, and ops told, so the sweeper does not send it again for ever. */
async function failAfterErrors({
  db,
  deps,
  log,
  messageId,
  error,
}: {
  db: D1Database;
  deps: Dependencies;
  log: Logger;
  messageId: string;
  error: unknown;
}): Promise<Next> {
  const reason = scrubString(error instanceof Error ? error.message : String(error)).slice(0, 200);
  const detail = `could not be sent: ${reason}`;
  const failed = await db
    .prepare(
      `UPDATE outbound_messages SET state = 'failed', last_error = ?2, sending_at = NULL
       WHERE id = ?1 AND state = 'queued'
       RETURNING kind, person_id`,
    )
    .bind(messageId, detail)
    .first<{ kind: string; person_id: string }>();
  if (failed === null) return {};
  log.error("message_failed", { attempts: MAX_SEND_ATTEMPTS, detail });
  await alertFailed(db, deps, {
    messageId,
    kind: failed.kind,
    personId: failed.person_id,
    attempts: MAX_SEND_ATTEMPTS,
    detail,
  });
  return {};
}

interface MessageRow {
  state: string;
  attempts: number;
  created_at: string;
  kind: MessageKind;
  subject_id: string;
  person_id: string;
  /** What it went as, where it was sent before; null for one never sent. */
  template_version: string | null;
  /** What the flow's run that sends it counts from, such as when its visit was; null for one no run sends. */
  counted_from: string | null;
  mobile_e164: string;
  name: string;
  /** One of our own scripts' records, or a staging test's (src/policy/staging-test-records.ts). */
  test_record: number;
  erased_at: string | null;
}

/**
 * What to send: a template, its params, for the try-on result its image's link, made fresh for each try, and for a
 * reminder or alert the link that stops them.
 */
export interface Sendable {
  readonly template: TemplateName;
  readonly params: string[];
  /** What its params say in Hindi, on a message that may go in it (docs/decisions/0377-messages-in-hindi.md). */
  readonly hindi?: HindiParams;
  readonly language?: ChatLanguage;
  /** The template's approved form in that language (src/domain/messages/template-rows.ts); null for one never submitted. */
  readonly form?: TemplateForm | null;
  readonly media?: { readonly url: () => Promise<string>; readonly type: ImageType };
  /**
   * The same news as a message with buttons, its image above them, to someone who wrote to us today; the template goes
   * in its place where the provider sends none, or WhatsApp refuses it.
   */
  readonly inChat?: Pick<ButtonsMessage, "text" | "buttons">;
  readonly stopLink?: string | undefined;
  /** Why it would not be true now, by the times its words might name (./send-content.ts). */
  readonly untrue?: UntrueNow;
  /** The words the Words page set for the text and its stop line (docs/decisions/0128-messages-with-the-words-set.md). */
  readonly wording?: Wording;
}

export type Content = Sendable | { readonly skip: string };

const isVisitKind = (kind: string): kind is VisitMessageKind => isOneOf(VISIT_MESSAGE_KINDS, kind);

/**
 * Whether staging's allowlist should hold this message back: an automatic kind, or one about a record
 * our own scripts made, whatever its kind (people.test_record, src/policy/staging-test-records.ts). The try-on's
 * gate asks it too, since a try-on whose look would be held back does not run (ADR 0104).
 */
export const messageHeldBack = (
  messaging: MessagingSettings,
  row: Pick<MessageRow, "mobile_e164" | "test_record" | "kind">,
): boolean =>
  isMessageHeldBack(messaging, {
    automatic: messageClass(row.kind) === "automatic",
    testRecord: row.test_record === 1,
    mobileE164: row.mobile_e164,
  });

/** A visit's message, the paid-in-app wording where the client pays so, unless the visit changed since it was written. */
async function visitContent(
  db: D1Database,
  kind: VisitMessageKind,
  row: MessageRow,
  at: { readonly now: Date; readonly paysInApp: boolean },
): Promise<Content> {
  const composed = paidInApp(await composeVisitMessage(db, kind, row.subject_id, row.person_id), at.paysInApp);
  if ("skip" in composed) return composed;
  const about = { appointmentId: row.subject_id, writtenAt: new Date(row.created_at), visitWas: row.counted_from };
  const stale = await stalenessOf({ db, kind, ...about, now: at.now });
  return "skip" in stale ? stale : { ...composed, ...stale };
}

/**
 * What a message of its kind says, as things stand now, or why it is not sent. Every kind is answered: one added to
 * MESSAGE_KINDS and answered nowhere here fails to build, for the switch then has no return for it.
 */
async function contentOf(
  db: D1Database,
  config: StaticConfig,
  row: MessageRow,
  at: { readonly now: Date; readonly paysInApp: boolean },
): Promise<Content> {
  const { now } = at;
  const origin = PUBLIC_ORIGIN[config.environment];
  if (isVisitKind(row.kind)) return visitContent(db, row.kind, row, at);
  if (isSiteNoticeKind(row.kind)) return composeSiteNotice(db, { kind: row.kind, personId: row.person_id }, now);
  switch (row.kind) {
    case "tryon_result":
      return resultContent(db, config, row, now);
    case "next_service_reminder":
      return composeNextServiceReminder(db, row.subject_id, row.person_id, now);
    case "booking_refunded":
      return composeBookingRefunded(db, row.subject_id, row.person_id);
    case "link_paid":
      return composeLinkPaid(db, row.subject_id, row.person_id);
    case "fit_refunded":
      return composeFitRefunded(db, row.subject_id, row.person_id);
    case "upi_received":
      return composeUpiReceived(db, row.subject_id, row.person_id);
    case "custom_order_paid":
      return composeCustomOrderPaid(db, row.subject_id, row.person_id);
    case "custom_order_refunded":
      return composeCustomOrderRefunded(db, row.subject_id, row.person_id);
    case "payment_link":
    case "advance_link":
      return composePaymentLink(db, { token: row.subject_id, personId: row.person_id, origin }, now);
    case "friend_fitted":
      return composeFriendFitted(db, row.subject_id, row.person_id);
    case "friend_credited":
      return composeFriendCredited(db, row.subject_id, row.person_id);
    case "referral_rejected":
      return composeReferralRejected(db, row.subject_id, row.person_id);
    case "credits_expiring":
      return composeCreditsExpiring(db, row.subject_id, row.person_id, now);
    case "launch_alert":
      return composeLaunchAlert(db, row.subject_id, row.person_id, config.environment);
    case "waitlist_confirmation":
      return composeWaitlistConfirmation(db, row.subject_id, row.person_id);
    case "deletion_rejected":
      return composeDeletionRejected(db, row.subject_id, row.person_id);
    case "concern_received":
      return composeConcernReceived(db, row.subject_id, row.person_id);
    case "concern_answered":
      return composeConcernAnswered(db, row.subject_id, row.person_id);
    case "recall_notice":
      return composeRecallNotice(db, row.subject_id, row.person_id);
    case "consultation_follow_up":
    case "fit_aftercare":
    case "first_check_in":
    case "second_check_in":
    case "own_patch_care":
      return composeFollowUp(db, { kind: row.kind, visitId: row.subject_id, personId: row.person_id, origin }, now);
    case "fit_nudge":
    case "fit_last_nudge":
    case "review_request":
    case "referral_nudge":
      return composeNudge(db, { kind: row.kind, visitId: row.subject_id, personId: row.person_id });
    case "own_patch_welcome":
    case "own_patch_nudge":
      return composeOwnPatchMessage(db, { kind: row.kind, personId: row.person_id, origin });
    case "messages_stopped":
      return composeMessagesStopped(db, row.person_id);
    case "move_proposed":
      return composeMoveProposed(db, row.subject_id, row.person_id, now);
    case "technician_update":
      return composeTechnicianUpdate(db, row.subject_id, row.person_id, now);
    case "cohort_message":
      return composeCohortMessage(db, row.subject_id, row.person_id, { environment: config.environment });
  }
}

/** The link a reminder or the launch alert ends with, which stops them; none on any other kind. */
async function stopLinkOf(config: StaticConfig, row: MessageRow, now: Date): Promise<string | undefined> {
  const purpose = stopLinkPurpose(row.kind);
  if (purpose === null) return undefined;
  const origin = PUBLIC_ORIGIN[config.environment];
  return stopLink(origin, config.settings.tryon.linkSigningKey, { personId: row.person_id, purpose }, now);
}

/**
 * The message as sent, with its words, in its client's chat. PostHog hears of a cohort's as it leaves: one stopped on
 * its way was never had (ADR 0367).
 */
async function markSent(
  db: D1Database,
  row: MessageRow,
  sent: {
    readonly messageId: string;
    readonly providerMessageId: string | null;
    readonly said: Said | null;
    readonly templateVersion: string | null;
    readonly at: Date;
  },
): Promise<void> {
  const at = sent.at.toISOString();
  const { said } = sent;
  // None of it where its reader, or the friend it names to whoever invited them, was erased as it went.
  const unlessErased = (words: string) =>
    `(SELECT ${words} FROM people p WHERE p.id = outbound_messages.person_id AND p.erased_at IS NULL
        AND NOT ${friendErased("outbound_messages.subject_id")})`;
  const marked = db
    .prepare(
      `UPDATE outbound_messages SET state = 'sent', provider_message_id = ?2, sent_at = ?3, last_error = NULL,
         sending_at = NULL, template_version = ?6,
         text = ${unlessErased("?4")}, buttons = ${unlessErased("?5")}
       WHERE id = ?1`,
    )
    .bind(
      sent.messageId,
      sent.providerMessageId,
      at,
      said?.text ?? null,
      said === null || said.buttons.length === 0 ? null : JSON.stringify(said.buttons),
      sent.templateVersion,
    );
  await db.batch([
    marked,
    chatLeavesNumber(db, row.mobile_e164, at),
    messageInChat(db, row.person_id, at),
    ...(row.kind === "cohort_message" ? [cohortMessageUsageEvent(db, row.subject_id, at)] : []),
  ]);
}

export async function sendMessage({
  db,
  config,
  deps,
  log,
  messageId,
}: {
  db: D1Database;
  config: StaticConfig;
  deps: Dependencies;
  log: Logger;
  messageId: string;
}): Promise<Next> {
  const { messaging } = config.settings;
  const now = deps.now();

  const row = await messageRowOf(db, messageId);
  if (row === null) {
    log.error("messaging_unknown_message");
    return {};
  }
  if (row.state !== "queued") return {}; // sent, skipped or failed already

  const skip = async (reason: string): Promise<Next> => {
    await db
      .prepare("UPDATE outbound_messages SET state = 'skipped', last_error = ?2 WHERE id = ?1 AND state = 'queued'")
      .bind(messageId, reason)
      .run();
    log.info("message_skipped", { kind: row.kind, reason });
    return {};
  };

  if (row.erased_at !== null) return skip("person erased");
  // A record whose number a client took over (src/domain/clients/number-change.ts) has none to send to.
  if (!hasNumber(row.mobile_e164)) return skip("no number");
  if (!messaging.enabled) return skip("messaging is off");
  if (messageHeldBack(messaging, row)) return skip("number not on the allowlist");
  const paysInApp = config.settings.payBeforeFit && takesPaymentsOnline(deps.payments);
  const says = await contentOf(db, config, row, { now, paysInApp });
  if ("skip" in says) return skip(says.skip);
  if (await isSwitchedOff(db, { messageId, template: says.template })) return skip("switched off in its flow");
  const composed = { ...says, stopLink: await stopLinkOf(config, row, now) };
  const sending = { db, deps, log, messaging };
  const content = await inItsTemplate(sending, row.person_id, composed);
  if ("skip" in content) return skip(content.skip);

  const claim = await claimSend(db, messageId, now);
  if (claim === null) return {};

  const wording = await messageWording(db, content.template, composed.stopLink !== undefined);
  const to = { personId: row.person_id, mobileE164: row.mobile_e164, subjectId: row.subject_id };
  const { result, said, templateVersion } = await sendInItsWords(sending, to, composed, {
    ...content,
    ...(sendsToApp(content.template) ? { appLink: CLIENT_ORIGIN[config.environment] } : {}),
    ...(wording === undefined ? {} : { wording }),
  });

  if (result.ok) {
    const { providerMessageId } = result;
    await markSent(db, row, { messageId, providerMessageId, said, templateVersion, at: deps.now() });
    log.info("message_sent", { attempts: claim.attempts });
    // Once: one put back on the queue after it was sent keeps the name of the template it went as.
    if (row.kind === "consultation_confirmation" && row.template_version === null) {
      const { environment, settings } = config;
      const chat = { db, messaging: deps.messaging, environment, settings, log, now: deps.now() };
      await afterConfirmation(chat, row.subject_id);
    }
    return {};
  }

  const detail = scrubString(result.detail).slice(0, 300);
  if (result.bridgeDown === true && claim.attempts < MAX_SEND_ATTEMPTS) {
    await keepQueued(db, messageId, detail);
    log.warn("message_waits_for_bridge", { attempts: claim.attempts, detail });
    return {};
  }
  if (result.transient && claim.attempts < MAX_SEND_ATTEMPTS) {
    await keepQueued(db, messageId, detail);
    log.warn("message_send_retry", { attempts: claim.attempts, detail });
    return { retryAfterSeconds: RETRY_DELAY_SECONDS };
  }

  await db
    .prepare("UPDATE outbound_messages SET state = 'failed', last_error = ?2, sending_at = NULL WHERE id = ?1")
    .bind(messageId, detail)
    .run();
  log.error("message_failed", { attempts: claim.attempts, detail });
  await alertFailed(db, deps, { messageId, kind: row.kind, personId: row.person_id, attempts: claim.attempts, detail });
  return {};
}

/** The message with its person, as the send reads it; null for an ID no message has. */
function messageRowOf(db: D1Database, messageId: string): Promise<MessageRow | null> {
  return db
    .prepare(
      `SELECT m.state, m.attempts, m.created_at, m.kind, m.subject_id, m.person_id, m.template_version, r.counted_from,
         p.mobile_e164, p.name, p.test_record, p.erased_at
       FROM outbound_messages m JOIN people p ON p.id = m.person_id LEFT JOIN flow_runs r ON r.id = m.flow_run_id
       WHERE m.id = ?1`,
    )
    .bind(messageId)
    .first<MessageRow>();
}

/** Claims this send, so another delivery of the same message leaves it alone; null when one already has it. */
function claimSend(db: D1Database, messageId: string, now: Date): Promise<{ attempts: number } | null> {
  return db
    .prepare(
      `UPDATE outbound_messages SET attempts = attempts + 1, sending_at = ?2
       WHERE id = ?1 AND state = 'queued' AND (sending_at IS NULL OR sending_at < ?3)
       RETURNING attempts`,
    )
    .bind(messageId, now.toISOString(), new Date(now.getTime() - SENDING_LEASE_MS).toISOString())
    .first<{ attempts: number }>();
}

/** Lets the claim go, with why this try failed, for a later try to take. */
async function keepQueued(db: D1Database, messageId: string, detail: string): Promise<void> {
  await db
    .prepare("UPDATE outbound_messages SET last_error = ?2, sending_at = NULL WHERE id = ?1")
    .bind(messageId, detail)
    .run();
}
