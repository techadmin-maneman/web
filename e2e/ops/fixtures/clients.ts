// One client's page: their photographs, consents and pieces.

import sharp from "sharp";
import type { components } from "../../../apps/ops/src/api-schema.ts";
import type { OpsReply } from "../answer.ts";

type ClientRecord = components["schemas"]["ClientRecord"];
type Photos = OpsReply<"/api/clients/{id}/photos">;

/** The board's client, on a number nobody holds. */
export const CLIENT = { id: "22000000-0000-4000-8000-000000000001", name: "Rohit Malhotra", mobile: "+919810004417" };

const TECHNICIAN = { name: "Imran Qureshi", initials: "IQ" };
const VISIT_ID = "33000000-0000-4000-8000-000000000001";

export const RECORD = {
  city: {
    ...{
      name: "Gurgaon",
      set: null,
      by_address: true,
      on_waitlist: false,
      hears_of_launches: true,
      waits_by_pincode_in: [],
    },
    choices: ["Gurgaon", "Delhi", "Noida"],
  },
  birth_year: 1984,
  service_every: { own: null, package: 30, most: 45 },
  ...CLIENT,
  current_patch: null,
  stage: "active",
  second_numbers: [],
  client_since: "2026-11-03T06:00:00.000Z",
  known_since: "2026-11-01T06:00:00.000Z",
  lead: null,
  is_lead: false,
  not_a_client: false,
  number_checked: true,
  same_as: null,
  address: {
    line1: "House 1204",
    line2: null,
    locality: "Sector 65",
    city: "Gurgaon",
    pincode: "122018",
    access_notes: "Gate 4417, bay B",
    building: null,
    flat: null,
    floor: null,
    tower: null,
    landmark: null,
    given_to_ops: null,
  },
  /** Two free visits: one a referral's reward, one a remedy for a technician who came late. */
  credits: {
    visits: 2,
    earliest_expiry: "2028-01-03T06:00:00.000Z",
    from: [
      { from: "referral", reason: null, visits: 1 },
      { from: "remedy", reason: "technician_late", visits: 1 },
    ],
  },
  visits: {
    // The Saturday visit they have booked, which the page once showed nowhere.
    upcoming: [
      {
        id: "33000000-0000-4000-8000-000000000002",
        date: "2027-09-25",
        window_label: "morning",
        window_hours: { start: "09:00", end: "12:00" },
        starts_at: "2027-09-25T03:30:00.000Z",
        ends_at: "2027-09-25T05:00:00.000Z",
        arrives_by: "2027-09-25T04:00:00.000Z",
        length_minutes: 90,
        type: "service",
        service: null,
        status: "scheduled",
        not_home: false,
        add_ons: [],
        stage: "booked",
        prepaid: true,
        technician: TECHNICIAN,
        technician_pending: false,
        place: "Sector 65, Gurgaon 122018",
        one_visit: null,
        client_note: null,
        outcome: null,
        closed_without_follow_up: null,
        lost_reason: null,
        not_fitted_reason: null,
        cannot_service: false,
        going_ahead: null,
        discount_code: null,
        price_open: false,
        on_a_call: { booked: null, moved: null },
        requested_code: null,
        pay_at_visit: null,
        proposed_move: null,
        latest_update: null,
        step: null,
        waits_until: null,
        sign_off: null,
        fit_approval: null,
      },
    ],
    past: [
      {
        id: VISIT_ID,
        date: "2027-08-22",
        window_label: "morning",
        window_hours: { start: "09:00", end: "12:00" },
        starts_at: "2027-08-22T03:30:00.000Z",
        ends_at: "2027-08-22T05:00:00.000Z",
        arrives_by: "2027-08-22T04:00:00.000Z",
        length_minutes: 90,
        type: "service",
        service: null,
        status: "completed",
        not_home: false,
        add_ons: [],
        stage: null,
        prepaid: false,
        technician: TECHNICIAN,
        technician_pending: false,
        place: "Sector 65, Gurgaon 122018",
        one_visit: null,
        client_note: null,
        outcome: "done",
        closed_without_follow_up: null,
        lost_reason: null,
        not_fitted_reason: null,
        cannot_service: false,
        going_ahead: null,
        discount_code: null,
        price_open: false,
        on_a_call: { booked: null, moved: null },
        requested_code: null,
        pay_at_visit: null,
        proposed_move: null,
        latest_update: null,
        step: null,
        waits_until: null,
        sign_off: null,
        fit_approval: null,
      },
    ],
  },
  payments: [
    {
      kind: "payment",
      id: "34000000-0000-4000-8000-000000000001",
      date: "2027-08-20",
      amount: 236_000,
      amount_ex_gst: 200_000,
      gst_percent: 18,
      visit: { id: VISIT_ID, date: "2027-08-22", type: "service" },
      booking: null,
      custom_order: false,
      status: "captured",
      method: "upi",
      reference: "MM-2027-0841",
      refunded_amount: 0,
      refunds: { given_back: 0, sent: 0, failed: 0, asked: 0 },
      utr: null,
      purpose: "visit",
      hair_system: null,
      charge: null,
      no_show: null,
      discount_code: null,
    },
  ],
  /** The link that payment came by, and one ops sent for their next visit, still to be paid. */
  payment_links: [
    {
      id: "35000000-0000-4000-8000-000000000002",
      product: "Service visit",
      visit_date: "2027-10-02",
      amount: 236_000,
      reference: "MM-2027-0902",
      short_url: "https://rzp.io/i/MMsv902",
      sent_at: "2027-09-21T05:00:00.000Z",
      state: "open",
      purpose: "visit",
      paid_at: null,
    },
    {
      id: "35000000-0000-4000-8000-000000000001",
      product: "Service visit",
      visit_date: "2027-08-22",
      amount: 236_000,
      reference: "MM-2027-0841",
      short_url: "https://rzp.io/i/MMsv841",
      sent_at: "2027-08-19T06:00:00.000Z",
      state: "paid",
      purpose: "visit",
      paid_at: "2027-08-20T06:00:00.000Z",
    },
  ],
  invoices: [
    { visit_id: VISIT_ID, date: "2027-08-22", type: "service", state: "issued", issued_at: "2027-08-22T09:00:00.000Z" },
  ],
  /*
   * What the record adds up to (src/domain/visits/client-history.ts): the board's own
   * client, fitted in November 2026 and served since, with the piece B1 draws
   * still in wear and falling due in the month the board's head writes.
   */
  history: {
    visits: 6,
    services: 4,
    replacements: 1,
    first_fit_on: "2026-11-14",
    last_visit_on: "2027-08-22",
    spend: 4_956_000,
    spend_has_gst: false,
    replacement_due: { on: "2028-03-01", month: "2028-03", piece_code: "MM-STD-4417-C" },
    /** One report, edges lifting, still open. */
    issues: { raised: 1, open: 1 },
  },
  /** The piece in wear, and the service visits since it was fitted. */
  our_patch: {
    ...{ base: "Mono", fitted_on: "2027-06-27", due_on: "2028-03-01" },
    ...{ last_service_on: "2027-08-22", next_service_on: "2027-09-21" },
  },
  // A visit to come, so the app offers nothing next.
  next_visit: null,
  /** They came through a friend's invite, whose 3 visits were given at their first fit. */
  invite: {
    code: "VSAB23",
    referrer: { id: "22000000-0000-4000-8000-000000000009", name: "Vikram Sethi" },
    grant: "granted",
    since: "2026-10-20T06:00:00.000Z",
    attached: null,
  },
  /** On the package their first fit was booked as (docs/decisions/0211-packages.md). */
  package: { code: "essential", name: "Mane Man Essential", chosen: true },
  packages: [
    { code: "essential", name: "Mane Man Essential" },
    { code: "natural", name: "Mane Man Natural" },
  ],
  auto_refunds: [],
  lost_reasons: [],
  advance: null,
} satisfies ClientRecord;

