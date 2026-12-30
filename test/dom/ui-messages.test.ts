// The one message at the foot of the window (packages/ui/say.ts, Messages.tsx): one at a time, outliving the screen that
// says it, in the dialog on top, waiting while it is attended to, and its Undo run once and answered for.

import { act, createElement, Fragment, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActionBar } from "../../packages/ui/ActionBar.tsx";
import { Messages } from "../../packages/ui/Messages.tsx";
import { oneUndo } from "../../packages/ui/one-undo.ts";
import { hush, say, saidNow, stand } from "../../packages/ui/say.ts";
import { Sheet } from "../../packages/ui/Sheet.tsx";
import { UNREAD_MS } from "../../packages/ui/standing.ts";
import { Toast } from "../../packages/ui/Toast.tsx";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

openDialogsAsJsdomCan();

let page: HTMLElement;
let root: Root;
const undoes = oneUndo((undo) => undo());

const host = () => document.querySelector<HTMLElement>("[data-messages]");
const shown = () => host()?.querySelector<HTMLElement>("[role=status], [role=alert]") ?? null;
const words = () => shown()?.querySelector("span:nth-of-type(2)")?.textContent;
const button = () => host()?.querySelector<HTMLButtonElement>("button") ?? null;
const pass = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};
const tell = (does: () => void) => {
  act(does);
};
const draw = (children: ReactNode) => {
  act(() => {
    root.render(createElement(Fragment, null, children, createElement(Messages, { key: "messages", undoes })));
  });
};
const point = (type: string, init: MouseEventInit & { pointerId?: number } = {}) => {
  const box = shown()?.parentElement;
  act(() => {
    box?.dispatchEvent(
      Object.assign(new MouseEvent(type, { bubbles: true, buttons: 1, ...init }), { pointerId: 1, isPrimary: true }),
    );
  });
};

/** What a write answers, when the test says so. */
function answered<T>() {
  let give: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    give = resolve;
  });
  return {
    promise,
    give: async (value: T) => {
      await act(async () => {
        give(value);
        await promise;
      });
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  HTMLElement.prototype.setPointerCapture = () => undefined;
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  draw(null);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.useRealTimers();
});

describe("what is said", () => {
  it("takes the place of what was said before it", () => {
    tell(() => {
      say({ words: "Added" });
    });
    tell(() => {
      say({ words: "Removed" });
    });
    expect(words()).toBe("Removed");
    expect(host()?.querySelectorAll("[role=status], [role=alert]")).toHaveLength(1);
  });

  it("is drawn anew when the same words are said again", () => {
    tell(() => {
      say({ words: "Saved" });
    });
    const first = shown();
    tell(() => {
      say({ words: "Saved" });
    });
    expect(shown() === first).toBe(false);
  });

  it("is a status, and an alert where it failed", () => {
    tell(() => {
      say({ words: "Saved" });
    });
    expect(shown()?.getAttribute("role")).toBe("status");
    tell(() => {
      say({ words: "Couldn’t save.", tone: "failed" });
    });
    expect(shown()?.getAttribute("role")).toBe("alert");
  });

  it("outlives the screen that said it", () => {
    draw(createElement(Toast, { key: "said", children: "Saved" }));
    draw(null);
    expect(words()).toBe("Saved");
  });

  it("keeps its Try again on its own page alone, whose screen would say what came of another press", () => {
    const again = vi.fn();
    draw(createElement(Toast, { key: "said", tone: "failed", again, children: "Couldn’t save." }));
    expect(button()?.textContent).toBe("Try again");
    window.history.pushState(null, "", "/elsewhere");
    draw(null);
    expect(words()).toBe("Couldn’t save.");
    expect(button() === null).toBe(true);
    window.history.back();
  });

  it("goes as what failed is pressed again, though the page has written its filters into its address", () => {
    draw(createElement(Toast, { key: "said", tone: "failed", children: "Couldn’t save." }));
    window.history.replaceState(null, "", "?city=gurgaon");
    draw(null);
    expect(saidNow()).toBeNull();
    window.history.replaceState(null, "", window.location.pathname);
  });

  it("goes with the app that drew it, so nobody signed in next reads it", () => {
    tell(() => {
      say({ words: "Saved" });
    });
    act(() => {
      root.render(null);
    });
    expect(saidNow()).toBeNull();
    expect(host() === null).toBe(true);
  });

  it("is kept until the part that draws it has loaded, as the console's does beside its first page", async () => {
    vi.resetModules();
    const fresh = await import("../../packages/ui/say.ts");
    fresh.say({ words: "Saved" });
    expect(fresh.saidNow()?.words).toBe("Saved");
  });
});

