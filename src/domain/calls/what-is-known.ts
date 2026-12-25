// What a call is told of its person, read as it is claimed (docs/decisions/0461-what-a-call-is-told.md): only the details
// its kind picks, each by a read of its own, so one that fails leaves the others. How they are said, and what is held
// back, is src/policy/call-told.ts.

import { PATCH_NAMES, type PatchKind } from "../../config/patch-kinds.ts";
import { QUESTIONS_WORDS } from "../../config/questions-form.ts";
import { statusIn, VISIT_LIVE } from "../../config/statuses.ts";
import { MINUTE_MS } from "../../lib/durations.ts";
import { indiaDate, indiaInstant } from "../../lib/india-time.ts";
import { firstNameOf } from "../../lib/names.ts";
import { numbersOfSql } from "../../lib/second-numbers.ts";
import { timeRange } from "../../lib/time-range.ts";
import type { Logger } from "../../log.ts";
import type { Detail } from "../../policy/call-kinds.ts";
import { toldOfThem, type Theirs, type Written } from "../../policy/call-told.ts";
import { saysOnlyWhere } from "../../policy/free-text.ts";
import { servedSql } from "../clients/fitted.ts";
import { leadSql } from "../clients/leads.ts";
import { clientCityOf, clientPincodeOf } from "../clients/places.ts";
import { profileToTell } from "../clients/profile-to-tell.ts";
import { currentAddress, streetOf } from "../clients/profile.ts";
import { pincodeOf, takesNewClientsOn } from "../clients/service-area.ts";
import { notesOf } from "../clients/staff-notes.ts";
import { wornHairSystem } from "../clients/worn-hair-system.ts";
import { ourPatchOf, theirPatchNow } from "../clients/worn-patches.ts";
import { readsHindi } from "../messages/message-language.ts";
import { arrivalHours } from "../messages/visit-message-text.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import { daySaid } from "./day-said.ts";
import { amountDue, lastPayment, whatTheyBought } from "./known-money.ts";

/** Whom a call is to. */
export interface ToTell {
  readonly db: D1Database;
  readonly now: Date;
  readonly log: Logger;
  readonly personId: string;
  readonly name: string;
  /** The call, whose own visit is told of before any other still to come. */
  readonly callId: string;
}

type Known = Partial<{ -readonly [Each in keyof Theirs]: Theirs[Each] }>;

const dayOf = (instant: string, now: Date): string => daySaid(indiaDate(new Date(instant)), now);

interface NextVisit {
  readonly window_start: string;
  readonly under_way: number;
  readonly technician: string | null;
}

/**
 * The visit the call is of, else their next: one still to come, or of today and not over, be it late or under way. A
 * technician who may still change is not named.
 */
const nextVisit = ({ db, now, personId, callId }: ToTell): Promise<NextVisit | null> =>
  db
    .prepare(
      `SELECT a.window_start, a.status = 'in_progress' AS under_way, IIF(a.technician_draft = 1, NULL, t.name) AS technician
       FROM appointments a LEFT JOIN technicians t ON t.id = a.technician_id
       WHERE a.person_id = ?1 AND a.deleted_at IS NULL AND a.window_start >= ?2 AND ${statusIn("a.status", VISIT_LIVE)}
       ORDER BY a.id IS (SELECT r.subject_id FROM calls c JOIN flow_runs r ON r.id = c.flow_run_id WHERE c.id = ?3) DESC,
         a.window_start LIMIT 1`,
    )
    .bind(personId, indiaInstant(indiaDate(now), "00:00").toISOString(), callId)
    .first<NextVisit>();

/** When the technician comes, in the `arrival` minutes from the visit's start; past those, it is late. */
function arrivalSaid({ window_start: from, under_way: isUnderWay }: NextVisit, arrival: number, now: Date): string {
  if (isUnderWay === 1) return "under way now";
  const { start, end } = arrivalHours(new Date(from), arrival);
  const between = timeRange(start, end);
  return now.getTime() > Date.parse(from) + arrival * MINUTE_MS
    ? `the technician was to arrive ${between}, and is late`
    : `the technician arrives ${between}`;
}

async function theirVisit(to: ToTell): Promise<Known> {
  const visit = await nextVisit(to);
  if (visit === null) return { visit_day: "none booked", visit_time: "none booked", technician_first_name: null };
  const { bookingRules } = await readOpsInputs(to.db, to.now);
  return {
    visit_day: `${indiaDate(new Date(visit.window_start)) === indiaDate(to.now) ? "today, " : ""}${dayOf(visit.window_start, to.now)}`,
    visit_time: arrivalSaid(visit, bookingRules.arrival, to.now),
    technician_first_name: visit.technician === null ? null : firstNameOf(visit.technician),
  };
}

interface Place {
  readonly ours: string | null;
  readonly given: string | null;
  readonly city: string | null;
}

/**
 * The area they are in, by what we hold and nothing they typed: by the city the console has them in, and their pincode where it
 * is one of that city's. Staff may have set another city since, and the pincode says nothing of that one.
 */
