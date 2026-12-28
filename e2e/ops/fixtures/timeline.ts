// A person’s Timeline as their page reads it (../client-timeline.e2e.ts), every kind of line among them, at the noon
// TIMELINE_READ_AT names. Every name, number and word is made up.

import type { OpsReply } from "../answer.ts";

type Timeline = OpsReply<"/api/clients/{id}/timeline">;
export type Line = Timeline["lines"][number];

export const TIMELINE_READ_AT = "2027-09-22T06:30:00.000Z";

const THEIRS = { side: "client", name: null } as const;
const NOBODY = { side: "nobody", name: null } as const;
const NEHA = { side: "staff", name: "neha@maneman.test" } as const;
const FARAH = { side: "staff", name: "farah.ali@maneman.test" } as const;
const IMRAN = { side: "technician", name: "Imran Qureshi" } as const;

const STAGE = { kind: "stage", source: null, channel: null, campaign: null, reason: null, text: null } as const;
const VISIT = { kind: "visit", visit_id: "v-1", type: "service", was_start: null, text: null } as const;
const FOR_NOTHING = { late_fee: false, visit_type: null, order: null, order_refunded: null } as const;
const PAID = { ...FOR_NOTHING, kind: "payment", method: null, reference: null, text: null } as const;
const ORDER = { kind: "order", number: 7, product: "Mane Man Essential", width_in: 8, length_in: 10 } as const;
const TASK = { kind: "task", by: NOBODY, group: "address_to_confirm", text: null, how: null, reason: null } as const;

const SPAN = "2027-09-20T06:00:00.000Z";

/** A client's whole story, newest first. */
export const STORY: Timeline = {
  lines: [
    {
      ...{ id: "c-1 2027-09-22", at: "2027-09-22T05:12:00.000Z", by: THEIRS, kind: "chat", on: "whatsapp" },
      ...{ messages: 6, text: "Saturday morning works. Please send the same person as last time." },
    },
    {
      ...{ ...TASK, id: "opened t-2", at: "2027-09-22T03:45:00.000Z", event: "opened" },
      ...{ group: "staff_task_admin", text: "Confirm Saturday’s visit", opened_at: "2027-09-22T03:45:00.000Z" },
    },
    {
      ...{ ...VISIT, id: "m-1", at: "2027-09-21T12:50:00.000Z", by: THEIRS, event: "moved" },
      ...{ start: "2027-09-25T03:30:00.000Z", was_start: "2027-09-24T11:00:00.000Z" },
    },
    { ...TASK, id: "closed t-1", at: "2027-09-21T10:35:00.000Z", event: "closed", opened_at: SPAN },
    {
      ...{ id: "n-1", at: "2027-09-21T10:32:00.000Z", by: NEHA, kind: "note", in_chat: false },
      text: "Front edge lifts after the gym. Asked Imran to carry the stronger tape.",
    },
    {
      ...{ id: "k-1", at: "2027-09-20T06:01:00.000Z", by: NEHA, kind: "contact", way: "call", outcome: "spoke" },
      text: "Wants a weekend slot from now on.",
    },
    { ...TASK, id: "opened t-1", at: SPAN, event: "opened", opened_at: SPAN },
    {
      ...{ ...VISIT, id: "ended v-1", at: "2027-08-22T05:04:00.000Z", by: IMRAN, event: "done" },
      start: "2027-08-22T03:30:00.000Z",
    },
    {
      ...{ ...PAID, id: "p-1", at: "2027-08-20T06:00:00.000Z", by: THEIRS, event: "paid", amount: 236_000 },
      ...{ method: "upi", reference: "MM-2027-0841", visit_type: "service" },
    },
    {
      ...{ ...VISIT, id: "booked v-1", at: "2027-08-19T11:40:00.000Z", by: THEIRS, event: "booked" },
      start: "2027-08-22T03:30:00.000Z",
    },
    {
      ...{ ...VISIT, id: "x-1", visit_id: "v-0", at: "2027-08-18T11:40:00.000Z", by: FARAH, event: "cancelled" },
      ...{ start: "2027-08-20T03:30:00.000Z", text: "They are travelling" },
    },
    {
      ...{ ...PAID, id: "r-1", at: "2027-08-02T07:45:00.000Z", by: FARAH, event: "refunded", amount: 50_000 },
      text: "The technician came late",
    },
    {
      ...{ ...PAID, id: "p-o", at: "2027-07-10T10:10:00.000Z", by: THEIRS, event: "paid", amount: 3_540_000 },
      ...{ method: "card", order: 7 },
    },
    { ...ORDER, id: "placed o-1", at: "2027-07-09T10:10:00.000Z", by: FARAH, event: "placed" },
    {
      ...{ id: "s-3", at: "2027-01-05T10:00:00.000Z", by: THEIRS, kind: "consent", purpose: "photos_own_record" },
      ...{ granted: false, state: "withdrawn", source: "app_profile" },
    },
    { ...STAGE, id: "fitted v-f", at: "2026-11-14T07:50:00.000Z", by: IMRAN, event: "fitted" },
    {
      ...{ id: "s-2", at: "2026-11-03T06:07:00.000Z", by: THEIRS, kind: "consent", purpose: "photos_marketing" },
      ...{ granted: false, state: "not_given", source: "site_booking" },
    },
    {
      ...{ id: "s-1", at: "2026-11-03T06:06:00.000Z", by: THEIRS, kind: "consent", purpose: "photos_own_record" },
      ...{ granted: true, state: "given", source: "site_booking" },
    },
    {
      ...{ ...STAGE, id: "l-1", at: "2026-11-03T06:00:00.000Z", by: THEIRS, event: "reached_us", source: "form" },
      ...{ channel: "meta_ads", campaign: "Gurgaon hair patch" },
    },
    { id: "y-1", at: "2026-11-01T15:42:00.000Z", by: THEIRS, kind: "try_on", stage: "crown", colour: "black" },
  ],
};

