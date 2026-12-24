// A value and its Change (packages/ui/EditableRow.tsx; docs/decisions/0314-change-everywhere-and-forms-in-a-grid.md):
// words beside Change until it is pressed; in a drawer its box opens in place, on a page in a dialog of its own,
// focused either way; kept on Enter or Save and said saved beside it, put back on Escape or Cancel with nothing sent,
// a refusal said under the box with the box still open, and words with nothing to press for a person who may only look.

import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EditableRow, HANDED_ON } from "../../packages/ui/EditableRow.tsx";
import { ChangeInDialog } from "../../packages/ui/change-in-dialog.ts";
import { Held } from "../../packages/ui/hold-open.ts";
import { IconActions } from "../../packages/ui/icon-actions.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

const WORDS = { change: "Change", save: "Save", cancel: "Cancel", saved: "Saved", now: "Now" };

let page: HTMLDivElement;
let root: Root;
let sent: string[];
let answer: string | null | typeof HANDED_ON;
/** A save still on its way, answered when the test says. */
let held: Promise<string | null | typeof HANDED_ON> | null;

/** The row, in a drawer unless said to stand on a page. */
function show({ mayChange = true, onPage = false, isConsole = false, isHeld = false } = {}) {
  const inPlace = (row: ReactNode) =>
    createElement(
      IconActions.Provider,
      { value: isConsole },
      createElement(Held.Provider, { value: isHeld }, createElement(ChangeInDialog.Provider, { value: onPage }, row)),
    );
  act(() => {
    root.render(
      inPlace(
        createElement(EditableRow<string>, {
          label: "Length",
          value: "90 min",
          words: WORDS,
          mayChange,
          start: () => "90",
          save: (typed: string) => {
            sent.push(typed);
            return held ?? Promise.resolve(answer);
          },
          children: (control, typed, type) =>
            createElement("input", {
              ...control,
              value: typed,
              onChange: (event: { target: { value: string } }) => {
                type(event.target.value);
              },
            }),
        }),
      ),
    );
  });
}

const change = () => page.querySelector<HTMLButtonElement>('button[aria-label="Change Length"]');
const box = () => page.querySelector("input");
const buttonNamed = (text: string) =>
  [...page.querySelectorAll("button")].find((each) => each.textContent.trim() === text);

/** Types into the box as a person would, so React hears the change. */
function type(text: string) {
  const input = box();
  if (input === null) throw new Error("no box");
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function submit() {
  const form = page.querySelector("form");
  if (form === null) throw new Error("no form");
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await Promise.resolve();
  });
}

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  sent = [];
  answer = null;
  held = null;
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

