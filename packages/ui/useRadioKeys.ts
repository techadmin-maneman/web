// The keys of a few choices drawn as buttons, of which one is chosen (./ToggleGroup.tsx, ./Segmented.tsx), as a browser's
// own radios have them: one Tab stop, on the one chosen or the first, and the arrows, Home and End move and choose.

import { createContext, useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from "react";

/** Whether a pill stands in a group of which one is chosen, and is a radio of it. */
export const InToggleGroup = createContext(false);

const radiosIn = (group: HTMLElement): HTMLButtonElement[] => [
  ...group.querySelectorAll<HTMLButtonElement>('button[role="radio"]:not(:disabled)'),
];

/** Which of `many` a key goes to from the one at `at`; null for a key that moves nowhere. */
function movedTo(key: string, at: number, many: number): number | null {
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return (at + 1) % many;
    case "ArrowLeft":
    case "ArrowUp":
      return (at + many - 1) % many;
    case "Home":
      return 0;
    case "End":
      return many - 1;
    default:
      return null;
  }
}

export function useRadioKeys(given?: RefObject<HTMLDivElement | null>) {
  const own = useRef<HTMLDivElement>(null);
  const group = given ?? own;
  // Each time it is drawn: the one chosen, and which can be used, may have changed.
  useLayoutEffect(() => {
    if (group.current === null) return;
    const radios = radiosIn(group.current);
    const stop = radios.find((radio) => radio.getAttribute("aria-checked") === "true") ?? radios[0];
    for (const radio of radios) radio.tabIndex = radio === stop ? 0 : -1;
  });
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Alt and an arrow is the browser's Back.
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const radios = radiosIn(event.currentTarget);
    const at = radios.findIndex((radio) => radio === event.target);
    const next = at === -1 ? null : movedTo(event.key, at, radios.length);
    if (next === null) return;
    event.preventDefault();
    if (next === at) return;
    radios[next]?.focus();
    radios[next]?.click();
  };
  return { ref: group, onKeyDown };
}