/** The ends of a visit and the kinds of money STORY has none of: a late fee, an order given back, and crores. */
export const MONEY_STORY: Timeline = {
  lines: [
    {
      ...{ ...PAID, id: "r-o", at: "2027-09-21T07:45:00.000Z", by: FARAH, event: "refunded", amount: 3_540_000 },
      ...{ order: 7, order_refunded: "late" },
    },
    { ...PAID, id: "p-f", at: "2027-09-21T06:45:00.000Z", by: THEIRS, event: "paid", amount: 50_000, late_fee: true },
    { ...PAID, id: "p-c", at: "2027-09-20T06:45:00.000Z", by: THEIRS, event: "paid", amount: 1_234_567_800 },
    { ...ORDER, id: "cancelled o-2", at: "2027-09-20T05:45:00.000Z", by: FARAH, event: "cancelled", number: 8 },
    ...(["partial", "not_home", "ended"] as const).map((event, nth) => ({
      ...{ ...VISIT, id: `ended ${event}`, at: `2027-09-1${String(9 - nth)}T06:45:00.000Z`, by: IMRAN, event },
      start: `2027-09-1${String(9 - nth)}T05:00:00.000Z`,
    })),
  ],
};

/** A lead's, called and to be called again. */
export const LEAD_STORY: Timeline = {
  lines: [
    {
      ...{ id: "k-3", at: "2027-09-21T12:40:00.000Z", by: NEHA, kind: "contact", way: "call", outcome: "no_answer" },
      text: null,
    },
    { id: "stands", at: "2027-09-21T12:40:00.000Z", by: NEHA, kind: "follow_up", due: "2027-09-22T07:30:00.000Z" },
    ...(["untagged", "tagged"] as const).map((event, nth) => ({
      ...{ ...STAGE, id: `tag ${String(nth)}`, by: NEHA, event, campaign: "Diwali offer" },
      at: `2027-09-20T12:${nth === 0 ? "50" : "45"}:00.000Z`,
    })),
    { ...STAGE, id: "lost 2", at: "2027-09-20T12:41:00.000Z", by: NEHA, event: "reopened" },
    {
      ...{ ...STAGE, id: "lost 1", at: "2027-09-19T12:41:00.000Z", by: NEHA, event: "lost", reason: "The price" },
      text: "Waiting for my bonus in March",
    },
    {
      ...{ id: "n-2", at: "2027-09-19T12:40:00.000Z", by: NEHA, kind: "note", in_chat: true },
      text: "Prefers Hindi.",
    },
    {
      ...{ ...STAGE, id: "l-2", at: "2027-09-18T12:34:00.000Z", by: THEIRS, event: "reached_us", source: "instagram" },
      channel: "organic_social",
    },
  ],
};

