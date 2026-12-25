// Every sample on the library's page (packages/ui/shown/): it draws something, and stands where the browser lets it
// stand. A sample that draws nothing keeps a picture that no change to its part can alter.

import { act, createElement, Fragment } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIBRARY_SAMPLES } from "../../packages/ui/shown/LibraryPage.tsx";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

/** The samples whose part has nothing to say in that state. It may only get shorter. */
const BLANK = ["Missing: Empty", "UpdateReady: None waiting"];

const nothing = () => undefined;

/** Something that watches an element, and sees nothing. */
class Watching {
  readonly observe = nothing;
  readonly unobserve = nothing;
  readonly disconnect = nothing;
}

/** What the browser has and jsdom does not. */
const WINDOW = {
  matchMedia: () => ({ matches: false, addEventListener: nothing, removeEventListener: nothing }),
  scrollTo: nothing,
  ResizeObserver: Watching,
  IntersectionObserver: Watching,
};

/** What React says of an element standing where HTML does not allow it, or of two rows that share a key. */
const MISPLACED = /cannot (?:be a child|contain)|same key|unique "key"|validateDOMNesting/;

const drawn = new Map<string, Readonly<{ html: string; said: readonly string[] }>>();

/** Draws a sample as the page does, and what React says of it. */
function draw(name: string): Readonly<{ html: string; said: readonly string[] }> {
  const kept = drawn.get(name);
  if (kept !== undefined) return kept;
  const sample = LIBRARY_SAMPLES.find(({ part, state }) => `${part}: ${state}` === name);
  if (sample === undefined) throw new Error(`no sample is named ${name}`);
  const said: string[] = [];
  const heard = vi.spyOn(console, "error").mockImplementation((...words: unknown[]) => {
    said.push(words.map(String).join(" "));
  });
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  act(() => {
    root.render(createElement(Fragment, null, sample.draw((sample.grounds ?? ["page"])[0] ?? "page")));
  });
  // The whole page, as a message or a drawer is drawn beside the box; boxes with nothing in them draw nothing.
  const inside = [...document.body.querySelectorAll("*")];
  const html = inside.some((each) => each.tagName !== "DIV" || each.textContent !== "") ? document.body.innerHTML : "";
  act(() => {
    root.unmount();
  });
  box.remove();
  heard.mockRestore();
  const result = { html, said: said.filter((words) => MISPLACED.test(words)) };
  drawn.set(name, result);
  return result;
}

const NAMES = LIBRARY_SAMPLES.map(({ part, state }) => `${part}: ${state}`);

describe("the library page's samples", () => {
  beforeEach(() => {
    for (const [name, value] of Object.entries(WINDOW)) vi.stubGlobal(name, value);
    openDialogsAsJsdomCan();
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:drawn");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(nothing);
    Object.assign(HTMLElement.prototype, { showPopover: nothing, hidePopover: nothing });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("each draw something, but for those with nothing to say", () => {
    expect(NAMES.filter((name) => draw(name).html === "")).toEqual(BLANK);
  });

  it("each stand where HTML lets them, no two rows under one key", () => {
    expect(NAMES.flatMap((name) => draw(name).said.map((words) => `${name}: ${words.slice(0, 160)}`))).toEqual([]);
  });

  it("show the list tools' search and pages, which a short list has none of", () => {
    expect(draw("ListTools: At rest").html).toMatch(/type="search"|role="searchbox"|<input/);
  });
});