/** The same client before any of it: no visit done, no piece in wear, nothing paid. */
export const NEW_RECORD = {
  ...RECORD,
  current_patch: {
    patch: null,
    calls_stopped: false,
    no_contact: false,
    call_on: null,
    months_worn: { mono: 8, french_lace: 6, silk: 6, skin: 4, other: 6 },
    last_service_on: null,
    service_days: 30,
    next_service_on: null,
    welcome: null,
  },
  our_patch: null,
  stage: "lead",
  is_lead: true,
  client_since: null,
  address: null,
  city: { ...RECORD.city, name: null, by_address: false },
  birth_year: null,
  visits: { upcoming: [], past: [] },
  payments: [],
  payment_links: [],
  invoices: [],
  history: {
    visits: 0,
    services: 0,
    replacements: 0,
    first_fit_on: null,
    last_visit_on: null,
    spend: 0,
    spend_has_gst: false,
    replacement_due: null,
    issues: { raised: 0, open: 0 },
  },
  invite: null,
  package: null,
} satisfies ClientRecord;

const ANGLES = ["front", "top", "left", "right", "hair"] as const;
const PHASES = ["before", "after"] as const;

type Photo = Photos["visits"][number]["photos"][number];

const photo = (phase: Photo["phase"], angle: Photo["angle"], n: number): Photo => ({
  id: `44000000-0000-4000-8000-00000000000${String(n)}`,
  phase,
  angle,
  width: 600,
  height: 800,
  taken_at: "2027-08-22T04:30:00.000Z",
});

export const PHOTOS = {
  visits: [
    {
      visit_id: VISIT_ID,
      date: "2027-08-22",
      type: "service",
      technician: TECHNICIAN,
      photos: PHASES.flatMap((phase, set) => ANGLES.map((angle, n) => photo(phase, angle, set * 5 + n))),
    },
  ],
  try_ons: [],
} satisfies Photos;

/** Three try-ons: both images held, the look deleted, and both deleted; the first from when the site asked for a colour. */
export const TRY_ONS = [
  {
    ...{ id: "77000000-0000-4000-8000-000000000001", made_on: "2026-11-01", stage: "crown", colour: "black" },
    ...{ photo: true, look: true },
  },
  {
    ...{ id: "77000000-0000-4000-8000-000000000002", made_on: "2026-10-28", stage: "crown", colour: null },
    ...{ photo: true, look: false },
  },
  {
    ...{ id: "77000000-0000-4000-8000-000000000003", made_on: "2026-10-12", stage: "receding", colour: null },
    ...{ photo: false, look: false },
  },
] as const satisfies Photos["try_ons"];

