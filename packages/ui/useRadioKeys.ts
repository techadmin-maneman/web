// The keys of a few choices drawn as buttons, of which one is chosen (./ToggleGroup.tsx, ./Segmented.tsx), as a browser's
// own radios have them: one Tab stop, on the one chosen or the first, and the arrows, Home and End move and choose. Tabs
// (./Tabs.tsx) have the same, but for the arrows up and down, which scroll the page.

import { createContext, useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from "react";

/** Whether a pill stands in a group of which one is chosen, and is a radio of it. */
export const InToggleGroup = createContext(false);

/** What says a choice is the one chosen, by what the choices are. */
const CHOSEN = { radio: "aria-checked", tab: "aria-selected" } as const;
type Role = keyof typeof CHOSEN;

const choicesIn = (group: HTMLElement, role: Role): HTMLButtonElement[] => [
  ...group.querySelectorAll<HTMLButtonElement>(`button[role="${role}"]:not(:disabled)`),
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

export function useRadioKeys(given?: RefObject<HTMLDivElement | null>, role: Role = "radio") {
  const own = useRef<HTMLDivElement>(null);
  const group = given ?? own;
  // Each time it is drawn: the one chosen, and which can be used, may have changed.
  useLayoutEffect(() => {
    if (group.current === null) return;
    const choices = choicesIn(group.current, role);
    const stop = choices.find((each) => each.getAttribute(CHOSEN[role]) === "true") ?? choices[0];
    for (const each of choices) each.tabIndex = each === stop ? 0 : -1;
  });
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Alt and an arrow is the browser's Back.
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (role === "tab" && (event.key === "ArrowUp" || event.key === "ArrowDown")) return;
    const choices = choicesIn(event.currentTarget, role);
    const at = choices.findIndex((each) => each === event.target);
    const next = at === -1 ? null : movedTo(event.key, at, choices.length);
    if (next === null) return;
    event.preventDefault();
    if (next === at) return;
    choices[next]?.focus();
    choices[next]?.click();
  };
  return { ref: group, onKeyDown };
}
