// Leads, whom Growth follow up until their first fit (docs/decisions/0413-leads-for-growth.md): the page that lists them,
// a contact logged, one lost, and the Follow-up tab on a lead's page.

import { quantity } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { ASKED_NOT, changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { currentPatch } from "./current-patch.ts";

/** What every change to a lead is refused with, beside its own boxes. */
const REFUSED = {
  invalid_request: "Check the fields marked.",
  not_found: changed("They’re not a lead any more."),
  not_permitted: NOT_PERMITTED,
  offline: OFFLINE,
  unconfirmed: UNCONFIRMED,
  unknown: FAILED,
};

/** Why one is lost: its boxes, on the contact's form and on its own. */
const LOST_REFUSED = {
  reason: "Pick why.",
  objection: "Keep it under 200 characters.",
  try_on: "Pick a day after today.",
};

export const leads = {
  title: "Leads",
  /** Beside the title: "42 open · 9 to contact today". */
  sub: (open: number, due: number) => keptWhole(`${quantity(open)} open · ${quantity(due)} to contact today`),
  narrow: "Narrow the leads",
  search: "Name or number",
  /** What the row holding the search is for. */
  find: "Find a lead",
  view: "Show",
  steps: {
    open: "All open",
    new: "New",
    trying: "Trying to reach",
    talking: "In touch",
    booked: "Visit booked",
    deciding: "Deciding",
    lost: "Lost",
  },
  /** Where one with a visit booked stands, by the visit. */
  booked: { consultation: "Demo booked", first_fit: "First fit booked", other: "Visit booked" },
  filters: {
    city: "City",
    allCities: "All cities",
    source: "Source",
    allSources: "All sources",
    owner: "Owner",
    anyOwner: "Any owner",
    nobody: "Nobody yet",
    patch: "Hair patch now",
    anyPatch: "Any hair patch",
    patches: { wears: "Wears a hair patch", none: "No hair patch", not_asked: "Not asked" },
    followUp: "Follow-up",
    anyFollowUp: "Any follow-up",
    followUps: { due: "Due today", overdue: "Overdue", none: "No follow-up" },
  },
  columns: {
    lead: "Lead",
    city: "City",
    source: "Source",
    patch: "Hair patch now",
    step: "Step",
    last: "Last contact",
    next: "Follow-up",
    owner: "Owner",
    why: "Why",
    words: "In their words",
    lostOn: "Lost on",
    again: "Try again",
    actions: "Actions",
  },
  /** Beneath the patch they wear: "Ends Jan 2027". */
  ends: (month: string) => keptWhole(`Ends\u00a0${month}`),
  /** The two on one line, where the patch has no column of its own. */
  kindEnds: (kind: string, month: string) => keptWhole(`${kind}, ends ${month}`),
  tries: (count: number) => keptWhole(count === 1 ? "1 try" : `${quantity(count)} tries`),
  never: "Not contacted yet",
  wrote: "They wrote",
  replied: "We replied",
  days: { today: "Today", yesterday: "Yesterday", tomorrow: "Tomorrow" },
  /** Beneath a follow-up's time, why it is due where nobody set it. */
  why: {
    new: "First call",
    again: "Left their details again",
    reply: "Answer them",
    patch_ending: "Hair patch ending soon",
    try_again: "Try again",
  },
  /** One who asked not to be contacted, in the column that says when we try them again, and where nothing else does. */
  askedNot: "Asked us not to",
  neverContact: ASKED_NOT,
  /** Beside the step: nobody has shown the number to be theirs, and another record may be them. */
  numberUnchecked: "Number not checked",
  sameAs: "Possibly the same person",
  none: "No leads match.",
  /** Before the first lead comes. */
  noneYet: "No leads yet.",
  /** Where every lead is lost or fitted, and nothing narrows the list. */
  noneOpen: "No open leads.",
  log: {
    open: "Log a contact",
    title: (name: string) => keptWhole(`Contact with ${name}`),
    how: "How",
    ways: { call: "Call", whatsapp: "WhatsApp", met: "In person" },
    what: "What happened",
    outcomes: {
      spoke: "Spoke to them",
      later: "Asked to be called later",
      no_answer: "No answer",
      wrong: "Wrong number",
      not_interested: "Not interested",
    },
    /** A contact after how it was made, as a row has room for: "Call, no answer". */
    after: {
      spoke: "spoke to them",
      later: "asked for time",
      no_answer: "no answer",
      wrong: "wrong number",
      not_interested: "not interested",
    },
    tried: (count: number) =>
      keptWhole(count === 1 ? "1 call unanswered so far." : `${quantity(count)} calls unanswered so far.`),
    wears: "Wearing a hair patch now?",
    yes: "Yes",
    no: "No",
    city: "City",
    choose: "Choose",
    elsewhere: "Somewhere else",
    note: "Note",
    followUp: "Follow up on",
    time: "At",
    save: "Save",
    saving: "Saving…",
    saved: "Contact logged.",
    errors: {
      ...REFUSED,
      superseded: changed("Someone marked them lost first."),
      note: "Keep it under 1,000 characters.",
      follow_up_at: "Pick a later time, within a year.",
      // The day or the time, where the other is given.
      day: "Pick a day and a time, or clear both.",
      time: "Pick a day and a time, or clear both.",
      city: "Pick a city.",
      // Each by its box's own name, of whichever part of the contact: "patch.kind", "lost.try_on".
      kind: currentPatch.errors.kind,
      fitted_month: currentPatch.errors.fitted_month,
      ends_month: currentPatch.errors.ends_month,
      ...LOST_REFUSED,
      lost: LOST_REFUSED.reason,
    },
  },
  lost: {
    open: "Mark lost",
    title: (name: string) => keptWhole(`Mark ${name} lost`),
    reason: "Why",
    objection: "In their words",
    again: "Try again on",
    againHint: "They come back to Leads that day. Leave it empty to let them go.",
    never: "They asked us not to contact them again",
    save: "Mark lost",
    saving: "Saving…",
    saved: "Marked lost.",
    reopen: "Reopen",
    reopenLabel: (name: string) => keptWhole(`Reopen ${name}`),
    reopening: "Reopening…",
    reopened: "Back with the open leads.",
    errors: { ...REFUSED, ...LOST_REFUSED, lost_reason: LOST_REFUSED.reason, lost_objection: LOST_REFUSED.objection },
  },
  page: {
    title: "Follow-up",
    /** Where one lost reads in place of a follow-up. */
    lostOn: "Lost on",
    owner: { none: "Nobody yet", errors: { ...REFUSED, email: "They’re not in Growth any more." } },
    noFollowUp: "None set",
    contacts: "Contacts",
    /** The first line of the log, what is to come: "Neha to call", or "Neha to answer" one who wrote. */
    toCome: (who: string, why: "reply" | null) => keptWhole(`${who} to ${why === null ? "call" : "answer"}`),
    someone: "Someone",
    noted: "Note in the chat",
    lost: (reason: string) => keptWhole(`Lost · ${reason}`),
    wrote: { whatsapp: "Wrote on WhatsApp", instagram: "Wrote on Instagram" },
    replied: { whatsapp: "Replied on WhatsApp", instagram: "Replied on Instagram" },
    /** How they first reached us. */
    reached: {
      form: "Left their details on the site",
      tryon: "Tried a look on",
      waitlist: "Joined the waitlist",
      whatsapp: "First wrote on WhatsApp",
      phone: "Called us",
      instagram: "First wrote on Instagram",
    },
    more: "Earlier messages are in Messages.",
    nothing: "Nothing yet.",
  },
} as const;
