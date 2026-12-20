// Leads as the Leads page and a lead's Follow-up tab read them (../leads.e2e.ts, ../lead-follow-up.e2e.ts), on Monday
// 14 December 2026. Every name, number and campaign is made up.

import type { OpsReply } from "../answer.ts";

export type LeadsReply = OpsReply<"/api/leads/find", "post">;
export type Lead = LeadsReply["leads"][number];
export type LeadRecord = OpsReply<"/api/leads/{id}">;

/** Twenty to six that evening, India time. */
export const LEADS_READ_AT = "2026-12-14T12:10:00.000Z";

const GROWTH = ["neha@maneman.test", "pooja@maneman.test"] as const;
const [NEHA, POOJA] = GROWTH;

const idOf = (nth: number) => `44000000-0000-4000-8000-0000000000${String(nth).padStart(2, "0")}`;

const contacted = (at: string, outcome: NonNullable<Lead["last"]>["outcome"]): Lead["last"] => ({
  kind: "contact",
  at,
  way: "call",
  outcome,
});

/** Called three times and never reached, their next call late. */
export const KARAN: Lead = {
  id: idOf(1),
  name: "Karan Bhatia",
  mobile: "+919810004101",
  joined_at: "2026-12-11T12:34:00.000Z",
  city: "Gurgaon",
  channel: "meta_ads",
  brought_by: "Gurgaon hair patch",
  patch: null,
  step: "trying",
  visit: null,
  tries: 3,
  last: contacted("2026-12-13T12:40:00.000Z", "no_answer"),
  next: { at: "2026-12-14T05:30:00.000Z", why: "follow_up", late: true },
  owner: NEHA,
  no_contact: false,
  lost: null,
  was_lost: null,
  number_checked: true,
  same_as: false,
};

/** Just in, with no name, city or patch known, and nobody's yet. */
export const NEW_LEAD: Lead = {
  ...KARAN,
  id: idOf(2),
  name: "",
  mobile: "+919810004102",
  joined_at: "2026-12-14T12:05:00.000Z",
  city: null,
  channel: "organic_search",
  brought_by: null,
  step: "new",
  tries: 0,
  last: null,
  next: { at: "2026-12-14T12:20:00.000Z", why: "new", late: false },
  owner: null,
};

/** Reached, in a patch of another's that is near its end. */
export const VIVEK: Lead = {
  ...KARAN,
  id: idOf(3),
  name: "Vivek Chauhan",
  mobile: "+919810004103",
  channel: "society",
  brought_by: "DLF Phase 4",
  patch: { kind: "french_lace", ends_month: "2027-01" },
  step: "talking",
  tries: 0,
  last: contacted("2026-12-14T04:35:00.000Z", "spoke"),
  next: { at: "2026-12-17T18:30:00.000Z", why: "patch_ending", late: false },
};

/** Their consultation booked: nobody need contact them. */
export const RAJAT: Lead = {
  ...KARAN,
  id: idOf(5),
  name: "Rajat Khanna",
  mobile: "+919810004105",
  city: "Delhi",
  channel: "referral",
  brought_by: "Vikram Sethi",
  patch: { kind: "mono", ends_month: "2027-05" },
  step: "booked",
  visit: { type: "consultation", starts_at: "2026-12-16T05:30:00.000Z" },
  tries: 0,
  last: contacted("2026-12-12T07:00:00.000Z", "spoke"),
  next: null,
  owner: POOJA,
};

const AMAN: Lead = {
  ...KARAN,
  id: idOf(4),
  name: "Aman Grover",
  mobile: "+919810004104",
  city: "Noida",
  channel: "whatsapp",
  brought_by: null,
  patch: { kind: "none", ends_month: null },
  step: "talking",
  tries: 0,
  last: { kind: "wrote", at: "2026-12-14T11:40:00.000Z", way: null, outcome: null },
  next: { at: "2026-12-14T12:40:00.000Z", why: "reply", late: false },
  owner: POOJA,
};

const NITIN: Lead = {
  ...KARAN,
  id: idOf(6),
  name: "Nitin Saxena",
  mobile: "+919810004106",
  city: "Faridabad",
  brought_by: "Founder film",
  patch: { kind: "none", ends_month: null },
  step: "deciding",
  tries: 1,
  last: contacted("2026-12-11T08:00:00.000Z", "later"),
  next: { at: "2026-12-16T05:30:00.000Z", why: "follow_up", late: false },
  owner: POOJA,
};

export const OPEN_LEADS = [KARAN, NEW_LEAD, AMAN, NITIN, VIVEK, RAJAT];

const PRICE: NonNullable<Lead["lost"]> = {
  reason: "price",
  label: "The price",
  objection: "Waiting for my bonus in March",
  at: "2026-12-12T07:00:00.000Z",
  try_on: "2027-03-15",
};

