// The technician API, faked in the browser, at the shapes `docs/openapi-tech.json`
// writes (apps/tech/src/api-schema.ts). No mm-api runs for these tests: the app
// is driven through its own client, so what is checked is the app's behaviour,
// not the backend's, which has its own suite. Each body here is typed against
// the app's generated API types, and each reply the fake sends is checked
// against the document as it goes (e2e/contract.ts), so the fake cannot answer
// what mm-api never would.
//
// The people are the design's own invented ones. No real name, number or
// photograph is used anywhere.
//
// The jobs and cards are here; the fake API that serves them is ./fake-tech.ts, and what a test reads off the
// phone ./on-phone.ts.

// The API's own rules, so the fake cannot drift from them: the card's steps.
import { cardStepsFor } from "../../src/policy/in-job-steps.ts";
import { indiaDate } from "../../src/lib/india-time.ts";
import type { paths } from "../../apps/tech/src/api-schema.ts";
import { type Reply } from "../contract.ts";

/** What `method path` answers with `status`, as the technician app's generated types have it. */
export type TechReply<
  Path extends keyof paths,
  Method extends keyof paths[Path] = "get",
  Status extends number = 200,
> = Reply<paths, Path, Method, Status>;

export type Card = TechReply<"/api/tech/jobs/{id}">;
type Job = TechReply<"/api/tech/jobs">["jobs"][number];
export type VisitType = NonNullable<Job["type"]>;
export type Progress = Card["progress"];
export type Step = Progress["steps_done"][number];
export type Piece = TechReply<"/api/tech/pieces/lookup">["piece"];
export type HairProfile = NonNullable<Card["profile"]>;

export const ME = {
  id: "88000000-0000-4000-8000-000000000001",
  name: "Imran Qureshi",
  first_name: "Imran",
  initials: "IQ",
  grade: "Senior",
  city: "Gurugram",
  mobile: "+919810000009",
  device: {
    device_id: "01000000-0000-7000-8000-000000000001",
    label: "Chrome on Android",
    enrolled_at: "2030-09-01T04:00:00.000Z",
  },
} satisfies TechReply<"/api/tech/me">;

export const CHALLENGE_ID = "c0000000-0000-4000-8000-000000000001";

export const JOB_ID = "a0000000-0000-4000-8000-000000000001";
export const SECOND_JOB_ID = "a0000000-0000-4000-8000-000000000002";
export const LOCKED_JOB_ID = "a0000000-0000-4000-8000-000000000003";
export const TOMORROW_JOB_ID = "a0000000-0000-4000-8000-000000000004";

/** Today's calendar date in India, as the app asks the backend for it. */
export function todayInIndia(now: Date = new Date()): string {
  return indiaDate(now);
}

export function dayBefore(date: string): string {
  return new Date(new Date(`${date}T00:00:00Z`).getTime() - 86_400_000).toISOString().slice(0, 10);
}

export function dayAfter(date: string): string {
  return new Date(new Date(`${date}T00:00:00Z`).getTime() + 86_400_000).toISOString().slice(0, 10);
}

const at = (date: string, time: string) => `${date}T${time}:00.000Z`;

/** 6:00 pm in India on the day before the visit, when its address unlocks (src/policy/job-visibility.ts). */
const unlocksAt = (date: string) => at(dayBefore(date), "12:30");

/** Midnight in India as the visit's day begins: a test taps I have arrived whenever on the day it runs. */
const checkInOpens = (date: string) => at(dayBefore(date), "18:30");

/** The slots each type takes, and how long it is booked for (src/config/scheduling.ts). */
const SLOTS: Readonly<Record<VisitType, number>> = { consultation: 1, service: 1, replacement: 1.5, first_fit: 2 };
const MINUTES: Readonly<Record<VisitType, number>> = {
  consultation: 60,
  service: 90,
  replacement: 135,
  first_fit: 180,
};

/** An address on the day's list, as the client saved it, pinned where they chose it. */
const placed = (line1: string, locality: string, pin: { lat: number; lng: number } | null) => ({
  line1,
  line2: null,
  building: null,
  tower: null,
  floor: null,
  flat: null,
  landmark: null,
  locality,
  city: "Gurgaon",
  pincode: "122018",
  lat: pin?.lat ?? null,
  lng: pin?.lng ?? null,
});

