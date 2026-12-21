// A lead ops take on a call (docs/decisions/0288-attribution-and-conversions.md): the caller's name and number, and
// the channel the call came from, which ops must pick, since a call carries nothing else, until a tracking number per
// channel says it instead. A new number is a person and a phone lead, answered on the call and never chased, as a
// WhatsApp lead is (docs/decisions/0396-whoever-writes-is-a-lead.md); a number one of our people has is a touch of
// theirs, their first touch left as it was; one whose name came with no proof of the number takes the pincode and, until
// they have a visit on the books, the name. Someone marked not a client who then calls is a phone lead too. Both are
// audited. A lead's call is logged with their contacts, the city they said is kept, and one lost is lost no more
// (docs/decisions/0413-leads-for-growth.md), each task it clears leaving as a call logged by whoever took it
// (docs/decisions/0434-task-exits.md); a client's leaves nothing else on their record.

import type { DeclaredChannel } from "../../policy/channels.ts";
import { isLead } from "../clients/leads.ts";
import { notAClientSql } from "../clients/not-a-client.ts";
import { nameTyped, personByMobile, pincodeTold } from "../clients/people.ts";
import { saidCityStatements } from "../clients/said-city.ts";
import { auditStatement, type AuditActor } from "../platform/audit.ts";
import { recordLeadConversionStatement } from "../attribution/conversions.ts";
import { withAttribution } from "../attribution/attribution.ts";
import { lostWhoCalled } from "../attribution/lost-again.ts";
import {
  NOTHING_CARRIED,
  NO_CODES,
  numberClaimStatements,
  resolveCodes,
  touchStatement,
} from "../attribution/touches.ts";
import { personOfNumberSql } from "../../lib/second-numbers.ts";
import { contactStatements } from "./lead-contacts.ts";

export interface CallLead {
  readonly name: string;
  readonly mobileE164: string;
  readonly channel: DeclaredChannel;
  /** Where they are, as they said; a known number keeps the pincode it has. */
  readonly pincode?: string | undefined;
  /** The city a lead said, one that may be set (src/domain/clients/said-city.ts); what is known stands without one. */
  readonly city?: string | undefined;
  readonly testRecord: boolean;
  readonly actor: AuditActor;
  readonly requestId: string;
  readonly now: Date;
  /** Does the write that logs a lead's call, recording each task of theirs it clears (src/http/task-board.ts). */
  readonly clearing: <T>(personId: string, work: () => Promise<T>) => Promise<T>;
}

/**
 * The call's touch, the channel ops picked on it, with the chats the number sent before we knew it, and the lead it
 * made pointed at it where it made one.
 */
async function callTouch(db: D1Database, call: CallLead, personId: string, leadId: string | null): Promise<void> {
  const { statement, recorded } = touchStatement(db, {
    at: call.now,
    via: "call",
    visitorId: null,
    personId,
    mobileE164: null,
    carried: NOTHING_CARRIED,
    resolved: await resolveCodes(db, NO_CODES),
    declared: { channel: call.channel, by: "ops" },
    adConsent: null,
    userAgent: null,
    clientIp: null,
  });
  const lead =
    leadId === null ? [] : [db.prepare("UPDATE leads SET touch_id = ?2 WHERE id = ?1").bind(leadId, recorded.id)];
  await withAttribution(db, personId, [statement, ...numberClaimStatements(db, personId), ...lead], call.now);
}

/** The lead a call made, and its event. */
const leadStatements = (
  db: D1Database,
  call: CallLead,
  lead: { readonly id: string; readonly personId: string },
): D1PreparedStatement[] => {
  const at = call.now.toISOString();
  return [
    db
      .prepare("INSERT INTO leads (id, person_id, created_at, source, request_id) VALUES (?1, ?2, ?3, 'phone', ?4)")
      .bind(lead.id, lead.personId, at, call.requestId),
    db
      .prepare(
        "INSERT INTO events (id, created_at, name, subject_id, payload_json) VALUES (?1, ?2, 'lead_created', ?3, ?4)",
      )
      .bind(crypto.randomUUID(), at, lead.id, JSON.stringify({ source: "phone", city: null })),
    recordLeadConversionStatement(db, {
      eventId: crypto.randomUUID(),
      leadId: lead.id,
      personId: lead.personId,
      sourceUrl: null,
      now: call.now,
    }),
  ];
};

/**
 * What the call says of someone we know: the pincode of one whose name came with no proof of the number, and the name
 * until they have a visit on the books; and a lead, for one marked not a client.
 */
async function knownCaller(
  db: D1Database,
  call: CallLead,
  known: { readonly id: string; readonly not_a_client: number },
): Promise<string | null> {
  const leadId = known.not_a_client === 1 ? crypto.randomUUID() : null;
  await db.batch([
    pincodeTold(db, known.id, call.pincode),
    nameTyped(db, { mobile: call.mobileE164, name: call.name, proved: true }),
    ...(leadId === null ? [] : leadStatements(db, call, { id: leadId, personId: known.id })),
  ]);
  return leadId;
}

/** What a call from a lead leaves on their record: the contact, the city they said, and that they are lost no more. */
async function callLogged(db: D1Database, call: CallLead, personId: string): Promise<void> {
  if (!(await isLead(db, personId))) return;
  const { actor, requestId, now, city } = call;
  const by = { personId, actor, requestId, now };
  await call.clearing(personId, () =>
    db.batch([
      ...(city === undefined ? [] : saidCityStatements(db, { ...by, city })),
      ...contactStatements(db, { ...by, way: "call", outcome: "spoke", note: null, followUpAt: "as_set" }),
      lostWhoCalled(db, personId, now.toISOString()),
    ]),
  );
}

/** Takes the call: the person it is, and the lead it made, which the CRM is to hear of; none for one we know. */
export async function leadFromCall(
  db: D1Database,
  call: CallLead,
): Promise<{ readonly personId: string; readonly leadId: string | null }> {
  const at = call.now.toISOString();
  const audited = (personId: string, known: boolean) =>
    auditStatement(
      db,
      {
        surface: "ops",
        actor: call.actor,
        action: "lead.call",
        subject: { kind: "person", id: personId },
        requestId: call.requestId,
        detail: { channel: call.channel, known },
      },
      call.now,
    );
  const known = await db
    .prepare(`SELECT p.id, ${notAClientSql("p")} AS not_a_client FROM people p WHERE p.id = ${personOfNumberSql("?1")}`)
    .bind(call.mobileE164)
    .first<{ id: string; not_a_client: number }>();
  if (known !== null) {
    const leadId = await knownCaller(db, call, known);
    await callTouch(db, call, known.id, leadId);
    await audited(known.id, true).run();
    await callLogged(db, call, known.id);
    return { personId: known.id, leadId };
  }
  const personId = crypto.randomUUID();
  const leadId = crypto.randomUUID();
  await db.batch([
    personByMobile(db, {
      id: personId,
      mobile: call.mobileE164,
      name: call.name,
      nameProved: true,
      testRecord: call.testRecord,
      contactable: "as_before",
      at,
      pincode: call.pincode,
    }),
    ...leadStatements(db, call, { id: leadId, personId }),
    audited(personId, false),
  ]);
  await callTouch(db, call, personId, leadId);
  await callLogged(db, call, personId);
  return { personId, leadId };
}
