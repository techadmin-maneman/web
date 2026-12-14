// What the site's booking form tells a number we already know on WhatsApp: that it has the visit asked for still to happen,
// that it books in the app, or that we do not come to the address on its account, each of which the page tells it too
// once the number's code proved it (src/policy/site-booking.ts); or, booked, that the visit goes to the address already
// on its account, which only WhatsApp says.
// Each is composed as it is sent, from how the person stands then.

import { shortDate } from "@maneman/web-kit/dates";
import { firstNameOf } from "../../lib/names.ts";
import { type MessageKind } from "../../config/message-kinds.ts";
import { consentGiven } from "../privacy/consents.ts";
import { currentAddress } from "../clients/profile.ts";
import { isServed } from "../clients/service-area.ts";
import { bookableTypes, liveVisitOf, type LiveVisit } from "./availability.ts";
import { loadSlotSchedule } from "./slot-times.ts";
import { arrivalHours, hoursOfWindow, NO_VISITS_CONSENT, type Composed } from "../messages/visit-message-text.ts";
import { hindiDate } from "../../policy/hindi-dates.ts";
import { HINDI_SERVICE, hindiHours, hindiVisit } from "../../policy/hindi-messages.ts";
import { OWN_PATCH_TIER } from "../../policy/own-patch.ts";
import { timeRange } from "../../lib/time-range.ts";
import { isOneOf } from "../../lib/one-of.ts";
import { queueMessage, queueMessageOnce } from "../messages/queued-messages.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";

export type SiteNoticeKind = Extract<
  MessageKind,
  "consultation_exists" | "book_in_app" | "address_on_account" | "address_not_served"
>;

const SITE_NOTICE_KINDS: readonly SiteNoticeKind[] = [
  "consultation_exists",
  "book_in_app",
  "address_on_account",
  "address_not_served",
];

export const isSiteNoticeKind = (kind: string): kind is SiteNoticeKind => isOneOf(SITE_NOTICE_KINDS, kind);

/**
 * A notice to a person about themselves; send its ID to the messaging queue once the statement is written. With
 * `since`, it writes nothing where they were told the same since then.
 */
export function siteNotice(
  db: D1Database,
  input: { personId: string; kind: SiteNoticeKind; now: Date; since?: Date },
): { id: string; statement: D1PreparedStatement } {
  const id = crypto.randomUUID();
  const at = input.now.toISOString();
  const message = {
    id,
    personId: input.personId,
    kind: input.kind,
    subject: { kind: "person", id: input.personId },
    at,
  };
  const statement =
    input.since === undefined ? queueMessage(db, message) : queueMessageOnce(db, message, input.since.toISOString());
  return { id, statement };
}

interface Person {
  readonly personId: string;
  readonly firstName: string;
}

async function nameOf(db: D1Database, personId: string): Promise<string | null> {
  const row = await db.prepare("SELECT name FROM people WHERE id = ?1").bind(personId).first<{ name: string }>();
  return row?.name ?? null;
}

/** A consultation and fit in one visit is the client's first fit as well as their consultation, at the same time. */
async function isOneVisit(db: D1Database, personId: string, consultation: LiveVisit, now: Date): Promise<boolean> {
  const fit = await liveVisitOf(db, personId, { type: "first_fit", now });
  return fit !== null && fit.date === consultation.date && fit.startsAt?.getTime() === consultation.startsAt?.getTime();
}

async function consultationExists(db: D1Database, person: Person, now: Date): Promise<Composed> {
  const { personId, firstName } = person;
  const [consultation, service] = await Promise.all([
    liveVisitOf(db, personId, { type: "consultation", now }),
    liveVisitOf(db, personId, { type: "service", tier: OWN_PATCH_TIER, now }),
  ]);
  const live = consultation ?? service;
  if (live === null) return { skip: "no such visit still to happen" };
  const hours =
    live.startsAt === null
      ? hoursOfWindow(live.date, live.window, await loadSlotSchedule(db))
      : arrivalHours(live.startsAt, (await readOpsInputs(db, now)).bookingRules.arrival);
  const oneVisit = await isOneVisit(db, personId, live, now);
  const visit =
    consultation === null
      ? { en: "service visit", hi: HINDI_SERVICE }
      : { en: oneVisit ? "consultation and fit" : "consultation", hi: hindiVisit(oneVisit) };
  const params = [firstName, visit.en, shortDate(live.date), timeRange(hours.start, hours.end)];
  const hindi = { 2: visit.hi, 3: hindiDate(live.date), 4: hindiHours(hours) };
  return { template: "consultation_exists_v2", params, hindi };
}

async function bookInApp(db: D1Database, person: Person, now: Date): Promise<Composed> {
  const { personId, firstName } = person;
  if ((await bookableTypes(db, personId, now)).includes("consultation")) return { skip: "may book from the site now" };
  return { template: "book_in_app_v4", params: [firstName], hindi: {} };
}

async function addressOnAccount(db: D1Database, personId: string, firstName: string): Promise<Composed> {
  if ((await currentAddress(db, personId)) === null) return { skip: "no address on the account" };
  return { template: "address_on_account_v1", params: [firstName], hindi: {} };
}

async function addressNotServed(db: D1Database, personId: string, firstName: string): Promise<Composed> {
  const address = await currentAddress(db, personId);
  if (address === null) return { skip: "no address on the account" };
  if (await isServed(db, address.pincode)) return { skip: "we come to the address on the account now" };
  return { template: "address_not_served_v3", params: [firstName, address.pincode], hindi: {} };
}

/** What a queued notice says, as the person stands now; or why it is not sent. */
export async function composeSiteNotice(
  db: D1Database,
  { kind, personId }: { readonly kind: SiteNoticeKind; readonly personId: string },
  now: Date,
): Promise<Composed> {
  if (!(await consentGiven(db, personId, "whatsapp_visits"))) return { skip: NO_VISITS_CONSENT };
  const name = await nameOf(db, personId);
  if (name === null) return { skip: "no such person" };
  const firstName = firstNameOf(name);
  if (kind === "consultation_exists") return consultationExists(db, { personId, firstName }, now);
  if (kind === "book_in_app") return bookInApp(db, { personId, firstName }, now);
  if (kind === "address_not_served") return addressNotServed(db, personId, firstName);
  return addressOnAccount(db, personId, firstName);
}
