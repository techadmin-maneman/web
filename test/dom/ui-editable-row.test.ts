// A value and its Change (packages/ui/EditableRow.tsx; docs/decisions/0314-change-everywhere-and-forms-in-a-grid.md):
// words beside Change until it is pressed; then a step, in the drawer it stands in or over its page, its box focused and
// the value now beneath; kept on Enter or Save and said at the foot of the window with Undo, dropped on Cancel with
// nothing sent, a refusal said under the box with the step still open, and nothing to press for who may only look.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AskFirst, type Standing } from "../../packages/ui/ask-first.ts";
import { Drawer } from "../../packages/ui/Drawer.tsx";
import { EditableRow, HANDED_ON, type Undo } from "../../packages/ui/EditableRow.tsx";
import { Messages } from "../../packages/ui/Messages.tsx";
import { oneUndo } from "../../packages/ui/one-undo.ts";
import { PageRefresh } from "../../packages/ui/refresh.ts";
import { say, saidNow } from "../../packages/ui/say.ts";
import { changed, CLOSE, DISMISS, EDITING, states } from "../../packages/ui/words.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

const WHY = "Between 30 minutes and the length of a day.";

interface Shown {
  readonly mayChange?: boolean;
  readonly onPage?: boolean;
  readonly busy?: boolean;
  readonly isNew?: boolean;
  readonly opened?: boolean;
  readonly undo?: Undo<string>;
  readonly isGone?: boolean;
  readonly rereads?: boolean;
  /** What the row reads as and its box opens with. */
  readonly holds?: string;
}

let page: HTMLDivElement;
let root: Root;
let sent: string[];
let answer: string | null | typeof HANDED_ON;
/** A save still on its way, answered when the test says. */
let held: Promise<string | null> | null;
let closed: number;

const row = ({ mayChange = true, isNew = false, opened = false, undo, rereads, holds = "90" }: Shown) =>
  createElement(EditableRow<string>, {
    label: "Length",
    value: holds === "" ? "" : `${holds} min`,
    words: EDITING,
    mayChange,
    isNew,
    opened,
    undo,
    rereads,
    start: () => holds,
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
  });

/** Heard as a save goes under a new key. */
const fresh = vi.fn();
const undoes = oneUndo(
  (undo) => undo(),
  (save) => {
    fresh();
    return save();
  },
);

/** The row, in a drawer unless said to stand on a page. */
function show(given: Shown = {}) {
  const inside = given.isGone === true ? null : row(given);
  const onClose = () => {
    closed += 1;
  };
  act(() => {
    root.render([
      createElement(Messages, { key: "messages", undoes }),
      given.onPage === true
        ? createElement("div", { key: "page" }, inside)
        : createElement(Drawer, {
            key: "drawer",
            title: "Service",
            busy: given.busy,
            onClose,
            children: createElement("div", null, inside),
          }),
    ]);
  });
}

const change = () => document.querySelector<HTMLButtonElement>('button[aria-label="Change Length"]');
const box = () => document.querySelector("input");
const inView = () => document.querySelector("[data-drawer-part]:not([hidden])");
const buttonNamed = (name: string) =>
  [...(inView()?.querySelectorAll("button") ?? [])].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent.trim()) === name,
  );
const press = (name: string) => {
  act(() => buttonNamed(name)?.click());
};
const open = (given: Shown = {}) => {
  show(given);
  act(() => change()?.click());
};
const refusal = () => document.querySelector('[role="alert"]:not([data-messages] *)');
const undoIt = () =>
  act(async () => {
    document.querySelector<HTMLButtonElement>("[data-messages] button")?.click();
    // Its page is read again before it has ended.
    await new Promise((done) => setTimeout(done, 0));
  });
