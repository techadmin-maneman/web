// The name and number /book asks for first, or a city page's hero (ADR 0364), kept as a lead before the visit is
// chosen (docs/decisions/0116-book-asks-for-the-name-and-number-first.md). Someone who stops before the slot or the
// address has left what ops need to call them, and the CRM has them as a lead with no date yet.
//
// This step asks no code, so it answers every number alike and tells nobody whether a number is a client's. Nothing is written for
// someone who has had a visit, or booked or asked for one: they are followed up already, unless staff marked them lost
// or noted that they asked us not to contact them.
// Nor is a second lead for someone who left one in the last day. The booking that follows leaves its own lead, which the CRM adds to the same
// record (src/queues/crm-sync.ts).
//
// Once a code has proved the number and the pincode is one we serve, the same lead takes the pincode's city, and only
// then do the ads hear of it as a Lead (docs/decisions/0363-the-number-proved-and-the-area-first.md). Each step before
// that marks the lead too, so Growth see where someone stopped (docs/decisions/0391-cohorts-before-a-booking.md). That a
// code proved the number is kept for everyone, booked or not (docs/decisions/0419-a-number-not-checked.md).

import { CONSULTATION_NOTICES, type LANDING_LINE } from "../../config/notices.ts";
import { askedNot } from "../../lib/asked-not.ts";
import { DAY_MS } from "../../lib/durations.ts";
import { testRecordAtCreation } from "../../policy/staging-test-records.ts";
import type { Pincode } from "../clients/service-area.ts";
import { bookedSql } from "../leads/lead-groups.ts";
import type { LeadAttribution } from "../leads/leads.ts";
import { touchForLead } from "../attribution/lead-touch.ts";
import { isLost } from "../attribution/lost-again.ts";
import { keepNumberProved } from "../clients/number-checked.ts";
import { contactableAgain } from "../clients/people.ts";
import { latestYes, recordConsent } from "../privacy/consents.ts";
import { hasAskedForAVisit } from "../referrals/referrals.ts";
import { formPerson, personWithMobile } from "./form-person.ts";
import { type FormRefusalCode, type FormRequest, type Refusal, recordLead } from "./public-booking.ts";

/** The lead written, and whose it is: none for a number already followed up. */
interface Left {
  readonly leadId: string;
  readonly personId: string;
}

interface LeadRequest {
  readonly name: string;
  readonly mobile: string;
  readonly turnstileToken: string;
  readonly attribution: LeadAttribution;
  /** The version of the notice on Google and Meta the step showed; null where it showed none we know. */
  readonly adNotice: string | null;
  /** The line the agreement was given under where it was not /book's: a city page's hero form's. */
  readonly notice: typeof LANDING_LINE.version | null;
  readonly eventId?: string;
}

/** The leads this step left for person ?1, while we still hold them: a form's, with no date or window yet. */
const LEFT_HERE = `SELECT id FROM leads
  WHERE person_id = (SELECT id FROM people WHERE id = ?1 AND erased_at IS NULL) AND source = 'form' AND proposed_visit_date IS NULL AND first_choice_window IS NULL`;

/** Of those, the ones left since ?2. */
const LEFT_HERE_SINCE = `${LEFT_HERE} AND created_at > ?2`;

/** The lead a step on the way to a booking marks: the last they left here, and none of someone who has booked. */
const MARKED = `WHERE id = (${LEFT_HERE} ORDER BY created_at DESC LIMIT 1) AND NOT ${bookedSql("?1")}`;

const aDayBefore = (now: Date): string => new Date(now.getTime() - DAY_MS).toISOString();

/** Whether the person left their name and number here in the last day. */
async function leftOneToday(db: D1Database, personId: string, now: Date): Promise<boolean> {
  const row = await db.prepare(`${LEFT_HERE_SINCE} LIMIT 1`).bind(personId, aDayBefore(now)).first();
  return row !== null;
}

/**
 * Marks the person's lead as a code proves their number, and keeps the proof where there is none to mark. One who had asked us not to contact them and left their details
 * here in the last day asks it no more: not before this, as anyone can type a number.
 */