/** A job nothing of which has reached us, as the day's list says it. */
const NOT_BEGUN: Job["progress"] = { started_at: null, outcome: null };

/**
 * Rohit's visit this morning, the first of the day, of the type a test asks for; or, as one visit, their consultation
 * and first fit together, paid for once they are fitted (docs/decisions/0105-a-consultation-and-fit-in-one-visit.md).
 */
const firstJob = (date: string, type: VisitType, oneVisit = false, progress = NOT_BEGUN): Job => ({
  id: JOB_ID,
  day: "today",
  date,
  starts_at: at(date, "04:00"),
  arrives_by: at(date, "04:30"),
  ends_at: at(date, "05:30"),
  window_label: "morning",
  type,
  one_visit: oneVisit,
  service: null,
  sector: "Sector 65",
  status: "scheduled",
  badge: oneVisit ? "at_visit" : "prepaid",
  slots: SLOTS[type],
  minutes: MINUTES[type],
  unlocked: true,
  unlocks_at: unlocksAt(date),
  client_name: "Rohit M.",
  progress,
  address: placed("Tower C, 14th floor", "Sector 65", { lat: 28.39, lng: 77.07 }),
  // Vikram's at 11:30, 20 minutes away: done by 11 for the wrap-up and the drive.
  next: { drive_minutes: 20, finish_by: at(date, "05:30") },
  // 18 minutes from home, 6.2 km by road: leave by 9:12.
  drive_minutes: 18,
  drive_km: 6.2,
  leave_by: at(date, "03:42"),
});

const secondJob = (date: string): Job => ({
  id: SECOND_JOB_ID,
  day: "today",
  date,
  starts_at: at(date, "06:00"),
  arrives_by: at(date, "06:30"),
  ends_at: at(date, "07:30"),
  window_label: "morning",
  type: "service",
  one_visit: false,
  service: null,
  sector: "DLF Phase 4",
  status: "scheduled",
  badge: "credit",
  slots: 1,
  minutes: 90,
  unlocked: true,
  unlocks_at: unlocksAt(date),
  client_name: "Vikram S.",
  progress: NOT_BEGUN,
  address: placed("House 12", "DLF Phase 4", null),
  next: { drive_minutes: 25, finish_by: at(date, "07:55") },
  drive_minutes: 20,
  drive_km: 7.5,
  leave_by: at(date, "05:40"),
});

/** This afternoon's first fit, its card still locked as the list shows it, until 6:00 pm tomorrow. */
const lockedJob = (date: string): Job => ({
  id: LOCKED_JOB_ID,
  day: "later",
  date,
  starts_at: at(date, "08:30"),
  arrives_by: at(date, "09:00"),
  ends_at: at(date, "11:30"),
  window_label: "afternoon",
  type: "first_fit",
  one_visit: false,
  service: { tier: "natural", name: "Mane Man Natural" },
  sector: "Sector 43",
  status: "scheduled",
  badge: "prepaid",
  slots: 2,
  minutes: 180,
  unlocked: false,
  unlocks_at: at(dayAfter(date), "12:30"),
  client_name: null,
  progress: NOT_BEGUN,
  address: null,
  next: null,
  drive_minutes: 25,
  drive_km: 6.9,
  leave_by: at(date, "08:05"),
});

/** Tomorrow's one job, unlocked since 6:00 pm today: its card is open, and its door is not. */
const tomorrowsJob = (today: string): Job => {
  const date = dayAfter(today);
  return {
    id: TOMORROW_JOB_ID,
    day: "tomorrow",
    date,
    starts_at: at(date, "04:30"),
    arrives_by: at(date, "05:00"),
    ends_at: at(date, "06:00"),
    window_label: "morning",
    type: "service",
    one_visit: false,
    service: null,
    sector: "Sector 50",
    status: "scheduled",
    badge: "free",
    slots: 1,
    minutes: 90,
    unlocked: true,
    unlocks_at: unlocksAt(date),
    client_name: "Rohit M.",
    progress: NOT_BEGUN,
    address: placed("Tower C, 14th floor", "Sector 50", null),
    next: null,
    drive_minutes: 18,
    drive_km: 5.8,
    leave_by: at(date, "04:12"),
  };
};

