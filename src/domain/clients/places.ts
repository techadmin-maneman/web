// Where each record is, for staff access by place (src/policy/access.ts): a city, found through a pincode
// (serviceable_pincodes.city). A record whose city cannot be found is reached only by a role given nationally.
//
// Each record's city is an SQL expression over its row, so a list can keep to the caller's cities in the query that
// reads it. The subqueries name their tables `place_…`, so they never shadow the alias of the row they read.

import type { PlacesReached } from "../../policy/access.ts";
import { whoCalledSql } from "../../lib/second-numbers.ts";
import { ELSEWHERE } from "../../policy/leads.ts";

const pincodeCity = (pincode: string): string =>
  `(SELECT place_pin.city FROM serviceable_pincodes place_pin WHERE place_pin.pincode = ${pincode})`;

/**
 * A visit's city, `row` its alias: the one definition access, stock, the dispatch board and Books read. It is the city
 * its booking was made in, which booking copies from the pincode (appointments.service_city), so a pincode ops re-map
 * later leaves the visits booked there where they were; a visit booked before the copy was kept falls back to its
 * pincode's city now.
 */
export const visitCity = (row: string): string =>
  `COALESCE(${row}.service_city, ${pincodeCity(`${row}.service_pincode`)})`;

/** The city of the visit `appointmentId`. */
const cityOfVisit = (appointmentId: string): string =>
  `(SELECT ${visitCity("place_visit")} FROM appointments place_visit WHERE place_visit.id = ${appointmentId})`;

const currentAddressPincode = (personId: string): string =>
  `(SELECT place_address.pincode FROM addresses place_address
    WHERE place_address.person_id = ${personId} AND place_address.replaced_at IS NULL
    ORDER BY place_address.created_at DESC LIMIT 1)`;

const latestVisitPincode = (personId: string): string =>
  `(SELECT place_last_visit.service_pincode FROM appointments place_last_visit
    WHERE place_last_visit.person_id = ${personId} AND place_last_visit.deleted_at IS NULL
      AND place_last_visit.service_pincode IS NOT NULL
    ORDER BY place_last_visit.window_start DESC LIMIT 1)`;

const latestHoldPincode = (personId: string): string =>
  `(SELECT place_hold.pincode FROM slot_holds place_hold
    WHERE place_hold.person_id = ${personId} AND place_hold.pincode IS NOT NULL
    ORDER BY place_hold.created_at DESC LIMIT 1)`;

const latestConsultationPincode = (personId: string): string =>
  `(SELECT place_ask.pincode FROM consultation_requests place_ask
    WHERE place_ask.person_id = ${personId} ORDER BY place_ask.created_at DESC LIMIT 1)`;

const latestWaitlistPincode = (personId: string): string =>
  `(SELECT place_wait.pincode FROM waitlist_entries place_wait
    WHERE place_wait.person_id = ${personId} AND place_wait.pincode IS NOT NULL
    ORDER BY place_wait.created_at DESC LIMIT 1)`;

/** The city a waitlist entry is in, `row` its alias: its pincode's, else the one kept on it. */
export const waitlistCitySql = (row: string): string => `COALESCE(${pincodeCity(`${row}.pincode`)}, ${row}.city)`;

/** The city of the pincode they last joined the waitlist with, ours or not; null where the entry keeps none. */
const joinedCity = (personId: string): string =>
  `(SELECT place_joined.city FROM waitlist_entries place_joined
    WHERE place_joined.person_id = ${personId} AND place_joined.pincode IS NOT NULL
    ORDER BY place_joined.created_at DESC LIMIT 1)`;

const latestLeadPincode = (personId: string): string =>
  `(SELECT place_lead.pincode FROM leads place_lead
    WHERE place_lead.person_id = ${personId} AND place_lead.pincode IS NOT NULL
    ORDER BY place_lead.pincode_at DESC LIMIT 1)`;

/**
 * The city of the last lead they left that says one: some left before 13 December 2026 have it and no pincode. None
 * where that lead's last pincode is one we do not serve.
 */
