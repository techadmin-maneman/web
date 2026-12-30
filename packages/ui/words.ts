// The words of the shared parts every app's screens draw on (docs/decisions/0208-the-console-redesigned.md): a drawer's
// close, a list's search and pages, a value changed where it reads, a page that did not draw, loading and failure, a long
// table's tools, deleting, and the check before a change is sent. One place, so every screen says them the same way.

import { quantity } from "@maneman/web-kit/figures";

/** Beneath a list that stops at its first so many. */
export const firstShown = (count: number) => `Showing the first ${quantity(count)}`;

/** What of a long list is shown, and the way to its other pages (./TableTools.tsx's TableEnd). */
export const LIST_TOOLS = {
  matching: (count: number) => `${quantity(count)} ${count === 1 ? "match" : "matches"}`,
  none: (find: string) => `Nothing matches “${find}”.`,
  pages: {
    range: (from: number, to: number, total: number) => `${quantity(from)}–${quantity(to)} of ${quantity(total)}`,
    previous: "Previous",
    next: "Next",
  },
} as const;

/** What a drawer's cross is read as: never "Close" alone, which some forms use for closing days or a stockroom. */
export const CLOSE = "Close panel";

/** Said of a link that leaves the page where it is (./TextLink.tsx). */
export const NEW_TAB = "opens in a new tab";

/** The refusals that say what was acted on had changed or gone since the page opened. */
const CHANGED = new Set<string>();

/**
 * A refusal because what ops acted on had changed or gone since the page opened: the page reads itself again, and its
 * frame says this (./Refusal.tsx).
 */
export function changed(said: string): string {
  CHANGED.add(said);
  return said;
}

/** Whether a refusal's words are one `changed` named. */
export const isChanged = (said: string): boolean => CHANGED.has(said);

/** The refusals that say only that no answer came: the write may have been made. */
const UNCONFIRMED = new Set<string>();

/** A refusal whose write may have been made all the same, so it is looked at before it is sent again (./Refusal.tsx). */
export function unconfirmed(said: string): string {
  UNCONFIRMED.add(said);
  return said;
}

/** Whether a refusal's words are ones `unconfirmed` named. */
export const isUnconfirmed = (said: string): boolean => UNCONFIRMED.has(said);

/** The refusals that stay so however often they are asked: of what their access leaves out. */
const FOR_GOOD = new Set<string>();

/** A refusal no second try can change, so none is offered (./Refusal.tsx). */
export function forGood(said: string): string {
  FOR_GOOD.add(said);
  return said;
}

/** Whether a refusal's words are ones `forGood` named. */
export const isForGood = (said: string): boolean => FOR_GOOD.has(said);

/** What a value changed where it reads says (@maneman/ui/EditableRow). */
export const EDITING = { change: "Change", save: "Save", cancel: "Cancel", saved: "Saved", now: "Now" } as const;

/** An Undo pressed long after its save, as once a computer wakes (./one-undo.ts). */
export const TOO_LATE = "Too late to undo.";

/** What stands in for a page that failed to draw (./ErrorBoundary.tsx). */
export const broken = {
  message: "This page didn’t open.",
  reload: "Reload",
  home: "Open the console",
} as const;

export const states = {
  /** A value not there to give (./NoValue.tsx), said aloud in place of its dash. */
  none: "None",
  loading: "Loading…",
  failed: "Couldn’t load this.",
  retry: "Try again",
  /** The failed call's reference, to quote to the developers. */
  ref: { label: "Ref", copy: "Copy", copied: "Copied" },
} as const;

/** What did not come or go, beside the button that tries again: the button says so, so the words do not. */
export function withoutRetry(words: string, retry: string): string {
  const [stop] = [".", "।"].filter((mark) => words.endsWith(` ${retry}${mark}`));
  return stop === undefined ? words : words.slice(0, -` ${retry}${stop}`.length);
}

/** Over a picture made by AI (./PhotoLabel.tsx). */
export const ILLUSTRATION = "Illustration";

/** What the message at the foot of the window says of a change (./say.ts), and its way back, its second try or a look. */
export const SAID = {
  saved: EDITING.saved,
  added: "Added",
  removed: "Removed",
  undo: "Undo",
  again: states.retry,
  check: "Check again",
} as const;

/** One sent whose answer never came: it may have gone through. Apart, as a phone app loads it without a table's words. */
export const ONE_UNCONFIRMED = "1 not confirmed. Check before trying again.";