/** The day's list; `progress` is where Rohit's job stands, as the list carries it. */
export function jobsToday(date: string, type: VisitType = "service", progress = NOT_BEGUN, oneVisit = false): Job[] {
  return [firstJob(date, type, oneVisit, progress), secondJob(date), lockedJob(date)];
}

export function jobsTomorrow(today: string): Job[] {
  return [tomorrowsJob(today)];
}

/** Yesterday's 11:30, begun and never closed: Vikram's, still open on the phone the next morning. */
export function jobsYesterday(today: string): Job[] {
  const date = dayBefore(today);
  const begun = at(date, "06:10");
  return [{ ...secondJob(date), day: "past", status: "in_progress", progress: { started_at: begun, outcome: null } }];
}

export const CHECKLIST: Card["checklist"] = [
  { id: "piece_removed", label: "Hair patch removed" },
  { id: "scalp_cleaned", label: "Scalp cleaned" },
  { id: "piece_cleaned", label: "Hair patch cleaned" },
];

/** A consultation's checklist, which a one visit runs alone once the client decides against the fit. */
const CONSULTATION_CHECKLIST: Card["checklist"] = [
  { id: "scalp_checked", label: "Scalp and hairline checked" },
  { id: "measurements_taken", label: "Measurements taken" },
  { id: "options_shown", label: "Options and prices shown" },
];

/** A consultation and fit in one visit: the consultation's three items, then the first fit's six (src/config/job-sheet.ts). */
export const ONE_VISIT_CHECKLIST: Card["checklist"] = [
  ...CONSULTATION_CHECKLIST,
  { id: "template_checked", label: "Template checked against the head" },
  { id: "base_trimmed", label: "Base trimmed and shaped" },
  { id: "adhesive_applied", label: "Adhesive applied" },
  { id: "piece_set", label: "Hair patch set and pressed" },
  { id: "cut_and_styled", label: "Cut and styled" },
  { id: "aftercare_explained", label: "Aftercare explained" },
];

/** Why a fit may not be fitted today, as the job sheet's committed list words them. */
export const NOT_FITTED_REASONS: Card["not_fitted_reasons"] = [
  { id: "piece_damaged", label: "Hair patch damaged" },
  { id: "wrong_piece", label: "Wrong hair patch" },
  { id: "client_changed_mind", label: "Client changed mind" },
  { id: "scalp_not_ready", label: "Scalp not ready" },
];

/** Why a hair system may have failed, as the job sheet's committed list words them. */
export const FAILURE_REASONS: Card["failure_reasons"] = [
  { id: "edges_lifting", label: "Edges lifting" },
  { id: "shedding", label: "Shedding" },
  { id: "base_torn", label: "Base torn" },
  { id: "colour_faded", label: "Colour faded" },
  { id: "client_damage", label: "Damaged by the client" },
  { id: "other", label: "Other" },
];

/** Why a client may not go ahead after a consultation: the committed list, in src/config/job-sheet.ts's words. */
const LOST_REASONS: Card["lost_reasons"] = [
  { id: "price", label: "The price" },
  { id: "not_ready", label: "Not ready yet" },
  { id: "thinking_it_over", label: "Thinking it over" },
  { id: "chose_another_option", label: "Chose another option" },
  { id: "not_suited", label: "Not suited to a hair patch" },
  { id: "other", label: "Other" },
];

/** The reasons as the console set them: the committed four, in src/config/job-sheet.ts's words. */
const PARTIAL_REASONS: Card["partial_reasons"] = [
  { id: "client_stopped_it", label: "Client stopped it partway" },
  { id: "piece_not_ready", label: "Hair patch not ready" },
  { id: "client_unwell", label: "Client unwell" },
  { id: "more_time_needed", label: "More time needed" },
];

