// A payment link as the client is sent it on WhatsApp (docs/decisions/0300-payment-links-on-whatsapp.md): kept under a
// random token our own address, /pay/<token>, sends on to Razorpay's link while it is open, and the message sent at
// once, as Razorpay's SMS is. Sending it again sends the message again, under the same token.

import { indiaClock, indiaDate, shortDate } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { VISIT_TYPE_NAMES, type VisitType } from "../../config/visit-types.ts";
import { toBase64Url } from "../../lib/base64url.ts";
import { firstNameOf } from "../../lib/names.ts";
import { indiaTime } from "../../lib/india-time.ts";
import { insertRow } from "../../lib/sql.ts";
import type { Logger } from "../../log.ts";
import { minuteOf } from "../../policy/day-plan.ts";
import { hindiDate, hindiTime } from "../../policy/hindi-dates.ts";
import { queueMessage } from "../messages/queued-messages.ts";
import { paidAnotherWay } from "./link-row.ts";
import type { Composed } from "../messages/visit-message-text.ts";

/** Puts a message already in the outbox on the messaging queue now; one the queue refuses, the sweeper sends later. */
export type SendNow = (messageId: string) => Promise<unknown>;

/** What a link pays for, by our key for it. */
export interface PayLinkSubject {
  readonly kind: "hold" | "custom_order" | "payment_link" | "advance";
  readonly id: string;
}

export interface PayLinkMade {
  readonly personId: string;
  readonly subject: PayLinkSubject;
  /** Razorpay's own address for the link. */
  readonly url: string;
  readonly amount: number;
  /** What it pays for, as the message says it after "for your": "service visit on Thu 23 Sep". */
  readonly what: string;
  readonly openUntil: Date;
}

/** A visit as the message names what its link pays for: "service visit on Thu 23 Sep, 12 pm". */
export function visitPaidFor(visit: {
  readonly kind: VisitType;
  readonly date: string;
  readonly startsAt: Date | null;
}) {
  const at = visit.startsAt === null ? "" : `, ${indiaClock(visit.startsAt.toISOString())}`;
  return `${VISIT_TYPE_NAMES[visit.kind].toLowerCase()} on ${shortDate(visit.date)}${at}`;
}

/** 128 random bits: the end of the address the message's button opens. */
const newToken = (): string => toBase64Url(crypto.getRandomValues(new Uint8Array(16)));

const messageOf = (
  db: D1Database,
  id: string,
  sent: { readonly personId: string; readonly token: string; readonly advance: boolean },
  at: string,
) =>
  queueMessage(db, {
    id,
    personId: sent.personId,
    kind: sent.advance ? "advance_link" : "payment_link",
    subject: { kind: "pay_link", id: sent.token },
    at,
  });

/** A link just made: kept under a new token, and its message, under `messageId`, written to the outbox. */
export function payLinkStatements(
  db: D1Database,
  made: PayLinkMade,
  now: Date,
  messageId: string = crypto.randomUUID(),
): D1PreparedStatement[] {
  const token = newToken();
  const at = now.toISOString();
  return [
    insertRow(db, "pay_links", {
      id: token,
      person_id: made.personId,
      subject_kind: made.subject.kind,
      subject_id: made.subject.id,
      url: made.url,
      amount: made.amount,
      what: made.what,
      open_until: made.openUntil.toISOString(),
      made_at: at,
    }),
    messageOf(db, messageId, { personId: made.personId, token, advance: made.subject.kind === "advance" }, at),
  ];
}

/**
 * A link just made, or found made by a try whose answer never came, sent on WhatsApp, at once; whether it was. Never
 * throws: the link stands whatever befalls its message, and a failure here is not Razorpay's.
 */
export async function queuePayLink(
  db: D1Database,
  made: PayLinkMade,
  now: Date,
  deps: { readonly log: Logger; readonly sendNow: SendNow },
): Promise<boolean> {
  const messageId = crypto.randomUUID();
  try {
    await db.batch(payLinkStatements(db, made, now, messageId));
  } catch (error) {
    deps.log.warn("pay_link_not_queued", { subject_kind: made.subject.kind, subject_id: made.subject.id, error });
    return false;
  }
  await deps.sendNow(messageId);
  return true;
}

/** The message sent again for a link sent again, under the token it went with; false for one never sent so. */
export async function payLinkSentAgain(
  db: D1Database,
  subject: PayLinkSubject,
  now: Date,
  sendNow: SendNow,
): Promise<boolean> {
  const sent = await db
    .prepare(
      `SELECT id, person_id FROM pay_links INDEXED BY pay_links_by_subject
       WHERE subject_kind = ?1 AND subject_id = ?2 AND open_until > ?3 ORDER BY made_at DESC LIMIT 1`,
    )
    .bind(subject.kind, subject.id, now.toISOString())
    .first<{ id: string; person_id: string }>();
  if (sent === null) return false;
  const messageId = crypto.randomUUID();
  const advance = subject.kind === "advance";
  await messageOf(db, messageId, { personId: sent.person_id, token: sent.id, advance }, now.toISOString()).run();
  await sendNow(messageId);
  return true;
}

/** Whether the link `l` of `pay_links` is for a visit's link closed unpaid, or whose visit was paid another way. */
const CLOSED_WITH_VISIT = `(l.subject_kind = 'payment_link' AND EXISTS (
  SELECT 1 FROM payment_links v WHERE v.id = l.subject_id AND (v.cancelled_at IS NOT NULL OR ${paidAnotherWay("v")})))`;

/** Razorpay's address a token sends the client on to, while its link is open; null for a token closed or never made. */
export async function openPayLink(db: D1Database, token: string, now: Date): Promise<string | null> {
  const link = await db
    .prepare(`SELECT l.url FROM pay_links l WHERE l.id = ?1 AND l.open_until > ?2 AND NOT ${CLOSED_WITH_VISIT}`)
    .bind(token, now.toISOString())
    .first<{ url: string }>();
  return link?.url ?? null;
}

/**
 * The message for a token: {{1}} the first name, {{2}} the amount, {{3}} what it pays for, {{4}} until when, and {{5}}
 * our address for it, which the approved template draws as its button; an advance's in its own words. Skipped once the
 * link has closed. What it pays for is said as it was when the link was made, in Hindi too.
 */
export async function composePaymentLink(
  db: D1Database,
  sent: { readonly token: string; readonly personId: string; readonly origin: string },
  now: Date,
): Promise<Composed> {
  const link = await db
    .prepare(
      `SELECT l.amount, l.what, l.open_until, l.subject_kind, p.name, ${CLOSED_WITH_VISIT} AS closed
       FROM pay_links l JOIN people p ON p.id = l.person_id WHERE l.id = ?1 AND l.person_id = ?2`,
    )
    .bind(sent.token, sent.personId)
    .first<{ amount: number; what: string; open_until: string; subject_kind: string; name: string; closed: number }>();
  if (link === null) return { skip: "no such payment link" };
  if (link.closed === 1 || link.open_until <= now.toISOString()) return { skip: "the payment link has closed" };
  const day = indiaDate(link.open_until);
  const until = `${shortDate(day)}, ${indiaClock(link.open_until)}`;
  return {
    template: link.subject_kind === "advance" ? "advance_link_v1" : "payment_link_v1",
    params: [firstNameOf(link.name), rupees(link.amount), link.what, until, `${sent.origin}/pay/${sent.token}`],
    hindi: { 4: `${hindiDate(day)}, ${hindiTime(minuteOf(indiaTime(new Date(link.open_until))))}` },
  };
}
