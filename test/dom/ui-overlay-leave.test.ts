// How a panel over the page leaves (packages/ui/overlay-leave.ts, useModal.ts): the dialog is shut at once and the focus
// back on what opened it, while a copy nothing can press, focus, read out or send is seen going, and gone in time.

import { act, createElement, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leave } from "../../packages/ui/overlay-leave.ts";
import { Drawer } from "../../packages/ui/Drawer.tsx";
import { Sheet } from "../../packages/ui/Sheet.tsx";
import { onTopmost, topmost } from "../../packages/ui/useModal.ts";
import { UNREAD_MS } from "../../packages/ui/standing.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

openDialogsAsJsdomCan();

let page: HTMLElement;
let root: Root;

const copies = () => document.querySelectorAll<HTMLElement>("[data-leaving]");

function shutter(): ReturnType<typeof vi.fn> {
  const shown = vi.fn();
  Reflect.set(HTMLElement.prototype, "showPopover", shown);
  return shown;
}

/** A page's button, and the sheet it opens, which its caller takes away. */
function Opener() {
  const [open, setOpen] = useState(false);
  const set = (to: boolean) => () => {
    setOpen(to);
  };
  return createElement(
    "div",
    null,
    createElement("button", { id: "opener", onClick: set(true) }, "Open"),
    open &&
      createElement(Sheet, {
        title: "Why",
        closeLabel: "Close",
        children: [
          createElement("input", { key: 1, id: "why", name: "why", defaultValue: "Travelling" }),
          createElement("button", { key: 2, id: "done", onClick: set(false) }, "Done"),
        ],
      }),
  );
}

