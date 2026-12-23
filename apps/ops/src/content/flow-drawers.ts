// What the drawers of a flow's page say: a row a line for the start, a step, a path or a fall-off, as it stands.

import { keptWhole } from "@maneman/web-kit/kept-whole";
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
  consent: "Consent",
  consents: {
    whatsapp_visits: "WhatsApp about visits",
    whatsapp_launches: "WhatsApp about launches",
    contact: "Said yes to being contacted",
    contact_and_launches: "Said yes to being contacted, and to WhatsApp about launches",
    launches_if_asked: "WhatsApp about launches. If never asked, a yes to being contacted or to WhatsApp about visits",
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
  nameMissing: "Enter a name.",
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

/** What is said as a flow is changed, in its drawers and on its page. */
export const editing = {
  unit: "Hours or days",
  countedFrom: "Counted from",
  before: (what: string) => `before ${what}`,
  after: (what: string) => `after ${what}`,
  untilNextWait: "Until the next wait is over",
  untilMoment: "Until the visit starts",
  length: (least: number, most: number) => `Enter a whole number from ${String(least)} to ${String(most)}.`,
  version: "Version",
  versions: { draft: "Draft", live: "Live" },
  choose: "Choose",
  orAnother: "Or another",
  removeAsk: "Remove",
  moves: (what: string) => ({
    up: keptWhole(`Move up: ${what}`),
    down: keptWhole(`Move down: ${what}`),
    remove: keptWhole(`Remove: ${what}`),
  }),
  add: {
    condition: "Add condition",
    fall: "Add fall-off",
    is: "Choose what happens.",
    to: "Choose where they go.",
    here: "Add here",
    step: "Add step",
    kinds: { wait: "Wait", branch: "Branch", fall: "Fall-off", end: "End" },
    wait: "Add wait",
    branch: "Add branch",
    otherwise: tree.everyoneElse,
  },
  end: {
    asks: "End the flow here?",
    steps: (steps: number) => {
      if (steps === 0) return "Whoever comes here leaves the flow.";
      return steps === 1
        ? "The step below goes from the draft."
        : `The ${String(steps)} steps below go from the draft.`;
    },
    yes: "End here",
    keep: "Keep them",
  },
  remove: {
    step: "Remove step",
    asks: "Remove this step?",
    path: "Remove path",
    asksPath: "Remove this path?",
    fall: "Remove fall-off",
    asksFall: "Remove this fall-off?",
    steps: (steps: number) => `${counted(steps, "step goes", "steps go")} with it. All stay live until you publish.`,
    keep: "Keep it",
    stillGet: "Clients still get it until you publish.",
    stillThere: "It stays live until you publish.",
    withIt: (steps: number) =>
      `${counted(steps, "more step goes", "more steps go")} with it. All stay live until you publish.`,
    led: (falls: number) =>
      `${counted(falls, "fall-off goes", "fall-offs go")} to it. Choose where they go before you publish.`,
  },
  errors: {
    superseded: "Someone changed this flow first. Reload to see it as it is now.",
    not_changeable: "This flow can’t be changed.",
    invalid_request: "That part of the flow is locked.",
    unknown: "That didn’t save. Try again.",
  },
};
