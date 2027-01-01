// Operations · Counts (docs/decisions/0185-cycle-counts.md). No design draws it; every word here is ours. Only the
// Counts page reads it, loaded when it opens.

import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { pluralOf } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";

export const counts = {
  title: "Counts",
  /** Beside the title: how many are still to count, sign off or count again. */
  due: (count: number) => keptWhole(`${String(count)} due`),
  none: "Nothing to count today.",
  /** The page's two views, the counts and each item's class; and the counts by where each stands, a chip each. */
  show: "Show",
  chips: { due: "To count", sign_off: "Waiting for sign-off", done: "Done" },
  /** A chip that holds no count. */
  noneIn: {
    due: "Nothing to count today.",
    sign_off: "Nothing waiting for sign-off.",
    done: "Nothing counted this week.",
  },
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
  /** A count not done by its day: "Mon 23 Aug 2026 · overdue". */
  overdue: (date: string) => keptWhole(`${date} · overdue`),
  recountNote: "These didn’t match.",
  /** An item's box, by what it is kept in: "Bottles". */
  inSkus: (item: { readonly sku: string }) => {
    const skus = pluralOf(item.sku);
    return keptWhole(skus.charAt(0).toUpperCase() + skus.slice(1));
  },
  /** What is in an open bottle or pack: "Loose (ml)". */
  loose: "Loose",
  /** Beside the labels scanned: how many carry none. */
  unlabelled: "With no label",
  /** "3 of 5 counted", beside Save. */
  progress: (done: number, items: number) => keptWhole(`${String(done)} of ${String(items)} counted`),
  /** "Not held here: MM-ESS-0000041-R." */
  notHeld: (labels: readonly string[]) => keptWhole(`Not held here: ${labels.join(", ")}.`),
  /** At sign-off: what signing off does to the pieces whose labels went unscanned. */
  notScanned: (labels: readonly string[]) =>
    keptWhole(`Not scanned: ${labels.join(", ")}. Signing off marks ${labels.length === 1 ? "it" : "them"} missing.`),
  saveCount: "Save count",
  /** The question of each step, its button's words the answer. */
  asked: {
    saveCount: "Save this count?",
    saveRecount: "Save this recount?",
    closeEmpty: "Close as counted?",
    signOff: "Sign off this count?",
  },
  /** A task whose place has since run out of what it counts. */
  nothingHere: "None held here now.",
  closeEmpty: "Close as counted",
  saveRecount: "Save recount",
  countSaid: (waiting: number) => keptWhole(waiting === 0 ? "Counted." : `Counted. ${String(waiting)} to count again.`),
  recountSaid: (waiting: number) =>
    keptWhole(waiting === 0 ? "All settled." : `Counted again. ${String(waiting)} wait for sign-off.`),
  differencesColumns: { item: "Item", held: "Held", counted: "Counted", difference: "Difference" },
  /** Beneath an item counted twice: "First count 11 boxes". */
  firstCount: (amount: string) => keptWhole(`First count ${amount}`),
  /** A difference, or its value: "−1 bottle", "+50 pieces". */
  signed: (by: number, amount: string) => keptWhole(`${by < 0 ? "−" : "+"}${amount}`),
  why: "Why it differs",
  signOff: "Sign off",
  signedSaid: "Signed off.",
  waiting: "Waiting for a manager’s sign-off.",
  done: "Done.",
  classesTitle: "Count classes",
  countClass: "Count class",
  /** "Weekly · 5" */
  classGroup: (countClass: string, items: number) => keptWhole(`${countClass} · ${String(items)}`),
  /** "Default (weekly)" */
  ownClass: (countClass: string) => keptWhole(`Default (${countClass.toLowerCase()})`),
  /** The page's action, and the drawer it opens. */
  startTitle: "Start a count",
  place: "Place",
  item: "Item",
  choose: "Choose",
  start: "Start count",
  errors: {
    lines: changed("The items changed since this opened."),
    labels: "Scan each labelled item once.",
    counted: "That’s fewer than the labels scanned.",
    unlabelled: "Scan labelled items. Count only the rest.",
    consumable_code: "This place holds none of that.",
    order_state: changed("Someone else counted this first."),
    not_found: changed("That’s gone."),
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
};
