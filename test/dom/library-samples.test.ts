// Every sample on the library's page (packages/ui/shown/): it draws something, and stands where the browser lets it
// stand. A sample that draws nothing keeps a picture that no change to its part can alter.

import { act, createElement, Fragment } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIBRARY_SAMPLES, LibraryPage } from "../../packages/ui/shown/LibraryPage.tsx";
import type { Ground, Sample } from "../../packages/ui/shown/sample.tsx";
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

/** What a file is dropped in, which here lets go of it: jsdom lets nobody make a list of files. */
class Carrying {
  readonly items = { add: nothing };
  readonly files = document.createElement("input").files;
}

/** What the browser has and jsdom does not. */
const WINDOW = {
  matchMedia: () => ({ matches: false, addEventListener: nothing, removeEventListener: nothing }),
  scrollTo: nothing,
  ResizeObserver: Watching,
  IntersectionObserver: Watching,
  DataTransfer: Carrying,
};

/** What React says of an element standing where HTML does not allow it, or of two rows that share a key. */
const MISPLACED = /cannot (?:be a child|contain)|same key|unique "key"|validateDOMNesting/;

/** What opens over the page is alone on it. */
const OPENS = new Set(
  LIBRARY_SAMPLES.flatMap(({ part, state, opens }) => (opens === undefined ? [] : `${part}: ${state}`)),
);

type Drawn = Readonly<{ name: string; html: string; said: readonly string[]; ids: readonly string[] }>;

/** Each sample on each ground it stands on. */
const STANDING = LIBRARY_SAMPLES.flatMap((sample) =>
  (sample.grounds ?? (["page"] as const)).map((ground) => ({ sample, ground })),
);

/** Draws a sample as the page does, and gives what React says of it. */
function draw(sample: Sample, ground: Ground): Drawn {
  const name = `${sample.part}: ${sample.state}${ground === "page" ? "" : ` (${ground})`}`;
  const said: string[] = [];
  const heard = vi.spyOn(console, "error").mockImplementation((...words: unknown[]) => {
    said.push(words.map(String).join(" "));
  });
  const box = document.body.appendChild(document.createElement("div"));
  // React's own ids, which count from one in each root, are told apart by the sample's name.
  const root = createRoot(box, { identifierPrefix: name });
  act(() => {
    root.render(createElement(Fragment, null, sample.draw(ground)));
  });
  // The whole page, as a message or a drawer is drawn beside the box; boxes with nothing in them draw nothing.
  const inside = [...document.body.querySelectorAll("*")];
  const html = inside.some((each) => each.tagName !== "DIV" || each.textContent !== "") ? document.body.innerHTML : "";
  const ids = inside.map(({ id }) => id).filter((id) => id !== "");
  act(() => {
    root.unmount();
  });
  box.remove();
  // The copy of a panel seen leaving, which would stand under the next sample.
  for (const copy of document.querySelectorAll("[data-leaving]")) copy.remove();
  heard.mockRestore();
  return { name, html, said: said.filter((words) => MISPLACED.test(words)), ids };
}

describe("the library page's samples", () => {
  let all: readonly Drawn[] = [];
  beforeEach(() => {
    for (const [name, value] of Object.entries(WINDOW)) vi.stubGlobal(name, value);
    openDialogsAsJsdomCan();
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:drawn");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(nothing);
    Object.assign(HTMLElement.prototype, { showPopover: nothing, hidePopover: nothing });
    if (all.length === 0) all = STANDING.map(({ sample, ground }) => draw(sample, ground));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("each draw something, but for those with nothing to say", () => {
    expect(all.filter(({ html }) => html === "").map(({ name }) => name)).toEqual(BLANK);
  });

  it("each stand where HTML lets them, no two rows under one key", () => {
    expect(all.flatMap(({ name, said }) => said.map((words) => `${name}: ${words.slice(0, 160)}`))).toEqual([]);
  });

  it("share no id, which would name one control by another's words", () => {
    const inline = all.filter(({ name }) => !OPENS.has(name)).flatMap(({ ids }) => ids);
    expect(inline.filter((id, at) => inline.indexOf(id) !== at)).toEqual([]);
  });

  it("light one page of a menu", () => {
    const menus = all.filter(({ name }) => name.startsWith("SideNav: "));
    expect(menus.map(({ html }) => html.match(/aria-current="page"/g)?.length)).toEqual([1, 1]);
  });

  it("show the list tools' search, which a short list has none of", () => {
    expect(all.find(({ name }) => name === "ListTools: At rest (card)")?.html).toMatch(
      /type="search"|role="searchbox"|<input/,
    );
  });

  it("wait for their letters, as a tip is placed by the width of its words", async () => {
    let come: () => void = nothing;
    const letters = new Promise<void>((resolve) => {
      come = resolve;
    });
    // One that never comes does not keep the page away.
    const fonts = [{ load: () => letters }, { load: () => Promise.reject(new Error("no such file")) }];
    Object.defineProperty(document, "fonts", { configurable: true, value: fonts });
    window.history.replaceState(null, "", "?open=delete");
    const box = document.body.appendChild(document.createElement("div"));
    const root = createRoot(box);
    await act(async () => {
      root.render(createElement(LibraryPage, { look: "ops" }));
      await Promise.resolve();
    });
    const before = box.innerHTML;
    await act(async () => {
      come();
      await letters;
    });
    const after = box.querySelector("[data-library] button");
    act(() => {
      root.unmount();
    });
    box.remove();
    window.history.replaceState(null, "", window.location.pathname);
    Reflect.deleteProperty(document, "fonts");
    expect(before).toBe("");
    expect(after).not.toBeNull();
  });
});
