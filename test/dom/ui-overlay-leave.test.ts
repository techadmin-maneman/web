// How a panel over the page leaves (packages/ui/overlay-leave.ts, useModal.ts): the dialog is shut at once and the focus
// back on what opened it, while a copy nothing can press, focus, read out or send is seen going, and gone in time.

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leave } from "../../packages/ui/overlay-leave.ts";
import { Sheet } from "../../packages/ui/Sheet.tsx";
import { onTopmost } from "../../packages/ui/useModal.ts";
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

function press(id: string): void {
  act(() => {
    const button = document.querySelector<HTMLElement>(`#${id}`);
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

    expect(document.querySelector("dialog")).toBeNull();
    expect(shown).toHaveBeenCalledTimes(1);
    const [copy] = copies();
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
    expect(document.querySelector("dialog")).toBeNull();
    expect(copies()).toHaveLength(0);
  });

  it("leaves one, however many ways it is told it is closing, and none once it is open again", () => {
    shutter();
    press("opener");
    const sheet = document.querySelector("dialog");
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
