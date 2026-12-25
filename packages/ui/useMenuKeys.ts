// The keyboard in a menu's panel (./Popover.tsx): the arrows, Home and End move along its items, a letter goes to the
// next item that starts with it, and Tab closes it and goes on. One that holds controls of its own, a form or a theme's
// choice, keeps Tab going round inside it, and leaves the arrows to them; a long list (./PickList.tsx) has its own.

import type { KeyboardEvent, RefObject } from "react";

/** What a menu's own items are marked by. */
export const MENU_ITEM = { "data-menu-item": "" } as const;

const ITEMS = "[data-menu-item]";
const CONTROLS = "a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)";

const all = (panel: HTMLElement, what: string) => [...panel.querySelectorAll<HTMLElement>(what)];

/** Puts the keyboard on the item chosen now, else the first. */
export function focusMenu(panel: HTMLElement): void {
  const items = all(panel, ITEMS);
  const at = items.find((each) => each.getAttribute("aria-current") === "true") ?? items[0] ?? all(panel, CONTROLS)[0];
  at?.focus();
}

function keepInside(event: KeyboardEvent, controls: readonly HTMLElement[]): void {
  const edge = event.shiftKey ? controls[0] : controls.at(-1);
  if (document.activeElement !== edge) return;
  event.preventDefault();
  (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
}

function goingTo(key: string, items: readonly HTMLElement[]): HTMLElement | undefined {
  const at = items.findIndex((each) => each === document.activeElement);
  if (key === "ArrowDown") return items[(at + 1) % items.length];
  if (key === "ArrowUp") return items.at(at <= 0 ? -1 : at - 1);
  if (key === "Home") return items[0];
  if (key === "End") return items.at(-1);
  if (key.length !== 1 || key === " ") return undefined;
  const after = [...items.slice(at + 1), ...items.slice(0, at + 1)];
  return after.find((each) => each.textContent.trim().toLowerCase().startsWith(key.toLowerCase()));
}

/** `close` puts the keyboard back on the button, from where Tab goes on. */
export function useMenuKeys(panel: RefObject<HTMLElement | null>, close: () => void) {
  return (event: KeyboardEvent) => {
    const shown = panel.current;
    if (shown === null || event.ctrlKey || event.metaKey || event.altKey) return;
    if (shown.querySelector('[role="listbox"]') !== null) {
      if (event.key === "Tab") close();
      return;
    }
    const controls = all(shown, CONTROLS);
    const holdsMore = controls.some((each) => !each.matches(ITEMS));
    if (event.key === "Tab") {
      if (holdsMore) keepInside(event, controls);
      else close();
      return;
    }
    if (holdsMore) return;
    const to = goingTo(event.key, all(shown, ITEMS));
    if (to === undefined) return;
    event.preventDefault();
    to.focus();
  };
}
