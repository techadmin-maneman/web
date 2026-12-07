// Operations · Counts (docs/decisions/0185-cycle-counts.md). No design draws it; every word here is ours. Only the
// Counts page reads it, loaded when it opens.

import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { keptWhole } from "@maneman/web-kit/kept-whole";

export const counts = {
  title: "Counts",
  /** Beside the title: how many are still to count, sign off or count again. */
  due: (count: number) => keptWhole(`${String(count)} due`),
  tasks: "To count",
  none: "Nothing to count today.",
  columns: ["Place", "What", "Due", "Status"] as const,
  find: "Find a place or item",
  classes: { weekly: "Weekly", monthly: "Monthly", quarterly: "Quarterly" },
  /** What a count covers: every item of its class, "Weekly items", or the one item it was started for. */
  classItems: { weekly: "Weekly items", monthly: "Monthly items", quarterly: "Quarterly items" },
  states: {
    open: "To count",
    recount: "To count again",
    sign_off: "Waiting for sign-off",
    done: "Done",
  },
  /** A row's action, by where its count stands: to count or count again, to sign off, or done. */
  act: { open: "Count now", recount: "Count now", sign_off: "Review", done: "Open" },
  /** The rows' actions column, named for a screen reader. */
  next: "Next step",
  /** "Imran Qureshi · Weekly" */
  heading: (place: string, countClass: string) => keptWhole(`${place} · ${countClass}`),
  countNote: "Count every item on the shelf, whatever the system says.",
  /** A count not done by its day: "Mon 23 Aug 2026 · overdue". */
  overdue: (date: string) => keptWhole(`${date} · overdue`),
  recountNote: "These didn’t match: a figure differed or a label wasn’t scanned. Count them again.",
  counted: (name: string) => keptWhole(`Count of ${name}`),
  /** What is in an open bottle or pack. */
  loose: (name: string) => keptWhole(`${name}, loose`),
  /** A hair system held under labels: each one scanned, and any with no label counted beside them. */
  scanEach: (name: string) => keptWhole(`Scan every ${name} here.`),
  unlabelled: (name: string) => keptWhole(`${name} with no label`),
  /** "Not held here: MM-ESS-0000041-R. Look into it." */
  notHeld: (labels: readonly string[]) =>
    keptWhole(`Not held here: ${labels.join(", ")}. Look into ${labels.length === 1 ? "it" : "them"}.`),
  /** At sign-off: what signing off does to the pieces whose labels went unscanned. */
  notScanned: (labels: readonly string[]) =>
    keptWhole(
      `Not scanned: ${labels.join(", ")}. Signing off marks ${labels.length === 1 ? "it" : "them"} missing; scan ${labels.length === 1 ? "it" : "them"} on a recount if ${labels.length === 1 ? "it is" : "they are"} there.`,
    ),
  saveCount: "Save count",
  /** A task whose place has since run out of what it counts. */
  nothingHere: "Nothing of this is held here now.",
  closeEmpty: "Close as counted",
  saveRecount: "Save recount",
  countSaid: (waiting: number) => keptWhole(waiting === 0 ? "Counted." : `Counted. ${String(waiting)} to count again.`),
  recountSaid: (waiting: number) =>
    keptWhole(waiting === 0 ? "Counted again. All settled." : `Counted again. ${String(waiting)} wait for sign-off.`),
  differencesColumns: ["Item", "Held", "Counted", "Recounted"],
  why: "Why it differs",
  signOff: "Sign off",
  signedSaid: "Signed off.",
  waiting: "Waiting for a manager’s sign-off.",
  done: "Done.",
  classesTitle: "Count classes",
  change: "Change",
  /** "Default (weekly)" */
  ownClass: (countClass: string) => keptWhole(`Default (${countClass.toLowerCase()})`),
  classSaid: "Class saved.",
  /** The page's action, and the drawer it opens. */
  startTitle: "Start a count",
  place: "Place",
  item: "Item",
  choose: "Choose",
  start: "Start count",
  errors: {
    lines: changed("The items changed since this opened."),
    labels: "Scan each labelled piece once.",
    counted: "That’s fewer than the labels scanned.",
    unlabelled: "Scan the pieces that carry a label; count only those with none.",
    consumable_code: "This place holds none of that.",
    order_state: changed("Someone else counted this first."),
    not_found: changed("That’s gone."),
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
};
