// The Cohorts page's words (docs/posthog/DESIGN.md). No design draws it; every word here is ours.

import { quantity } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";

export const cohorts = {
  /** The people who reached us and have not booked, each in the one cohort that says how far they got. */
  leads: {
    title: "Not booked yet",
    /** Beside the page's title: the people in them. */
    count: (count: number) => keptWhole(count === 1 ? "1 lead" : `${quantity(count)} leads`),
    columns: { name: "Cohort", leads: "Leads", joined: "Joined today", newest: "Newest" },
    find: "Find a lead",
    none: "No one in it now.",
    people: { name: "Lead", source: "Source", when: "When", reach: "Reach by" },
    /** The call list's heads: a pincode stands for the city of someone in none of ours. */
    calls: { name: "Lead", mobile: "Number", city: "Place" },
    /** They have no visit or quote yet: a call may only be about what they asked us. */
    rule: "Call only about their own enquiry. Never a sales pitch.",
  },
  /** Someone in a cohort who has given us no name, and whose number is someone else's now. */
  unknown: "No name or number",
  /** The cohorts built in PostHog, beneath. */
  title: "From PostHog",
  find: "Find a cohort",
  open: (name: string) => keptWhole(`Open ${name}`),
  columns: {
    name: "Cohort",
    members: "Clients",
    joined: "Joined today",
    posthog: "In PostHog",
    synced: "Updated",
  },
  members: {
    find: "Find a client",
    none: "No clients in it now.",
    columns: { name: "Client", city: "City", stage: "Stage", joined: "Joined", reach: "Reach by" },
    reach: { whatsapp: "WhatsApp", call: "Call", none: "Don’t contact" },
  },
  /** A WhatsApp message to the members who take one (docs/decisions/0367-messaging-a-cohort.md). */
  send: {
    open: "Send WhatsApp message",
    legend: "Message",
    question: "Send this cohort a WhatsApp message?",
    /** The check's line: "4 of 12 will get it; 8 to call."; "No one will get it." */
    reach: (sending: number, members: number, toCall: number) => {
      const getting = sending === 0 ? "No one" : `${quantity(sending)} of ${quantity(members)}`;
      return keptWhole(`${getting} will get it${toCall === 0 ? "" : `; ${quantity(toCall)} to call`}.`);
    },
    /** Those held back, as they had it within the gap Settings › Growth › Cohorts sets. */
    hadIt: (count: number) => keptWhole(`${quantity(count)} had it already.`),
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
    rule: "Call only about their own visit, quote or problem. Never a sales pitch.",
    /** Calling someone who has given us no name. */
    call: (mobile: string) => keptWhole(`Call ${mobile}`),
    none: "No one to call.",
    columns: { name: "Client", mobile: "Number", city: "City" },
  },
} as const;
