// How the apps move between their pages without a reload. The Worker answers
// every path with the app, so a page can be opened directly; each app reads the
// path with usePath and turns it into its own routes (each app's route.ts).
//
// A link within an app changes the path in place, unless the click asks for
// something else -- a new tab, a new window, a download -- which is left to the
// browser.

import { useEffect, useState, type ReactNode } from "react";
import { afterSheets, atSheetEntry, entryState, pastLeftSheets, WAIT_MS } from "./sheetHistory.ts";

/** The path shown, which keys each page so it opens at its top. */
export function usePath(): string {
  const [path, setPath] = useState(() => window.location.pathname);
  useEffect(() => {
    const onChange = () => {
      setPath(window.location.pathname);
    };
    window.addEventListener("popstate", onChange);
    return () => {
      window.removeEventListener("popstate", onChange);
    };
  }, []);
  return path;
}

/** Set once a release went out under the open page, whose next move then loads afresh on the release's files. */
let loadAfresh = false;

/**
 * The next move within the app loads the page afresh rather than in place, so a page open across a release never asks
 * for a file the release removed (docs/decisions/0350-the-consoles-speed.md).
 */
export function loadAfreshOnNextMove(): void {
  loadAfresh = true;
}

/**
 * The pages of this app beneath the one shown, kept in its entry: how many, and the path of the nearest; `over`, the
 * entries between that one and this, as those of the steps done since it was left.
 */
interface Beneath {
  readonly depth: number;
  readonly from?: string;
  readonly over?: number;
}

/** A figure the entry shown keeps by this name; 0 for none. */
export function figureKept(name: "over" | "page" | "passed"): number {
  const figure = entryState()[name];
  return typeof figure === "number" && Number.isInteger(figure) && figure > 0 ? figure : 0;
}

/** What the entry shown says is beneath it: nothing, unless a move within the app wrote it. */
function beneath(): Beneath {
  const { depth, from } = entryState();
  if (typeof depth !== "number" || !Number.isInteger(depth) || depth < 1) return { depth: 0 };
  return typeof from === "string" ? { depth, from } : { depth };
}

/**
 * Moves to `path` as a link within the app does: a new entry in the history, and no reload. An open sheet's entry
 * gives way to the page instead, so Back from it returns to the page the sheet was over.
 */
