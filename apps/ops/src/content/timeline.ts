// A person's Timeline, the first tab of their page (docs/decisions/0422-one-profile-one-timeline.md). Only that tab
// reads it, loaded when the tab opens. What a contact, a consent, a task and how they reached us are called is in those
// pages' own words (./leads.ts, ./clients.ts, ./tasks.ts).

import { lengthShort } from "@maneman/web-kit/visit-length";
import { patchSize, quantity } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import type { AskOutcome, ToldResult } from "@rules/policy/calls.ts";

/** What a call of the assistant's came to. */
const RESULTS: Readonly<Record<ToldResult, string>> = {
  done: "Spoke to them",
  asked_for_person: "Asked for a person",
  asked_not_to_be_called: "Asked not to be called",
  call_later: "Asked to be called later",
  wrong_number: "Wrong number",
  no_answer: "No answer",
  busy: "Busy",
  voicemail: "Went to voicemail",
  failed: "Couldn’t connect",
  not_confirmed: "Not confirmed",
};

/** One somebody answered did connect, whatever is not known of it. */
const cameTo = (result: ToldResult, seconds: number): string =>
  result === "failed" && seconds > 0 ? "Answered, result not known" : RESULTS[result];

/** Which of its flow's calls one was. */
const NTH = ["First call", "Second call", "Third call", "Fourth call", "Fifth call"];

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
  /** A day within a line: "Follow-up set for today, 11:00 am". */
  inLine: { yesterday: "yesterday", today: "today", tomorrow: "tomorrow" },
  contact: (way: string, outcome: string) => `${way}, ${outcome}`,
  /** A call the assistant made, and the drawer it opens. */
  call: {
    what: (result: ToldResult, seconds: number) => {
      const came = cameTo(result, seconds);
      return `Assistant’s call, ${came.charAt(0).toLowerCase()}${came.slice(1)}`;
    },
    title: "Call by the assistant",
    rows: { result: "Result", flow: "Flow", when: "When", length: "Length", tries: "Tries", note: "Note" },
    cameTo,
    step: (flow: string, nth: number) => `${flow}, ${NTH[nth - 1] ?? `Call ${String(nth)}`}`,
    length: (seconds: number) => {
      const minutes = Math.floor(seconds / 60);
      const rest = seconds % 60;
      if (minutes === 0) return keptWhole(`${String(rest)} sec`);
      return keptWhole(rest === 0 ? lengthShort(minutes) : `${lengthShort(minutes)} ${String(rest)} sec`);
    },
    tries: (tries: number, most: number) => keptWhole(`${String(tries)} of ${String(most)}`),
    stopped: "Asked us not to call again. Calls and messages have stopped.",
    found: "What we found out",
    answers: { yes: "Yes", no: "No", notKnown: "Not known" },
    transcript: "Transcript",
    assistant: "Assistant",
  },
  /** What came of a call to a number nobody had proved. */
  callAsk: {
    call: "Call agreed, number not\u00a0proved",
    dont_call: "Call turned down, number not\u00a0proved",
    passed: "Not called, nobody decided in time",
    proved: "Number proved, so the call went",
  } satisfies Readonly<Record<AskOutcome, string>>,
  /** A message one of our flows sent. */
  message: (name: string) => `WhatsApp, ${name}`,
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
  /** A visit by its kind, and the time it was for: "Service visit moved to Sat 25 Sep, 9:00 am". */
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
    /** Length by width: "Mane Man Essential 10 × 8 in". */
    what: (product: string, length: number, width: number) => keptWhole(`${product} ${patchSize(length, width)}`),
  },
  tryOn: "Try-on made",
  consent: {
    given: (purpose: string) => `${purpose}: given`,
    not_given: (purpose: string) => `${purpose}: not given`,
    withdrawn: (purpose: string) => `${purpose}: withdrawn`,
  },
  note: "Note",
} as const;
