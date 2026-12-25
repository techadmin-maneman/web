import { useEffect, useRef, type RefObject } from "react";

/**
 * A ref for an element that takes the keyboard as it first draws: a panel that opens where the button that opened it
 * stood, so it is read at once and never opens out of sight. The element needs tabIndex={-1} unless it is a control.
 */
export function useFocusOnMount<T extends HTMLElement>(): RefObject<T | null> {
  const element = useRef<T>(null);
  useEffect(() => {
    const { current: drawn } = element;
    drawn?.focus();
    if (drawn === null || document.activeElement === drawn) return undefined;
    // Drawn in a drawer's foot as the question that stood there goes, it is hidden until the next frame.
    const shown = requestAnimationFrame(() => {
      drawn.focus();
    });
    return () => {
      cancelAnimationFrame(shown);
    };
  }, []);
  return element;
}
