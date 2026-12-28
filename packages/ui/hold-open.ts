// What keeps a drawer open (./Drawer.tsx) while something in it is on its way: left then, by the cross or Escape, it
// would be done with nobody told, and done again. A write holds every drawer open over the page from the moment it goes
// (`writeSent`, told by the app's client), however its form sends it; work of several steps holds its own drawer for
// the whole of it (./useOneAtATime.ts).

import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore } from "react";

let out = 0;
let sentFrom: Element | null = null;
const listeners = new Set<() => void>();
const begins = new Set<() => void>();

function tell(): void {
  for (const listener of listeners) listener();
}

/** A write as it goes, from wherever the focus is; what it gives back is called once it is answered. */
export function writeSent(): () => void {
  if (out === 0) sentFrom = document.activeElement;
  out += 1;
  for (const begun of begins) begun();
  tell();
  return () => {
    out -= 1;
    if (out === 0) sentFrom = null;
    tell();
  };
}

/** Calls `begun` as each write goes, until what it gives back is called. */
export function onWriteSent(begun: () => void): () => void {
  begins.add(begun);
  return () => {
    begins.delete(begun);
  };
}

/** Where the focus was as the writes now on their way began, which a box held while they send loses; null with none. */
export const focusWas = (): Element | null => sentFrom;

function join(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const isWriteOut = () => out > 0;

let undos = 0;

/** An Undo as it is pressed; what it gives back is called once it has ended, its page read again. */
export function undoBegun(): () => void {
  undos += 1;
  tell();
  return () => {
    undos -= 1;
    tell();
  };
}

const isUndoOut = () => undos > 0;

/** Whether an Undo is out: a record sent whole meanwhile would go as it was before it, and over it. */
export const useUndoOut = () => useSyncExternalStore(join, isUndoOut, isUndoOut);

/** Whether any write of the app's is on its way. */
const useWriteOut = () => useSyncExternalStore(join, isWriteOut, isWriteOut);

/** Holds the drawer it is called in; what it gives back lets go. Null outside a drawer. */
export const HoldOpen = createContext<(() => () => void) | null>(null);

/** Whether the drawer or sheet this is drawn in is held: its Cancel and Back (./CancelButton.tsx) wait, as its Close does. */
export const Held = createContext(false);

/** Closes the drawer this is drawn in, as its cross does: what a Cancel given nothing else to do does. Null outside one. */
export const CloseDrawer = createContext<(() => void) | null>(null);

const nothing = () => undefined;

/**
 * Told of a change to what is filled in that is neither typed nor marked as chosen, as a line taken out or a day picked:
 * the drawer this is drawn in then stays for a press outside it, as for words typed (./Drawer.tsx).
 */
export const DrawerChanged = createContext<() => void>(nothing);

/** Whether a write, or anything in a drawer, holds it, and what HoldOpen gives its contents. */
export function useHolds(): readonly [boolean, () => () => void] {
  const [holds, setHolds] = useState(0);
  const writeOut = useWriteOut();
  const hold = useCallback(() => {
    setHolds((count) => count + 1);
    return () => {
      setHolds((count) => count - 1);
    };
  }, []);
  return [holds > 0 || writeOut, hold] as const;
}

/** Holds the drawer this is drawn in, if it is in one, for as long as `busy`. */
export function useHoldOpen(busy: boolean): void {
  const hold = useContext(HoldOpen);
  useEffect(() => (busy && hold !== null ? hold() : undefined), [busy, hold]);
}
