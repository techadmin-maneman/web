// The keyboard once a line is taken off a list (apps/ops/src/lib/useListKeyboard.ts): on the line now in its place,
// however late the list is let go of after the line has gone, as on a busy machine; never on the page's own way out of
// that wait (packages/ui/keyboard-kept.ts), and never taken from what was pressed since.

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useListKeyboard } from "../../apps/ops/src/lib/useListKeyboard.ts";
import { keepTheKeyboard } from "../../packages/ui/keyboard-kept.ts";

const LINES = ["Check in", "Clean", "Refit"];

let root: Root;
let stop: () => void;
let takeOff: () => void;
let letGo: () => void;

function List() {
  const [lines, setLines] = useState(LINES);
  const [isHeld, setHeld] = useState(false);
  const { ref, onClickCapture } = useListKeyboard<HTMLUListElement>(isHeld);
  takeOff = () => {
    setLines((all) => all.filter((line) => line !== "Clean"));
  };
  letGo = () => {
    setHeld(false);
  };
  const press = () => {
    setHeld(true);
  };
  const row = (line: string) =>
    createElement(
      "li",
      { key: line },
      createElement("span", { "data-moves": "" }, createElement("button", { onClick: press }, line)),
    );
  return createElement(
    "main",
    null,
    createElement("h1", null, "Settings"),
    createElement(
      "section",
      null,
      createElement("h2", null, "Job sheet"),
      createElement("ul", { ref, onClickCapture }, lines.map(row)),
    ),
    createElement("button", null, "Search"),
  );
}

const button = (words: string): HTMLButtonElement => {
  const found = [...document.querySelectorAll("button")].find((each) => each.textContent === words);
  if (found === undefined) throw new Error(`no ${words}`);
  return found;
};

/** Long enough for the page to give the keyboard to a heading. */
async function framesGone(): Promise<void> {
  for (let frame = 0; frame < 5; frame += 1) await new Promise((done) => requestAnimationFrame(done));
}

describe("the keyboard, once a line is taken off a list", () => {
  beforeEach(() => {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
    // Nothing is laid out here: every heading counts as drawn.
    vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
    const page = document.createElement("div");
    document.body.replaceChildren(page);
    root = createRoot(page);
    act(() => {
      root.render(createElement(List));
    });
    stop = keepTheKeyboard();
    act(() => {
      button("Clean").focus();
      button("Clean").click();
    });
    act(() => {
      takeOff();
    });
  });
  afterEach(() => {
    stop();
    act(() => {
      root.unmount();
    });
    vi.restoreAllMocks();
  });

  it("goes to the line now in its place", () => {
    act(() => {
      letGo();
    });
    expect(document.activeElement).toBe(button("Refit"));
  });

  it("goes there where the page has given it to the list's heading meanwhile", async () => {
    await framesGone();
    expect(document.activeElement).toBe(document.querySelector("h2"));
    act(() => {
      letGo();
    });
    expect(document.activeElement).toBe(button("Refit"));
  });

  it("stays on what was pressed since", async () => {
    await framesGone();
    button("Search").focus();
    act(() => {
      letGo();
    });
    expect(document.activeElement).toBe(button("Search"));
  });
});