/** A long table's search, its lists, its count and its next page (./TableTools.tsx). */
export const tables = {
  search: "Search",
  allOf: (column: string) => `${column}: All`,
  /** A phone's choice of the order, where the heads that sort are not shown: "Sort: Jobs ↓", the heads' arrows. */
  sortBy: "Sort by",
  asListed: "Sort: As listed",
  sortedAs: (column: string, ascending: boolean) => `Sort: ${column} ${ascending ? "↑" : "↓"}`,
  /** Every page's city list, unnarrowed, in the one wording. */
  allCities: "All cities",
  /** The period a table narrows to by its rows' days, either end left open until chosen. */
  period: "Between",
  from: "From",
  to: "To",
  clear: "Clear",
  count: (matching: number, total: number) => `${quantity(matching)} of ${quantity(total)}`,
  none: "Nothing matches.",
  /** A table with no rows at all, before any search: nothing has come yet. */
  empty: "Nothing here yet.",
  more: "Show more",
  /** The last row, what each column that adds up comes to over every row that matches. */
  total: "Total",
  /** Rows chosen to act on together (./useRowSelection.ts): "3 chosen". */
  chosen: (count: number) => `${quantity(count)} chosen`,
  clearChosen: "Clear",
  /** The head's box, taking every row shown. */
  chooseAll: "Choose every row shown",
  /** A row's box, by the row's name: "Choose TEST1". */
  choose: (name: string) => `Choose ${name}`,
  /** An action on the rows chosen that it reaches: "Delete 3". */
  onChosen: (action: string, count: number) => `${action} ${quantity(count)}`,
  unconfirmed: ONE_UNCONFIRMED,
} as const;

/** The upload box (./FilePick.tsx). */
export const files = { choose: "Choose a file", remove: "Remove" } as const;

/** How many names a question gives before it counts the rest. */
const NAMES_MOST = 5;
const NAMES_SHORT = 3;

/** Rows by name in a question: "TEST1, TEST2 and TYPO10", and for many, "TEST1, TEST2, TEST3 and 9 more". */
export const named = (names: readonly string[]): string =>
  new Intl.ListFormat("en-IN", { type: "conjunction" }).format(
    names.length <= NAMES_MOST
      ? names
      : [...names.slice(0, NAMES_SHORT), `${quantity(names.length - NAMES_SHORT)} more`],
  );

/** Deleting something added by mistake: asked once, then gone for good (./DeleteAction.tsx). */
export const deleting = {
  open: "Delete",
  label: (name: string) => `Delete ${name}`,
  warning: (name: string) => `Delete ${name}? This can’t be undone.`,
  confirm: "Delete",
  sending: "Deleting…",
  /** Several at once (./ChosenActions.tsx): the question, and after it how many went and how many did not. */
  several: (names: readonly string[]) => `Delete ${named(names)}?`,
  done: (count: number) => `${quantity(count)} deleted.`,
  notDone: (count: number) => `${quantity(count)} not deleted.`,
  /** A switch that reaches everyone asks for a word typed before it goes. */
  typeToConfirm: (word: string) => `Type ${word} to confirm`,
} as const;

/**
 * The one way a change is sent (docs/decisions/0071-what-ops-see-before-a-setting-changes.md): boxes, then Review,
 * then the change beside what it was, sent only by Confirm. A one-press action asks its question instead, and its
 * Cancel closes it. A change line reads "Field: was → now", with no full stop; a sentence keeps its own.
 */
export const review = {
  next: "Review",
  title: "Review the change",
  send: "Confirm",
  sending: "Saving…",
  nothing: "No changes.",
} as const;

/** Beneath a box for someone's own words, how much room is left (./text-area.tsx). */
export const charactersLeft = (count: number) =>
  count === 1 ? "1 character left" : `${quantity(count)} characters left`;

/**
 * The ways out of a form or a question, said the same everywhere (./CancelButton.tsx): Cancel; Keep it, where what is
 * asked is itself a cancelling or a withdrawal, so "Cancel" would read as going ahead; and Back, a step to what came
 * before.
 */
export const DISMISS = { cancel: "Cancel", keep: "Keep it", back: "Back" } as const;

/** Asked before a form is left with something typed in it (./leave-first.tsx): one that adds, or one that changes. */
export const LEAVING = {
  asks: { adding: "Leave without adding?", changing: "Leave without saving?" },
  /** Beneath either, where it was sent and no answer came. */
  unsure: "The choices you made may not be saved.",
  yes: "Leave",
  no: "Keep editing",
} as const;

/** A line that asks and then says more, as a question's title and its words: "Delete Bandra?", "This can't be undone." */
export function askedIn(line: string): readonly [title: string, body: string | undefined] {
  const [, title, body] = /^(.*?\?)\s+(.+)$/s.exec(line) ?? [];
  return title === undefined ? [line, undefined] : [title, body];
}
