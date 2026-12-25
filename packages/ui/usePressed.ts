import { useState } from "react";

/** What a button of several takes: whether it is the busy one, whether it waits for another, and its press. */
export interface Pressed {
  readonly busy: boolean;
  /** Another of them is sending: a press does nothing, and it keeps its look. */
  readonly settling: boolean;
  readonly disabled: boolean;
  readonly onClick: () => void;
}

/**
 * For buttons that wait on one another, as Approve beside Decline: while what one of them sent is on its way, the one
 * pressed is busy, and the others send nothing. All of them keep their look and the keyboard. Each has a name of its own;
 * `waits` turns one off for a reason of its own, as a reason not yet given.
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
    settling: busy && pressed !== name && !waits,
    disabled: waits,
    onClick: () => {
      setPressed(name);
      act();
    },
  });
}
