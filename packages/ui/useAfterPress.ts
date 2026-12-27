// What a box says as it is left can move what stands beneath it, from under the press that left it. So it is held until
// that press is let go, which settles what it lands on, and done before it is acted on: what is saved is what was typed, and
// a tick pressed turns after it. It is done as the box stands by then, and not once it is gone. Left by the keyboard, there
// is no press to wait for; one elsewhere that leaves the keyboard in the box, as a finger's may, counts as leaving.

import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { flushSync } from "react-dom";

export function useAfterPress(box: RefObject<HTMLElement | null>, act: () => unknown): () => void {
  const press = useRef({ isDown: false, isOwed: false });
  const now = useRef<(() => unknown) | null>(act);
  useLayoutEffect(() => {
    now.current = act;
    return () => {
      now.current = null;
    };
  });
  const read = useCallback((isDown = false) => {
    press.current = { isDown, isOwed: isDown };
    if (!isDown) now.current?.();
  }, []);
  useEffect(() => {
    const isAway = (at: EventTarget | null) =>
      at instanceof Element && box.current?.contains(document.activeElement) === true && !box.current.contains(at);
    const letGo = () => {
      if (press.current.isOwed) read();
      press.current.isDown = false;
    };
    const heard: Record<string, (event: Event) => void> = {
      mousedown: ({ target }) => (press.current = { isDown: true, isOwed: press.current.isOwed || isAway(target) }),
      mouseup: letGo,
      // One over a button that is off, a drag or a menu may never end in a `mouseup`.
      pointerup: () => setTimeout(letGo),
      dragend: letGo,
      keydown: letGo,
      // Pressed by voice or a script, with no pointer: a tick has turned by now, and says so first.
      click: ({ target }) => {
        if (!(press.current.isOwed || isAway(target))) return;
        if (target instanceof Element && target.closest("input, label") === null) flushSync(read);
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
    read(press.current.isDown);
  };
}