describe("the app that drew it gone", () => {
  it("says what the first screen drawn after it says at once", () => {
    act(() => {
      root.render(null);
    });
    draw(createElement(Toast, { key: "said", children: "Saved" }));
    expect(words()).toBe("Saved");
  });

  it("keeps nothing said since for whoever signs in next", () => {
    act(() => {
      root.render(null);
    });
    say({ words: "Removed: Rohan" });
    expect(saidNow()).toBeNull();
    draw(null);
    expect(shown() === null).toBe(true);
    tell(() => {
      say({ words: "Saved" });
    });
    expect(words()).toBe("Saved");
  });
});

describe("how long it stays", () => {
  it.each([
    ["six seconds", { words: "Saved" }, 6000],
    ["eight with a button", { words: "Removed", undo: () => Promise.resolve(null) }, 8000],
    ["twelve where it failed", { words: "Couldn’t save.", tone: "failed", again: () => undefined }, 12_000],
  ] as const)("%s", (_, saying, ms) => {
    tell(() => {
      say(saying);
    });
    pass(ms - 1);
    expect(words()).toBe(saying.words);
    pass(1);
    expect(words()).toBeUndefined();
    // Seen going, and then gone.
    pass(200);
    expect(host()?.childElementCount).toBe(0);
  });

  it("waits while a pointer is on it", () => {
    tell(() => {
      say({ words: "Saved" });
    });
    point("pointerover");
    pass(20_000);
    expect(words()).toBe("Saved");
    point("pointerout");
    pass(6000);
    expect(words()).toBeUndefined();
  });

  it("waits while the keyboard is on it, and gives the keyboard back as it goes", () => {
    draw(createElement("button", { key: "row", id: "row" }, "Row"));
    tell(() => {
      say({ words: "Removed", undo: () => Promise.resolve(null) });
    });
    const row = document.querySelector<HTMLElement>("#row");
    row?.focus();
    act(() => {
      button()?.focus();
    });
    pass(20_000);
    expect(words()).toBe("Removed");
    tell(() => {
      const said = saidNow();
      if (said !== null) hush(said);
    });
    expect(document.activeElement === row).toBe(true);
  });

  it("waits while the page is out of sight", () => {
    const seen = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    tell(() => {
      say({ words: "Saved" });
    });
    pass(20_000);
    expect(words()).toBe("Saved");
    seen.mockRestore();
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    pass(6000);
    expect(words()).toBeUndefined();
  });

  it("never takes the keyboard", () => {
    draw(createElement("button", { key: "row", id: "row" }, "Row"));
    document.querySelector<HTMLElement>("#row")?.focus();
    tell(() => {
      say({ words: "Removed", undo: () => Promise.resolve(null) });
    });
    expect(document.activeElement?.id).toBe("row");
  });
});

describe("a swipe", () => {
  const swipe = (to: { clientX?: number; clientY?: number }) => {
    point("pointerdown", { clientX: 100, clientY: 100 });
    point("pointermove", { clientX: 100, clientY: 100, ...to });
    point("pointerup", { clientX: 100, clientY: 100, ...to });
  };

  it.each([
    ["down", { clientY: 160 }],
    ["to the right", { clientX: 180 }],
    ["to the left", { clientX: 20 }],
  ])("%s sends it away", (_, to) => {
    tell(() => {
      say({ words: "Saved" });
    });
    swipe(to);
    expect(words()).toBeUndefined();
  });

  it("up leaves it where it is", () => {
    tell(() => {
      say({ words: "Saved" });
    });
    swipe({ clientY: 20 });
    expect(words()).toBe("Saved");
  });

  it("does nothing while its Undo is on its way", () => {
    const answer = answered<string | null>();
    tell(() => {
      say({ words: "Removed", undo: () => answer.promise });
    });
    act(() => {
      button()?.click();
    });
    swipe({ clientY: 160 });
    expect(words()).toBe("Removed");
  });
});

