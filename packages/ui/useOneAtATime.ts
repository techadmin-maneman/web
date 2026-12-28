import { useRef, useState } from "react";
import { useHoldOpen } from "./hold-open.ts";
import { workBegun } from "./undo-out.ts";

/**
 * Runs one thing at a time, and says while it is running, so a handler that
 * awaits the API or the phone's store cannot be started twice by two taps on
 * one intent -- a gloved double tap included.
 *
 * The ref is what holds. `busy` is state and only reaches the button on the
 * next render, so a tap inside that gap would otherwise get through
 * (docs/decisions/0058-one-tap-per-intent.md).
 *
 * In a drawer it keeps the drawer open for the whole of it (./hold-open.ts), a photograph's upload and the write after
 * it together. One called above its drawer is out of the drawer's reach, so work of more than its one write is told to
 * it, by its `busy` or its `close`.
 */
export function useOneAtATime(): readonly [boolean, (work: () => Promise<void>) => Promise<void>] {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  useHoldOpen(busy);

  async function once(work: () => Promise<void>): Promise<void> {
    if (running.current) return;
    running.current = true;
    const ended = workBegun();
    setBusy(true);
    try {
      await work();
    } finally {
      running.current = false;
      ended();
      setBusy(false);
    }
  }

  return [busy, once] as const;
}