async function theirArea({ db, now, personId }: ToTell): Promise<Known> {
  const [address, place] = await Promise.all([
    currentAddress(db, personId),
    db
      .prepare(
        `SELECT ${clientPincodeOf("p")} AS ours, p.pincode AS given,
           (SELECT s.city FROM serviceable_pincodes s WHERE s.city = ${clientCityOf("p")} LIMIT 1) AS city
         FROM people p WHERE p.id = ?1`,
      )
      .bind(personId)
      .first<Place>(),
  ]);
  const pin = address?.pincode ?? place?.ours ?? place?.given ?? null;
  const held = pin === null ? null : await pincodeOf(db, pin);
  const city = place?.city ?? null;
  if (held?.city !== city) {
    const isNowhereOfOurs = pin !== null && held === null && city === null;
    return { area: city, area_served: isNowhereOfOurs ? "not yet" : null };
  }
  const served = takesNewClientsOn(held, indiaDate(now)) ? "yes" : "not for new clients just now";
  return { area: held.area ?? city, area_served: held.served === 1 ? served : "not yet" };
}

/** Their address as they gave it, but for any part that holds a way in; how to get in, kept apart, is never read here. */
async function theirAddress({ db, personId }: ToTell): Promise<Known> {
  const address = await currentAddress(db, personId);
  if (address === null) return { address: null };
  const { pincode } = address;
  const typed = (part: string | null): string => (part !== null && saysOnlyWhere(part, pincode) ? part : "");
  const { street1, street2 } = streetOf({
    ...{ flat: typed(address.flat), floor: typed(address.floor), tower: typed(address.tower) },
    ...{ line1: typed(address.line1), line2: typed(address.line2) },
    ...{ locality: typed(address.locality), landmark: typed(address.landmark) },
  });
  return { address: [street1, street2 ?? "", typed(address.city), pincode].filter((part) => part !== "").join(", ") };
}

const isRange = (kind: PatchKind): boolean => kind !== "other" && kind !== "not_known" && kind !== "none";

async function theirPatch({ db, now, personId }: ToTell): Promise<Known> {
  const [worn, ours, theirs] = await Promise.all([
    wornHairSystem(db, personId),
    ourPatchOf(db, personId),
    theirPatchNow(db, personId),
  ]);
  const due = worn?.next_service_on ?? ours?.next_service_on ?? theirs?.next_service_on ?? null;
  const fitted = worn?.fitted_on ?? ours?.fitted_on ?? null;
  const like = theirs !== null && isRange(theirs.kind) ? `, like our ${PATCH_NAMES[theirs.kind]}` : "";
  const elsewhere = theirs === null ? null : `one of another brand's${like}`;
  return {
    fit_date: fitted === null ? null : daySaid(fitted, now),
    patch_range: worn?.name ?? elsewhere,
    service_due: due === null ? null : `${daySaid(due, now)}${due < indiaDate(now) ? ", which has passed" : ""}`,
  };
}

const HELD_BY = { tape: "tape", glue: "glue", both: "tape and glue" } as const;

async function theirHair({ db, personId }: ToTell): Promise<Known> {
  const profile = await profileToTell(db, personId);
  if (profile === null) return { hair_profile: null };
  const { base_width_in: width, base_length_in: length, attachment, remedies } = profile;
  const tried = remedies
    .filter((each) => each !== "none")
    .map((each) => QUESTIONS_WORDS.en.remedyNames[each].toLowerCase());
  const none = remedies.includes("none") ? "has tried no remedy" : null;
  const said = [
    profile.norwood_stage && `hair loss stage ${profile.norwood_stage}`,
    profile.product_name && `suited to ${profile.product_name}`,
    width && length && `base ${String(width)} by ${String(length)} inches`,
    profile.colour && `colour ${profile.colour}`,
    profile.grey_percent !== null && `${String(profile.grey_percent)}% grey`,
    profile.density_percent && `density ${String(profile.density_percent)}%`,
    attachment && `held on by ${HELD_BY[attachment]}`,
    tried.length > 0 ? `has tried ${tried.join(", ")}` : none,
    profile.transplant_year && `had a transplant in ${String(profile.transplant_year)}`,
  ];
  return { hair_profile: said.filter(Boolean).join("; ") };
}

const STAGE = { lead: "a lead, not fitted by us", client: "a client" } as const;

async function whetherClient({ db, personId }: ToTell): Promise<Known> {
  const is = await db
    .prepare(
      `SELECT CASE WHEN ${leadSql("p")} THEN 'lead' WHEN ${servedSql("p.id")} THEN 'client' END AS stage
       FROM people p WHERE p.id = ?1`,
    )
    .bind(personId)
    .first<keyof typeof STAGE | null>("stage");
  return { lead_or_client: is === null ? null : STAGE[is] };
}

const staffNotes = async ({ db, personId, now }: ToTell): Promise<Known> => ({
  staff_notes: (await notesOf(db, personId))
    .map(({ body, written_at }): Written => ({ on: dayOf(written_at, now), by: "staff", text: body }))
    .toReversed(),
});

