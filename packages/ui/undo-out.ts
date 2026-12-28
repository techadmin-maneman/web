// What the whole app knows of the Undo on its way (./one-undo.ts): its buttons, which wait for it, and its questions, which
// a message never lies over. Apart from what hears every press, which loads with the messages: these are in each app's
// first script.

import { useSyncExternalStore } from "react";

const undos = new Set<symbol>();
const buttons = new Set<() => void>();
const questions = new Set<() => void>();
const tell = (listeners: ReadonlySet<() => void>) => {
  for (const listener of listeners) listener();
};
const joins = (listeners: Set<() => void>) => (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** An Undo as it is pressed; what it gives back is called once the page has read again. */
export function undoBegun(): () => void {
  const mine = Symbol("undo");
  undos.add(mine);
  tell(buttons);
  return () => {
    if (undos.delete(mine)) tell(buttons);
  };
}

/** The app has gone: what it left on its way holds nothing in the next. */
export function forgetUndos(): void {
  undos.clear();
  tell(buttons);
}

export const isUndoOut = () => undos.size > 0;
const join = joins(buttons);
/** Whether an Undo is on its way, for the buttons that then wait (`UndoOut`, ./icon-actions.ts). */
export const useUndoOut = () => useSyncExternalStore(join, isUndoOut, isUndoOut);

/** A question is placed (./ConfirmSheet.tsx), told to what `onQuestion` was given. */
export const questionPlaced = () => {
  tell(questions);
};
export const onQuestion = joins(questions);

let running = 0;
/** Work of one or more steps, from its press; what it gives back is called as it ends (./useOneAtATime.ts). */
export function workBegun(): () => void {
  running += 1;
  return () => {
    running -= 1;
  };
}
export const worksRunning = () => running;
