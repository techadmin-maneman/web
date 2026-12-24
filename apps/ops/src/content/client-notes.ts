// Staff's notes on a client, and the alerts every technician reads before they start, at the right of the client's page.

import { keptWhole } from "@maneman/web-kit/kept-whole";
import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";

/** Each with who wrote it and when. */
export const staffNotes = {
  title: "Notes",
  none: "None.",
  /** Add, in the card's head, named in full to a screen reader; the drawer it opens. */
  open: "Add",
  add: "Add a note",
  formTitle: "Add a note",
  addNote: "Add note",
  added: "Note added.",
  label: "Note",
  change: "Change",
  takeOff: "Take off",
  save: "Save",
  saving: "Saving…",
  /** "Priya · 12 Oct 2026" */
  by: (name: string, date: string) => keptWhole(`${name} · ${date}`),
  errors: {
    unconfirmed: UNCONFIRMED,
    not_permitted: NOT_PERMITTED,
    superseded: changed("Someone changed this note first."),
    invalid_request: "Write the note first.",
    /** Said on the box an empty note was refused on. */
    body: "Write the note first.",
    offline: OFFLINE,
    unknown: FAILED,
  },
};

export const clientAlerts = {
  title: "Alerts for technicians",
  none: "None.",
  /** Add, in the card's head, named in full to a screen reader; the drawer it opens. */
  open: "Add",
  add: "Add an alert",
  formTitle: "Add an alert for technicians",
  label: "Alert",
  takeOff: "Take off",
  save: "Add alert",
  saving: "Adding…",
  added: "Alert added.",
  /** "Priya · 12 Oct 2026", or "Imran at a visit · 12 Oct 2026" */
  by: (name: string, date: string) => keptWhole(`${name} · ${date}`),
  atVisit: (name: string) => keptWhole(`${name} at a visit`),
  errors: {
    not_permitted: NOT_PERMITTED,
    invalid_request: "Write the alert first.",
    /** Said on the box an empty alert was refused on. */
    body: "Write the alert first.",
    offline: OFFLINE,
    unknown: FAILED,
  },
};
