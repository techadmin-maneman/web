// What a box says as it is left can move what stands beneath it, from under the press that left it. So it is read as that
// press ends, which settles what it lands on: what is saved is what was typed, and a tick pressed turns after it. It is read
// as it stands by then, and not once it is gone. A press elsewhere that leaves the keyboard in it, as a finger's may, counts.

import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { flushSync } from "react-dom";

export function useAfterPress(box: RefObject<HTMLElement | null>, act: () => unknown): () => void {
  // No press; one that has not left the box; one that has, whose words are read as it ends.
  const press = useRef<"none" | "down" | "owed">("none");
  const now = useRef<(() => unknown) | null>(act);
  useLayoutEffect(() => {
    now.current = act;
    return () => {
      now.current = null;
    };
  });
  const read = useCallback(() => {
    press.current = "none";
    now.current?.();
  }, []);
  useEffect(() => {
    const isAway = (at: EventTarget | null) =>
      at instanceof Element && box.current?.contains(document.activeElement) === true && !box.current.contains(at);
    const letGo = () => {
      // Drawn at once: a voice tool's click comes in the same go, and acts on the form as it is drawn.
      if (press.current === "owed") flushSync(read);
      press.current = "none";
    };
    const heard: Record<string, (event: Event) => void> = {
      mousedown: ({ target }) => (press.current = press.current === "owed" || isAway(target) ? "owed" : "down"),
      mouseup: letGo,
      // One over a button that is off, a drag or a menu may never end in a `mouseup`.
      pointerup: () => setTimeout(letGo),
      dragend: letGo,
      keydown: letGo,
      // Pressed next by a script, with no pointer: a tick has turned by now, and says so first.
      click: ({ target }) => {
        const isOwed = press.current === "owed" || isAway(target);
        if (isOwed && target instanceof Element && !target.closest("input, label")) flushSync(read);
      },
    };
    const gone = new AbortController();
    for (const [type, on] of Object.entries(heard))
      document.addEventListener(type, on, { capture: true, signal: gone.signal });
    return () => {
      gone.abort();
    };
  }, [box, read]);
  return () => {
    if (press.current === "none") read();
    else press.current = "owed";
  };
}