/**
 * The consumables the console lists, as a service visit's card carries them: the two it is expected to use first,
 * at what it expects, then every other one (docs/decisions/0087-consumables-and-stock.md).
 */
export const CONSUMABLES: Card["consumables"] = [
  { code: "tape_strips", name: "Tape strips", unit: "strip", expected: 4, in_kit: 5 },
  { code: "solvent", name: "Solvent", unit: "ml", expected: 10, in_kit: 120 },
  { code: "bonding_glue", name: "Bonding glue", unit: "ml", expected: 0, in_kit: 30 },
  { code: "shampoo_sachet", name: "Shampoo sachet", unit: "sachet", expected: 0, in_kit: 0 },
];

/** The products a one visit's client may choose, by name and never by price: made up, as every name here is. */
export const PRODUCTS: Card["products"] = [
  { tier: "essential", name: "Mane Man Essential" },
  { tier: "natural", name: "Mane Man Natural" },
];

export const NOTHING_DONE: Progress = {
  checked_in_at: null,
  wait_ends_at: null,
  distance_m: null,
  started_at: null,
  steps_done: [],
  outcome: null,
};

/** Rohit's piece on their head today, fitted in July. */
export const ROHITS_PIECE: Piece = {
  piece_code: "MM-STD-4417-B",
  base: "PLACEHOLDER_STANDARD",
  supplier_lot: "LOT-4417",
  fitted_at: "2030-07-02",
  replacement_due_at: "2030-12-29",
  failed_at: null,
  failure_reason: null,
  replaced_at: null,
};

/** Rohit's hair profile as their consultation took it, their history with it. */
export const ROHITS_PROFILE: HairProfile = {
  id: "d0000000-0000-4000-8000-000000000001",
  recorded_at: "2030-07-01T05:00:00.000Z",
  measured_at: "2030-07-01T05:00:00.000Z",
  fit: {
    norwood_stage: "IV",
    base_width_in: 8,
    base_length_in: 10,
    colour: "1B",
    grey_percent: 20,
    density_percent: 120,
    product: "essential",
    product_name: "Mane Man Essential",
    attachment: "tape",
  },
  history: { remedies: ["minoxidil"], transplant_year: null, skin_and_allergies: "Dry at the crown" },
};

/** A new client's answers to the questions before their visit, which nobody has measured. */
export const ANSWERS: HairProfile = {
  id: "d0000000-0000-4000-8000-000000000002",
  recorded_at: "2030-08-31T13:00:00.000Z",
  measured_at: null,
  fit: {
    norwood_stage: "V",
    base_width_in: null,
    base_length_in: null,
    colour: null,
    grey_percent: null,
    density_percent: null,
    product: null,
    product_name: null,
    attachment: null,
  },
  history: { remedies: ["minoxidil", "finasteride"], transplant_year: null, skin_and_allergies: "Allergic to latex" },
};

/** Parts of the address the client filled in beyond the fixture's two lines: flat, floor, tower, building, landmark. */
export type AddressParts = Partial<NonNullable<Card["address"]>>;

