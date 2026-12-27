// What the drawer says of a step's words, whichever way the step reaches a client: by WhatsApp or by phone.

import { clockOf } from "@maneman/web-kit/dates";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { dayTime } from "@maneman/web-kit/plain-date";
import { FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";

/** One or several names in a sentence: "{first name}", "{day} and {visit}". */
export const listed = (names: readonly string[]): string =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;

export const said = {
  version: "Version",
  versions: { new: "New", now: "Going out now" },
  language: "Language",
  languages: { en: "English", hi: "Hindi" },
  words: "Words",
  notWritten: "Not written",
  approvedBy: "Approved by",
  by: (who: string, at: string) => keptWhole(`${who}, ${dayTime(at)}`),
  notApproved: "Not approved yet",
  add: (detail: string) => `Add ${detail}`,
  keep: (details: readonly string[]) => `Keep ${listed(details)}.`,
  once: (detail: string) => `Say ${detail} only as often as before.`,
  unknown: (typed: string) => `Take out “${typed}”. Nothing fills it in.`,
  /** Where a message's new words stand, at the top of its drawer. */
  notes: {
    draft: "Clients get the old words until these are approved and WhatsApp passes them.",
    one: (changed: string, not: string) => `The ${changed} has changed and the ${not} hasn’t.`,
    waits: "Clients get the old words until WhatsApp passes both languages.",
    /** Approved where no words are sent to WhatsApp, as on staging. */
    stays: "Clients get the old words. Words approved here don’t go to WhatsApp.",
    lost: (language: string) => `The ${language} never reached WhatsApp. Approve the words again to send them.`,
    refused: (language: string, reason: string | null) =>
      `WhatsApp refused the ${language}${reason === null ? "" : `: ${reason}`}. Nothing has changed for clients.`,
    promotional: (language: string) =>
      `WhatsApp calls the ${language} promotional, so it isn’t sent. Nothing has changed for clients.`,
    taken: (language: string) => `WhatsApp took back the ${language}. Clients get the old words again.`,
    unread: "The new words can’t be read. Discard them to write others.",
    /** The same of a message with no words before these, which nobody gets till they pass. */
    first: {
      draft: "Nobody gets this message until its words are approved and WhatsApp passes them.",
      waits: "Nobody gets this message until WhatsApp passes both languages.",
      stays: "Nobody gets this message. Words approved here don’t go to WhatsApp.",
      refused: (language: string, reason: string | null) =>
        `WhatsApp refused the ${language}${reason === null ? "" : `: ${reason}`}. Nobody gets this message.`,
      promotional: (language: string) => `WhatsApp calls the ${language} promotional, so nobody gets this message.`,
      taken: (language: string) => `WhatsApp took back the ${language}. Nobody gets this message now.`,
    },
  },
  /** Where a language's words stand with WhatsApp, on its row. */
  stands: {
    draft: ["To approve", "attention"],
    approved: ["Going to WhatsApp", "attention"],
    /** Approved where no words are sent to WhatsApp, as on staging. */
    stays: ["Approved here only", "neutral"],
    with_whatsapp: ["With WhatsApp", "attention"],
    passed: ["Passed", "done"],
    refused: ["Refused", "error"],
    not_received: ["Didn’t reach WhatsApp", "error"],
    promotional: ["Called promotional", "error"],
    missing: ["Not written", "neutral"],
  },
  stopKept: "Every promotional message keeps this",
  /** Another flow's lock on a message this one sends too. */
  lockedElsewhere: "Locked: another flow that sends this message holds its words.",
  /** Asked before a drawer is left with words typed in it. */
  unsaved: {
    asks: "Leave without saving?",
    body: (typed: readonly string[]) =>
      `The ${listed(typed)} you typed ${typed.length > 1 ? "aren’t" : "isn’t"} saved.`,
    /** Where a save was sent and nothing told whether it was made. */
    unsure: (typed: readonly string[]) => `The ${listed(typed)} you typed may not be saved.`,
    of: {
      name: "name",
      en: "English",
      hi: "Hindi",
      brief: "brief",
      answer: "answer",
      line: "line",
      list: "list",
      number: "number",
      tries: "change to the tries",
      why: "reason",
      note: "note",
      part: "part",
    },
    /** Of what is chosen, not typed. */
    choices: "The choices you made aren’t saved.",
    choicesUnsure: "The choices you made may not be saved.",
    yes: "Leave",
    no: "Keep editing",
  },
  discard: {
    button: "Discard words",
    asks: "Discard the new words?",
    body: "In English and Hindi. Clients go on getting the old ones.",
    bodyWith: "In English and Hindi. Clients go on getting the old ones, whatever WhatsApp says.",
    keep: "Keep them",
    late: "WhatsApp passed these words first, so clients get them now. The words before are in History.",
    moved: "Someone changed these words first. These are the words now.",
  },
  /** The words it has had, at the end of its drawer, and going back to the ones before. */
  history: {
    title: "History",
    inCode: "In the code",
    by: (who: string, day: string) => keptWhole(`${who}, ${day}`),
    use: "Use",
    useLabel: (by: string) => `Use the words of ${by}`,
    /** A label the words' button had, under them where the versions differ in it. */
    button: (label: string) => `Button: ${label}`,
    asks: "Go back to the words before?",
    body: (hasHindi: boolean, hasNewer: boolean) =>
      `In English${hasHindi ? " and Hindi" : " alone"}, from the next message. WhatsApp has already passed them.${
        hasNewer ? " The new words go too." : ""
      }`,
    yes: "Go back",
    no: "Not now",
    untrue: (word: string, goes: string) =>
      `The words before say “${word}”, and this message goes ${goes}. Change its wait first.`,
    untrueElsewhere: "The words before name a time that another flow doesn’t send them at. Change its wait first.",
  },
  errors: {
    empty: "Enter the words.",
    holes: "Keep each {…}, and add none.",
    price: "Take the price out.",
    visits: "Take the visit count out.",
    placeholder: "No placeholder text.",
    length: "Too long for WhatsApp.",
    first_line: "The first line shows on a locked phone. Keep hair patches, fittings and visits out of it.",
    hair_system: "Call it a hair patch.",
    starts_on_detail: "Start on words, not a detail.",
    ends_on_detail: "End on words, not a detail.",
    link: "Take the link, number or address out.",
    language: "Keep the English in English and the Hindi in Hindi.",
    link_space: "Keep {booking link} apart from the words around it.",
    visit_day: "These words say the visit’s day, and a flow that sends them is about no visit.",
    stop: "The button that stops messages says that. Call this one something else.",
    locked: "That button can’t be changed.",
    superseded: "Someone changed these words first. Save again to put yours in their place.",
    untrue: "These words name a time that another flow doesn’t send them at. Change them, or its wait.",
    template_awaiting: "WhatsApp has these words now, so they can’t be changed.",
    not_changeable: "These words can’t be changed.",
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
  approve: {
    title: "Approve words",
    both: "Approve both",
    all: "Approve all",
    unchanged: "Not changed",
    missing: "Write the Hindi before these can be approved.",
    changed: (who: string, language: string, at: string) =>
      `${who} changed the ${language} at ${clockOf(at)}. Read it again before you approve.`,
    moved: "Someone changed these words first. Read them again before you approve.",
    /** Nothing is left to approve, as somebody else saw to it first. */
    approved: "Someone approved these words first.",
    discarded: "Someone discarded the new words first.",
    /** Which one, where others are still to approve. */
    ofOne: (message: string, said: string) => `“${message}”: ${said}`,
  },
  test: {
    title: "Send a test",
    to: "Send to",
    missing: "Choose who gets it.",
    nobody: "Nobody on the team has a mobile yet. Add one in Settings, Staff.",
    errors: {
      to: "They have no mobile now. Choose someone else.",
      number_in_use: "That’s a client’s mobile now. Choose someone else.",
      language: "These words aren’t written in that language.",
      template_awaiting: "WhatsApp hasn’t passed these words yet.",
      not_changeable: "These words are locked, so no test goes.",
      not_found: "No flow sends this message now.",
      unavailable: "WhatsApp messages are switched off.",
      not_ready: "Tests here go only to our own test phones.",
      whatsapp_unavailable: "WhatsApp didn’t take it. Try again.",
      not_permitted: NOT_PERMITTED,
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
    /** Said over the words, which are read again and the test closed. */
    moved: "These words have changed. Read them before you send a test.",
    send: "Send test",
    sent: (who: string) => `Sent to ${who}.`,
  },
} as const;