const aFrame = () =>
  act(async () => {
    await new Promise((done) => {
      requestAnimationFrame(done);
    });
  });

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
  const form = box()?.closest("form");
  if (form === null || form === undefined) throw new Error("no form");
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
  closed = 0;
  fresh.mockClear();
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

  it.each([false, true])(
    "opens a step named for it, its box focused and the value now beneath, on a page: %s",
    (onPage) => {
      open({ onPage });
      expect(inView()?.querySelector("h2")?.textContent).toBe("Length");
      expect(buttonNamed(DISMISS.back) === undefined).toBe(onPage);
      expect(document.activeElement).toBe(box());
      expect([box()?.value, box()?.selectionStart, box()?.selectionEnd]).toEqual(["90", 0, 2]);
      expect(box()?.labels?.[0]?.textContent).toBe("Length");
      const described = box()?.getAttribute("aria-describedby") ?? "";
      expect(document.getElementById(described)?.textContent).toBe("Now 90 min");
    },
  );

  it.each([false, true])(
    "keeps the change on Enter, says so, and gives Change the keyboard, on a page: %s",
    async (onPage) => {
      open({ onPage });
      type("75");
      await submit();
      await aFrame();
      expect(sent).toEqual(["75"]);
      expect([box(), closed]).toEqual([null, 0]);
      expect(saidNow()?.words).toBe("Saved");
      expect(document.activeElement).toBe(change());
    },
  );

  it("drops what is typed on Cancel and Back, and on the cross closes its drawer too, sending nothing", () => {
    show();
    for (const [way, closes] of [
      [DISMISS.cancel, 0],
      [DISMISS.back, 0],
      [CLOSE, 1],
    ] as const) {
      act(() => change()?.click());
      type("75");
      press(way);
      expect([way, box(), closed]).toEqual([way, null, closes]);
    }
    expect([sent, saidNow()]).toEqual([[], null]);
  });

  it("closes on Save with nothing changed, or typed and put back, sending and saying nothing", async () => {
    open();
    await submit();
    expect(box()).toBeNull();
    act(() => change()?.click());
    type("75");
    type("90");
    await submit();
    expect([box(), sent, saidNow()]).toEqual([null, [], null]);
  });

  it("sends what it opened with where that is not kept yet", async () => {
    open({ isNew: true });
    await submit();
    expect(sent).toEqual(["90"]);
  });

  it("opens by itself where it is told to, and sends what it opened with", async () => {
    show({ opened: true });
    expect(box()?.value).toBe("90");
    await submit();
    expect(sent).toEqual(["90"]);
  });

  it("stays open while a save is on its way, with no way out of it and no second one sent", async () => {
    let answerIt: (why: string | null) => void = () => undefined;
    held = new Promise((resolve) => {
      answerIt = resolve;
    });
    open();
    type("75");
    await submit();
    await submit();
    expect(sent).toEqual(["75"]);
    // Typed now, it would go with the step.
    type("80");
    expect(box()?.value).toBe("75");
    expect([buttonNamed(DISMISS.cancel)?.disabled, buttonNamed(CLOSE)]).toEqual([true, undefined]);
    await act(async () => {
      answerIt(WHY);
      await Promise.resolve();
    });
    expect(refusal()?.textContent).toBe(WHY);
  });

  it.each([false, true])(
    "sends nothing until an Undo has ended, its page read again (on a page: %s)",
    async (onPage) => {
      let end: () => void = () => undefined;
      open({ onPage });
      type("75");
      act(() => {
        say({
          words: "Saved",
          undo: () =>
            new Promise((resolve) => {
              end = () => {
                resolve(null);
              };
            }),
        });
      });
      await undoIt();
      press(EDITING.save);
      expect([sent, box()?.value]).toEqual([[], "75"]);
      await act(async () => {
        end();
        await new Promise((done) => setTimeout(done, 0));
      });
      press(EDITING.save);
      expect(sent).toEqual(["75"]);
    },
  );

  it("opens no step while its drawer sends something", () => {
    open({ busy: true });
    expect(box()).toBeNull();
    show();
    act(() => change()?.click());
    expect(box()?.value).toBe("90");
  });

  it("says a refusal under the box, marks the box, and keeps the step and its words", async () => {
    answer = WHY;
    open();
    type("20");
    await submit();
    expect(refusal()?.textContent).toBe(WHY);
    expect([box()?.value, box()?.getAttribute("aria-invalid")]).toEqual(["20", "true"]);
    expect(box()?.getAttribute("aria-describedby")?.split(" ")[0]).toBe(refusal()?.id);
    let answerIt: (why: null) => void = () => undefined;
    held = new Promise((resolve) => {
      answerIt = resolve;
    });
    type("75");
    await submit();
    expect(refusal()).toBeNull();
    answerIt(null);
  });

  it("takes the keyboard from Save to the box as it is refused, each time, and brings why into view", async () => {
    const seen: (Element | null)[] = [];
    const scrolls = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
    Reflect.set(Element.prototype, "scrollIntoView", function (this: Element) {
      seen.push(this);
    });
    answer = WHY;
    open();
    for (const typed of ["20", "25"]) {
      type(typed);
      seen.length = 0;
      buttonNamed("Save")?.focus();
      await submit();
      expect(document.activeElement).toBe(box());
      expect(seen.at(-1)).toBe(refusal());
    }
    // Refused by Enter, the place in the box is kept.
    box()?.setSelectionRange(1, 1);
    await submit();
    expect([document.activeElement, box()?.selectionStart, box()?.selectionEnd]).toEqual([box(), 1, 1]);
    if (scrolls !== undefined) Object.defineProperty(Element.prototype, "scrollIntoView", scrolls);
  });

  // Its answer may have been lost, and the new value kept.
  it("has the page read again where what it changes had changed or gone, as any refusal does", async () => {
    const notes: (string | null)[] = [];
    act(() => {
      root.render(createElement(PageRefresh, { value: (note) => notes.push(note) }, row({})));
    });
    act(() => change()?.click());
    type("75");
    answer = WHY;
    await submit();
    expect(notes).toEqual([]);
    answer = changed("That’s gone.");
    await submit();
    expect(notes).toEqual(["That’s gone."]);
  });

  it("sends the old value typed again after a refusal", async () => {
    answer = WHY;
    open();
    type("75");
    await submit();
    answer = null;
    type("90");
    await submit();
    expect(sent).toEqual(["75", "90"]);
  });

  it.each([false, true])("keeps an open box once its value may no longer be changed, on a page: %s", async (onPage) => {
    open({ onPage });
    type("20");
    buttonNamed("Save")?.focus();
    show({ onPage, mayChange: false });
    expect(box()?.value).toBe("20");
    // Save, which could only be refused, goes, and the keyboard goes to the box; Enter there sends nothing.
    expect(buttonNamed("Save")?.disabled).toBe(true);
    expect(document.activeElement).toBe(box());
    await submit();
    expect(sent).toEqual([]);
    press(DISMISS.cancel);
    expect([box(), change()]).toEqual([null, null]);
  });

  // A city switched off asks first, beneath the rows (docs/decisions/0327-a-city-switched-off.md).
  it("closes, saying nothing, where a question of its own asks before anything is kept", async () => {
    answer = HANDED_ON;
    open();
    type("75");
    await submit();
    expect([sent, box(), refusal(), saidNow()]).toEqual([["75"], null, null, null]);
  });

  it("saves under a new key, but for the same draft sent again after a refusal", async () => {
    const keyed: number[] = [];
    const send = async (typed: string) => {
      type(typed);
      await submit();
      keyed.push(fresh.mock.calls.length);
    };
    answer = WHY;
    open();
    await send("75");
    await send("75");
    await send("80");
    answer = null;
    await send("75");
    open();
    await send("75");
    expect(keyed).toEqual([1, 1, 2, 3, 4]);
  });

  it("reads as the dash where it holds nothing, at rest and in the step's Now", () => {
    show({ holds: "", onPage: true });
    expect(page.textContent).toContain(states.none);
    act(() => change()?.click());
    const now = document.getElementById(box()?.getAttribute("aria-describedby") ?? "");
    expect(now?.textContent).toContain(states.none);
  });

  it("is plain words with nothing to press for a person who may only look", () => {
    show({ mayChange: false, onPage: true });
    expect(page.textContent).toContain("Length");
    expect(page.textContent).toContain("90 min");
    expect(page.querySelector("button")).toBeNull();
  });
});

