import { useState } from "react";

/** What a button of several takes: its own busy state, the others' off, and its press. */
export interface Pressed {
  readonly busy: boolean;
  readonly disabled: boolean;
  readonly onClick: () => void;
}

/**
 * For buttons that wait on one another, as Approve beside Decline: while what one of them sent is on its way, the one
 * pressed is busy, keeping its look and the keyboard, and the others are off. Each has a name of its own; `waits` turns
 * one off for a reason of its own, as a reason not yet given.
 */
export function usePressed(busy: boolean) {
  const [pressed, setPressed] = useState<string | null>(null);
  // Forgotten once it is answered: what another part of the screen sends next was not its press.
  const [was, setWas] = useState(busy);
  if (was !== busy) {
    setWas(busy);
    if (!busy) setPressed(null);
  }
  return (name: string, act: () => unknown, waits = false): Pressed => ({
    busy: busy && pressed === name,
    disabled: waits || (busy && pressed !== name),
    onClick: () => {
      setPressed(name);
      act();
    },
  });
}
