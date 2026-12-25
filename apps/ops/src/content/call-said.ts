// What a call's drawer says that a message's does not (./said.ts has what they share): what it finds out, its tries, and
// what a test of it came to.

import { FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { said } from "./said.ts";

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
  finds: {
    title: "To find out",
    nothing: "Nothing",
    answer: (place: number) => `Answer ${String(place)}`,
    name: "Answer",
    type: "Type",
    types: [
      ["yes_no", "Yes or no"],
      ["one_of", "One of a list"],
      ["day", "A day"],
      ["time", "A time"],
      ["number", "A number"],
      ["words", "Words"],
    ],
    choices: "Choices",
    add: "Add answer",
    remove: (name: string) => `Remove: ${name}`,
    /** One added as somebody else changed the words. */
    moved: "Someone changed these words first. Add it again to put it with theirs.",
  },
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
    day: "Up to a day later",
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
    name: "Name the answer.",
    choices: "Give two choices or more, with commas between.",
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
    asked_twice: "This call already finds that out.",
    choice_twice: "That choice is there twice.",
    too_many_choices: "Too many choices for one answer.",
    too_many: "That’s more than one call can find out.",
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
