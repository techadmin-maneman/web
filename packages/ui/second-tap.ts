// A finger taps one spot twice, and between the two what it pressed goes or changes. The second was meant for what stood
// there, never for what has come: "Not yet", tapped twice, started the visit beneath it. So a press counts on what stood
// there when the last one was made, unchanged, and on what has stood there for half a second with nobody pressing; on
// anything newer it does nothing (docs/decisions/0469-a-second-tap-is-the-firsts.md).
//
// "There" is a spot for a finger or a mouse, and for Enter and Space the control that has the keyboard. All of it is one
// value, the last press, with what stands where it was made (./standing.ts). A sheet's own first half second, for a press
// anywhere on it, is ./useRead.ts.

import { controlOf, fullNameOf, isControl, isNew, look, pressOn, staysNew, type Press } from "./standing.ts";

// The page has one finger and one keyboard, and this is started once for it.
let last: Press | null = null;
/** Whether the finger's or the mouse's press on its way counts; null where none was heard. One that does is the last. */
let isTaken: boolean | null = null;
let focused: Element | null = null;
let frame = 0;
/** Until when what stands there may be on its way: a drawer crosses in --duration-travel, a step in less. */
let until = 0;
const CROSSES_MS = 300;

/** Whether the last press was made on `now`, and it is no other control since. */
const isStill = (now: Element): boolean => last?.on === now && last.name === fullNameOf(now);

const refuse = (event: Event): void => {
  event.preventDefault();
  event.stopImmediatePropagation();
};
const forget = (): void => {
  last = null;
  isTaken = null;
};

function lookOn(): void {
  frame = 0;
  if (last === null) return;
  const now = performance.now();
  look(last, last.spot === null ? focused : null, now, true);
  if (now < until) frame = requestAnimationFrame(lookOn);
}
/** The page has changed: what stands there is looked at in each frame from now, for as long as anything takes to come. */
function lookSoon(): void {
  until = performance.now() + CROSSES_MS;
  if (last !== null && frame === 0) frame = requestAnimationFrame(lookOn);
}

/**
 * Whether a press on `on` counts, `isThere` being where the last was made. One that does is the last from here on. What is
 * found newer than the last look is not drawn yet, or on its way.
 */
function takes(on: Element, spot: Press["spot"], now: number, isThere: boolean): boolean {
  const before = isThere ? last : null;
  if (before !== null) {
    look(before, on, now, frame !== 0);
    const isRefused = isNew(before, on, now, spot);
    staysNew(before, now);
    if (isRefused) return false;
  }
  last = pressOn(on, spot, now, before);
  // Something may be on its way across already, with no press till now to look at it for.
  if (performance.now() < until) lookSoon();
  return true;
}

function pointerDown({ button, clientX: x, clientY: y, pointerType, target, timeStamp }: PointerEvent): void {
  const on = controlOf(target);
  if (button !== 0 || on === null) return;
  const from = last?.spot ?? null;
  const isThere = from !== null && Math.hypot(x - from.x, y - from.y) <= from.reach;
  // How far off a second press lands at most, in px. A mouse hardly moves between the two.
  const reach = pointerType === "mouse" ? 10 : 40;
  isTaken = takes(on, { x, y, reach }, timeStamp, isThere);
}

/**
 * Whether the finger's or the mouse's press on its way counts, for a part that acts as a finger moves or is lifted, which
 * no click tells of (./StarRating.tsx). Asked as the press is made, and yes where a page has not started the rule.
 */
export const pressCounts = (): boolean => isTaken !== false;

function clicked(event: MouseEvent): void {
  // One with no count is a key's, a screen reader's or the page's own.
  if (event.detail === 0) return;
  const on = controlOf(event.target);
  const counts = isTaken;
  // A label's click is followed by one on its box, which is the same press.
  isTaken = null;
  if (counts === null || on === null) return;
  // On bare ground it presses no control, so where in it the finger ends is no matter.
  const isEndedThere = isControl(on) ? isStill(on) : last !== null && !isControl(last.on) && last.on.isConnected;
  if (!counts || !isEndedThere) refuse(event);
}

/** Enter and Space, on the control that has the keyboard. Any other key is another act, after which all counts. */
function keyDown(event: KeyboardEvent): void {
  const { key, repeat, target, timeStamp } = event;
  const on = controlOf(target);
  const isTyped = key === " " && on?.matches("input:not([type=checkbox], [type=radio]), textarea") === true;
  const isPress = (key === "Enter" || key === " ") && !event.isComposing;
  // Where it would press nothing, or is to answer at once.
  const isFree = on === null || !isControl(on) || on.localName === "dialog";
  if (!isPress || (isFree && !repeat)) forget();
  if (!isPress || isFree) return;
  if (isTyped && !repeat) forget();
  // Held, it counts on what it began on, which is then the last press, and only until that has been sent.
  const isByKey = last?.spot === null;
  const counts = repeat
    ? isByKey && last?.things.get(on)?.isSent === false && isStill(on)
    : takes(on, null, timeStamp, isByKey);
  if (!counts) refuse(event);
}

/** What was pressed there is being sent, or has been: it is new as that ends, whether it was taken or refused. */
function changed(records: readonly MutationRecord[]): void {
  for (const { attributeName, target } of records) {
    const thing = attributeName === "aria-busy" ? last?.things.get(target as Element) : undefined;
    if (thing?.isPressed === true) Object.assign(thing, { isSent: true, since: performance.now() });
  }
  lookSoon();
}

function hear(types: string, hears: (event: never) => void): void {
  for (const type of types.split(" ")) addEventListener(type, hears as (event: Event) => void, true);
}

/** Starts it for the page, once, as the app starts. */
export function refuseSecondTaps(): void {
  hear("pointerdown", pointerDown);
  hear("click", clicked);
  hear("keydown", keyDown);
  // A finger that turned into a scroll pressed nothing.
  hear("pointercancel wheel", forget);
  hear("focusin", ({ target }: FocusEvent) => {
    focused = controlOf(target);
    lookSoon();
  });
  hear("scroll toggle load resize", lookSoon);
  new MutationObserver(changed).observe(document, {
    attributes: true,
    characterData: true,
    childList: true,
    subtree: true,
  });
}
