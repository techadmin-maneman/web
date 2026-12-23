// What the drawer says of a step's words, whichever way the step reaches a client: by WhatsApp or by phone.

import { indiaClock, indiaDate, shortDate } from "@maneman/web-kit/dates";
import { keptWhole } from "@maneman/web-kit/kept-whole";

/** One or several names in a sentence: "{first name}", "{day} and {visit}". */
const listed = (names: readonly string[]): string =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;

export const said = {
  version: "Version",
  versions: { new: "New", now: "Going out now" },
  language: "Language",
  languages: { en: "English", hi: "Hindi" },
  words: "Words",
  notWritten: "Not written",
  approvedBy: "Approved by",
  by: (who: string, at: string) => keptWhole(`${who}, ${shortDate(indiaDate(at))}, ${indiaClock(at)}`),
  notApproved: "Not approved yet",
  add: (detail: string) => `Add ${detail}`,
  keep: (details: readonly string[]) => `Keep ${listed(details)}.`,
  once: (detail: string) => `Say ${detail} only as often as before.`,
  unknown: (typed: string) => `Take out “${typed}”. Nothing fills it in.`,
  approve: {
    title: "Approve words",
    both: "Approve both",
    all: "Approve all",
    unchanged: "Not changed",
    missing: "Write the Hindi before these can be approved.",
    changed: (who: string, language: string, at: string) =>
      `${who} changed the ${language} at ${indiaClock(at)}. Read it again before you approve.`,
    moved: "Someone changed these words first. Read them again before you approve.",
  },
  test: {
    title: "Send a test",
    to: "Send to",
    missing: "Choose who gets it.",
    send: "Send test",
    sent: (who: string) => `Sent to ${who}.`,
  },
};