describe("where it stands", () => {
  function Screen() {
    const [open, setOpen] = useState(true);
    return open
      ? createElement(Sheet, {
          title: "Note",
          closeLabel: "Close",
          children: createElement(
            "button",
            {
              id: "save",
              onClick: () => {
                say({ words: "Saved" });
                setOpen(false);
              },
            },
            "Save",
          ),
        })
      : null;
  }

  it("is in the dialog on top, whole, and moves out as that closes", () => {
    draw(createElement(Screen, { key: "screen" }));
    tell(() => {
      say({ words: "Copied" });
    });
    const said = shown();
    expect(host()?.parentElement?.localName).toBe("dialog");
    act(() => {
      document.querySelector<HTMLDialogElement>("dialog")?.close();
      document.querySelector("dialog")?.dispatchEvent(new Event("close"));
    });
    expect(host()?.parentElement?.localName).toBe("body");
    expect(shown() === said).toBe(true);
  });

  /** A window with a sheet whose top comes to rest `rests` px from its foot, now `slid` px lower, its buttons 60 px high. */
  const laid = (rests: number, slid = 0) => {
    const { innerHeight } = window;
    vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockReturnValue(innerHeight - rests);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.closest("[data-messages]") !== null)
        return { top: innerHeight - 100, bottom: innerHeight - 40, left: 0, right: 400, height: 60 } as DOMRect;
      const height = this.localName === "dialog" ? rests : 60;
      const top = innerHeight - height + slid;
      return { top, bottom: top + height, left: 0, right: 400, height } as DOMRect;
    });
  };
  const sheetOf = (children: ReactNode) =>
    createElement(Sheet, { title: "Order", closeLabel: "Close", onClose: () => undefined, children });
  const lift = () => host()?.style.getPropertyValue("--local-foot");

  it.each([
    ["in its foot", createElement("div", { "data-panel-foot": "" }, createElement("button"))],
    ["in its form", createElement("form", null, createElement("button", { type: "submit" }))],
  ])("stands clear of the panel's own buttons, %s, where the panel leaves no room above", (_, acts) => {
    laid(window.innerHeight - 24);
    draw(sheetOf(acts));
    tell(() => {
      say({ words: "Copied" });
    });
    expect(lift()).toBe("60px");
    draw(null);
    expect(lift()).toBe("");
    vi.restoreAllMocks();
  });

  it("stands clear of the answers in a panel's foot, though its body has a form's buttons higher up", () => {
    const { innerHeight } = window;
    laid(innerHeight - 24);
    const rowOf = (id: string) => createElement("div", { "data-panel-foot": "", id }, createElement("button"));
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const isMessage = this.closest("[data-messages]") !== null;
      const top = this.localName === "dialog" ? 24 : this.id === "form" ? 200 : innerHeight - (isMessage ? 100 : 60);
      return { top, bottom: top + 60, left: 0, right: 400, height: 60 } as DOMRect;
    });
    draw(sheetOf(createElement(Fragment, null, rowOf("form"), rowOf("answers"))));
    tell(() => {
      say({ words: "Copied" });
    });
    expect(lift()).toBe("60px");
    vi.restoreAllMocks();
  });

  /** Each named element's top and foot in the window, the message 60 px high and 40 px up. */
  const placed = (at: Readonly<Record<string, readonly [top: number, bottom: number]>>) => {
    const { innerHeight } = window;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const isMessage = this.closest("[data-messages]") !== null;
      const [top, bottom] = isMessage ? [innerHeight - 100, innerHeight - 40] : (at[this.id] ?? [24, innerHeight]);
      return { top, bottom, left: 0, right: 400, height: bottom - top } as DOMRect;
    });
  };
  const rowIn = (id: string, children?: ReactNode) =>
    createElement("div", { "data-panel-foot": "", id, key: id }, children ?? createElement("button"));

  it("stands clear of the whole of a foot, with why it was refused above the row of its buttons", () => {
    const { innerHeight } = window;
    laid(innerHeight - 24);
    placed({ foot: [innerHeight - 140, innerHeight], row: [innerHeight - 60, innerHeight] });
    draw(sheetOf(rowIn("foot", [createElement("p", { key: "why" }, "Refused"), rowIn("row")])));
    tell(() => {
      say({ words: "Copied" });
    });
    expect(lift()).toBe("140px");
    vi.restoreAllMocks();
  });

  it("stands clear of the row it would lie over once lifted", () => {
    const { innerHeight } = window;
    laid(innerHeight - 24);
    placed({ form: [innerHeight - 190, innerHeight - 130], answers: [innerHeight - 72, innerHeight] });
    draw(sheetOf([rowIn("form"), rowIn("answers")]));
    tell(() => {
      say({ words: "Copied" });
    });
    expect(lift()).toBe("190px");
    vi.restoreAllMocks();
  });

  it("gives the page room at its end while one is up, and takes it back as it goes", () => {
    const { innerHeight } = window;
    placed({ end: [0, innerHeight - 73] });
    const end = () => document.querySelector<HTMLElement>("#end");
    const body = createElement("div", { "data-page-end": "", id: "end", style: { overflowY: "auto" } });
    draw(body);
    tell(() => {
      say({ words: "Saved", undo: () => Promise.resolve(null) });
    });
    expect(end()?.style.paddingBottom).toBe("39px");
    pass(8200);
    expect(end()?.style.paddingBottom).toBe("");
    let down: () => void = () => undefined;
    tell(() => {
      down = stand({ words: "New version ready" });
    });
    // From the message's top, 100 px up, to the page's foot, 73 px up, and the gap between.
    expect(end()?.style.paddingBottom).toBe("39px");
    expect(end()?.style.scrollPaddingBottom).toBe("39px");
    tell(down);
    expect(end()?.style.paddingBottom).toBe("");
    expect(end()?.style.scrollPaddingBottom).toBe("");
    vi.restoreAllMocks();
  });

  it("leaves a page scrolled into its room where it is, until it is scrolled out or left", () => {
    const { innerHeight } = window;
    placed({ end: [0, innerHeight - 73] });
    draw(createElement("div", { "data-page-end": "", id: "end", style: { overflowY: "auto" } }));
    const end = page.querySelector<HTMLElement>("#end");
    Object.defineProperties(end, { scrollHeight: { value: 1039 }, clientHeight: { value: 600 } });
    // The next one's room is the same, and goes with it once the page is scrolled out of it.
    for (const [scrollTop, left] of [
      [439, "39px"],
      [400, ""],
    ] as const) {
      tell(() => {
        say({ words: "Saved" });
      });
      Object.assign(end ?? {}, { scrollTop });
      pass(6200);
      expect(shown()).toBeNull();
      expect(end?.style.paddingBottom).toBe(left);
    }
    vi.restoreAllMocks();
  });

  it("gives none to the page beneath a sheet it is said in", () => {
    placed({ end: [0, window.innerHeight - 73] });
    draw([
      createElement("div", { "data-page-end": "", id: "end", key: "end", style: { overflowY: "auto" } }),
      createElement(Sheet, { title: "A sheet", closeLabel: "Close", onClose: () => undefined, key: "sheet" }),
    ]);
    tell(() => {
      say({ words: "Copied" });
    });
    expect(host()?.parentElement?.localName).toBe("dialog");
    expect(document.querySelector<HTMLElement>("#end")?.style.paddingBottom).toBe("");
    vi.restoreAllMocks();
  });

  it("takes the room back from a page that went while it stood, and from what that page was in", async () => {
    const { innerHeight } = window;
    placed({ first: [0, innerHeight - 73], next: [0, innerHeight - 73] });
    draw(createElement("div", { "data-page-end": "", id: "first", key: "first" }));
    let down: () => void = () => undefined;
    tell(() => {
      down = stand({ words: "New version ready" });
    });
    expect(page.style.scrollPaddingBottom).not.toBe("");
    draw(createElement("div", { "data-page-end": "", id: "next", key: "next", style: { overflowY: "auto" } }));
    await act(() => Promise.resolve());
    expect(page.style.scrollPaddingBottom).toBe("");
    expect(document.querySelector<HTMLElement>("#next")?.style.paddingBottom).toBe("39px");
    tell(down);
    vi.restoreAllMocks();
  });

  it("stands clear of a page's own foot, and of the line it gains", async () => {
    const { innerHeight } = window;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.closest("[data-messages]") !== null)
        return { top: innerHeight - 100, bottom: innerHeight - 40, left: 0, right: 400, height: 60 } as DOMRect;
      const height = this.querySelector("p") === null ? 73 : 101;
      return { top: innerHeight - height, bottom: innerHeight, left: 0, right: 400, height } as DOMRect;
    });
    const step = (helper?: string) => createElement(ActionBar, { helper, children: createElement("button") });
    draw(step());
    const down = stand({ words: "New version ready" });
    draw(step());
    expect(lift()).toBe("73px");
    draw(step("2 left"));
    await act(() => Promise.resolve());
    expect(lift()).toBe("101px");
    draw(null);
    await act(() => Promise.resolve());
    expect(lift()).toBe("");
    tell(down);
    vi.restoreAllMocks();
  });

  it.each([
    ["gives way", "over", true],
    ["stays", "clear of", false],
  ])("%s as a box is taken up in a panel whose boxes it lies %s", (_, __, isOver) => {
    draw(sheetOf(createElement("input", { id: "amount" })));
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const top = this.id === "amount" && !isOver ? 100 : 600;
      return { top, bottom: top + 48, left: 0, right: 400, height: 48 } as DOMRect;
    });
    tell(() => {
      say({ words: "Not removed", tone: "failed" });
    });
    act(() => {
      document.querySelector<HTMLElement>("#amount")?.focus();
    });
    expect(saidNow() === null).toBe(isOver);
    vi.restoreAllMocks();
  });

  it("gives way as a panel's own button is pressed, one with Undo too, and not to what that press says", () => {
    const press = () => {
      say({ words: "Not added", tone: "failed" });
    };
    const foot = createElement(
      "div",
      { "data-panel-foot": "" },
      createElement("button", { id: "add", onClick: press }),
    );
    const quiet = createElement("div", { "data-panel-foot": "" }, createElement("button", { id: "add" }));
    const pressed = () => {
      act(() => {
        document.querySelector<HTMLElement>("#add")?.click();
      });
    };
    const panel = (children: ReactNode) =>
      createElement(Sheet, { title: "Order", closeLabel: "Close", onClose: () => undefined, children });
    draw(panel(quiet));
    vi.advanceTimersByTime(UNREAD_MS);
    tell(() => {
      say({ words: "Not removed", tone: "failed", again: () => undefined });
    });
    pressed();
    expect(saidNow()).toBeNull();
    tell(() => {
      say({ words: "Removed", undo: () => Promise.resolve(null) });
    });
    pressed();
    expect(saidNow()).toBeNull();
    draw(panel(foot));
    pressed();
    expect(saidNow()?.words).toBe("Not added");
    // A form's own button, in the panel's body, as most of the console's are.
    const inForm = createElement("button", { id: "add", type: "submit", onClick: press });
    draw(panel(createElement("div", null, inForm)));
    tell(() => {
      say({ words: "Not removed", tone: "failed" });
    });
    pressed();
    expect(saidNow()?.words).toBe("Not added");
  });

  it.each([
    ["at rest", 0],
    ["as it slides in", 300],
  ])("stands above the whole of a sheet that leaves it room, %s", (_, slid) => {
    laid(300, slid);
    draw(sheetOf(createElement("div", { "data-panel-foot": "" }, createElement("button"))));
    tell(() => {
      say({ words: "Copied" });
    });
    expect(lift()).toBe("300px");
    vi.restoreAllMocks();
  });

  // The panel hands the keyboard back to what had it as it opened, which must not stand inside the panel itself.
  it("lets a panel open and close while the keyboard is on its button", () => {
    tell(() => {
      say({ words: "Removed", again: () => undefined });
    });
    act(() => {
      button()?.focus();
    });
    const had = button();
    draw(createElement(Screen, { key: "screen" }));
    expect(host()?.parentElement?.localName).toBe("dialog");
    expect(had?.isConnected).toBe(false);
    draw(null);
    expect(host()?.parentElement?.localName).toBe("body");
    expect(words()).toBe("Removed");
  });

  it("is on the page when the save that said it closes its drawer", () => {
    draw(createElement(Screen, { key: "screen" }));
    vi.advanceTimersByTime(UNREAD_MS);
    act(() => {
      document.querySelector<HTMLElement>("#save")?.click();
    });
    expect(host()?.parentElement?.localName).toBe("body");
    expect(words()).toBe("Saved");
    // Said a moment ago, in a drawer that went: read out here.
    expect(shown()?.getAttribute("aria-live")).toBeNull();
  });

  it("is not read out a second time where it moves later", () => {
    tell(() => {
      say({ words: "Saved" });
    });
    pass(2000);
    draw(createElement(Screen, { key: "screen" }));
    expect(host()?.parentElement?.localName).toBe("dialog");
    expect(shown()?.getAttribute("aria-live")).toBe("off");
  });
});

