// The Cohorts page's words (docs/posthog/DESIGN.md). No design draws it; every word here is ours.

import { quantity } from "@maneman/web-kit/figures";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import type { CohortStatus } from "@rules/policy/lead-groups.ts";
import { FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";

const statuses = {
  booked: "Booked",
  contacted: "Contacted",
  not_contacted: "Not contacted",
  dont_contact: "Don’t contact",
  lost: "Lost",
} as const satisfies Record<CohortStatus, string>;

const inLine = (words: string) => words.charAt(0).toLowerCase() + words.slice(1);

/** "6 not contacted", as a cohort's key and its total say it. */
const standing = (count: number, status: CohortStatus) =>
  keptWhole(`${quantity(count)} ${inLine(statuses[status]).replaceAll(" ", "\u00a0")}`);

const share = (part: number, whole: number) => keptWhole(`${String(Math.round((part / whole) * 100))}%`);

export const cohorts = {
  /** The days both tables count the people who joined in. */
  joined: "Joined",
  anyDay: "Any join date",
  /** Where each person stands: on a cohort's bar, its list's choices and each person's own line. */
  status: "Status",
  statuses,
  standing,
  share,
  /** Beneath a drawer's title: "16 came · joined last 30 days". */
  sub: (who: string | null, days: string) => (who === null ? days : dotted(who, inLine(days))),
  /** The people who reached us, each in the one cohort that says how far they got. */
  leads: {
    title: "Not booked yet",
    /** Beside the page's title: the people in them. */
    count: (count: number) => keptWhole(count === 1 ? "1 lead" : `${quantity(count)} leads`),
    columns: { name: "Cohort", notBooked: "Not booked", came: "Who came", booked: "Booked" },
    total: "Total",
    nobody: "Nobody",
    came: (count: number) => keptWhole(`${quantity(count)} came`),
    cameBefore: (count: number, before: number) => keptWhole(`${quantity(count)} came, ${quantity(before)} before`),
    /** Beneath a share who booked, the same of the days before. */
    before: (booked: number, came: number) =>
      keptWhole(came === 0 ? "None came before" : `Before:\u00a0${share(booked, came)}`),
    /** Beneath the table: which days "before" is, and the day its people are counted as they stood on. */
    daysBefore: (days: number, [from, to]: readonly [string, string], stoodOn: string) =>
      keptWhole(
        `Before is the ${quantity(days)} days from ${from} to ${to}, counted as it stood on ${stoodOn}, so both had as long to book.`,
      ),
    dayBefore: (day: string, stoodOn: string | null) =>
      keptWhole(
        `Before is ${day}, counted as it stood ${stoodOn === null ? "that day" : `on ${stoodOn}`}, so both had as long to book.`,
      ),
    keptSince: (day: string) =>
      keptWhole(
        `We have kept how far each person got since ${day}, so each cohort compares once both periods are after it.`,
      ),
    lost: (count: number) =>
      keptWhole(`${quantity(count)} marked lost ${count === 1 ? "is" : "are"} in those who came, not in Not booked.`),
    find: "Find a lead",
    none: "No one in it.",
    person: "Lead",
    /** The call list's heads: a pincode stands for the city of someone in none of ours. */
    calls: { name: "Lead", mobile: "Number", city: "Place" },
    /** They have no visit or quote yet: a call may only be about what they asked us. */
    rule: "Call only about their own enquiry. Never a sales pitch.",
  },
  /** The cohorts built in PostHog, beneath. */
  title: "From PostHog",
  find: "Find a cohort",
  open: (name: string) => keptWhole(`Open ${name}`),
  /** The head of a row's buttons, read aloud. */
  actions: "Actions",
  /** A figure that opens its cohort's list on the people it counts. */
  openOn: (figure: string, name: string) => `${figure}, ${name}`,
  columns: { name: "Cohort", members: "Clients", notContacted: statuses.not_contacted, since: "Booked or paid since" },
  differs: (theirs: number, ours: number) => keptWhole(`PostHog has ${quantity(theirs)}, we have ${quantity(ours)}`),
  since: (done: number, been: number) => keptWhole(`${quantity(done)} of ${quantity(been)}, ${share(done, been)}`),
  /** Beneath its table: what "since" is, and when PostHog was last read. */
  foot: (updated: string | null) =>
    keptWhole(`Since they came into the cohort.${updated === null ? "" : ` Updated ${updated}.`}`),
  members: {
    find: "Find a client",
    none: "No clients in it.",
    person: "Client",
    count: (count: number) => keptWhole(count === 1 ? "1 client" : `${quantity(count)} clients`),
  },
  /** A cohort's people, of either kind. */
  people: {
    list: "People",
    notBooked: "Not booked",
    all: "All",
    cohort: "Cohort",
    city: "City",
    stage: "Stage",
    last: "Last contact",
    source: "Source",
    joined: "Joined",
    joinedOn: (day: string) => keptWhole(`Joined ${day}`),
    reachBy: "Reach by",
    reach: { whatsapp: "WhatsApp", call: "Call" },
  },
  /** Whom a message or the call list is for: those nobody has contacted, those someone has, or both. */
  whom: { send: "Send to", call: "Call", both: "Both" },
  /** A WhatsApp message to the members who take one (docs/decisions/0367-messaging-a-cohort.md). */
  send: {
    open: "Send WhatsApp message",
    openFor: (name: string) => `Send WhatsApp message: ${name}`,
    legend: "Message",
    question: "Send this cohort a WhatsApp message?",
    /** The same of those nobody has contacted, whichever cohort each is in. */
    questionAcross: "Send them a WhatsApp message?",
    /** The check's line: "4 of 12 will get it; 8 to call."; "No one will get it." */
    reach: (sending: number, members: number, toCall: number) => {
      const getting = sending === 0 ? "No one" : `${quantity(sending)} of ${quantity(members)}`;
      return keptWhole(`${getting} will get it${toCall === 0 ? "" : `; ${quantity(toCall)} to call`}.`);
    },
    /** Those held back, as they were sent it within the gap Settings › Growth › Cohorts sets, if WhatsApp refused it too. */
    hadIt: (count: number) => keptWhole(`${quantity(count)} ${count === 1 ? "was" : "were"} sent it already.`),
    done: (sent: number) => keptWhole(sent === 1 ? "1 message sent." : `${quantity(sent)} messages sent.`),
    errors: {
      not_permitted: NOT_PERMITTED,
      not_found: "This cohort is no longer in the console.",
      template_awaiting: "WhatsApp hasn’t approved this message yet.",
      nobody_to_send: "No one is left to send it to.",
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /** The members to call instead: only about their own visit, quote or problem (India's telemarketing rules). */
  calls: {
    open: "Call list",
    openFor: (name: string) => `Call list: ${name}`,
    rule: "Call only about their own visit, quote or problem. Never a sales pitch.",
    /** Calling someone who has given us no name. */
    call: (mobile: string) => keptWhole(`Call ${mobile}`),
    none: "No one to call.",
    columns: { name: "Client", mobile: "Number", city: "City" },
  },
} as const;