/** Presses what is named, once the sheet it is in can be read. */
function press(id: string): void {
  const button = document.querySelector<HTMLElement>(`#${id}`);
  if (button?.matches("[data-unread] *") === true) vi.advanceTimersByTime(UNREAD_MS);
  act(() => {
    button?.focus();
    button?.click();
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  act(() => {
    root.render(createElement(Opener));
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  Reflect.deleteProperty(HTMLElement.prototype, "showPopover");
  vi.useRealTimers();
});

describe("a panel its caller takes away", () => {
  // The apps' content security policy refuses a style attribute, so a menu's copy would leave from the wrong place.
  it("leaves from where it stood, with no style attribute written", () => {
    shutter();
    const panel = document.createElement("div");
    panel.style.setProperty("--beside-x", "40px");
    panel.style.transformOrigin = "top left";
    page.append(panel);
    const written = vi.spyOn(Element.prototype, "setAttribute");
    leave(panel);
    expect(written.mock.calls.map(([name]) => name)).not.toContain("style");
    written.mockRestore();
    const [copy] = copies();
    expect(copy?.style.getPropertyValue("--beside-x")).toBe("40px");
    expect(copy?.style.transformOrigin).toBe("top left");
  });

  it("is shut at once, and leaves a copy that cannot be used, holds no name, and goes in 300 ms", () => {
    const shown = shutter();
    press("opener");
    expect(copies()).toHaveLength(0);
    press("done");

    expect(document.querySelector<HTMLDialogElement>("dialog:not([data-leaving])")).toBeNull();
    expect(shown).toHaveBeenCalledTimes(1);
    const [copy] = copies();
    // A dialog as it was, so a style for what stands in one holds, and never an open one.
    expect(copy?.matches("dialog:not([open])")).toBe(true);
    expect(copy?.inert).toBe(true);
    expect(copy?.getAttribute("aria-hidden")).toBe("true");
    expect(copy?.querySelector("input")?.value).toBe("Travelling");
    expect(copy?.querySelectorAll("[id], [name]")).toHaveLength(0);

    vi.advanceTimersByTime(300);
    expect(copies()).toHaveLength(0);
  });

  it("goes as soon as its own movement ends, not one of what it holds", () => {
    shutter();
    press("opener");
    press("done");
    const [copy] = copies();
    copy?.firstElementChild?.dispatchEvent(new Event("animationend", { bubbles: true }));
    expect(copies()).toHaveLength(1);
    copy?.dispatchEvent(new Event("animationend"));
    expect(copies()).toHaveLength(0);
  });

  it("leaves none where the browser cannot show one over the page", () => {
    press("opener");
    press("done");
    expect(document.querySelector<HTMLDialogElement>("dialog:not([data-leaving])")).toBeNull();
    expect(copies()).toHaveLength(0);
  });

  it("leaves one, however many ways it is told it is closing, and none once it is open again", () => {
    shutter();
    press("opener");
    const sheet = document.querySelector<HTMLDialogElement>("dialog:not([data-leaving])");
    if (sheet === null) throw new Error("No sheet");
    const toggles = (newState: string) => {
      sheet.dispatchEvent(Object.assign(new Event("beforetoggle"), { newState }));
    };
    toggles("closed");
    sheet.close();
    act(() => {
      sheet.dispatchEvent(new Event("close"));
    });
    expect(copies()).toHaveLength(1);
    sheet.showModal();
    toggles("open");
    expect(copies()).toHaveLength(0);
  });

  it("tells who asks as it opens and as it closes", () => {
    const heard = vi.fn();
    const stop = onTopmost(heard);
    press("opener");
    expect(heard).toHaveBeenCalledTimes(1);
    press("done");
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    press("opener");
    expect(heard).toHaveBeenCalledTimes(2);
  });
});

/** As a browser has it: a dialog opened keeps what had the keyboard, and gives it back as it closes. */
function dialogsGiveFocusBack(): () => void {
  const was = ["showModal", "close"].map((name) => [name, Reflect.get(HTMLDialogElement.prototype, name)] as const);
  const before = new WeakMap<HTMLDialogElement, Element | null>();
  Reflect.set(HTMLDialogElement.prototype, "showModal", function (this: HTMLDialogElement) {
    before.set(this, document.activeElement);
    this.setAttribute("open", "");
  });
  Reflect.set(HTMLDialogElement.prototype, "close", function (this: HTMLDialogElement) {
    if (!this.open) return;
    this.removeAttribute("open");
    const to = before.get(this);
    const over = [...document.querySelectorAll("dialog[open]")].at(-1);
    // Nothing in a closed dialog can take the keyboard, nor anything beneath one still open.
    if (!(to instanceof HTMLElement) || to.closest("dialog:not([open])") !== null) return;
    if (over === undefined || over.contains(to)) to.focus();
  });
  return () => {
    for (const [name, method] of was) Reflect.set(HTMLDialogElement.prototype, name, method);
  };
}

/** A page's button, and as many panels as are open, each opened from a button in the one before. */
function Stack({ drawers }: { readonly drawers: boolean }) {
  const [open, setOpen] = useState(0);
  const panel = (at: number): ReactNode => {
    if (at > open) return null;
    const holds = [
      createElement(
        "button",
        {
          key: "next",
          id: `to-${String(at + 1)}`,
          onClick: () => {
            setOpen(at + 1);
          },
        },
        "Next",
      ),
      createElement(
        "button",
        {
          key: "all",
          id: `all-${String(at)}`,
          onClick: () => {
            setOpen(0);
          },
        },
        "Close all",
      ),
      createElement(
        "button",
        {
          key: "one",
          id: `one-${String(at)}`,
          onClick: () => {
            setOpen(at - 1);
          },
        },
        "Close",
      ),
      createElement("div", { key: "over" }, panel(at + 1)),
    ];
    const title = `Panel ${String(at)}`;
    return drawers
      ? createElement(Drawer, { title, onClose: () => undefined, children: holds })
      : createElement(Sheet, { title, closeLabel: "Close", children: holds });
  };
  return createElement(
    "div",
    null,
    createElement(
      "button",
      {
        id: "to-1",
        onClick: () => {
          setOpen(1);
        },
      },
      "Open",
    ),
    panel(1),
  );
}

describe.each([
  ["sheets, each in the one before", false],
  ["drawers, each drawn at the page's end", true],
])("panels over one another: %s", (_, drawers) => {
  let undo: () => void;
  beforeEach(() => {
    undo = dialogsGiveFocusBack();
    shutter();
    act(() => {
      root.render(createElement(Stack, { drawers }));
    });
  });
  afterEach(() => {
    act(() => {
      root.render(null);
    });
    vi.advanceTimersByTime(300);
    undo();
  });

  it.each([2, 3])(
    "closed together, %i of them, hold no dialog in a copy and give the focus to the first one's opener",
    (many) => {
      for (let at = 1; at <= many; at += 1) press(`to-${String(at)}`);
      expect(topmost()?.querySelector("h2")?.textContent).toBe(`Panel ${String(many)}`);
      press(`all-${String(many)}`);
      expect(document.querySelectorAll("dialog[open], [data-leaving] dialog")).toHaveLength(0);
      expect(copies().length).toBeGreaterThan(0);
      expect(document.querySelectorAll("[data-leaving] [data-leaving]")).toHaveLength(0);
      expect(topmost()).toBeUndefined();
      expect(document.activeElement?.id).toBe("to-1");
      vi.advanceTimersByTime(300);
      expect(copies()).toHaveLength(0);
      expect(document.activeElement?.id).toBe("to-1");
    },
  );

  it("closed one by one, each gives the focus to its own opener, the panel beneath on top at once", () => {
    for (const id of ["to-1", "to-2", "to-3"]) press(id);
    press("one-3");
    expect(document.activeElement?.id).toBe("to-3");
    expect(topmost()?.querySelector("h2")?.textContent).toBe("Panel 2");
    press("one-2");
    expect(document.activeElement?.id).toBe("to-2");
    expect(topmost()?.querySelector("h2")?.textContent).toBe("Panel 1");
  });
});

it("a dialog left open in a copy is never the one on top", () => {
  const copy = document.createElement("div");
  copy.dataset.leaving = "";
  copy.innerHTML = "<dialog open></dialog>";
  document.body.append(copy);
  expect(topmost()).toBeUndefined();
  copy.remove();
});

describe("the copy", () => {
  it("keeps what a list had chosen, how far a part was scrolled and where a finger left it, and starts no film", () => {
    shutter();
    const held = document.createElement("div");
    document.body.append(held);
    held.innerHTML =
      '<section class="panel" data-ground="card" data-dragging="" style="transform: translateY(40px)">' +
      "<select><option>One</option><option>Two</option></select><p>Long</p><video></video></section>";
    const panel = held.querySelector<HTMLElement>("section");
    const list = held.querySelector("select");
    const long = held.querySelector("p");
    if (panel === null || list === null || long === null) throw new Error("No panel");
    list.selectedIndex = 1;
    long.scrollTop = 30;
    leave(panel);
    const [copy] = copies();
    expect(copy?.className).toBe("panel");
    expect(copy?.style.transform).toBe("translateY(40px)");
    expect(copy?.dataset.dragging).toBeUndefined();
    expect(copy?.querySelector("select")?.selectedIndex).toBe(1);
    expect(copy?.querySelector("p")?.scrollTop).toBe(30);
    expect(copy?.querySelector("video")).toBeNull();
    held.remove();
  });
});
