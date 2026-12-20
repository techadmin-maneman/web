// Writing a booking or waitlist lead. The person, the lead and an event go in
// one D1 batch, which D1 applies as a single transaction: all of it lands, or
// none of it does. The consent was recorded before this, under the notice the
// page showed (src/domain/booking/public-booking.ts). The CRM hears about the lead
// afterwards, from the crm-sync queue.

import type { LossExtent } from "../../config/booking.ts";
import type { PageTouch } from "../attribution/lead-touch.ts";
import { numberProvedStatement } from "../clients/number-checked.ts";
import { personByMobile } from "../clients/people.ts";
import { personOfNumberSql } from "../../lib/second-numbers.ts";

/** Where the visitor came from, as the page sent it: the lead keeps the tags the CRM reads, its touch the rest. */
export type LeadAttribution = PageTouch;

interface BookingLead {
  readonly leadId: string;
  /** Used only if the mobile number is new to us. */
  readonly newPersonId: string;
  readonly name: string;
  /** Whether a person this makes is a test record (testRecordAtCreation, src/policy/staging-test-records.ts). */
  readonly testRecord: boolean;
  readonly mobileE164: string;
  /** Null where the pincode's city is not one of ours (migration 0025). */
  readonly city: string | null;
  /** "form" for a served pincode or city, "waitlist" otherwise. */
  readonly source: "form" | "waitlist";
  /** The public form asks; an invited friend is never asked. */
  readonly lossExtent: LossExtent | null;
  readonly proposedVisitDate: string | null;
  readonly attribution: LeadAttribution;
  readonly requestId: string;
  /** Whether a code proved the number, as a booking on the site asks for one. */
  readonly numberProved?: boolean;
  readonly now: Date;
}

export async function saveBookingLead(db: D1Database, lead: BookingLead): Promise<void> {
  const at = lead.now.toISOString();
  const attribution = lead.attribution;

  await db.batch([
    // A returning person keeps their ID and their name, and becomes contactable.
    personByMobile(db, {
      id: lead.newPersonId,
      mobile: lead.mobileE164,
      name: lead.name,
      nameProved: false,
      testRecord: lead.testRecord,
      contactable: "becomes",
      at,
    }),

    db
      .prepare(
        `INSERT INTO leads (id, person_id, created_at, source, city, loss_extent, proposed_visit_date,
           utm_source, utm_medium, utm_campaign, utm_content, gclid, fbclid, referrer, landing_path, request_id)
         VALUES (?1, ${personOfNumberSql("?2")}, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)`,
      )
      .bind(
        lead.leadId,
        lead.mobileE164,
        at,
        lead.source,
        lead.city,
        lead.lossExtent,
        lead.proposedVisitDate,
        attribution.utm_source ?? null,
        attribution.utm_medium ?? null,
        attribution.utm_campaign ?? null,
        attribution.utm_content ?? null,
        attribution.gclid ?? null,
        attribution.fbclid ?? null,
        attribution.referrer ?? null,
        attribution.landing_path ?? null,
        lead.requestId,
      ),

    ...(lead.numberProved === true ? [numberProvedStatement(db, lead.mobileE164, lead.now)] : []),

    db
      .prepare(
        "INSERT INTO events (id, created_at, name, subject_id, payload_json) VALUES (?, ?, 'lead_created', ?, ?)",
      )
      .bind(crypto.randomUUID(), at, lead.leadId, JSON.stringify({ source: lead.source, city: lead.city })),
  ]);
}