const latestLeadCity = (personId: string): string =>
  `(SELECT CASE WHEN place_lead.pincode_served = 0 THEN NULL ELSE place_lead.city END FROM leads place_lead
    WHERE place_lead.person_id = ${personId} AND (place_lead.city IS NOT NULL OR place_lead.pincode_served = 0)
    ORDER BY place_lead.created_at DESC LIMIT 1)`;

const givenPincode = (personId: string): string =>
  `(SELECT place_given.pincode FROM people place_given WHERE place_given.id = ${personId})`;

/** The city staff set for them, "elsewhere" for none of ours; null until somebody does. */
const saidCity = (personId: string): string =>
  `(SELECT place_said.said_city FROM people place_said WHERE place_said.id = ${personId})`;

/**
 * A client's city: their current address's, where we go; then the one staff set, or none where they set elsewhere
 * (docs/decisions/0413-leads-for-growth.md). With neither, their latest visit's, then the pincode they last booked at,
 * asked for a consultation at, joined the waitlist with, or stopped at on /book, then the one they told ops on Add a
 * client: the first of these in one of our cities, else the city of their last lead, else the one the pincode they
 * joined the waitlist with is in, ours or not.
 */
function clientCity(personId: string): string {
  const [address = "NULL", ...rest] = clientPincodes(personId).map(pincodeCity);
  return `COALESCE(${address}, iif(${saidCity(personId)} IS NULL,
    COALESCE(${[...rest, latestLeadCity(personId), joinedCity(personId)].join(", ")}), NULLIF(${saidCity(personId)}, '${ELSEWHERE}')))`;
}

/** Where a client is, by each pincode we have of them, the one that says most first. */
const clientPincodes = (personId: string): readonly string[] => [
  currentAddressPincode(personId),
  latestVisitPincode(personId),
  latestHoldPincode(personId),
  latestConsultationPincode(personId),
  latestWaitlistPincode(personId),
  latestLeadPincode(personId),
  givenPincode(personId),
];

const ourPincode = (pincode: string): string =>
  `(SELECT place_ours.pincode FROM serviceable_pincodes place_ours WHERE place_ours.pincode = ${pincode})`;

/** The pincode of the client in the row named, as SQL: the one their city is found by, as `clientCityOf`. */
export const clientPincodeOf = (row: string): string =>
  `COALESCE(${clientPincodes(`${row}.id`).map(ourPincode).join(", ")})`;

/** A hold's city: the pincode it was booked at, else the city of the visit it moves. */
const holdCity = (row: string): string =>
  `COALESCE(${pincodeCity(`${row}.pincode`)}, ${cityOfVisit(`${row}.moves_appointment_id`)})`;

const orderPincode = (orderId: string): string =>
  `(SELECT place_order.pincode FROM slot_holds place_order WHERE place_order.razorpay_order_id = ${orderId})`;

/** A payment's city: its visit's, else the hold it paid for, else its client's. */
const paymentCity = (row: string): string =>
  `COALESCE(${cityOfVisit(`${row}.appointment_id`)}, ${pincodeCity(orderPincode(`${row}.razorpay_order_id`))},
    ${clientCity(`${row}.person_id`)})`;

const caseVisit = (caseId: string): string =>
  `(SELECT place_case.appointment_id FROM no_show_cases place_case WHERE place_case.id = ${caseId})`;

/** The city of the client a row is about, wherever they are now. */
const cityOfItsClient = (row: string): string => clientCity(`${row}.person_id`);

interface RecordPlace {
  /** The table its rows are in, each keyed by `id`. */
  readonly table: string;
  /** Its city, as an SQL expression over the alias of its row; NULL where none can be found. */
  readonly city: (row: string) => string;
}

