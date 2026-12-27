// jsdom lays nothing out, so a test of where a press lands gives each part its place itself: `data-at="left top width
// height"`. A press lands on the last part drawn at its spot that a finger can reach, in the dialog on top if one is open.

import { act } from "react";
import { vi } from "vitest";

/** Where a part stands, or null for one the test has given no place. */
function placeOf(part: Element): DOMRect | null {
  const at = part.getAttribute("data-at")?.split(" ").map(Number);
  return at === undefined ? null : new DOMRect(at[0], at[1], at[2], at[3]);
}

function onSpot(x: number, y: number): Element {
  const top = [...document.querySelectorAll("dialog[open]")].at(-1);
  const drawn = [...(top ?? document).querySelectorAll("[data-at]")].filter((part) => {
    const box = placeOf(part);
    // What a sheet still unread or hurried holds takes no press by its styles (packages/ui/sheet.module.css).
    const isReached = part.closest("[inert], [data-leaving], dialog[data-unread]") === null;
    return isReached && box !== null && x >= box.left && x < box.right && y >= box.top && y < box.bottom;
  });
  return drawn.at(-1) ?? top ?? document.body;
}

/** Lays the page out by its `data-at`s, or by what `standing` finds. Call it with the timers faked: a press's time is theirs. */
export function layOut(standing: (x: number, y: number) => Element = onSpot): void {
  Reflect.set(document, "elementFromPoint", standing);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return placeOf(this) ?? new DOMRect();
  });
}

/** What was pressed is forgotten, as by any key, and what waits to be looked at is, before the timers go. */
export async function startAfresh(): Promise<void> {
  await says(document.body, new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await wait(20);
}

/** What the browser says, as it says it: with its own time, and what it changes on the page heard of before the next. */
export async function says(on: Element, event: Event, at = performance.now()): Promise<boolean> {
  Object.defineProperty(event, "timeStamp", { value: at });
  let isTaken = false;
  await act(async () => {
    isTaken = on.dispatchEvent(event);
    await Promise.resolve();
  });
  return isTaken;
}

/** Lets time go by, frames and all. */
export async function wait(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

export type By = "touch" | "mouse" | "pen";

/** A finger, a mouse or a pen down on a spot. */
export const down = (x: number, y: number, by: By = "touch", at = performance.now()) =>
  says(
    onSpot(x, y),
    new PointerEvent("pointerdown", { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerType: by }),
    at,
  );

/** The click a browser makes as it is lifted, on what stands there by then. A label's is followed by one on its box. */
export async function lift(x: number, y: number): Promise<void> {
  const on = onSpot(x, y);
  await says(on, new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: y }));
}

export async function tap(x: number, y: number, by: By = "touch"): Promise<void> {
  await down(x, y, by);
  await lift(x, y);
}

/** A key down on what has the keyboard, and what the browser does of it: Enter and Space click a button. */
export async function press(key: string, repeat = false): Promise<void> {
  const on = document.activeElement ?? document.body;
  const isTaken = await says(on, new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key, repeat }));
  if (!isTaken || (key !== "Enter" && key !== " ")) return;
  const form = on instanceof HTMLInputElement && key === "Enter" ? on.form : null;
  const pressed = form?.querySelector("button") ?? (on instanceof HTMLButtonElement ? on : null);
  if (pressed !== null) await says(pressed, new MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
}