describe("a value and its Change", () => {
  it("reads its value as words beside Change, which is read with it, and no box until pressed", () => {
    show();
    expect(change()?.textContent).toBe("Change");
    const described = change()?.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(described)?.textContent).toBe("90 min");
    expect(box()).toBeNull();
  });

  it("in a drawer, opens its box in place on Change, focused, holding the value as it stands", () => {
    show();
    act(() => change()?.click());
    expect(page.querySelector("dialog")).toBeNull();
    expect(box()?.value).toBe("90");
    expect(document.activeElement).toBe(box());
  });

  it("on a page, opens its box in a dialog of its own, focused, saying the value now", () => {
    show({ onPage: true });
    act(() => change()?.click());
    const dialog = page.querySelector("dialog");
    expect(dialog?.contains(box())).toBe(true);
    expect(box()?.value).toBe("90");
    expect(document.activeElement).toBe(box());
    expect(dialog?.textContent).toContain("Now: 90 min");
  });

  it("keeps the change on Enter, says it saved beside the value, and gives Change the keyboard back", async () => {
    show();
    act(() => change()?.click());
    type("75");
    await submit();
    expect(sent).toEqual(["75"]);
    expect(box()).toBeNull();
    expect(page.querySelector('[role="status"]')?.textContent).toBe("Saved");
    expect(document.activeElement).toBe(change());
  });

  it("puts the value back on Escape and on Cancel, and sends nothing", () => {
    show();
    act(() => change()?.click());
    type("75");
    act(() => {
      page.querySelector("form")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(box()).toBeNull();
    act(() => change()?.click());
    act(() => buttonNamed("Cancel")?.click());
    expect(box()).toBeNull();
    expect(sent).toEqual([]);
  });

  it("keeps the box open while a save is on its way, Escape and Cancel waiting on its answer", async () => {
    let answerIt: (why: string | null) => void = () => undefined;
    held = new Promise((resolve) => {
      answerIt = resolve;
    });
    show({ onPage: true });
    act(() => change()?.click());
    type("75");
    await submit();
    act(() => {
      page.querySelector("form")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(box()).not.toBeNull();
    expect(buttonNamed("Cancel")?.disabled).toBe(true);
    await act(async () => {
      answerIt("Between 30 minutes and the length of a day.");
      await Promise.resolve();
    });
    expect(page.querySelector('[role="alert"]')?.textContent).toBe("Between 30 minutes and the length of a day.");
  });

  it("opens no box while its drawer sends something, and has the keyboard back while that is on its way", async () => {
    show({ isConsole: true });
    act(() => change()?.click());
    type("75");
    // Its own save holds the drawer till the row is read again.
    show({ isConsole: true, isHeld: true });
    await submit();
    expect([sent, box()]).toEqual([["75"], null]);
    expect(document.activeElement).toBe(change());
    act(() => change()?.click());
    expect([change()?.getAttribute("aria-disabled"), box()]).toEqual(["true", null]);
    show({ isConsole: true });
    expect(document.activeElement).toBe(change());
    act(() => change()?.click());
    expect(box()?.value).toBe("90");
  });

  it("says no refusal while what put it right is being saved", async () => {
    answer = "Between 30 minutes and the length of a day.";
    show();
    act(() => change()?.click());
    type("20");
    await submit();
    held = new Promise(() => undefined);
    type("75");
    await submit();
    expect(buttonNamed("Cancel")?.disabled).toBe(true);
    expect(page.querySelector('[role="alert"]')).toBeNull();
  });

  it("says a refusal under the box, marks the box, and keeps it open", async () => {
    answer = "Between 30 minutes and the length of a day.";
    show();
    act(() => change()?.click());
    type("20");
    await submit();
    const refusal = page.querySelector('[role="alert"]');
    expect(refusal?.textContent).toBe(answer);
    expect(box()?.getAttribute("aria-invalid")).toBe("true");
    expect(box()?.getAttribute("aria-describedby")).toBe(refusal?.id);
  });

  it.each([false, true])("keeps an open box once its value may no longer be changed, on a page: %s", async (onPage) => {
    show({ onPage });
    act(() => change()?.click());
    type("20");
    buttonNamed("Save")?.focus();
    show({ onPage, mayChange: false });
    expect(box()?.value).toBe("20");
    // Save, which could only be refused, goes, and the keyboard goes to the box; Enter there sends nothing.
    expect(buttonNamed("Save")?.disabled).toBe(true);
    expect(document.activeElement).toBe(box());
    await submit();
    expect(sent).toEqual([]);
    act(() => buttonNamed("Cancel")?.click());
    expect([box(), change()]).toEqual([null, null]);
    expect(document.activeElement?.textContent).toContain("Length");
    expect(document.activeElement).not.toBe(document.body);
  });

  it.each([0, 1])("keeps the keyboard in the row it was in as two open boxes lose their Save: row %i", (at) => {
    const both = (mayChange: boolean) => {
      const row = (label: string) =>
        createElement(EditableRow<string>, {
          key: label,
          label,
          value: "90",
          words: WORDS,
          mayChange,
          start: () => "90",
          save: () => Promise.resolve(null),
          children: (control, typed) => createElement("input", { ...control, value: typed, readOnly: true }),
        });
      act(() => {
        root.render([row("Length"), row("Gap")]);
      });
    };
    both(true);
    for (const label of ["Length", "Gap"]) {
      act(() => page.querySelector<HTMLButtonElement>(`button[aria-label="Change ${label}"]`)?.click());
    }
    const form = page.querySelectorAll("form")[at];
    const save = form?.querySelector<HTMLButtonElement>('button[type="submit"]');
    save?.focus();
    // The browser drops the keyboard to the page as the button under it goes.
    save?.blur();
    both(false);
    expect(document.activeElement).toBe(form?.querySelector("input"));
  });

  // A city switched off asks first, beneath the rows: its row said Saved while nothing was (ADR 0327).
  it("closes, saying nothing, where a question of its own asks before anything is kept", async () => {
    answer = HANDED_ON;
    show();
    act(() => change()?.click());
    type("75");
    await submit();
    expect(sent).toEqual(["75"]);
    expect(box()).toBeNull();
    expect(page.querySelector('[role="status"]')).toBeNull();
    expect(page.querySelector('[role="alert"]')).toBeNull();
  });

  it("is plain words with nothing to press for a person who may only look", () => {
    show({ mayChange: false });
    expect(page.textContent).toContain("Length");
    expect(page.textContent).toContain("90 min");
    expect(page.querySelector("button")).toBeNull();
  });
});