export function go(path: string): void {
  afterSheets(() => {
    if (window.location.pathname === path) return;
    if (loadAfresh) {
      // A sheet's entry gives way to the page here too, so Back returns to the page the sheet was over.
      if (atSheetEntry()) window.location.replace(path);
      else window.location.assign(path);
      return;
    }
    redirected = false;
    const state: Beneath = { depth: beneath().depth + 1, from: window.location.pathname };
    if (atSheetEntry()) window.history.replaceState(state, "", path);
    else window.history.pushState(state, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
}

/** Whether the path last changed by a redirect, which shows the page already open under its own address. */
let redirected = false;

/** Whether the page shown was reached by Back or Forward from one at another address. */
let steppedTo = false;

/** Back and Forward open another page, as a link does. Node, where a test reads an app's routes, has no window. */
if (typeof window !== "undefined") {
  let shown = window.location.pathname;
  window.addEventListener("popstate", (event) => {
    if (event.isTrusted) redirected = false;
    steppedTo = event.isTrusted && window.location.pathname !== shown;
    shown = window.location.pathname;
  });
}

/** Whether the page shown was reached by the browser's Back or Forward, and not by a move of the app's own. */
export const wasSteppedTo = (): boolean => steppedTo;

/** Whether the path shown is one a redirect put in place of the one before, rather than another page opened. */
export const wasRedirected = (): boolean => redirected;

/** Puts `path` in the entry shown, with what is beneath it kept. */
function putInPlace(path: string, moved: boolean, over = figureKept("over")): void {
  if (window.location.pathname === path) return;
  redirected = moved;
  const state = over === 0 ? beneath() : { ...beneath(), over };
  window.history.replaceState(state.depth === 0 ? null : state, "", path);
  if (!moved && loadAfresh) window.location.reload();
  else window.dispatchEvent(new PopStateEvent("popstate"));
}

/** Puts the page that comes next in the place of one done with, so what is beneath stays the page both were opened from. */
export function follow(path: string): void {
  afterSheets(() => {
    // In place of an open sheet's entry, the page the sheet was over still lies beneath.
    putInPlace(path, false, figureKept("over") + (atSheetEntry() ? 1 : 0));
  });
}

/** Puts `path` in place of the one shown, as a page that has moved does: no new entry in the history, and no reload. */
export function redirect(path: string): void {
  pastLeftSheets(() => {
    putInPlace(path, true);
  });
}

/** Set while a step back is on its way, so a second press does not take a second step. */
let steppingBack = false;

/** Steps back to the page beneath where `isThere` says it is the one wanted; else `path` takes the page's place. */
function stepBackOr(path: string, isThere: (page: Beneath) => boolean): void {
  if (steppingBack) return;
  steppingBack = true;
  pastLeftSheets(() => {
    if (!isThere(beneath())) {
      steppingBack = false;
      putInPlace(path, false);
      return;
    }
    const landed = () => {
      window.removeEventListener("popstate", landed);
      window.clearTimeout(timer);
      steppingBack = false;
    };
    const timer = window.setTimeout(() => {
      landed();
      // No page came: nobody is left on one that is done with.
      if (beneath().from === path) putInPlace(path, false);
    }, WAIT_MS);
    window.addEventListener("popstate", landed);
    window.history.go(-1 - figureKept("over"));
  });
}

/**
 * Back to the page the person came from; to `parent`, with no new entry, where they came from none in the app, or from
 * one of the pages under `leaving`: a visit left by its first page is never stepped back into.
 */
export function back(parent: string, leaving?: string): void {
  stepBackOr(parent, ({ depth, from }) => depth > 0 && (leaving === undefined || from?.startsWith(leaving) !== true));
}

/** Leaves a page that is done with for `path`: back to it where it is the page beneath, else in the page's place. */
export function leaveFor(path: string): void {
  stepBackOr(path, ({ from }) => from === path);
}

/** The parts of a click that say where the person wants the link opened. */
export interface Click {
  readonly button: number;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

/**
 * Whether a click on a link within the app should change the page in place. A
 * click with Ctrl, Cmd, Shift or Alt held, or with any button but the main one,
 * asks for a new tab, a new window or a download, and is left to the browser.
 */
export const followsHere = (click: Click): boolean =>
  click.button === 0 && !click.metaKey && !click.ctrlKey && !click.shiftKey && !click.altKey;

/** Takes a click on a link within the app to its page in place, by `move`, or leaves it to the browser. */
export function followLink(
  event: Click & { preventDefault: () => void },
  to: string,
  move: (path: string) => void = go,
): void {
  if (!followsHere(event)) return;
  event.preventDefault();
  move(to);
}

/**
 * Said to a screen reader of a link that is current: "page" for the page shown; "true" for one that holds it, as a
 * navigation entry whose pages are listed beneath it.
 */
function ariaCurrent(current: boolean | "within" | undefined): "page" | "true" | undefined {
  if (current === "within") return "true";
  return current === true ? "page" : undefined;
}

/**
 * A link within the app. `current` marks the page it names as the one shown, as navigation does; "within", a link
 * holding the page shown.
 */
export function Link({
  to,
  className,
  current,
  label,
  title,
  children,
}: {
  to: string;
  className?: string;
  current?: boolean | "within";
  /** Its name, where the words inside it are not enough: an icon alone, or a back arrow. */
  label?: string;
  /** Shown to a pointer resting on it, where its words are folded away. */
  title?: string;
  children: ReactNode;
}) {
  return (
    <a
      className={className}
      href={to}
      title={title}
      aria-current={ariaCurrent(current)}
      aria-label={label}
      onClick={(event) => {
        followLink(event, to);
      }}
    >
      {children}
    </a>
  );
}
