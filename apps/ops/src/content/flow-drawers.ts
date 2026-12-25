// What the drawers of a flow's page say: a row a line for the start, a step, a path or a fall-off, as it stands.

import { clockOf } from "@maneman/web-kit/dates";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import type { Lost } from "./call-said.ts";
import { NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { flowPage, tree } from "./flows.ts";
import { listed } from "./said.ts";

const counted = (many: number, one: string, several: string): string => `${String(many)} ${many === 1 ? one : several}`;
/** Said of an edit refused, by the name of whoever's change came first. */
export const supersededBy = (who: string): string => `${who} changed this flow first. Reload to see it as it is now.`;
/** The same of a new message or call, whose form has the flow as it is now. */
export const addAgainBy = (who: string): string => `${who} changed this flow first. Add it again.`;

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
  /** On a wait changed so that messages after it would go at a time their words deny. */
  untrue: {
    says: (message: string, word: string) => `“${message}” says “${word}”.`,
    change: (messages: number) => `Change ${messages === 1 ? "its" : "their"} words before you publish.`,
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
  changeHours: "Change in Settings",
  waitingUntil: (people: number, until: string) => `${counted(people, "person", "people")}, until ${until}`,

  waitsFor: "Waits",
  time: "Time",
  noTime: "Not set",
  ifPast: "If it’s already past",
  goesStraightOn: "Goes straight on",
  leaves: "Leaves the flow",
  skips: "Skips to the next wait",
  /** Past the next one, or where not all come to one next. */
  skipsTo: (wait: string) => `Skips to “${wait}”`,
  waitingNow: "Waiting now",
  forYes: (people: number) => `${counted(people, "person", "people")}, for a yes`,
  openTasks: "Open Tasks",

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
  /** One of several that read the same, by what it follows. */
  told: (what: string, place: string) => `${what}${what.endsWith("?") ? " ·" : ","} after ${place}`,
  /** Several places, each a name of its own. */
  each: (places: readonly string[]) => places.map((place) => `“${place}”`).join(" or "),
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
  daytime: "Choose a time from 9:00 am to 9:00 pm.",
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
    held: "The message after it can’t go then. Choose another time.",
    skips: "Everyone would skip what comes next. Choose “Goes on” for someone.",
    here: "Add here",
    at: (place: string) => `Add here: ${place}`,
    step: "Add step",
    kinds: { message: "Message", call: "Call", wait: "Wait", branch: "Branch", fall: "Fall-off", end: "End" },
    message: "Add message",
    call: "Add call",
    wait: "Add wait",
    branch: "Add branch",
    end: "Add end",
    otherwise: tree.everyoneElse,
  },
  changes: {
    added: (what: string) => `Added: ${what}`,
    addedAfter: (place: string, what: string) => `Added after “${place}”: ${what}`,
    removed: (what: string) => `Removed: ${what}`,
    kinds: {
      wait: (wait: string) => `Wait, ${wait}`,
      branch: (asks: string, paths: number) => `“${asks}”, with ${counted(paths, "path", "paths")}`,
      message: (name: string) => `WhatsApp message, ${name}`,
      call: (name: string) => `Call, ${name}`,
      end: (end: string) => end,
    },
    now: (what: string, before: string, now: string) => `${what}: ${before}, now ${now}`,
    kind: (name: string) => `kind ${name}`,
    noKind: "not chosen",
    /** Several places have quotes of their own. */
    after: (place: string) => (place.startsWith("“") ? `after ${place}` : `after “${place}”`),
    /** Which of a flow's waits one is, by the times they come at. */
    nth: ["First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth"].map((nth) => `${nth} wait`),
    fallTo: (change: string, on: string, before: string, now: string) =>
      `Fall-off “${change}”, on “${on}”: to “${before}”, now ${now}`,
    to: (place: string) => `to “${place}”`,
    path: "Path",
    asideLeads: (path: string, to: string) => `Path “${path}”: now begins with “${to}”`,
    past: (wait: string) => `“${wait}”, if it’s already past`,
    /** Where the steps it passes over are others now. */
    stillSkips: (wait: string, to: string) => `“${wait}”, if it’s already past: still skips to “${to}”`,
    /** The same of a wait for something, or of a call, by the name of that path. */
    unanswered: (wait: string, path: string) => `“${wait}”, ${path}`,
    changed: (what: string) => `${what}: changed`,
    aside: (path: string) => `Path, ${path}`,
    leads: (what: string, to: string) => `“${what}”: now goes to “${to}”`,
    starts: (first: string) => `Now starts with “${first}”`,
    pathLeads: (asks: string, path: string, to: string) => `“${asks}”, “${path}”: now goes to “${to}”`,
    pathAdded: (asks: string, path: string, to: string) => `“${asks}”: path “${path}” added, to “${to}”`,
    pathAddedBefore: (asks: string, path: string, before: string, to: string) =>
      `“${asks}”: path “${path}” added before “${before}”, to “${to}”`,
    pathsTo: (branch: string, paths: readonly (readonly [path: string, to: string])[]) =>
      `${branch}: ${paths.map(([path, to]) => `“${path}” to “${to}”`).join(", ")}`,
    pathRemoved: (asks: string, path: string) => `“${asks}”: path “${path}” removed`,
    pathAsks: (asks: string, path: string) => `“${asks}”: a path now asks “${path}”`,
    order: (asks: string) => `“${asks}”: its paths in a new order`,
    fall: (change: string, on: string, to: string) => `Fall-off “${change}”: on “${on}”, now to “${to}”`,
    fallAdded: (change: string, on: string, to: string) => `Added: Fall-off, ${change}: on “${on}”, to “${to}”`,
    waitPast: (wait: string, past: string) => `${wait}; if it’s already past, ${past}`,
    fallRemoved: (change: string, on: string) => `Removed: Fall-off, ${change}: on “${on}”`,
  },
  checks: {
    kinds: "Every call has a kind, and branches ask what it finds out",
    waits: "The waits are in order",
    launches: "Launch messages go only to those who said yes",
    leads: "Every path and fall-off leads somewhere",
    approved: "WhatsApp has approved every message in English",
  },
  /** Met on the way to WhatsApp's approval, once no new words are left for us to approve. */
  ours: "Every message is approved",
  faults: {
    waits: (wait: string, before: string) => `“${before}” comes before “${wait}”. Put the waits in order.`,
    launches: (message: string) => `“${message}” is about launches. Put it on a path of those who said yes.`,
    launchesOn: (message: string, path: string) => `“${message}” is about launches. Take it off the path “${path}”.`,
    empty: "Nothing is sent yet. Add a message or a call.",
    day: (wait: string) => `“${wait}” counts from a day not everyone here has.`,
    until: (message: string) => `“${message}” may go until a visit not everyone here has.`,
    nowhere: (what: string) => `“${what}” leads nowhere. Choose where they go.`,
    fall: (on: string, change: string) => `On “${on}”, the fall-off “${change}” leads nowhere. Choose where they go.`,
    unreached: (step: string) => `Nothing leads to “${step}”. Remove it.`,
    approved: (message: string) => `WhatsApp hasn’t approved “${message}” yet.`,
    newWords: {
      draft: (messages: readonly string[]) =>
        `${listed(messages.map((each) => `“${each}”`))} ${messages.length === 1 ? "has" : "have"} words to approve.`,
      approved: (message: string) => `“${message}” is going to WhatsApp.`,
      with_whatsapp: (message: string) => `“${message}” is with WhatsApp.`,
      not_received: (message: string) => `The new words of “${message}” never reached WhatsApp. Approve them again.`,
      refused: (message: string) => `WhatsApp refused the new words of “${message}”. Change or discard them.`,
      unreadable: (message: string) => `The new words of “${message}” can’t be read. Discard them.`,
    },
    untrue: (message: string, word: string, goes: string) =>
      `“${message}” says “${word}”, and now goes ${goes}. Change its words or the wait.`,
    untrueNow: (message: string, word: string) =>
      `“${message}” says “${word}”, and now goes at another time. Change its words or when it goes.`,
    words: (step: string) => `“${step}” has words that can’t go out yet.`,
    noKind: (call: string) => `“${call}” has no kind of call. Choose one.`,
    answerGone: (call: string, kind: string, { answer, choice }: Lost) =>
      `“${call}” is ${kind} now, which ${
        choice === null ? `doesn’t find out “${answer}”` : `has no choice “${choice}” in “${answer}”`
      }. Change the branch, or the kind.`,
    callsOff: "Calls aren’t switched on yet.",
    whole: "The flow doesn’t join up. Discard the changes and start again.",
  },
  publish: {
    button: "Check and publish",
    yes: "Publish",
    changes: "Changes",
    checks: "Checks",
    finish: (clients: number) =>
      clients === 1
        ? "1 client, who finishes on the version they started"
        : `${String(clients)} clients, who finish on the version they started`,
    done: "Published. Clients who start now get this version.",
    moved: "Someone changed this flow first. These are the changes and checks now.",
    movedBy: (who: string, at: string) =>
      `${who} changed this flow at ${clockOf(at)}. These are the changes and checks now.`,
    /** Published or discarded by someone else, so nothing is left to publish. */
    gone: "Someone changed this flow first. This is the flow as it is now.",
  },
  turn: {
    on: "Switch on",
    off: "Switch off",
    asks: "Switch this flow off?",
    body: "Its messages stop until it’s switched on again.",
    keep: "Keep it on",
    done: { on: "Switched on.", off: "Switched off." },
    inIt: (clients: number) => (clients === 1 ? "The client in it now" : `The ${String(clients)} clients in it now`),
    choices: { finish: "Let them finish", stop: "Stop them too" },
  },
  discard: {
    button: "Discard changes",
    asks: (changes: number) => `Discard ${counted(changes, "change", "changes")}?`,
    body: "The flow stays as it is live.",
    done: "Changes discarded.",
    keep: (changes: number) => (changes === 1 ? "Keep it" : "Keep them"),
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
    keep: (steps: number) => (steps > 1 ? "Keep them" : "Keep it"),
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
    superseded: supersededBy("Someone"),
    add_again: addAgainBy("Someone"),
    in_flow: "It’s in the flow already. Change it there.",
    not_changeable: "This flow can’t be changed.",
    not_found: "That flow has been deleted.",
    not_ready: "A check isn’t met, so it wasn’t published.",
    shares_start: "Another flow starts then too. Choose whether it stays on.",
    invalid_request: "That part of the flow is locked.",
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: "That didn’t save. Try again.",
  },
};
