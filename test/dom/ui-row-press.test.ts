// A row pressed anywhere presses its name (packages/ui/row-press.ts), but on a control of its own, over words selected,
// or in a drawer, whose rows open from their names alone.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { pressRows } from "../../packages/ui/row-press.ts";
import { RowHead, RowOpener, Table } from "../../packages/ui/Table.tsx";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const opened = vi.fn();
const own = vi.fn();
let box: HTMLElement;
let root: Root;
let stop: () => void;

const draw = (within: "div" | "dialog", disabled = false) => {
  act(() => {
    root.render(
      createElement(
        within,
        null,
        createElement(
          Table,
          null,
          createElement(
            "tbody",
            null,
            createElement(
              "tr",
              null,
              createElement(RowHead, null, createElement(RowOpener, { onOpen: opened, disabled }, "Asha Rao")),
              createElement("td", { id: "words" }, "Gurgaon"),
              createElement("td", null, createElement("button", { id: "own", onClick: own }, "Call")),
            ),
          ),
        ),
      ),
    );
  });
};
const press = (id: string, type = "click", button = 0) => {
  act(() => {
    document.getElementById(id)?.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button }));
  });
};

beforeEach(() => {
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
  stop = pressRows(document.body);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  box.remove();
  stop();
  vi.clearAllMocks();
});

it("opens from a word in the row, the keyboard left on its name", () => {
  draw("div");
  press("words");
  expect(opened).toHaveBeenCalledTimes(1);
  expect(document.activeElement?.textContent).toBe("Asha Rao");
});

it("leaves the row's own button to its own act", () => {
  draw("div");
  press("own");
  expect(own).toHaveBeenCalledTimes(1);
  expect(opened).not.toHaveBeenCalled();
});

it("opens nothing while words in the row are selected", () => {
  draw("div");
  getSelection()?.selectAllChildren(document.getElementById("words") ?? box);
  press("words");
  expect(opened).not.toHaveBeenCalled();
  getSelection()?.removeAllRanges();
});

it("marks the row under the pointer as one that opens, and not one whose name is switched off", () => {
  const marked = () => {
    press("words", "pointerover");
    return box.querySelector("tr")?.hasAttribute("data-opens");
  };
  draw("div");
  expect(marked()).toBe(true);
  draw("div", true);
  expect(marked()).toBe(false);
  draw("dialog");
  expect(marked()).toBe(false);
});

it("opens nothing for a middle press, a name switched off, or a row in a drawer", () => {
  draw("div");
  press("words", "auxclick", 1);
  draw("div", true);
  press("words");
  draw("dialog");
  press("words");
  expect(opened).not.toHaveBeenCalled();
});

it("hands a middle press and one with Shift to a name that is a link, and starts nothing of the browser's own", () => {
  const seen: Pick<MouseEvent, "ctrlKey" | "shiftKey">[] = [];
  act(() => {
    root.render(
      createElement(
        Table,
        null,
        createElement(
          "tbody",
          null,
          createElement(
            "tr",
            null,
            createElement(RowHead, null, createElement("a", { href: "#asha" }, "Asha Rao")),
            createElement("td", { id: "words" }, "Gurgaon"),
          ),
        ),
      ),
    );
  });
  box.querySelector("a")?.addEventListener("click", (event) => {
    event.preventDefault();
    seen.push({ ctrlKey: event.ctrlKey, shiftKey: event.shiftKey });
  });
  /** Whether the browser is left to do what it does with the press. */
  const send = (type: string, keys: MouseEventInit) =>
    document.getElementById("words")?.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...keys }));
  // Its own scrolling, and a selection from the last place pressed.
  expect(send("mousedown", { button: 1 })).toBe(false);
  expect(send("mousedown", { shiftKey: true })).toBe(false);
  expect(send("mousedown", {})).toBe(true);
  send("auxclick", { button: 1 });
  send("click", { shiftKey: true });
  expect(seen).toEqual([
    { ctrlKey: true, shiftKey: false },
    { ctrlKey: false, shiftKey: true },
  ]);
});
