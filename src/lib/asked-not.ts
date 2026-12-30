// Whoever asked us not to contact them (docs/decisions/0413-leads-for-growth.md), as staff noted, or by a STOP of their own
// while a lead (docs/decisions/0416-the-try-on-notice-tells-of-a-call.md). Everything which could ask for a call to them
// reads one of two rules here: askedNotSql, or, of a visit or an order of theirs, askedNotAsClientSql.

/** That staff noted the person whose ID `person` is asked so, and they have not agreed since. */
export const staffNotedSql = (
  person: string,
): string => `EXISTS (SELECT 1 FROM person_attribution noted JOIN people noter
  ON noter.id = noted.person_id WHERE noted.person_id = ${person} AND noted.lost_no_contact = 1 AND noter.contactable = 0)`;

/**
 * That the person whose ID `person` is asked us not to contact them, whichever way, and has not agreed to it since, which
 * makes them contactable.
 */
export const askedNotSql = (person: string): string => `EXISTS (SELECT 1 FROM person_attribution asked JOIN people asker
  ON asker.id = asked.person_id WHERE asked.person_id = ${person} AND asker.contactable = 0
    AND (asked.lost_no_contact = 1 OR asked.calls_stopped_at IS NOT NULL))`;

/**
 * That the person whose ID `person` is came back to us since `at`: by our form inside WhatsApp, which proves the number, or
 * by a visit they booked in the app themselves.
 */
const cameBackSinceSql = (person: string, at: string): string => `(EXISTS (SELECT 1 FROM consents again
    WHERE again.person_id = ${person} AND again.granted = 1 AND again.source = 'whatsapp_booking' AND again.created_at > ${at})
  OR EXISTS (SELECT 1 FROM slot_holds booked WHERE booked.person_id = ${person} AND booked.confirmed_at > ${at}
    AND booked.state <> 'released' AND booked.moves_appointment_id IS NULL AND booked.booked_from = 'app'))`;

/**
 * That the person whose ID `person` is has agreed to be contacted since `at`, by what stands over a stop: they came back,
 * or a code proved their number.
 */
export const agreedSinceSql = (person: string, at: string): string => `(${cameBackSinceSql(person, at)}
  OR EXISTS (SELECT 1 FROM leads proved WHERE proved.person_id = ${person} AND proved.number_proved_at > ${at}))`;

/**
 * That a stop the person whose ID `person` is said on a call stands over their yes to messages about their visits, given
 * before it: all but what is about a visit booked, or that they are owed, is stopped (src/config/message-kinds.ts). A yes
 * typed with a number nobody had proved is not theirs to go by, as anyone may type it. Where they never gave one, it
 * stands until they come back.
 */
export const stoppedOnCallSql = (person: string): string => `EXISTS (SELECT 1 FROM call_stops told
  WHERE told.person_id = ${person} AND told.source = 'on_call' AND told.at >= COALESCE(
    (SELECT MAX(given.created_at) FROM consents given WHERE given.person_id = ${person}
      AND given.purpose = 'whatsapp_visits' AND given.granted = 1 AND given.typed = 0), '')
    AND (NOT ${cameBackSinceSql(person, "told.at")} OR EXISTS (SELECT 1 FROM consents ever WHERE ever.person_id = ${person}
      AND ever.purpose = 'whatsapp_visits' AND ever.granted = 1)))`;

/**
 * That a call of ours found the number of the person whose ID `person` is to be somebody else's, until it changes. Who says
 * so on a call to us had rung a wrong number themselves.
 */
export const wrongOnCallSql = (person: string): string => `EXISTS (SELECT 1 FROM calls rung
  WHERE rung.person_id = ${person} AND rung.made_to_us = 0 AND rung.state = 'ended' AND rung.result = 'wrong_number'
    AND rung.number_left_at IS NULL)`;

/**
 * That the number of the person whose ID `person` is was found to be somebody else's, so that no message goes to it for want
 * of a no: by a call of ours, or by staff, whose note is kept apart from why a lead is lost (lostStatements). Either ends as
 * the number changes, and staff may take theirs back; nothing else ends it, a proof of a number or a booking included. A
 * number that becomes another record's own brings it (migration 0345).
 */
export const numberFoundWrongSql = (person: string): string => `(${wrongOnCallSql(person)}
  OR EXISTS (SELECT 1 FROM person_attribution wrong
    WHERE wrong.person_id = ${person} AND wrong.number_wrong_at IS NOT NULL))`;

/** That a stop of theirs stands which left no answer about their visits, as one said on a call does. */
const stopStandsSql = (person: string): string => `EXISTS (SELECT 1 FROM call_stops stop
  WHERE stop.person_id = ${person} AND NOT ${cameBackSinceSql(person, "stop.at")})`;