const CALL = { kind: "call", by: NOBODY, flow: "New lead", nth: 1, tries: 2, tries_most: 3 } as const;

/** What our assistant's calls came to: not confirmed, spoken to, asked for a person, asked to stop, nobody reached, and cut short. */
export const CALLS_STORY = {
  lines: [
    {
      ...{ ...CALL, id: "call-6", at: "2027-09-21T04:42:00.000Z", result: "not_confirmed", seconds: 0, text: null },
      found: [{ name: "Wants a demo", type: "yes_no", answer: null }],
    },
    {
      ...{ ...CALL, id: "call-1", at: "2027-09-20T04:42:00.000Z", result: "done", seconds: 108 },
      text: "Wants a demo on Saturday morning. Works on weekdays.",
      found: [
        { name: "Wants a demo", type: "yes_no", answer: true },
        { name: "Day that suits", type: "day", answer: "2027-09-25" },
        { name: "Asked about", type: "one_of", answer: null },
      ],
    },
    {
      ...{ ...CALL, id: "call-2", at: "2027-09-19T04:42:00.000Z", result: "asked_for_person", seconds: 41 },
      ...{ text: "Wants to ask someone about the price before a demo.", nth: 2 },
      found: [{ name: "Wants a demo", type: "yes_no", answer: null }],
    },
    {
      ...{ ...CALL, id: "call-3", at: "2027-09-18T04:42:00.000Z", result: "asked_not_to_be_called", seconds: 20 },
      ...{ text: "The person asked not to be called.", found: [] },
    },
    {
      ...{ ...CALL, id: "call-4", at: "2027-09-17T04:42:00.000Z", result: "no_answer", seconds: 0, text: null },
      ...{ tries: 3, found: [] },
    },
    {
      ...{ ...CALL, id: "call-5", at: "2027-09-16T04:42:00.000Z", result: "failed", seconds: 44, found: [] },
      text: "They answered, and the line dropped as we asked about a demo.",
    },
  ],
} satisfies Timeline;

const ASKED = { kind: "call_ask", flow: "New lead", nth: 1 } as const;

/** What came of each call to a number nobody had proved: turned down, not decided in time, proved while it waited, and agreed. */
export const CALL_ASKS_STORY = {
  lines: [
    { ...ASKED, id: "ask-1", at: "2027-09-21T04:52:00.000Z", by: NEHA, outcome: "dont_call", nth: 2 },
    { ...ASKED, id: "ask-2", at: "2027-09-20T09:30:00.000Z", by: NOBODY, outcome: "passed" },
    { ...ASKED, id: "ask-3", at: "2027-09-19T04:52:00.000Z", by: THEIRS, outcome: "proved" },
    { ...ASKED, id: "ask-4", at: "2027-09-18T04:52:00.000Z", by: NEHA, outcome: "call" },
  ],
} satisfies Timeline;

const MESSAGE = { kind: "message", by: NOBODY, flow: "New lead", called: null } as const;

