// One Undo at a time (docs/decisions/0474-one-undo-at-a-time.md). A row's Undo sends its record as it
// was, so it may never overlap another act: it is offered until anything else is begun, and while it is on its way
// nothing else begins. Every press of the app passes here, before what was pressed hears it, so no form or list has to
// ask. A write no press began waits in the app's client (`anew`, packages/web-kit/api.ts).

import { useSyncExternalStore } from "react";
import { onWriteSent } from "./hold-open.ts";
import { hush, saidNow } from "./say.ts";
import { onTopmost } from "./useModal.ts";

/** What begins something when it is pressed; `data-turns` marks a switch's own words. */
const PRESSED =
  "button, summary, [role=option], [role=gridcell], [data-turns], input:is([type=checkbox], [type=radio], [type=button], [type=submit], [type=file])";
/** What only goes somewhere or closes what is open, and the message itself. */
const HARMLESS = "a, [data-leaves], [data-messages]";
/** Pressed again as it works, or before it can act, nothing is begun. */
const IDLE = "[aria-busy=true], [aria-disabled=true]";
/** A list of choices takes Enter and Space with no click; the box that searches one takes Enter alone. */
const CHOOSES: Readonly<Record<string, string>> = {
  Enter: "[role=listbox], [role=option], [role=combobox]",
  " ": "[role=listbox], [role=option]",
};

const undos = new Set<symbol>();
const listeners = new Set<() => void>();
const tell = () => {
  for (const listener of listeners) listener();
};

/** Something is begun: what a row said goes, its Undo with it, and never lies over a question. */
export function actBegun(isQuestion = false): void {
  if (isUndoOut() && !isQuestion) return;
  takeDown(isQuestion);
}

function takeDown(isQuestion: boolean): void {
  const said = saidNow();
  // Why an Undo was refused is still to be read, but for a question it would cover.
  if (said === null || (said.passing !== true && said.undo === undefined)) return;
  if (isQuestion || said.tone !== "failed") hush(said);
}

/** An Undo as it is pressed; what it gives back is called once the page has read again. */
export function undoBegun(): () => void {
  const mine = Symbol("undo");
  undos.add(mine);
  tell();
  return () => {
    if (undos.delete(mine)) tell();
  };
}

const isUndoOut = () => undos.size > 0;
const join = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
/** Whether an Undo is on its way, for the buttons that then wait (`UndoOut`, ./icon-actions.ts). */
export const useUndoOut = () => useSyncExternalStore(join, isUndoOut, isUndoOut);

function begins(event: Event): boolean {
  const { target, type } = event;
  if (!(target instanceof Element)) return false;
  const pressed = target.closest(`${PRESSED}, ${HARMLESS}`);
  if (pressed?.matches(HARMLESS) === true || target.closest("[data-messages]") !== null) return false;
  if (type === "click") return pressed !== null && (isUndoOut() || !pressed.matches(IDLE));
  if (type === "change") return target.matches("select, input[type=file]");
  if (event instanceof KeyboardEvent) {
    const chooses = CHOOSES[event.key];
    return chooses !== undefined && !event.isComposing && target.closest(chooses) !== null;
  }
  return true;
}

function heard(event: Event): void {
  if (!begins(event)) return;
  if (!isUndoOut()) actBegun();
  // Refused, a choice made or a file dropped would leave its box and the page apart: its write waits instead.
  else if (event.type !== "change" && event.type !== "drop") {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
}

/** Hears the whole window until what it gives back is called: ./Messages.tsx starts it, which each app draws once. */
export function hearActs(): () => void {
  const types = ["click", "submit", "keydown", "change", "drop"];
  for (const type of types) window.addEventListener(type, heard, true);
  const openNow = () => new Set(document.querySelectorAll("dialog[open]"));
  let open = openNow();
  // A dialog newly open may be a question, opened by an answer or the address with no press of its own.
  const stopOpening = onTopmost(() => {
    const now = openNow();
    if ([...now].some((each) => !open.has(each))) actBegun();
    open = now;
  });
  const stopWriting = onWriteSent(() => {
    if (!isUndoOut()) takeDown(false);
  });
  return () => {
    for (const type of types) window.removeEventListener(type, heard, true);
    stopOpening();
    stopWriting();
    // The app has gone, a session's end say: what it left on its way holds nothing in the next.
    undos.clear();
    tell();
  };
}
