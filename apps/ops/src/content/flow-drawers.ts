// What the drawers of a flow's page say: a row a line for the start, a step, a path or a fall-off, as it stands.

import { flowPage, tree } from "./flows.ts";

const counted = (many: number, one: string, several: string): string => `${String(many)} ${many === 1 ? one : several}`;

export const drawers = {
  titles: { start: "Starts when", path: "Path", fall: "Fall-off", wait: "Wait" },
  /** Why a step may not be changed, or its time and place. */
  locks: {
    flow: (flow: string) => `Everything in ${flow} is locked.`,
    arrived: "Locked: a no-show ruling relies on this message.",
    money: "Locked: it tells of money.",
    others: "Locked: a message that goes at once depends on it.",
    place: "Goes the moment it happens, so its time and place are locked.",
  },
  comesAfter: "Comes after",
  theStart: "The start",
  status: "Status",
  on: "On",
  off: flowPage.off,
  clients: (many: number) => counted(many, "client", "clients"),
  none: "None",

  language: "Language",
  languages: { en: "English", hi: "Hindi" },
  words: "Words",
  noHindi: "No Hindi yet. Everyone gets the English.",
  noHindiCall: "No Hindi yet",
  button: "Button",
  stopButton: "Stop button",
  goes: "Goes",
  howLate: "How late",
  whenever: "Whenever it can go",
  notSentIf: "Not sent if",
  consent: "Consent",
  consents: {
    whatsapp_visits: "WhatsApp about visits",
    whatsapp_launches: "WhatsApp about launches",
    contact: "Said yes to being contacted",
  },
  noConsent: "Not needed",
  withWhatsApp: { en: "WhatsApp, English", hi: "WhatsApp, Hindi" },
  passed: "Passed",
  waits: flowPage.withWhatsApp,
  notWritten: "Not written",

  toFindOut: "To find out",
  answer: (place: number) => `Answer ${String(place)}`,
  types: { yes_no: "Yes or no", day: "A day", number: "A number", words: "Words" },
  tries: "Tries",
  atMost: (tries: number) => `${String(tries)} at most`,
  hours: "Hours",
  fromTo: (from: string, to: string) => `${from} to ${to}`,

  waitsFor: "Waits",
  ifPast: "If it’s already past",
  goesStraightOn: "Goes straight on",
  leaves: "Leaves the flow",
  skips: "Skips to the next wait",
  waitingNow: "Waiting now",

  if: "If",
  orIf: "Or if",
  when: "When",
  ifNot: "If not",
  /** The rest of a branch that asks yes or no. */
  no: tree.no,
  goesOn: "goes on",
  ends: "ends",
  goesTo: (place: string) => `goes to ${place}`,
  splitsAgain: "splits again",
  steps: "Steps",
  stepCount: flowPage.stepCount,
  then: "Then",
  fallOffs: "Fall-offs",
  fallOffCount: (many: number) => counted(many, "fall-off", "fall-offs"),
  name: "Name",
  comeFrom: "They come from",
  atAnyStep: flowPage.atAnyStep,

  whileOn: "While they’re on",
  wholeFlow: "The whole flow",
  theyGoTo: "They go to",
  ownSteps: "Steps of its own",
  goBack: "Goes back where they were",
  whereTheyWere: flowPage.whereTheyWere,
  goTo: (place: string) => `Goes to: ${place}`,

  onlyFor: "Only for",
  endsIf: "At any step, ends if",
  nothing: "Nothing",
  inItNow: "In it now",
};
