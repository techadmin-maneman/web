// What a call's drawer says that a message's does not (./said.ts has what they share): what it finds out, its tries, and
// what a test of it came to.

import { FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";

export const callSaid = {
  off: "Calls are off, so nobody is called.",
  finds: {
    title: "To find out",
    answer: (place: number) => `Answer ${String(place)}`,
    name: "Answer",
    type: "Type",
    types: [
      ["yes_no", "Yes or no"],
      ["one_of", "One of a list"],
      ["day", "A day"],
      ["number", "A number"],
      ["words", "Words"],
    ],
    choices: "Choices",
    add: "Add answer",
    remove: (name: string) => `Remove: ${name}`,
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
    too_many: "That’s more than one call can find out.",
    superseded: "Someone changed these words first. Reload to see them as they are now.",
    not_changeable: "These words can’t be changed.",
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
} as const;