describe("Undo", () => {
  it("runs once however often it is pressed, says it is at work, then closes the message", async () => {
    const answer = answered<string | null>();
    const undo = vi.fn(() => answer.promise);
    tell(() => {
      say({ words: "Removed", undo });
    });
    act(() => {
      button()?.click();
      button()?.click();
    });
    act(() => {
      button()?.click();
    });
    expect(undo).toHaveBeenCalledTimes(1);
    expect(button()?.getAttribute("aria-busy")).toBe("true");
    // However long it takes, what comes of it is still to be said.
    pass(30_000);
    expect(words()).toBe("Removed");
    await answer.give(null);
    expect(words()).toBeUndefined();
  });

  it("says why it was refused, and offers no second go", async () => {
    const answer = answered<string | null>();
    tell(() => {
      say({ words: "Removed", undo: () => answer.promise });
    });
    act(() => {
      button()?.click();
    });
    await answer.give("Someone has changed this.");
    expect(words()).toBe("Someone has changed this.");
    expect(shown()?.getAttribute("role")).toBe("alert");
    expect(button() === null).toBe(true);
  });

  it("leaves what was said since when it is done, and says so over it when it is refused", async () => {
    const done = answered<string | null>();
    tell(() => {
      say({ words: "Removed", undo: () => done.promise });
    });
    act(() => {
      button()?.click();
    });
    tell(() => {
      say({ words: "Added" });
    });
    await done.give(null);
    expect(words()).toBe("Added");

    const refused = answered<string | null>();
    tell(() => {
      say({ words: "Removed", undo: () => refused.promise });
    });
    act(() => {
      button()?.click();
    });
    tell(() => {
      say({ words: "Added" });
    });
    await refused.give("Someone has changed this.");
    expect(words()).toBe("Someone has changed this.");
  });
});

