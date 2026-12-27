// What a box says as it is left can move what stands beneath it: by the press that left it, Save would be gone from under
// the pointer, and the press lost. Held until that press lands, and done before it is acted on, so what is saved is what
// was typed. It is done as it stands by then, so nothing changed since the box was left is undone, and not at all once the
// box is gone. Left by the keyboard, there is no press to wait for.

import { useEffect, useLayoutEffect, useRef } from "react";

export function useAfterPress(act: () => unknown): () => void {
  const isDown = useRef(false);
  const now = useRef<(() => unknown) | null>(act);
  useLayoutEffect(() => {
    now.current = act;
    return () => {
      now.current = null;
    };
  });
  useEffect(() => {
    const gone = new AbortController();
    for (const type of ["pointerdown", "pointerup", "pointercancel"]) {
      const on = () => {
        isDown.current = type === "pointerdown";
      };
      document.addEventListener(type, on, { capture: true, signal: gone.signal });
    }
    return () => {
      gone.abort();
    };
  }, []);
  return () => {
    if (!isDown.current) {
      now.current?.();
      return;
    }
    const over = new AbortController();
    const once = () => {
      if (over.signal.aborted) return;
      over.abort();
      now.current?.();
    };
    const listening = { capture: true, signal: over.signal };
    document.addEventListener("click", once, listening);
    document.addEventListener("pointercancel", once, listening);
    // Let go elsewhere than it went down, a press ends in no click.
    document.addEventListener("pointerup", () => setTimeout(once), listening);
  };
}
