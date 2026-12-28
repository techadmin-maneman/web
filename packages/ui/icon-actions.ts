// Whether a button that names an icon draws its icon alone, its words read aloud and shown on hover or focus
// (./ActionTips.tsx): true in the ops console, whose main acts alone are in words
// (docs/decisions/0460-the-main-act-in-words.md); elsewhere a button keeps its words.

import { createContext, isValidElement, useContext, type ReactNode } from "react";
import { VisuallyHidden } from "./VisuallyHidden.tsx";

export const IconActions = createContext(false);

/** Whether an Undo is on its way: what would begin anything then waits, as beside a button that works. */
export const UndoOut = createContext(false);

/** Whether a button waits for an Undo. One that only closes what is open (`data-leaves`) or leads to the SOS (`data-at-once`) never does. */
export const useWaits = (button: object): boolean =>
  useContext(UndoOut) && !("data-leaves" in button || "data-at-once" in button);

/** An icon a part shared with the other apps draws in the console alone: elsewhere its button keeps its words. */
export const useActionIcon = (icon: string): string | undefined => (useContext(IconActions) ? icon : undefined);

/** The words a button shows, for its hover label: its text and the text inside its elements, not what only a
 * screen reader hears. */
export function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return node.type === VisuallyHidden ? "" : textOf(node.props.children);
  }
  return "";
}