export interface CardOptions {
  readonly pin?: boolean;
  readonly type?: VisitType;
  readonly waitMinutes?: number;
  /** The booked start; the fixture's 9:30 am when null or left out. */
  readonly startsAt?: string | null;
  readonly pieces?: readonly Piece[];
  readonly lastVisit?: boolean;
  readonly reminderDelivered?: string | null;
  /** Parts of the address the client filled in beyond the fixture's two lines: flat, floor, tower, building, landmark. */
  readonly address?: AddressParts;
  /** A consultation and fit in one visit, its products on the card. */
  readonly oneVisit?: boolean;
  /** The client's hair profile as it stands; none recorded unless a test gives one. */
  readonly profile?: HairProfile | null;
  readonly checklist?: Card["checklist"];
  /** Why a client may not go ahead, as ops set it; the committed list unless a test gives its own. */
  readonly lostReasons?: Card["lost_reasons"];
  /** A one visit's discount code already on it; none unless a test gives one. */
  readonly discountCode?: Card["discount_code"];
  /** The service the visit was sold as; none unless a test gives one. */
  readonly service?: Card["service"];
  /** What a one visit's client decided at the piece step that landed; none unless a test gives it. */
  readonly clientChoice?: Card["client_choice"];
  /** The hair systems the technician's kit holds; none unless a test gives them. */
  readonly kitHairSystems?: Card["kit_hair_systems"];
  readonly birthYear?: Card["birth_year"];
  readonly alerts?: Card["client_alerts"];
  readonly handoff?: Card["handoff"];
  readonly sentBack?: Card["sent_back"];
  /** The fit's sign-off as it stands; none asked for where left out. */
  readonly signOff?: Card["sign_off"];
  /** A one visit's hair system sent for the client to approve and pay for; none asked where left out. */
  readonly fitApproval?: Card["fit_approval"];
  readonly ownPatch?: Card["own_patch"];
  readonly mayBeService?: boolean;
  readonly currentPatch?: Card["current_patch"];
  /** At a service visit, the client's own days and their package's; none where left out. */
  readonly serviceEvery?: Card["service_every"];
  /** How the visit is paid, where not as the first job's is. */
  readonly badge?: Card["badge"] | null;
  readonly payBeforeFit?: boolean;
  readonly paymentLink?: Card["payment_link"];
  readonly advance?: Card["advance"];
  readonly rescheduleAsked?: Card["reschedule_asked"];
  /** The client's earlier visits, counted; none unless a test gives them. */
  readonly clientVisits?: Card["client_visits"];
  readonly bookedVia?: Card["booked_via"];
}

export function card(date: string, progress: Progress, options: CardOptions = {}): Card {
  const type = options.type ?? "service";
  const oneVisit = options.oneVisit === true;
  // A card carries no next job: the day's list does.
  const {
    next: _next,
    drive_minutes: _drive,
    drive_km: _km,
    leave_by: _leave,
    ...job
  } = firstJob(date, type, oneVisit);
  return {
    ...job,
    starts_at: options.startsAt ?? job.starts_at,
    badge: options.badge ?? job.badge,
    service: options.service ?? null,
    address: {
      line1: "Tower C, 14th floor",
      line2: null,
      building: null,
      tower: null,
      floor: null,
      flat: null,
      landmark: null,
      locality: "Sector 65",
      city: "Gurgaon",
      pincode: "122018",
      // An address the client typed rather than chose carries no coordinate (ADR 0054).
      lat: options.pin === false ? null : 28.39,
      lng: options.pin === false ? null : 77.07,
      ...options.address,
    },
    access_notes: "Gate code 4417 · visitor bay B",
    client: { name: "Rohit M.", mobile: "+919810000000", note: null, whatsapp: true },
    progress,
    no_show_wait_min: options.waitMinutes ?? 15,
    checkin_from: checkInOpens(date),
    // Not the policy's 200 m: ops have tuned it, and the door says theirs.
    checkin_radius_m: 150,
    pieces: [...(options.pieces ?? [])],
    last_visit: options.lastVisit === true ? { date: "2030-08-22", technician: "Imran" } : null,
    reminder:
      options.reminderDelivered === undefined
        ? null
        : { state: options.reminderDelivered === null ? "sent" : "delivered", delivered_at: options.reminderDelivered },
    steps: cardStepsFor(oneVisit ? "first_fit" : type, oneVisit, (options.ownPatch ?? null) !== null),
    checklist: options.checklist ?? CHECKLIST,
    checklist_if_declined: oneVisit ? CONSULTATION_CHECKLIST : [],
    partial_reasons: PARTIAL_REASONS,
    lost_reasons: options.lostReasons ?? (oneVisit || type === "consultation" ? LOST_REASONS : []),
    not_fitted_reasons: oneVisit || type === "first_fit" || type === "replacement" ? NOT_FITTED_REASONS : [],
    failure_reasons: type === "replacement" ? FAILURE_REASONS : [],
    consumables: CONSUMABLES,
    kit_hair_systems: [...(options.kitHairSystems ?? [])],
    products: oneVisit || type === "consultation" ? PRODUCTS : [],
    payment_link: options.paymentLink ?? null,
    discount_code: options.discountCode ?? null,
    client_choice: oneVisit ? (options.clientChoice ?? null) : null,
    profile: options.profile ?? null,
    birth_year: options.birthYear ?? null,
    client_alerts: options.alerts ?? [],
    handoff: options.handoff ?? null,
    sent_back: options.sentBack ?? [],
    reschedule_asked: options.rescheduleAsked ?? null,
    sign_off: options.signOff ?? null,
    pay_before_fit: options.payBeforeFit ?? false,
    fit_approval: options.fitApproval ?? null,
    own_patch: options.ownPatch ?? null,
    may_be_service: options.mayBeService ?? false,
    advance: options.advance ?? null,
    current_patch: options.currentPatch ?? null,
    service_every: options.serviceEvery ?? null,
    client_visits: options.clientVisits ?? { count: 0, first: null },
    booked_via: options.bookedVia ?? null,
  };
}