/** Every kind of record a member of staff may be kept to their own cities for. */
const RECORD_PLACES = {
  client: { table: "people", city: (row) => clientCity(`${row}.id`) },
  visit: { table: "appointments", city: visitCity },
  hold: { table: "slot_holds", city: holdCity },
  payment: { table: "payments", city: paymentCity },
  refund: {
    table: "refunds",
    city: (row) => `(SELECT ${paymentCity("place_payment")} FROM payments place_payment
      WHERE place_payment.id = ${row}.payment_id)`,
  },
  move: { table: "dispatch_moves", city: (row) => cityOfVisit(`${row}.appointment_id`) },
  move_proposal: { table: "move_proposals", city: (row) => cityOfVisit(`${row}.appointment_id`) },
  payment_link: {
    table: "payment_links",
    city: (row) => cityOfVisit(`coalesce(${row}.appointment_id, ${row}.add_on_appointment_id)`),
  },
  piece: { table: "pieces", city: cityOfItsClient },
  current_patch: { table: "current_patches", city: cityOfItsClient },
  made_to_order_ask: { table: "made_to_order_asks", city: cityOfItsClient },
  custom_order: { table: "custom_orders", city: cityOfItsClient },
  no_show: { table: "no_show_cases", city: (row) => cityOfVisit(`${row}.appointment_id`) },
  dispute: { table: "no_show_disputes", city: (row) => cityOfVisit(caseVisit(`${row}.case_id`)) },
  grievance: { table: "grievances", city: cityOfItsClient },
  // A task written by hand: its client's city, else the city it was written in.
  staff_task: { table: "staff_tasks", city: (row) => `COALESCE(${clientCity(`${row}.person_id`)}, ${row}.city)` },
  number_change: { table: "number_change_requests", city: cityOfItsClient },
  deletion_request: { table: "deletion_requests", city: cityOfItsClient },
  call: { table: "calls", city: cityOfItsClient },
  // What was said yes to on a call, whose a call to us is by its number until it is settled.
  call_yes: {
    table: `(SELECT c.id, c.person_id FROM calls c
      UNION ALL SELECT h.id, ${whoCalledSql("h")} FROM calls_to_us h WHERE h.settled_at IS NULL)`,
    city: cityOfItsClient,
  },
  call_ask: { table: "call_asks", city: cityOfItsClient },
  referral: { table: "referral_attributions", city: (row) => clientCity(`${row}.referred_person_id`) },
  consultation_request: { table: "consultation_requests", city: (row) => pincodeCity(`${row}.pincode`) },
  waitlist_entry: { table: "waitlist_entries", city: waitlistCitySql },
  technician: { table: "technicians", city: (row) => `${row}.city` },
  sos: {
    table: "sos_alerts",
    city: (row) =>
      `(SELECT place_sos_tech.city FROM technicians place_sos_tech WHERE place_sos_tech.id = ${row}.technician_id)`,
  },
  leave_request: {
    table: "leave_requests",
    city: (row) =>
      `(SELECT place_technician.city FROM technicians place_technician WHERE place_technician.id = ${row}.technician_id)`,
  },
  visit_change: { table: "visit_changes", city: (row) => cityOfVisit(`${row}.appointment_id`) },
  // A technician's asks of ops: the kit's is its technician's city, a move's its visit's.
  kit_request: {
    table: "kit_requests",
    city: (row) =>
      `(SELECT place_technician.city FROM technicians place_technician WHERE place_technician.id = ${row}.technician_id)`,
  },
  reschedule_request: { table: "reschedule_requests", city: (row) => cityOfVisit(`${row}.appointment_id`) },
  // A chat's is its client's; a number we don't know is in no city.
  conversation: { table: "conversations", city: cityOfItsClient },
  // A message's is its client's; one to a number that is no client yet is in no city.
  message: { table: "outbound_messages", city: cityOfItsClient },
  // A City matter's is the city it was sent to.
  city_matter: { table: "city_matters", city: (row) => `${row}.city` },
  remedy: { table: "remedies", city: cityOfItsClient },
  // A report from the app's is its client's (docs/decisions/0259-the-issue-log.md).
  client_report: { table: "client_reports", city: cityOfItsClient },
} satisfies Record<string, RecordPlace>;

