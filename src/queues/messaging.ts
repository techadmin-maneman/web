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
import { inTheirLanguage } from "../domain/messages/message-language.ts";
import type { HindiParams } from "../policy/hindi-messages.ts";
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
import { composeMessagesStopped, stopLink } from "../domain/messages/stop-messages.ts";
import { composeCohortMessage } from "../domain/analytics/cohort-sends.ts";
import { cohortMessageUsageEvent } from "../domain/attribution/usage-events.ts";
import { composeLaunchAlert, composeWaitlistConfirmation } from "../domain/booking/waitlist.ts";
import { isMessageStale, VISIT_MESSAGE_KINDS, type VisitMessageKind } from "../domain/messages/visit-messages.ts";
import { composeVisitMessage, paidInApp } from "../domain/messages/visit-message-text.ts";
import { composeTechnicianUpdate } from "../domain/messages/technician-updates.ts";
import { resultContent } from "./result-message.ts";
import { composeMoveProposed } from "../domain/messages/move-proposal-text.ts";
import { messageFailedKey } from "../policy/alerts.ts";
import type { ButtonsMessage, SendResult } from "../providers/messaging/index.ts";
import { takesPaymentsOnline } from "../providers/payments/index.ts";
import { scrubString, type Logger } from "../log.ts";
import { MINUTE_MS } from "../lib/durations.ts";
import { isOneOf } from "../lib/one-of.ts";
import { MessagingMessageSchema } from "../config/pipeline.ts";
import { runConsumer, type Settle } from "./consumer.ts";
import { composeRecallNotice } from "../domain/inventory/recall-notice.ts";
import { composeFollowUp } from "../domain/visits/follow-ups.ts";
import { composeNudge } from "../domain/visits/nudges.ts";
import { ALERT_WORDS } from "../config/alert-words.ts";
import { hasNumber } from "../lib/mobile.ts";
import { composeUpiReceived } from "../domain/money/upi-payments.ts";
import { composePaymentLink } from "../domain/money/pay-links.ts";
import { AWAITING_APPROVAL } from "../config/approved-templates.ts";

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
  await alertFailed(deps, {
    messageId,
    kind: failed.kind,
    personId: failed.person_id,
    attempts: MAX_SEND_ATTEMPTS,
    detail,
  });
  return {};
}

/** Ops are told of a message that failed for good, and may send it again from Tasks. */
async function alertFailed(
  deps: Dependencies,
  failed: { messageId: string; kind: string; personId: string; attempts: number; detail: string },
): Promise<void> {
  await deps.alertOnce({
    key: messageFailedKey(failed.messageId),
    message: ALERT_WORDS.message_failed({
      message: failed.messageId,
      kind: failed.kind,
      attempts: failed.attempts,
      detail: failed.detail,
    }),
    link: `/clients/${failed.personId}`,
  });
}

interface MessageRow {
  state: string;
  attempts: number;
  created_at: string;
  kind: MessageKind;
  subject_id: string;
  person_id: string;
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
  readonly media?: { readonly url: () => Promise<string>; readonly type: ImageType };
  /**
   * The same news as a message with buttons, its image above them, to someone who wrote to us today; the template goes
   * in its place where the provider sends none, or WhatsApp refuses it.
   */
  readonly inChat?: Pick<ButtonsMessage, "text" | "buttons">;
  readonly stopLink?: string;
  /** The words the Words page set for the text and its stop line (docs/decisions/0128-messages-with-the-words-set.md). */
  readonly wording?: Wording;
}

type Content = Sendable | { readonly skip: string };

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
  const writtenAt = new Date(row.created_at);
  const stale = await isMessageStale({ db, kind, appointmentId: row.subject_id, writtenAt, now: at.now });
  return stale === null ? composed : { skip: stale };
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
    case "payment_link":
      return composePaymentLink(
        db,
        { token: row.subject_id, personId: row.person_id, origin: PUBLIC_ORIGIN[config.environment] },
        now,
      );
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
      return composeFollowUp(db, {
        kind: row.kind,
        visitId: row.subject_id,
        personId: row.person_id,
        origin: PUBLIC_ORIGIN[config.environment],
      });
    case "fit_nudge":
    case "fit_last_nudge":
    case "review_request":
    case "referral_nudge":
      return composeNudge(db, { kind: row.kind, visitId: row.subject_id, personId: row.person_id });
    case "messages_stopped":
      return composeMessagesStopped(db, row.person_id);
    case "move_proposed":
      return composeMoveProposed(db, row.subject_id, row.person_id, now);
    case "technician_update":
      return composeTechnicianUpdate(db, row.subject_id, row.person_id, now);
    case "cohort_message":
      return composeCohortMessage(db, row.subject_id, row.person_id, config.environment);
  }
}