/** Vikram's own card, the visit after Rohit's: another client, on another number. */
export function secondCard(date: string): Card {
  const { next: _next, drive_minutes: _drive, drive_km: _km, leave_by: _leave, ...job } = secondJob(date);
  const client = { name: "Vikram S.", mobile: "+919810000002", note: null, whatsapp: true };
  return { ...card(date, NOTHING_DONE), ...job, client, progress: NOTHING_DONE };
}

/** A job further out: time, type and sector only, as the day-before unlock leaves it. */
export function lockedCard(date: string): Card {
  const { next: _next, drive_minutes: _drive, drive_km: _km, leave_by: _leave, ...job } = lockedJob(date);
  return {
    ...job,
    address: null,
    access_notes: null,
    client: null,
    progress: NOTHING_DONE,
    no_show_wait_min: 15,
    checkin_from: checkInOpens(date),
    checkin_radius_m: 150,
    pieces: null,
    last_visit: null,
    reminder: null,
    steps: cardStepsFor("first_fit"),
    checklist: CHECKLIST,
    checklist_if_declined: [],
    partial_reasons: PARTIAL_REASONS,
    lost_reasons: [],
    not_fitted_reasons: [],
    failure_reasons: [],
    consumables: CONSUMABLES,
    kit_hair_systems: [],
    products: [],
    payment_link: null,
    discount_code: null,
    client_choice: null,
    profile: null,
    birth_year: null,
    client_alerts: [],
    handoff: null,
    sent_back: [],
    reschedule_asked: null,
    sign_off: null,
    pay_before_fit: false,
    fit_approval: null,
    own_patch: null,
    may_be_service: false,
    advance: null,
    current_patch: null,
    service_every: null,
    client_visits: null,
    booked_via: null,
  };
}

/** Tomorrow's card: unlocked, so the address is there, and on a day that is not today. */
export function tomorrowCard(today: string): Card {
  // The card's own address, and no next job, which only the day's list carries.
  const {
    address: _address,
    next: _next,
    drive_minutes: _drive,
    drive_km: _km,
    leave_by: _leave,
    ...job
  } = tomorrowsJob(today);
  return { ...card(today, NOTHING_DONE), ...job, progress: NOTHING_DONE };
}

/** Every day the fake lists, whose visits each have a card (test/node/front-ends/fakes-contract.test.ts). */
export const DAYS = { yesterday: jobsYesterday, today: jobsToday, tomorrow: jobsTomorrow } as const;

/** Each visit a day here lists but the first, by the card the API has for it. */
export const OTHER_CARDS: ReadonlyMap<string, (today: string) => Card> = new Map([
  [SECOND_JOB_ID, secondCard],
  [LOCKED_JOB_ID, lockedCard],
  [TOMORROW_JOB_ID, tomorrowCard],
]);

/** A card as the API answers it once the visit has locked again, the day after: nothing of the client's. */
export const relockedOf = (card: Card): Card => ({
  ...card,
  day: "past",
  unlocked: false,
  address: null,
  access_notes: null,
  client: null,
  pieces: null,
  last_visit: null,
  profile: null,
  birth_year: null,
  client_alerts: [],
  handoff: null,
});