export type PlacedRecord = keyof typeof RECORD_PLACES;

/** A record's city, as an SQL expression over the alias of its row, as `record` in `FROM grievances record`. */
function cityOfRow(kind: PlacedRecord, row: string): string {
  return RECORD_PLACES[kind].city(row);
}

/** Whether a record is wherever its client is, rather than in a city of its own. */
export const placedByClient = (kind: PlacedRecord): boolean =>
  kind === "client" || RECORD_PLACES[kind].city === cityOfItsClient;

/** The city of the client in the row named, as SQL: their address's, else where they last booked or asked to be told. */
export const clientCityOf = (row: string): string => cityOfRow("client", row);

/** The city of the address visits go to, of the client in the row named, as SQL; NULL with none in our cities. */
export const addressCityOf = (row: string): string => pincodeCity(currentAddressPincode(`${row}.id`));

/** The city of the payment in the row named, as SQL: its visit's, else the hold it paid for, else its client's. */
export const paymentCityOf = (row: string): string => cityOfRow("payment", row);

/** The city a record is in; null where none can be found, or there is no such record. */
export async function cityOf(db: D1Database, kind: PlacedRecord, id: string): Promise<string | null> {
  const { table } = RECORD_PLACES[kind];
  const city = await db
    .prepare(`SELECT ${cityOfRow(kind, "record")} AS city FROM ${table} record WHERE record.id = ?1`)
    .bind(id)
    .first<string | null>("city");
  return city ?? null;
}

/** The technicians within reach, by ID; null when the reach is everywhere, so every one is. */
export async function techniciansWithin(db: D1Database, reached: PlacesReached): Promise<ReadonlySet<string> | null> {
  if (reached.kind === "everywhere") return null;
  const { results } = await db
    .prepare("SELECT id FROM technicians WHERE city IN (SELECT value FROM json_each(?1))")
    .bind(reachBinding(reached))
    .all<{ id: string }>();
  return new Set(results.map((row) => row.id));
}

/** Whether a technician is among those within reach, where null is every one. */
export function isWithin(technicians: ReadonlySet<string> | null, technicianId: string | null): boolean {
  if (technicians === null) return true;
  return technicianId !== null && technicians.has(technicianId);
}

/**
 * An SQL condition that keeps the rows within reach, with `param` bound to `reachBinding(reached)`. A row whose city
 * cannot be found is kept only everywhere.
 */
export function withinReach(kind: PlacedRecord, row: string, param: string): string {
  return `(${param} IS NULL OR ${cityOfRow(kind, row)} IN (SELECT value FROM json_each(${param})))`;
}

/**
 * Whether a campaign link brought someone in the cities bound at `reach` (reachBinding), in SQL over the link's ID, so that one
 * elsewhere is not named to staff who reach none it brought; with `who`, someone it holds for, given their people row.
 */
export const broughtWithinReachSql = (
  link: string,
  reach: string,
  who: (person: string) => string = () => "1",
): string =>
  `EXISTS (SELECT 1 FROM touches t JOIN people came ON came.id = t.person_id
     WHERE t.link_id = ${link} AND ${withinReach("client", "came", reach)} AND ${who("came")})`;

/** The city of a record named by its id alone, `id` an SQL expression; NULL where there is no such record. */
export const cityOfId = (kind: PlacedRecord, id: string): string =>
  `(SELECT ${cityOfRow(kind, "place_record")} FROM ${RECORD_PLACES[kind].table} place_record WHERE place_record.id = ${id})`;

/** The same condition as withinReach for a record named by its id alone, as a list read from elsewhere carries it. */
export const idWithinReach = (kind: PlacedRecord, id: string, param: string): string =>
  `(${param} IS NULL OR ${cityOfId(kind, id)} IN (SELECT value FROM json_each(${param})))`;

/** Null for everywhere, else the cities as a JSON list. */
export function reachBinding(reached: PlacesReached): string | null {
  if (reached.kind === "everywhere") return null;
  return JSON.stringify([...reached.cities]);
}
