// A step further in a drawer (packages/ui/DrawerStep.tsx): what is under it is hidden and kept, Back returns to it, and
// what the step sends is its own.

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Drawer } from "../../packages/ui/Drawer.tsx";
import { DrawerStep } from "../../packages/ui/DrawerStep.tsx";
import { CLOSE } from "../../packages/ui/words.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

openDialogsAsJsdomCan();

const closed = vi.fn();
const drawerSent = vi.fn();
const stepSent = vi.fn();

const submit = (sent: () => void) => (event: { preventDefault: () => void }) => {
  event.preventDefault();
  sent();
};

function Record({ onPage = false }: { readonly onPage?: boolean }) {
  const [isIn, setIsIn] = useState(false);
  const inside = [
    createElement("input", { key: "box", "aria-label": "Name" }),
    createElement(
      "button",
      {
        key: "open",
        type: "button",
        onClick: () => {
          setIsIn(true);
        },
      },
      "Add leave",
    ),
    isIn &&
      createElement(DrawerStep, {
        key: "step",
        title: "Leave",
        onBack: () => {
          setIsIn(false);
        },
        onSubmit: submit(stepSent),
        children: createElement("input", { "aria-label": "From" }),
      }),
  ];
  return onPage
    ? createElement("div", null, inside)
    : createElement(Drawer, { title: "Arif K.", onClose: closed, onSubmit: submit(drawerSent), children: inside });
}

let page: HTMLElement;
let root: Root;
beforeEach(() => {
  vi.clearAllMocks();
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

const draw = (onPage = false) => {
  act(() => {
    root.render(createElement(Record, { onPage }));
  });
};
const named = (name: string) => {
  const found = [...document.querySelectorAll<HTMLElement>("button, input, h2")].findLast(
    (each) => each.getAttribute("aria-label") === name || each.textContent === name,
  );
  if (found === undefined) throw new Error(`no ${name}`);
  return found;
};
/** As Safari presses: the button is given no focus. */
const press = (name: string) => {
  act(() => {
    named(name).click();
  });
};
const isSeen = (name: string) => named(name).closest("[hidden]") === null;
const frames = () => act(() => new Promise((done) => setTimeout(done, 60)));
const dialogName = () =>
  document.getElementById(document.querySelector("dialog")?.getAttribute("aria-labelledby") ?? "")?.textContent;

it("hides what is under it and keeps what is typed there, and Back shows it again", async () => {
  draw();
  const name = named("Name") as HTMLInputElement;
  const body = name.closest("[data-drawer-body]");
  if (body === null) throw new Error("no body");
  name.value = "Arif Khan";
  body.scrollTop = 120;
  body.dispatchEvent(new Event("scroll"));
  press("Add leave");
  expect([isSeen("Name"), isSeen("From"), dialogName()]).toEqual([false, true, "Leave"]);
  expect(document.activeElement).toBe(named("Leave"));
  // A browser may lose the place of what it hides.
  body.scrollTop = 0;
  press("Back");
  await frames();
  expect([isSeen("Name"), dialogName(), body.scrollTop]).toEqual([true, "Arif K.", 120]);
  expect((named("Name") as HTMLInputElement).value).toBe("Arif Khan");
  expect(document.activeElement).toBe(named("Add leave"));
  expect(closed).not.toHaveBeenCalled();
});

it("sends its own form and not the drawer's", () => {
  draw();
  press("Add leave");
  act(() => {
    named("From").closest("form")?.requestSubmit();
  });
  expect([stepSent.mock.calls.length, drawerSent.mock.calls.length]).toEqual([1, 0]);
});

it("goes with the drawer by the cross", () => {
  draw();
  press("Add leave");
  press(CLOSE);
  expect(closed).toHaveBeenCalledOnce();
  expect(isSeen("Name")).toBe(true);
});

it("is a drawer with no Back on a page", () => {
  draw(true);
  press("Add leave");
  expect(dialogName()).toBe("Leave");
  expect(() => named("Back")).toThrow();
});
