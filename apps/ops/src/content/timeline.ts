// A person's Timeline, the first tab of their page (docs/decisions/0422-one-profile-one-timeline.md). Only that tab
// reads it, loaded when the tab opens. What a contact, a consent, a task and how they reached us are called is in those
// pages' own words (./leads.ts, ./clients.ts, ./tasks.ts).

import { quantity } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";

const CHAT = { whatsapp: "Chat on WhatsApp", instagram: "Chat on Instagram" };

export const timeline = {
  title: "Timeline",
  /** What the row of filters is for, read aloud. */
  show: "Show",
  kinds: {
    all: "Everything",
    contact: "Contacts",
    stage: "Stages",
    chat: "Chats",
    task: "Tasks",
    visit: "Visits",
    payment: "Payments",
    order: "Custom orders",
    try_on: "Try-ons",
    consent: "Consents",
    note: "Notes",
  },
  nothing: "Nothing yet.",
  earlier: "Show earlier",
  days: { today: "Today", yesterday: "Yesterday" },
  /** A day within a line: "Follow-up set for today, 11 am". */
  inLine: { yesterday: "yesterday", today: "today", tomorrow: "tomorrow" },
  contact: (way: string, outcome: string) => `${way}, ${outcome}`,
  followUp: (when: string | null) => (when === null ? "Follow-up set" : keptWhole(`Follow-up set for ${when}`)),
  stages: {
    fitted: "Now a client, fitted",
    lost: (why: string | null) => (why === null ? "Marked lost" : `Marked lost: ${why}`),
    reopened: "Reopened",
    tagged: (link: string | null) => keptWhole(`Tagged to ${link ?? "a campaign link"}`),
    untagged: (link: string | null) => keptWhole(`Tag to ${link ?? "a campaign link"} taken off`),
  },
  chat: (on: keyof typeof CHAT, messages: number) =>
    keptWhole(`${CHAT[on]}, ${messages === 1 ? "1 message" : `${quantity(messages)} messages`}`),
  task: {
    opened: (what: string) => `Task opened: ${what}`,
    closed: (what: string) => `Task closed: ${what}`,
    openedAt: (when: string) => keptWhole(`Opened ${when}`),
  },
  /** A visit by its kind, and the time it was for: "Service visit moved to Sat 25 Sep, 9 am". */
  visit: {
    booked: (type: string, when: string) => keptWhole(`${type} booked for ${when}`),
    moved: (type: string, when: string) => keptWhole(`${type} moved to ${when}`),
    cancelled: (type: string) => `${type} cancelled`,
    done: (type: string) => `${type} done`,
    partial: (type: string) => `${type} partly done`,
    not_home: (type: string) => `${type}: not home`,
    ended: (type: string) => `${type} not done`,
    was: (when: string) => keptWhole(`Was ${when}`),
  },
  payment: {
    paid: (amount: string, method: string | null) =>
      keptWhole(`${amount} paid${method === null ? "" : ` by ${method}`}`),
    refunded: (amount: string) => keptWhole(`${amount} refunded`),
    methods: {
      upi: "UPI",
      card: "card",
      netbanking: "net banking",
      wallet: "wallet",
      emi: "EMI",
      paylater: "pay later",
    } as Readonly<Record<string, string | undefined>>,
  },
  order: {
    placed: "Custom order placed",
    cancelled: "Custom order cancelled",
    /** Length by width: "Mane Man Essential 10×8 in". */
    what: (product: string, length: number, width: number) =>
      keptWhole(`${product} ${String(length)}×${String(width)} in`),
  },
  tryOn: "Try-on made",
  consent: {
    given: (purpose: string) => `${purpose}: given`,
    not_given: (purpose: string) => `${purpose}: not given`,
    withdrawn: (purpose: string) => `${purpose}: withdrawn`,
  },
  note: "Note",
} as const;