describe("its Undo", () => {
  const save = async (given: Shown = {}) => {
    open(given);
    type("75");
    await submit();
  };

  it("sends what the box opened with, once", async () => {
    await save();
    await undoIt();
    await undoIt();
    expect(sent).toEqual(["75", "90"]);
    expect(saidNow()).toBeNull();
  });

  it("goes back to the first value after a refusal put right", async () => {
    answer = WHY;
    await save();
    answer = null;
    type("80");
    await submit();
    await undoIt();
    expect(sent).toEqual(["75", "80", "90"]);
  });

  it("is said by the row's name where it is refused", async () => {
    await save();
    answer = WHY;
    await undoIt();
    expect([saidNow()?.words, saidNow()?.tone]).toEqual([`Length: ${WHY}`, "failed"]);
  });

  it("is offered though the row went as the page was read again", async () => {
    let answerIt: (why: null) => void = () => undefined;
    held = new Promise((resolve) => {
      answerIt = resolve;
    });
    await save();
    show({ isGone: true });
    held = null;
    await act(async () => {
      answerIt(null);
      await Promise.resolve();
    });
    await undoIt();
    expect(sent).toEqual(["75", "90"]);
  });

  it("is the caller's own where it gives one, by what was saved, and none where it says so", async () => {
    await save({ undo: false });
    expect([saidNow()?.words, saidNow()?.undo]).toEqual(["Saved", undefined]);
    await save({ undo: () => null });
    expect(saidNow()?.undo).toBeUndefined();
    const put: string[] = [];
    await save({
      undo: (saved) => () => {
        put.push(saved);
        return Promise.resolve(null);
      },
    });
    await undoIt();
    expect([put, sent]).toEqual([["75"], ["75", "75", "75"]]);
  });
});

