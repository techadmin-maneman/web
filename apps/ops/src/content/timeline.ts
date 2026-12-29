// A person's Timeline, the first tab of their page (docs/decisions/0422-one-profile-one-timeline.md). It is
// loaded as the tab opens, or a chat, which says of a call to us what the Timeline does. What a contact, a consent, a task and how they reached us are called is in those
// pages' own words (./leads.ts, ./clients.ts, ./tasks.ts).

import { lengthShort } from "@maneman/web-kit/visit-length";
import { patchSize, quantity } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { HUNG_UP, type AskOutcome, type ToldResult } from "@rules/policy/calls.ts";
import type { Passed, ResultToUs } from "@rules/policy/calls-to-us.ts";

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

/** What came of a call they made to us, as far as its words turn on it. */
export interface CameToUs {
  readonly result: ResultToUs;
  readonly seconds: number;
  readonly passed: Passed | null;
  readonly told_problem: boolean;
  readonly new_lead: boolean;
  /** The tasks it left Care; not given where only the call itself is read, as in a review. */
  readonly led_to?: readonly { readonly group: string }[];
  /** The visit it booked or moved; not given in the same place. */
  readonly visit?: { readonly did: "booked" | "moved" } | null;
}

/** What came of a visit asked for on a call: on the call's line, and in its drawer. */
const OF_VISIT = {
  told_booked: { line: "told a demo is booked, and it isn’t", badge: "Demo not booked" },
  told_moved: { line: "told a visit is moved, and it isn’t", badge: "Visit not moved" },
  booked: { line: "booked a demo", badge: "Booked a demo" },
  moved: { line: "moved a visit", badge: "Moved a visit" },
};

/**
 * Which of them a call's words say: what they were told is so and is not, over all but a stop; then a problem they told
 * us of, which has words of its own; then what was booked or moved. Null for none.
 */
function ofVisit({ result, told_problem, led_to = [], visit = null }: CameToUs): keyof typeof OF_VISIT | null {
  if (result === "asked_not_to_be_called") return null;
  for (const told of ["told_booked", "told_moved"] as const)
    if (led_to.some(({ group }) => group === told)) return told;
  return told_problem ? null : (visit?.did ?? null);
}

/** What a call to us was about; null where they only talked, or are new and to be called back, as every new lead is. */
function toUs({ result, seconds, told_problem, new_lead }: CameToUs): string | null {
  if (result === HUNG_UP) return "Hung up";
  // Whatever else they said: nobody is to call them about it.
  if (result === "asked_not_to_be_called") return RESULTS[result];
  if (told_problem) return "Told us of a problem";
  if (result === "failed" && seconds > 0) return "Result not known";
  return result === "done" || (new_lead && result === "call_later") ? null : RESULTS[result];
}

/** Whether Care took it, and nothing it says of itself comes before that. */
const isWithCare = ({ result, passed, told_problem }: CameToUs): boolean =>
  passed === "taken" && !told_problem && ![HUNG_UP, "asked_not_to_be_called", "failed"].includes(result);

const STOPPED = "Asked us not to call again. Calls and offers have stopped.";
const TOLD: ReadonlySet<string> = new Set(["told_booked", "told_moved"]);

interface NotedToUs extends Pick<CameToUs, "result" | "passed"> {
  readonly text: string | null;
  readonly led_to: readonly { readonly group: string }[];
}

const inLine = (words: string): string => `${words.charAt(0).toLowerCase()}${words.slice(1)}`;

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
    what: (result: ToldResult, seconds: number) => `Assistant’s call, ${inLine(cameTo(result, seconds))}`,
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
    stopped: STOPPED,
    found: "What we found out",
    answers: { yes: "Yes", no: "No", notKnown: "Not known" },
    transcript: "Transcript",
    assistant: "Assistant",
  },
  /** A call they made to us, and the drawer it opens. */
  callToUs: {
    what: (call: CameToUs) => {
      const came = ofVisit(call);
      if (came !== null) return `Called us, ${OF_VISIT[came].line}`;
      const about = toUs(call);
      return about === null ? "Called us" : `Called us, ${inLine(about)}`;
    },
    newLead: "New lead",
    title: "Call to us",
    ofVisit,
    cameTo: (call: CameToUs) => {
      const came = ofVisit(call);
      if (came !== null) return OF_VISIT[came].badge;
      return isWithCare(call) ? "Passed to Care" : (toUs(call) ?? (call.new_lead ? "New lead" : RESULTS.done));
    },
    /**
     * The call in a line or two, and that Care took it; one that asked us to stop, in our own words. One that left Care a
     * task has stopped nothing, but for what they were told late: that is theirs to ask about.
     */
    note: ({ result, text, passed, led_to }: NotedToUs) => {
      if (result === "asked_not_to_be_called" && led_to.every(({ group }) => TOLD.has(group))) return STOPPED;
      const said = (text ?? "").trim();
      if (passed !== "taken") return said;
      const whole = said === "" || /[.!?।]$/.test(said) ? said : `${said}.`;
      return `${whole} Passed to Care, who took the call.`.trim();
    },
    ledTo: "Led to",
    task: (name: string) => `Task, ${name}`,
    visit: (type: string, when: string) => `${type}, ${when}`,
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