export async function leadNumberProved(
  db: D1Database,
  input: { readonly personId: string; readonly ipHash: string; readonly now: Date },
): Promise<void> {
  const { personId, ipHash, now } = input;
  const proved = [
    db.prepare(`UPDATE leads SET number_proved_at = ?2 ${MARKED}`).bind(personId, now.toISOString()),
    keepNumberProved(db, personId, now),
  ];
  const back = (await askedNot(db, personId)) && (await leftOneToday(db, personId, now));
  const agreed = back ? await latestYes(db, { personId, purpose: "whatsapp_visits", since: aDayBefore(now) }) : null;
  if (agreed === null) {
    await db.batch(proved);
    return;
  }
  // What was agreed to as the number was typed, which the ask stood over until now; given by whoever entered the code.
  const consent = recordConsent(db, {
    person: { id: personId },
    purpose: "whatsapp_visits",
    granted: true,
    notice: agreed.notice,
    source: agreed.source,
    rule: "if_asked_not",
    ipHash,
    givenAt: now.toISOString(),
  });
  await db.batch([...proved, consent.statement, contactableAgain(db, personId)]);
}

/** Keeps the pincode a proved person gave with their lead, the last they gave, and whether we took new clients there. */
export async function leadPincode(
  db: D1Database,
  input: { readonly personId: string; readonly pincode: string; readonly served: boolean; readonly now: Date },
): Promise<void> {
  await db
    .prepare(
      `UPDATE leads SET pincode = ?3, pincode_at = ?2, pincode_served = ?4,
         number_proved_at = COALESCE(number_proved_at, ?2) ${MARKED}`,
    )
    .bind(input.personId, input.now.toISOString(), input.pincode, input.served ? 1 : 0)
    .run();
}

/**
 * The lead the person left here in the last day, now that their number is proved and their pincode served: it takes
 * the pincode and its city, and its ID is returned for the ads' Lead. Null for a client, followed up already, or with no such
 * lead.
 */
export async function servedLead(
  db: D1Database,
  input: { readonly personId: string; readonly pincode: Pincode; readonly now: Date },
): Promise<string | null> {
  if (await hasAskedForAVisit(db, input.personId)) return null;
  const row = await db
    .prepare(
      `UPDATE leads SET city = (SELECT name FROM cities WHERE name = ?3), pincode = ?4, pincode_at = ?5,
         pincode_served = 1, number_proved_at = COALESCE(number_proved_at, ?5)
       WHERE id = (${LEFT_HERE_SINCE} ORDER BY created_at DESC LIMIT 1)
       RETURNING id`,
    )
    .bind(input.personId, aDayBefore(input.now), input.pincode.city, input.pincode.pincode, input.now.toISOString())
    .first<{ id: string }>();
  return row?.id ?? null;
}

/**
 * Whether a lead is owed for this number: not for a client, unless they had asked us not to contact them, which the
 * number proved takes back; nor twice in a day; but always for one lost, who is back.
 */
async function leadOwed(db: D1Database, knownId: string | null, now: Date): Promise<boolean> {
  if (knownId === null || (await isLost(db, knownId))) return true;
  if (await leftOneToday(db, knownId, now)) return false;
  const [asked, never] = await Promise.all([hasAskedForAVisit(db, knownId), askedNot(db, knownId)]);
  return !asked || never;
}

/** Keeps the name and number, with the agreement the step showed, as a lead. */
export async function leaveNameAndNumber(
  form: FormRequest,
  request: LeadRequest,
): Promise<{ readonly ok: true; readonly lead: Left | null } | Refusal<FormRefusalCode>> {
  const checked = await form.checkPerson(request.mobile, request.turnstileToken, request.name);
  if (!checked.ok) return checked;
  const { db, now } = form;
  const knownId = await personWithMobile(db, checked.mobile);
  if (!(await leadOwed(db, knownId, now))) {
    // No lead is written for a number followed up already, but where this visit came from is still theirs (ADR 0288).
    if (knownId !== null) {
      await touchForLead(
        db,
        {
          leadId: null,
          personId: knownId,
          visit: form.visit,
          attribution: request.attribution,
          adNotice: request.adNotice,
          now,
        },
        form.log,
      );
    }
    return { ok: true, lead: null };
  }

  const person = formPerson(db, {
    knownId,
    mobile: checked.mobile,
    name: request.name,
    proved: false,
    testRecord: testRecordAtCreation(form.environment, request.name),
    purpose: "whatsapp_visits",
    notice: request.notice ?? CONSULTATION_NOTICES.site_booking,
    source: "site_booking",
    ipHash: checked.ipHash,
    now,
  });
  await db.batch(person.statements);
  const leadId = await recordLead(form, {
    personId: person.id,
    name: request.name,
    mobile: checked.mobile,
    pincode: null,
    lossExtent: null,
    date: null,
    attribution: request.attribution,
    adNotice: request.adNotice,
    served: true,
    now,
    ...(request.eventId === undefined ? {} : { eventId: request.eventId }),
  });
  return { ok: true, lead: { leadId, personId: person.id } };
}