/** Lost over the price, to be tried again in March. */
export const GAURAV: Lead = {
  ...KARAN,
  id: idOf(21),
  name: "Gaurav Mehra",
  mobile: "+919810004121",
  step: "lost",
  tries: 0,
  last: contacted("2026-12-12T07:00:00.000Z", "not_interested"),
  next: null,
  lost: PRICE,
};

const lostFor = (nth: number, name: string, why: Partial<NonNullable<Lead["lost"]>>): Lead => ({
  ...GAURAV,
  id: idOf(nth),
  name,
  mobile: `+9198100041${String(nth)}`,
  lost: { ...PRICE, ...why },
});

export const LOST_LEADS = [
  GAURAV,
  lostFor(22, "Ashish Tomar", {
    reason: "other_option",
    label: "Chose another option",
    objection: "Booked a clinic in Rajouri",
    at: "2026-12-11T07:00:00.000Z",
    try_on: null,
  }),
  lostFor(23, "Harsh Vohra", {
    reason: "never_answered",
    label: "Never answered",
    objection: null,
    at: "2026-12-10T07:00:00.000Z",
    try_on: "2027-01-10",
  }),
  {
    ...lostFor(24, "Sunil Rawat", { objection: null, at: "2026-12-09T07:00:00.000Z", try_on: null }),
    no_contact: true,
  },
];

/** Asked us not to contact them, and wrote to us since: answered, and not called. */
export const ASKED_NOT: Lead = { ...AMAN, id: idOf(7), name: "Sunil Rawat", mobile: "+919810004124", no_contact: true };

/** Lost over the price until today: open again, with why. */
export const TRIED_AGAIN: Lead = {
  ...GAURAV,
  id: idOf(8),
  step: "talking",
  next: { at: "2026-12-14T03:30:00.000Z", why: "try_again", late: true },
  lost: null,
  was_lost: { label: PRICE.label, objection: PRICE.objection },
};

/** Not interested in October, and back on the site since. */
export const BACK_AGAIN: Lead = {
  ...NITIN,
  id: idOf(9),
  name: "Mohit Sehgal",
  mobile: "+919810004109",
  step: "talking",
  last: contacted("2026-10-11T08:00:00.000Z", "not_interested"),
  next: { at: "2026-12-14T12:20:00.000Z", why: "again", late: false },
};

export const LEAD_CHOICES: LeadsReply["choices"] = {
  cities: ["Gurgaon", "Delhi", "Noida"],
  lost_reasons: [
    { code: "price", label: "The price" },
    { code: "other_option", label: "Chose another option" },
    { code: "never_answered", label: "Never answered" },
    { code: "wrong_number", label: "Wrong number" },
  ],
  tries: 4,
  months_worn: { mono: 8, french_lace: 6, silk: 6, skin: 4, other: 6 },
};

const COUNTS = { open: 6, new: 1, trying: 1, talking: 2, booked: 1, deciding: 1, lost: 4 };

export const leadsFound = (leads: readonly Lead[], over: Partial<LeadsReply> = {}): LeadsReply => ({
  leads: [...leads],
  counts: COUNTS,
  due: 3,
  owners: [...GROWTH],
  choices: LEAD_CHOICES,
  next_cursor: null,
  ...over,
});

export const NO_LEADS = leadsFound([], {
  counts: { open: 0, new: 0, trying: 0, talking: 0, booked: 0, deciding: 0, lost: 0 },
  due: 0,
  owners: [],
});

type LogItem = LeadRecord["log"][number];

const logged = (id: string, at: string, over: Partial<LogItem>): LogItem => ({
  ...{ id, at, kind: "contact", by: NEHA, text: null, way: null, outcome: null, source: null },
  ...{ wrote_on: null, channel: null, campaign: null, ...over },
});

/** How Karan came in, three calls with no answer, and a message sent between them. */
export const KARAN_LOG: readonly LogItem[] = [
  logged("5", "2026-12-13T12:40:00.000Z", { way: "call", outcome: "no_answer" }),
  logged("4", "2026-12-12T12:30:00.000Z", { way: "call", outcome: "no_answer", text: "Rings out. Try after 6 pm." }),
  logged("3", "2026-12-12T06:05:00.000Z", {
    kind: "replied",
    wrote_on: "whatsapp",
    text: "Good morning. When is a good time to call?",
  }),
  logged("2", "2026-12-11T12:41:00.000Z", { way: "call", outcome: "no_answer" }),
  logged("1", "2026-12-11T12:34:00.000Z", {
    ...{ kind: "reached_us", by: null, source: "form", channel: "meta_ads", campaign: "Gurgaon hair patch" },
  }),
];

export const leadRecord = (lead: Lead, over: Partial<LeadRecord> = {}): LeadRecord => ({
  lead,
  log: [...KARAN_LOG],
  more: false,
  choices: LEAD_CHOICES,
  team: [...GROWTH],
  ...over,
});