/** More than ever go, as some are left out for what they say. */
const CHATS_READ = 200;

interface ChatRow {
  readonly sent_at: string;
  readonly direction: "in" | "out";
  readonly text: string;
}

/** The newest messages of their chats, one from a number of theirs not linked to them yet included; none automatic. */
async function theirChats({ db, personId, now }: ToTell): Promise<Known> {
  const { results } = await db
    .prepare(
      `SELECT m.sent_at, m.direction, m.text FROM conversations c JOIN chat_messages m ON m.conversation_id = c.id
       WHERE (c.person_id = ?1 OR (c.person_id IS NULL AND c.mobile_e164 IN ${numbersOfSql("?1")}))
         AND m.menu IS NULL AND m.direction <> 'note' AND m.text IS NOT NULL
         AND (m.direction = 'in' OR (m.author NOT IN ('system', 'auto') AND COALESCE(m.delivery, 'sent') = 'sent'))
       ORDER BY m.sent_at DESC, m.rowid DESC LIMIT ?2`,
    )
    .bind(personId, CHATS_READ)
    .all<ChatRow>();
  const chats = results.map(({ sent_at, direction, text }): Written => {
    return { on: dayOf(sent_at, now), by: direction === "in" ? "client" : "staff", text };
  });
  return { chats: chats.toReversed() };
}

type Read = (to: ToTell) => Promise<Known>;
/** Each read, and the details it brings: it is made only where the kind picks one of them. */
const READS: readonly (readonly [readonly Detail[], Read])[] = [
  [["first_name"], ({ name }) => Promise.resolve({ first_name: firstNameOf(name) })],
  [["full_name"], ({ name }) => Promise.resolve({ full_name: name })],
  [["language"], async ({ db, personId }) => ({ language: (await readsHindi(db, personId)) ? "Hindi" : "English" })],
  [["lead_or_client"], whetherClient],
  [["area", "area_served"], theirArea],
  [["address"], theirAddress],
  [["visit_day", "visit_time", "technician_first_name"], theirVisit],
  [["fit_date", "patch_range", "service_due"], theirPatch],
  [["hair_profile"], theirHair],
  [["amount_due"], async ({ db, personId, now }) => ({ amount_due: await amountDue(db, personId, now) })],
  [["last_payment"], async ({ db, personId, now }) => ({ last_payment: await lastPayment(db, personId, now) })],
  [["bought"], async ({ db, personId, now }) => ({ bought: await whatTheyBought(db, personId, now) })],
  [["staff_notes"], staffNotes],
  [["chats"], theirChats],
];

/** Everybody we hold a name of whom a note or a chat may well name: technicians, our staff, and who invited whom. */
async function namesOfOthers({ db, personId }: ToTell): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT name FROM technicians UNION SELECT name FROM care_names
       UNION SELECT substr(email, 1, instr(email, '@') - 1) FROM staff
       UNION SELECT p.name FROM referral_attributions r JOIN referral_codes k ON k.code = r.code
         JOIN people p ON p.id = k.person_id WHERE r.referred_person_id = ?1
       UNION SELECT p.name FROM referral_codes k JOIN referral_attributions r ON r.code = k.code
         JOIN people p ON p.id = r.referred_person_id WHERE k.person_id = ?1`,
    )
    .bind(personId)
    .all<{ readonly name: string }>();
  return results.map(({ name }) => name);
}

/** What may change by the minute, a visit's day, time and technician and the visit a payment is of among it. */
const MAY_MOVE: readonly Detail[] = ["visit_day", "visit_time", "technician_first_name", "amount_due"];

/** Whether what `about` says of their visits and what they owe is so still, asked just before a call is placed. */
export async function isStillSo(to: ToTell, told: readonly Detail[], about: string): Promise<boolean> {
  const now = await whatItIsTold(
    to,
    MAY_MOVE.filter((detail) => told.includes(detail)),
  );
  const said = new Set(about.split("\n"));
  return now === "" || now.split("\n").every((line) => said.has(line));
}

/** What the agent is told of them, by the details `told` picks and no other. */
export async function whatItIsTold(to: ToTell, told: readonly Detail[]): Promise<string> {
  const picks = (details: readonly Detail[]) => details.some((detail) => told.includes(detail));
  const reads = READS.filter(([details]) => picks(details));
  const found = await Promise.allSettled(reads.map(([, read]) => read(to)));
  const theirs: Known = {};
  for (const [at, each] of found.entries()) {
    if (each.status === "fulfilled") Object.assign(theirs, each.value);
    else to.log.error("call_detail_not_read", { call: to.callId, detail: reads[at]?.[0][0], error: each.reason });
  }
  try {
    const others = picks(["staff_notes", "chats"]) ? await namesOfOthers(to) : [];
    return toldOfThem(told, theirs, others);
  } catch (error) {
    // None that names somebody else can be told apart, so none goes.
    to.log.error("call_detail_not_read", { call: to.callId, detail: "names", error });
    return toldOfThem(told, { ...theirs, staff_notes: null, chats: null });
  }
}