/** The link a reminder or the launch alert ends with, which stops them; none on any other kind. */
async function stopLinkOf(config: StaticConfig, row: MessageRow, now: Date): Promise<string | undefined> {
  const purpose = stopLinkPurpose(row.kind);
  if (purpose === null) return undefined;
  const origin = PUBLIC_ORIGIN[config.environment];
  return stopLink(origin, config.settings.tryon.linkSigningKey, { personId: row.person_id, purpose }, now);
}

/** The message as sent. PostHog hears of a cohort's as it leaves: one stopped on its way was never had (ADR 0367). */
async function markSent(
  db: D1Database,
  row: MessageRow,
  sent: { readonly messageId: string; readonly providerMessageId: string | null; readonly at: Date },
): Promise<void> {
  const at = sent.at.toISOString();
  const marked = db
    .prepare(
      `UPDATE outbound_messages SET state = 'sent', provider_message_id = ?2, sent_at = ?3, last_error = NULL,
         sending_at = NULL
       WHERE id = ?1`,
    )
    .bind(sent.messageId, sent.providerMessageId, at);
  await db.batch(row.kind === "cohort_message" ? [marked, cohortMessageUsageEvent(db, row.subject_id, at)] : [marked]);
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
  const content = await contentOf(db, config, row, { now, paysInApp });
  if ("skip" in content) return skip(content.skip);
  if (messaging.msg91 !== null && AWAITING_APPROVAL.has(content.template)) return skip("template awaits approval");
  const stopLink = await stopLinkOf(config, row, now);

  const claim = await claimSend(db, messageId, now);
  if (claim === null) return {};

  const wording = await messageWording(db, content.template, stopLink !== undefined);
  const result = await sendContent(deps, row.mobile_e164, {
    ...(messaging.msg91 === null ? content : await inTheirLanguage(db, row.person_id, content)),
    stopLink,
    ...(sendsToApp(content.template) ? { appLink: CLIENT_ORIGIN[config.environment] } : {}),
    ...(wording === undefined ? {} : { wording }),
  });

  if (result.ok) {
    await markSent(db, row, { messageId, providerMessageId: result.providerMessageId, at: deps.now() });
    log.info("message_sent", { attempts: claim.attempts });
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
  await alertFailed(deps, { messageId, kind: row.kind, personId: row.person_id, attempts: claim.attempts, detail });
  return {};
}

/** The message with its person, as the send reads it; null for an ID no message has. */
function messageRowOf(db: D1Database, messageId: string): Promise<MessageRow | null> {
  return db
    .prepare(
      `SELECT m.state, m.attempts, m.created_at, m.kind, m.subject_id, m.person_id, p.mobile_e164, p.name, p.test_record, p.erased_at
       FROM outbound_messages m JOIN people p ON p.id = m.person_id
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

/** The message with buttons, where there is one; null where there is none, or it was refused and the template goes. */
async function sendInChat(
  deps: Dependencies,
  to: string,
  { inChat }: Sendable,
  picture: string | undefined,
): Promise<SendResult | null> {
  if (inChat === undefined || deps.messaging.buttons === undefined) return null;
  const result = await deps.messaging.buttons(to, { ...inChat, ...(picture === undefined ? {} : { picture }) });
  const refused = !result.ok && !result.transient && result.bridgeDown !== true && result.unconfirmed !== true;
  return refused ? null : result;
}

/** The provider's answer. A throw, minting the image's link or sending, is a failure worth trying again. */
async function sendContent(deps: Dependencies, to: string, content: Sendable): Promise<SendResult> {
  try {
    const media =
      content.media === undefined ? undefined : { url: await content.media.url(), type: content.media.type };
    const inChat = await sendInChat(deps, to, content, media?.url);
    if (inChat !== null) return inChat;
    return await deps.messaging.send({
      to,
      template: content.template,
      params: content.params,
      ...(content.language === undefined ? {} : { language: content.language }),
      ...(media === undefined ? {} : { media }),
      ...(content.stopLink === undefined ? {} : { stopLink: content.stopLink }),
      ...(content.wording === undefined ? {} : { wording: content.wording }),
    });
  } catch (error) {
    return { ok: false, transient: true, detail: `threw ${error instanceof Error ? error.name : "error"}` };
  }
}