describe("a row whose value comes only by the read after its save", () => {
  const save = async (typed: string | null) => {
    act(() => change()?.click());
    if (typed !== null) type(typed);
    await submit();
  };
  const hasUndo = () => saidNow()?.undo !== undefined;

  it("sends its box untouched, with no Undo, where that read has failed", async () => {
    show({ rereads: true });
    await save("75");
    expect(hasUndo()).toBe(true);
    await save(null);
    expect([sent, saidNow()?.words, hasUndo()]).toEqual([["75", "90"], EDITING.saved, false]);
  });

  it("is a row like any other once it is read, or its Undo is kept", async () => {
    show({ rereads: true });
    await save("75");
    show({ rereads: true, holds: "75" });
    await save("80");
    expect(hasUndo()).toBe(true);
    show({ rereads: true, holds: "80" });
    await save("85");
    await undoIt();
    await save(null);
    expect(sent).toEqual(["75", "80", "85", "80"]);
  });
});

it("in a drawer that asks first, asks by Back and the cross, draws the question itself, and drops by Cancel", async () => {
  const asked: (() => void)[] = [];
  const standing: (Standing | null)[] = [];
  const asks = {
    leave: (go: () => void) => {
      asked.push(go);
    },
    stands: (step: Standing) => {
      standing.push(step);
      return () => {
        standing.push(null);
      };
    },
    question: createElement("p", { id: "question" }, "Leave without saving?"),
  };
  act(() => {
    root.render(
      createElement(Drawer, {
        title: "Service",
        onClose: () => {
          closed += 1;
        },
        children: createElement("div", null, createElement(AskFirst, { value: asks }, row({}))),
      }),
    );
  });
  act(() => change()?.click());
  expect(inView()?.querySelector("#question")).not.toBeNull();
  type("75");
  press(DISMISS.back);
  expect([asked.length, box()?.value]).toEqual([1, "75"]);
  // The drawer's own way out asks for the whole of it, so the step does not ask too.
  press(CLOSE);
  expect([asked.length, closed, box()?.value]).toEqual([1, 1, "75"]);
  // Kept, it goes on where it was: with its words selected, the next key would take them all.
  box()?.setSelectionRange(1, 1);
  box()?.blur();
  standing[0]?.resume();
  await aFrame();
  expect([document.activeElement, box()?.selectionStart, box()?.selectionEnd]).toEqual([box(), 1, 1]);
  act(() => {
    asked[0]?.();
  });
  expect([box(), standing.length, standing[1]]).toEqual([null, 2, null]);
  act(() => change()?.click());
  press(DISMISS.cancel);
  expect([asked.length, box()]).toEqual([1, null]);
});
