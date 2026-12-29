// What was just done, said once at the foot of the window, one message at a time: a new one takes the last one's place.
// It is kept here and not by the screen that says it, so it outlives a drawer that closes and a page left behind.
// ./Messages.tsx draws it, once in each app.
//
//   say({ words: SAID.removed, undo: putBack });
//   say({ words: `${name}: ${refusal}`, tone: "failed", again: send });

export type Undo = () => Promise<string | Unsettled | null>;

/** An Undo whose write may not have landed: what to say, with Try again, which is an Undo too. */
export interface Unsettled {
  readonly words: string;
  readonly undo: Undo;
}

export interface Saying {
  readonly words: string;
  /** What failed is an alert, stays longer, and has a warning's icon. */
  readonly tone?: "done" | "failed" | undefined;
  /** Puts it back, once: null when it has, or why it could not. Drawn only where the app gives `Messages` its `undoes`. */
  readonly undo?: Undo | undefined;
  /** What its Undo puts back is kept in this browser, and shown by what hears of it: nothing is read again after. */
  readonly here?: boolean | undefined;
  /** Try again, for what failed. */
  readonly again?: (() => void) | undefined;
  /** Any other thing to do about it, in the app's own words. */
  readonly action?: { readonly label: string; readonly onPress: () => void } | undefined;
  /** It stays until it is answered or sent away: what was pressed for has not come. */
  readonly lasts?: boolean | undefined;
  /** A row's: it goes as anything else is begun (./one-undo.ts). */
  readonly passing?: boolean | undefined;
  /** What it is about: one said under the key of the one showing changes its words where it stands. */
  readonly key?: string | undefined;
}

/** A message as it is drawn: `nth` tells the same words said twice apart. */
export interface Said extends Saying {
  readonly nth: number;
  readonly key: string;
  /** It stays until it is answered, sent away or taken down: a new version of the app. */
  readonly stays: boolean;
}

let count = 0;
let last: Said | null = null;
let standing: Said | null = null;
/** Whether the app that drew messages has gone, and none has come since. */
let isGone = false;
const listeners = new Set<() => void>();

const tell = () => {
  for (const listener of listeners) listener();
};

function made(saying: Saying, stays: boolean): Said {
  count += 1;
  return { ...saying, nth: count, key: saying.key ?? String(count), stays };
}

/** Says it, in place of whatever was said before, and gives back what `hush` takes down. */
export function say(saying: Saying): Said {
  const said = made(saying, false);
  if (isGone) return said;
  last = said;
  tell();
  return said;
}

/** Stands a message until what this gives back takes it down. It gives way to whatever is said, and comes back after. */
export function stand(saying: Saying): () => void {
  const mine = made(saying, true);
  standing = mine;
  tell();
  return () => {
    if (standing !== mine) return;
    standing = null;
    tell();
  };
}

/** What to draw now, or null. */
export const saidNow = (): Said | null => last ?? standing;

/** Takes one message down, and no other: one said since stays. */
export function hush({ nth }: Said): void {
  if (last?.nth === nth) last = null;
  else if (standing?.nth === nth) standing = null;
  else return;
  tell();
}

/** Leaves one message up without its button, whose screen has gone and could not say what came of another press. */
export function offerNoMore({ nth }: Said): void {
  if (last?.nth !== nth || (last.again ?? last.action) === undefined) return;
  last = { ...last, again: undefined, action: undefined };
  tell();
}

/**
 * Takes down what was said, as the app that drew it goes, and drops what is said until messages are drawn again: the next
 * person signed in never reads it.
 */
export function forgetSaid(): void {
  last = null;
  isGone = true;
  tell();
}

/** Messages are drawn: called before any effect of the screen drawn with them, whose first words are then said. */
export function hearSaid(): void {
  isGone = false;
}

export function onSaid(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
