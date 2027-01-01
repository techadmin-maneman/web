// The issue log (design/client-redesign, the issue and raise screens; docs/decisions/0259-the-issue-log.md): what a
// client raised, where it stands, and what has been said about it.

import type { components } from "../api-schema.ts";
import { keptWhole } from "@maneman/web-kit/kept-whole";

type IssueEvent = components["schemas"]["IssueEvent"];
type ProblemAbout = components["schemas"]["ProblemReport"]["about"];

/** What a report is about, as the client picks it. */
export const ISSUE_CATEGORIES: Readonly<Record<Exclude<ProblemAbout, "hair_system">, string>> = {
  fit_guarantee: "The fit (guarantee)",
  edges_lifting: "Edges lifting",
  itching: "Itching or irritation",
  colour: "Colour or shine",
  shedding: "Shedding",
  fit_comfort: "Fit or comfort",
  visit: "A visit or technician",
  payment: "Payment or refund",
  other: "Something else",
};

const sorted = "You marked it sorted";

export const issues = {
  /** Said as it is done, in the log's own words. */
  sorted,
  states: { open: "Open", in_progress: "In progress", resolved: "Resolved" },
  /** What an issue that is not a report is. */
  kinds: { grievance: "A concern about your data", dispute: "A missed visit’s charge" },
  /** "MM-ISS-0001 · raised 14 Nov". */
  raised: (reference: string | null, date: string) =>
    keptWhole(reference === null ? `Raised ${date}` : `${reference} · raised ${date}`),
  none: "No issues raised",
  report: "Report an issue",
  failed: "We couldn’t load your issues.",
  /** The issue's own page. */
  page: {
    theVisit: "The visit it’s about",
    /** A visit's page, to raise one about it. */
    reportVisit: "Report an issue with this visit",
    log: "Log",
    waiting: "Waiting on Mane Man",
    again: "It’s happening again",
    againLabel: "What’s happening now",
    update: "Add an update",
    send: "Send update",
    sorted: "It’s sorted",
    reopen: "Reopen it",
    addPhoto: "Add a photo",
    photos: (n: number) => keptWhole(n === 1 ? "1 photo" : `${String(n)} photos`),
    failed: "That didn’t go through. Try again.",
    /** The day's updates and photos on reports are spent. */
    limited: "That’s today’s limit. Message us on WhatsApp.",
    /** The report holds as many photos as it can. */
    photosFull: "Photo limit reached.",
    /** A photo the phone could not read, such as one in a format the browser cannot open. */
    photoUnread: "That photo couldn’t be read. Try another.",
    notFound: "We couldn’t find this issue.",
  },
  /** Who said each line of an issue's log. */
  who: (event: IssueEvent): string => {
    switch (event.kind) {
      case "you":
        return "You";
      case "care":
        return event.name ?? "Mane Man";
      case "city":
        return "Passed to your city team";
      case "visits":
        return "Free service visits given";
      case "closed":
        return "Resolved";
      case "sorted":
        return sorted;
      case "ruled":
        return "Our answer";
    }
  },
  /** A ruling's words, where they are a word for it. */
  ruled: { refunded: "The charge doesn’t stand", upheld: "The charge stands" } as Readonly<Record<string, string>>,
  /** Raising one. */
  raise: {
    about: "What’s it about?",
    what: "What’s happening?",
    photos: "Photos",
    photosHint: "Optional",
    addPhotos: "Add photos",
    photoUnread: "That photo couldn’t be read. Try another.",
    removePhoto: (n: number) => keptWhole(`Remove photo ${String(n)}`),
    visit: "Linked visit",
    visitHint: "Optional",
    noVisit: "Not about a visit",
    send: "Send report",
    sending: "Sending…",
    failed: "That didn’t send. Try again.",
    limited: "That’s today’s limit. Message us on WhatsApp.",
    photoFailed: "A photo didn’t upload. Add it again.",
    /** "We reply within an hour, 9:00 am–9:00 pm." */
    note: (within: string, hours: string) => keptWhole(`We reply within ${within}, ${hours}.`),
  },
} as const;