export const CONSENTS = {
  consents: [
    {
      purpose: "photos_own_record",
      state: "given",
      notice_version: "photos-own-record-v1",
      at: "2026-11-14T08:00:00.000Z",
      source: "app_profile",
    },
    {
      purpose: "photos_referral_cards",
      state: "given",
      notice_version: "photos-referral-cards-v2",
      at: "2027-08-03T08:00:00.000Z",
      source: "app_share_sheet",
    },
    { purpose: "photos_marketing", state: "not_given", notice_version: null, at: null, source: null },
    {
      purpose: "whatsapp_visits",
      state: "given",
      notice_version: "referral-consultation-v1",
      at: "2026-11-02T08:00:00.000Z",
      source: "site_booking",
    },
    {
      purpose: "whatsapp_launches",
      state: "withdrawn",
      notice_version: "whatsapp-launches-v1",
      at: "2027-01-11T08:00:00.000Z",
      source: "app_profile",
    },
  ],
  deletion: null,
  usage: { measured: false, at: "2027-01-12T08:00:00.000Z" },
} satisfies OpsReply<"/api/clients/{id}/consents">;

export const ERASURE_REQUESTED = {
  ...CONSENTS,
  deletion: {
    id: "55000000-0000-4000-8000-000000000001",
    state: "requested",
    requested_at: "2027-09-18T08:00:00.000Z",
    decided_at: null,
  },
} satisfies OpsReply<"/api/clients/{id}/consents">;

/** The design's own three: one still in wear, one that split, and one rejected at the fit. */
export const PIECES = {
  pieces: [
    {
      piece_code: "MM-STD-4417-C",
      base: "Mono",
      supplier_lot: "L-2704",
      fitted_at: "2027-06-27",
      replacement_due_at: "2028-03-01",
      failed_at: null,
      failure_reason: null,
      replaced_at: null,
    },
    {
      piece_code: "MM-STD-4417-B",
      base: "Mono",
      supplier_lot: "L-1109",
      fitted_at: "2026-11-14",
      replacement_due_at: "2027-06-01",
      failed_at: "2027-06-24T06:00:00.000Z",
      failure_reason: "base split at crown",
      replaced_at: null,
    },
    {
      piece_code: "MM-STD-4417-A",
      base: "Mono",
      supplier_lot: null,
      fitted_at: "2026-11-14",
      replacement_due_at: null,
      failed_at: "2026-11-16T06:00:00.000Z",
      failure_reason: "rejected at fit, refunded",
      replaced_at: null,
    },
  ],
  theirs: [],
  failure_reasons: [
    { code: "edges_lifting", label: "Edges lifting" },
    { code: "shedding", label: "Shedding" },
    { code: "base_torn", label: "Base torn" },
  ],
} satisfies OpsReply<"/api/clients/{id}/pieces">;

type HairProfilePage = OpsReply<"/api/clients/{id}/hair-profile">;

/** The products a correction may name: made up, as every name here is. */
const PRODUCTS = [
  { tier: "standard", name: "First fit" },
  { tier: "essential", name: "Mane Man Essential" },
];

/** A client whose profile nobody has recorded. */
export const NO_HAIR_PROFILE = {
  latest: null,
  versions: [],
  products: PRODUCTS,
} satisfies HairProfilePage;

/** Rohit's fit spec as Imran took it at their consultation, and their history. */
const AT_CONSULTATION = {
  id: "44000000-0000-4000-8000-000000000001",
  recorded_at: "2027-09-21T05:30:00.000Z",
  measured_at: "2027-09-21T05:30:00.000Z",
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
} satisfies NonNullable<HairProfilePage["latest"]>;

/** And ops' correction the next day: the colour, a shade lighter. */
const CORRECTED = {
  ...AT_CONSULTATION,
  id: "44000000-0000-4000-8000-000000000002",
  recorded_at: "2027-09-22T05:30:00.000Z",
  measured_at: "2027-09-22T05:30:00.000Z",
  fit: { ...AT_CONSULTATION.fit, colour: "2" as const },
};

export const HAIR_PROFILE = {
  latest: CORRECTED,
  versions: [
    {
      ...CORRECTED,
      recorded_by: { kind: "ops", staff: "ops@maneman.in" },
      visit: null,
    },
    {
      ...AT_CONSULTATION,
      recorded_by: { kind: "technician", name: "Imran" },
      visit: { id: VISIT_ID, date: "2027-09-21", type: "consultation" },
    },
  ],
  products: PRODUCTS,
} satisfies HairProfilePage;

/** A photograph that is a block of ink, so no test holds a picture of anyone. */
export const inkPhoto = () =>
  sharp({ create: { width: 600, height: 800, channels: 3, background: "#16233a" } })
    .jpeg()
    .toBuffer();
