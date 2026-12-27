// What stands where the last press was made, and whether it is newer than that press: what ./second-tap.ts decides by.
// Nothing says that it came or went. It is looked at, as the press is made and in each frame as the page changes.

import { READ, UNREAD_MS } from "./useRead.ts";

/**
 * What a press is made on, but what is marked to answer at once: the way to the SOS, and the SOS. A dialog is one too: a
 * press beside it closes it.
 */
const CONTROLS =
  ":is(a, button, dialog, input, label, select, summary, textarea, [role=gridcell], [role=option]):not([data-at-once])";
/** What a hit test does not find for a while, though it has gone nowhere. */
const UNFOUND = "[inert], [data-hurried]";

/** A control as a person sees it: what tells it from another, and its place. */
interface Seen {
  readonly name: string;
  readonly box: DOMRect;
}
/** A control that stands there. */
interface Thing {
  /** Null once it is not there. */
  is: Seen | null;
  /** The same as the last press was made, by its words, had it stood there by then. */
  was: Seen | null;
  /** Since when it has stood so with nobody pressing there: for ever, where nothing says it came. */
  since: number;
}
interface Spot {
  readonly x: number;
  readonly y: number;
  /** How far from it a second press lands at most. */
  readonly reach: number;
}
/** The last press that counted, and what stands where it was made. */
export interface Press {
  readonly on: Element;
  readonly name: string;
  /** Null for a key's, which is made where the keyboard is. */
  readonly spot: Spot | null;
  readonly things: Map<Element, Thing>;
  /** Whether what it was made on has been busy since. */
  isSent: boolean;
  /** When what stands there was last looked at. */
  lookedAt: number;
}

type Said = string | null | undefined;
/** With no figures: a count or a clock that ticks is nothing new. */
const plain = (...said: Said[]): string => said.join(" ").replace(/[\d.,:]+/g, "");

/** What a press on `target` is made on: the control it is in, else itself. */
export const controlOf = (target: EventTarget | null): Element | null =>
  target instanceof Element ? (target.closest(CONTROLS) ?? target) : null;
export const isControl = (part: Element): boolean => part.matches(CONTROLS);

/**
 * What tells a control from another: its words. All that stands in a dialog is more than its own, and a box's are what is
 * typed in it, so each is told by itself alone.
 */
const nameOf = (control: Element): string =>
  control.matches("dialog, textarea") ? "" : plain(control.ariaLabel, control.textContent);

/**
 * What tells a control from itself once it is another's: the names of the parts it stands in as well, and the first h1 and
 * h2 before it on its page or panel. One after it is what it turns, as a week's arrow does; one in a list is a row's.
 */
export function fullNameOf(control: Element): string {
  if (!isControl(control)) return "";
  const names: Said[] = [nameOf(control)];
  for (let part = control.parentElement; part !== null; part = part.parentElement) {
    names.push(part.ariaLabel, document.getElementById(part.getAttribute("aria-labelledby") ?? "")?.textContent);
  }
  const page = control.closest("dialog, main");
  for (const level of ["h1", "h2"]) {
    const first = [...(page?.querySelectorAll(level) ?? [])].find(
      (heading) => page?.contains(heading.closest("ul, ol, table")) !== true,
    );
    if (first !== undefined && (first.compareDocumentPosition(control) & 4) !== 0) names.push(first.textContent);
  }
  return plain(...names);
}

const isUnmoved = (one: DOMRect, other: DOMRect): boolean =>
  Math.hypot(one.left - other.left, one.top - other.top) < 1.5;

/** The controls on a spot, by points no farther apart than the smallest control is wide; for a key's press, `focused`. */
function standingOn(spot: Spot | null, focused: Element | null): Set<Element> {
  const found = new Set<Element>();
  if (spot === null && focused !== null && isControl(focused)) found.add(focused);
  for (let point = 0; spot !== null && point < 25; point += 1) {
    const across = (point % 5) / 2 - 1;
    const down = Math.floor(point / 5) / 2 - 1;
    if (Math.abs(across) + Math.abs(down) > 1) continue;
    const on = document.elementFromPoint(spot.x + across * spot.reach, spot.y + down * spot.reach);
    const control = on?.closest(CONTROLS);
    if (control) found.add(control);
  }
  return found;
}

/**
 * Reads what stands there now, and `also`, which a press or the keyboard is on. Where the page `isChanged` since the last
 * look, what is new, moved or says something else has stood so since `now`; else, or where the points miss it, nothing says
 * that it has just come. All in a sheet that has been read since (./useRead.ts) has stood.
 */
export function look(press: Press, also: Element | null, now: number, isChanged: boolean): void {
  const { on, spot, things, lookedAt } = press;
  const here = standingOn(spot, also);
  const all = new Set(here);
  for (const [control, thing] of things) {
    if (!here.has(control) && control.closest(UNFOUND) === null) thing.is = null;
  }
  if (also !== null && isControl(also)) all.add(also);
  for (const control of all) {
    // The control pressed is told by its full name, another by its words.
    const is = { name: control === on ? fullNameOf(control) : nameOf(control), box: control.getBoundingClientRect() };
    const thing = things.get(control) ?? { is: null, was: null, since: -Infinity };
    const isKept = thing.is?.name === is.name && (spot === null || isUnmoved(thing.is.box, is.box));
    if (isChanged && !isKept && here.has(control)) thing.since = now;
    thing.is = is;
    if ((READ.get(control.closest("dialog") ?? control) ?? -1) >= lookedAt) thing.since = -Infinity;
    things.set(control, thing);
  }
  press.lookedAt = now;
}

const isRecent = ({ since }: Thing, now: number): boolean => now - since < UNREAD_MS;

/** Whether `control`, pressed at `now`, came after the last press there and has not stood for half a second since. */
export function isNew(press: Press, control: Element, now: number, at: Press["spot"]): boolean {
  const thing = press.things.get(control);
  if (thing === undefined || !isRecent(thing, now)) return false;
  if (control === press.on) return (press.isSent && at !== null) || fullNameOf(control) !== press.name;
  const { is, was } = thing;
  if (is === null || was?.name !== is.name) return true;
  const { left, right, top, bottom } = was.box;
  const isOnIt = at !== null && at.x >= left && at.x <= right && at.y >= top && at.y <= bottom;
  return !isUnmoved(was.box, is.box) && !isOnIt;
}

/** Another press there: what is new stays new for half a second more. */
export function staysNew({ things }: Press, now: number): void {
  for (const thing of things.values()) if (isRecent(thing, now)) thing.since = now;
}

/**
 * A press that counts, and what stands around it. What was new on the same spot at the press `before` is new still, but
 * where it already stood by then.
 */
export function pressOn(on: Element, spot: Press["spot"], now: number, before: Press | null): Press {
  const press = { on, name: fullNameOf(on), spot, things: new Map<Element, Thing>(), isSent: false, lookedAt: now };
  look(press, on, now, false);
  for (const [control, thing] of press.things) {
    const newer = control === on ? undefined : before?.things.get(control);
    if (newer !== undefined && isRecent(newer, now)) Object.assign(thing, { was: newer.was, since: now });
    else if (thing.is !== null) thing.was = { name: nameOf(control), box: thing.is.box };
  }
  return press;
}