/** What a flow sent a lead beside its call: one in its words, one ops wrote, and one sent before words were kept. */
export const MESSAGES_STORY = {
  lines: [
    {
      ...{ ...MESSAGE, id: "m-2", at: "2027-09-21T04:34:00.000Z", message: "fit_nudge" },
      text: "Pick a day for your free demo at home.",
    },
    ...CALLS_STORY.lines.filter(({ id }) => id === "call-4"),
    {
      ...{ ...MESSAGE, id: "m-3", at: "2027-09-17T04:02:00.000Z", message: "flow_message", called: "Pick another day" },
      text: "Sorry, that day went. Pick another for your demo.",
    },
    { ...MESSAGE, id: "m-1", at: "2027-09-16T04:06:00.000Z", message: "consultation_confirmation", text: null },
  ],
} satisfies Timeline;

export const SAID_ON_A_CALL: OpsReply<"/api/clients/{id}/calls/{call_id}/transcript"> = {
  voice: null,
  turns: [
    { who: "assistant", said: "Hello, am I speaking to Rohit?" },
    { who: "person", said: "Yes, who is this?" },
    { who: "assistant", said: "This is the assistant from Mane Man. You left us your number. Is now a good time?" },
  ],
};

/** A story of `count` notes, one a day back from yesterday. */
export const longStory = (count: number): Timeline => ({
  lines: Array.from({ length: count }, (_, nth) => ({
    ...{
      id: `n-${String(nth)}`,
      by: NEHA,
      kind: "note" as const,
      in_chat: false,
      text: `Note number ${String(nth + 1)}`,
    },
    at: new Date(Date.parse("2027-09-21T06:00:00.000Z") - nth * 86_400_000).toISOString(),
  })),
});

/** Tasks closed, each saying how it left and who cleared it; the last left before that was kept. */
export const TASKS_CLOSED_STORY: Timeline = {
  lines: [
    {
      ...{ ...TASK, id: "closed t-4", at: "2027-09-22T03:45:00.000Z", event: "closed", opened_at: SPAN },
      ...{ by: FARAH, group: "recall_call", how: "call_logged" },
    },
    {
      ...{ ...TASK, id: "closed t-3", at: "2027-09-21T06:30:00.000Z", event: "closed", opened_at: SPAN },
      how: "lapsed",
    },
    {
      ...{ ...TASK, id: "closed t-2", at: "2027-09-21T05:30:00.000Z", event: "closed", opened_at: SPAN },
      ...{ by: THEIRS, group: "payment_owed", how: "payment_recorded" },
    },
    {
      ...{ ...TASK, id: "closed t-1", at: "2027-09-21T04:30:00.000Z", event: "closed", opened_at: SPAN },
      ...{ by: NEHA, how: "closed", reason: "Wrong number" },
    },
    { ...TASK, id: "closed t-0", at: "2027-09-20T10:35:00.000Z", event: "closed", opened_at: SPAN },
  ],
};

/** The tasks our assistant's calls left: one of each kind closed, and one still open. */
export const CALL_TASKS_STORY: Timeline = {
  lines: [
    {
      ...{ ...TASK, id: "opened a-3", at: "2027-09-22T03:45:00.000Z", event: "opened", group: "asked_for_person" },
      opened_at: "2027-09-22T03:45:00.000Z",
    },
    {
      ...{ ...TASK, id: "closed a-2", at: "2027-09-21T06:30:00.000Z", event: "closed", opened_at: SPAN },
      ...{ by: NEHA, group: "call_not_known", how: "call_logged" },
    },
    {
      ...{ ...TASK, id: "closed a-1", at: "2027-09-21T05:30:00.000Z", event: "closed", opened_at: SPAN },
      ...{ by: FARAH, group: "asked_for_person", how: "call_logged" },
    },
    { ...TASK, id: "opened a-2", at: SPAN, event: "opened", group: "call_not_known", opened_at: SPAN },
    { ...TASK, id: "opened a-1", at: SPAN, event: "opened", group: "asked_for_person", opened_at: SPAN },
  ],
};