it("tries again once, and the message goes as it does", () => {
  const again = vi.fn();
  tell(() => {
    say({ words: "Couldn’t save.", tone: "failed", again });
  });
  const pressed = button();
  act(() => {
    pressed?.click();
    pressed?.click();
  });
  expect(again).toHaveBeenCalledTimes(1);
  expect(words()).toBeUndefined();
});

describe("a message that stands", () => {
  it("goes with Escape from its button, and leaves the panel it is in open", () => {
    const heard = vi.fn();
    document.addEventListener("keydown", heard);
    tell(() => {
      stand({ words: "New version ready", action: { label: "Update", onPress: () => undefined } });
    });
    act(() => {
      button()?.focus();
    });
    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    act(() => {
      button()?.dispatchEvent(escape);
    });
    expect(saidNow()).toBeNull();
    expect(escape.defaultPrevented).toBe(true);
    expect(heard).not.toHaveBeenCalled();
    document.removeEventListener("keydown", heard);
  });

  it("waits while a sheet is open, and comes back as it closes", () => {
    let down: (() => void) | undefined;
    tell(() => {
      down = stand({ words: "A new version is ready", action: { label: "Update", onPress: () => undefined } });
    });
    expect(words()).toBe("A new version is ready");
    draw(createElement(Sheet, { title: "Safety", closeLabel: "Close", onClose: () => undefined, children: "SOS" }));
    pass(200);
    expect(shown()).toBeNull();
    draw(null);
    expect(words()).toBe("A new version is ready");
    tell(() => down?.());
  });

  it("gives way to a save's, comes back after it, and never goes by itself", () => {
    let takeDown: () => void = () => undefined;
    tell(() => {
      takeDown = stand({ words: "A new version is ready" });
    });
    pass(60_000);
    expect(words()).toBe("A new version is ready");
    tell(() => {
      say({ words: "Saved" });
    });
    expect(words()).toBe("Saved");
    pass(6000);
    expect(words()).toBe("A new version is ready");
    tell(takeDown);
    expect(words()).toBeUndefined();
  });
});