/**
 * That the person whose ID `person` is said no to messages about their own visits: the one rule for whether such a message
 * goes (docs/decisions/0479-told-of-their-own-visit.md). Their latest word decides; where they never gave one, an ask not to
 * be contacted or a stop does, and a number found to be somebody else's counts as one.
 */
export const saidNoToVisitsSql = (person: string): string =>
  noToVisitsSql(person, `${ownStopSql(person)} OR ${numberFoundWrongSql(person)}`);

/** Their latest word on messages about their visits, a no as 1; `unsaid` where they never gave one. */
const noToVisitsSql = (person: string, unsaid: string): string =>
  `(CASE (SELECT word.granted FROM consents word WHERE word.person_id = ${person} AND word.purpose = 'whatsapp_visits'
      ORDER BY word.created_at DESC, word.rowid DESC LIMIT 1) WHEN 1 THEN 0 WHEN 0 THEN 1 ELSE ${unsaid} END)`;

const ownStopSql = (person: string): string => `(${askedNotSql(person)} OR ${stopStandsSql(person)})`;

/** What a client not told of their visit is said to be: refusing, by a no of their own that stands, or behind a wrong number. */
export interface WhyNotTold {
  readonly said_no: boolean;
  readonly number_wrong: boolean;
}

/** The two as columns of a row, each 1 or 0, for `whyNotTold` to read; whether a message goes is saidNoToVisitsSql's to say. */
export const whyNotToldColumns = (person: string): string =>
  `${noToVisitsSql(person, ownStopSql(person))} AS said_no, ${numberFoundWrongSql(person)} AS number_wrong`;

/**
 * The same two, for a row that reads saidNoToVisitsSql already: `said_no` is null where the number is not a wrong one, as
 * the two agree there, so their latest word is not read twice for each row.
 */
export const whyNotToldBesideColumns = (person: string): string =>
  `CASE WHEN ${numberFoundWrongSql(person)} THEN ${noToVisitsSql(person, ownStopSql(person))} END AS said_no,
   ${numberFoundWrongSql(person)} AS number_wrong`;

/** The two as a task's facts, within its json_object. */
export const whyNotToldFacts = (person: string): string =>
  `'said_no', json(IIF(${noToVisitsSql(person, ownStopSql(person))}, 'true', 'false')),
         'number_wrong', json(IIF(${numberFoundWrongSql(person)}, 'true', 'false'))`;

export interface WhyNotToldRow {
  readonly said_no: number;
  readonly number_wrong: number;
}

export const whyNotTold = (row: WhyNotToldRow): WhyNotTold => ({
  said_no: row.said_no === 1,
  number_wrong: row.number_wrong === 1,
});

/**
 * That something of the person whose ID `person` is is under way or was done: a fit or a service on the books, whatever
 * came of it, or a hair patch paid for and being made.
 */
const isServedSql = (person: string): string => `(EXISTS (SELECT 1 FROM appointments served
    WHERE served.person_id = ${person} AND served.deleted_at IS NULL AND served.status <> 'cancelled'
      AND (served.type IN ('first_fit', 'service', 'replacement') OR served.one_visit IN ('booked', 'fitted')))
  OR EXISTS (SELECT 1 FROM custom_orders made
    WHERE made.person_id = ${person} AND made.paid_at IS NOT NULL AND made.refunded_at IS NULL))`;

/**
 * The same, for what we call a client about: a visit, an order or a message of theirs. Their own STOP is to our messages
 * alone while something of theirs is under way or was done; what staff noted stands whatever is.
 */
export const askedNotAsClientSql = (person: string): string =>
  `(${staffNotedSql(person)} OR (${askedNotSql(person)} AND NOT ${isServedSql(person)}))`;

/** That they asked so, for the JSON of a task that stays on the board all the same: it says so, and books nothing. */
export const askedNotFact = (person: string): string =>
  `'no_contact', json(iif(${askedNotAsClientSql(person)}, 'true', 'false'))`;

const holds = async (db: D1Database, rule: string, personId: string): Promise<boolean> =>
  (await db.prepare(`SELECT 1 WHERE ${rule}`).bind(personId).first()) !== null;

/** Whether the person asked so, and it stands. */
export const askedNot = (db: D1Database, personId: string): Promise<boolean> => holds(db, askedNotSql("?1"), personId);

/** The same, for what we call a client about. */
export const askedNotAsClient = (db: D1Database, personId: string): Promise<boolean> =>
  holds(db, askedNotAsClientSql("?1"), personId);
