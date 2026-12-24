// The keyboard, as a press adds a box and the button pressed goes or moves: it goes on to the box added.

import { useEffect, useRef, type RefObject } from "react";

/** For what holds the last of so many boxes: its list takes the keyboard as another is added. */
export function useAddedBox<Holder extends HTMLElement>(many: number): RefObject<Holder | null> {
  const last = useRef<Holder>(null);
  const before = useRef(many);
  useEffect(() => {
    if (many > before.current) last.current?.querySelector<HTMLElement>("input, select")?.focus();
    before.current = many;
  }, [many]);
  return last;
}
