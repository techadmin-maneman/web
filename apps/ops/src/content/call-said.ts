// What a call's drawer says that a message's does not (./said.ts has what they share): its kind, its tries, and what a
// test of it came to.

import { FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { said } from "./said.ts";

/** An answer by its name, and the choice of it that is missing; null where the whole answer is. */
export interface Lost {
  readonly answer: string;
  readonly choice: string | null;
}
const quoted = (names: readonly string[]): string => [...new Set(names)].map((name) => `“${name}”`).join(" or ");
/** What a kind has not of what is asked: an answer, or a choice of one. */
export function doesntFind(kind: string, lost: readonly Lost[]): string {
  const answers = lost.flatMap(({ answer, choice }) => (choice === null ? [answer] : []));
  const choices = Map.groupBy(
    lost.filter(({ choice }) => choice !== null),
    ({ answer }) => answer,
  );
  const said = [...choices].map(
    ([answer, all]) => `has no choice ${quoted(all.map(({ choice }) => choice ?? ""))} in “${answer}”`,
  );
  return `${kind} ${[...(answers.length > 0 ? [`doesn’t find out ${quoted(answers)}`] : []), ...said].join(", and ")}.`;
}

export const callSaid = {
  off: "Calls are off, so nobody is called.",
  /** Where a call's new words stand, at the top of its drawer. */
  notes: {
    draft: "Clients hear the old words until these are approved and the flow is published.",
    approved: "Clients hear the old words until the flow is published.",
    /** For a call nobody has had yet. */
    first: "Nobody hears these until they are approved and the flow is published.",
    firstApproved: "Nobody hears these until the flow is published.",
  },
  discard: {
    body: "In English and Hindi. Clients go on hearing the old ones.",
    /** Where approved ones wait to be published under them. */
    bodyWaiting: "In English and Hindi. The ones approved before them stay.",
    late: "These words were published first, so clients hear them now. The words before are in History.",
  },
  back: (hasNewer: boolean) =>
    `In English and Hindi, once the flow is published. They are approved already.${
      hasNewer ? " The new words go too." : ""
    }`,
  /** What a version found out, its tries or how late it went, under its words in History: answers on lines of their own. */
  past: (part: string, says: readonly string[], areAnswers: boolean) =>
    `${part}:${areAnswers ? "\n" : " "}${says.join("\n")}`,
  /** Its kind, which has what it finds out and what it is told (./call-kinds.ts). */
  kind: {
    label: "Kind of call",
    none: "Not chosen",
    /** Where there is none to choose, with the way to where one is approved. */
    unapproved: "No kind of call is approved yet",
    notes: {
      none: "Choose the kind of call. The flow can’t be published until then.",
      /** `upTo` is how long; null for a length that is a setting's. */
      waits: (kind: string, upTo: string | null) =>
        `${kind} is getting ready. Calls wait for it${upTo === null ? "" : `, up to ${upTo}`}.`,
      /** `before` is the kind to go back to, where the call had one that finds them all out. */
      lost: (kind: string, answers: readonly Lost[], branches: number, before: string | null) =>
        `${doesntFind(kind, answers)} Change the ${branches === 1 ? "branch that asks" : "branches that ask"} ${
          answers.length === 1 ? "it" : "them"
        }${before === null ? "." : `, or go back to ${before}.`}`,
      /** The same in the branch's own drawer. */
      lostHere: (kind: string, answers: readonly Lost[]) =>
        `${doesntFind(kind, answers)} Change this branch, or the call’s kind.`,
    },
  },
  finds: { title: "To find out", nothing: "Nothing", isNew: "New" },
  told: "What it is told",
  tries: {
    label: "Tries",
    atMost: "at most",
    apart: "Hours apart",
    hoursApart: "hours apart",
    notTries: (most: number) => `From 1 to ${String(most)} tries.`,
    notApart: (most: number) => `From 1 to ${String(most)} hours apart.`,
    value: (tries: number, apart: number) =>
      tries === 1 ? "1 at most" : `${String(tries)} at most, ${String(apart)} ${apart === 1 ? "hour" : "hours"} apart`,
  },
  /** How long after it is due the call may still go. */
  late: {
    label: "How late",
    day: "a day",
    value: (amount: string) => `Up to ${amount} later`,
    /** For a length that is a setting's. */
    set: "As set in Settings",
  },
  /** A test of the words on one of the team, by their first name. */
  test: {
    calling: (who: string) => `Calling ${who}. Pick up to hear it.`,
    again: "Send again",
    errors: (who: string) => ({
      to: "They have no mobile now. Choose someone else.",
      number_in_use: "That’s a client’s mobile now. Choose someone else.",
      not_ready: `${who}’s mobile isn’t on the list for test calls.`,
      unavailable: "Calls aren’t switched on yet.",
      not_changeable: "These words can’t be changed.",
      not_permitted: NOT_PERMITTED,
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    }),
  },
  errors: {
    kind: "Choose the kind of call.",
    gone: "That kind isn’t there now. Choose another.",
    empty: "Enter the words.",
    holes: "Say only {first name}, and nothing else in braces.",
    price: "Take the price out.",
    visits: "Take the visit count out.",
    placeholder: "No placeholder text.",
    length: "Too long for a call.",
    hair_system: "Call it a hair patch.",
    link: "Take the link, number or address out.",
    language: "Keep the English in English and the Hindi in Hindi.",
    line_break: "Keep it on one line.",
    hi: "Write the Hindi before these can be approved.",
    flow: "The flow asks after an answer these don’t find out. Change the flow first.",
    held: "The flow can’t take these: part of it is locked, or it’s too long.",
    draft: "Something else in the flow has to be put right first.",
    superseded: said.errors.superseded,
    not_changeable: "These words can’t be changed.",
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
} as const;
