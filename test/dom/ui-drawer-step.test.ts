// A step further in a drawer (packages/ui/DrawerStep.tsx): what is under it is hidden and kept, Back returns to it, and
// what the step sends is its own.

import { act, createElement, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MEDIA } from "@maneman/brand/breakpoints";
import { ConfirmSheet } from "../../packages/ui/ConfirmSheet.tsx";
import { Drawer } from "../../packages/ui/Drawer.tsx";
import { DrawerStep } from "../../packages/ui/DrawerStep.tsx";
import { writeSent } from "../../packages/ui/hold-open.ts";
import { QuestionPlace } from "../../packages/ui/question-place.ts";
import { QuestionDrawer } from "../../packages/ui/QuestionDrawer.tsx";
import { afterSheets } from "../../packages/ui/sheetHistory.ts";
import { UNREAD_MS } from "../../packages/ui/standing.ts";
import { DatePicker } from "../../packages/ui/DatePicker.tsx";
import { CLOSE, DISMISS } from "../../packages/ui/words.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { openPanel } from "./pickers.ts";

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

/** A button that opens what it is given, which is handed its own way back. */
function Opens({ name, what }: { readonly name: string; readonly what: (close: () => void) => ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const turn = (to: boolean) => () => {
    setIsOpen(to);
  };
  return [
    createElement("button", { key: "open", type: "button", onClick: turn(true) }, name),
    isOpen && createElement("div", { key: "what" }, what(turn(false))),
  ];
}
const step = (title: string, children: ReactNode) => (onBack: () => void) =>
  createElement(DrawerStep, { title, onBack, children });
const inDrawer = (...children: ReactNode[]) =>
  createElement(
    QuestionPlace,
    { value: QuestionDrawer },
    createElement(Drawer, { title: "Arif K.", onClose: closed, children: createElement("div", null, ...children) }),
  );
const asks = (onNo: () => void) =>
  createElement(ConfirmSheet, { yes: "Take back the role", onYes: () => undefined, onNo });

let page: HTMLElement;
let root: Root;
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});
afterEach(async () => {
  act(() => {
    root.unmount();
  });
  vi.useRealTimers();
  await act(async () => {
    await Promise.resolve();
    await new Promise<void>((done) => {
      afterSheets(done);
    });
  });
  page.remove();
  vi.unstubAllGlobals();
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
const show = (what: ReactNode) => {
  act(() => {
    root.render(what);
  });
};
/** Escape, as the browser asks a dialog to close for it. */
const escape = () => {
  act(() => {
    document.querySelector("dialog")?.dispatchEvent(new Event("cancel", { cancelable: true }));
  });
};
/** A window at a phone's width, or a desk's, that can be turned to the other. */
const windowAt = (isPhone: boolean) => {
  const heard = new Set<() => void>();
  let now = isPhone;
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return now && query === MEDIA.phone;
    },
    addEventListener: (_: string, listener: () => void) => heard.add(listener),
    removeEventListener: (_: string, listener: () => void) => heard.delete(listener),
  }));
  return (to: boolean) => {
    act(() => {
      now = to;
      for (const listener of heard) listener();
    });
  };
};
const back = () =>
  act(async () => {
    const stepped = new Promise((heard) => {
      window.addEventListener("popstate", heard, { once: true });
    });
    window.history.back();
    await stepped;
  });
/** A finger's tap, or a mouse's click. */
const tap = (name: string) => {
  const at = named(name);
  act(() => {
    at.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    window.dispatchEvent(new PointerEvent("pointerup"));
    at.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
  });
};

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

it("answers No to a question left standing beneath it, and its first way out is its own", () => {
  const refused = vi.fn();
  const question = (close: () => void) =>
    asks(() => {
      refused();
      close();
    });
  show(
    inDrawer(
      createElement(Opens, { name: "Take back", what: question }),
      createElement(Opens, { name: "Give a role", what: step("Role", "Which") }),
    ),
  );
  press("Take back");
  expect(document.querySelector("[data-question]")).not.toBeNull();
  press("Give a role");
  expect(refused).toHaveBeenCalledOnce();
  expect([document.querySelector("[data-question]"), dialogName()]).toEqual([null, "Role"]);
  escape();
  expect(closed).toHaveBeenCalledOnce();
});

it("asks its own question at its own foot, and Escape and Back are No to it", () => {
  show(
    inDrawer(
      createElement(Opens, {
        name: "Give a role",
        what: step("Role", createElement(Opens, { name: "Ask", what: asks })),
      }),
    ),
  );
  press("Give a role");
  for (const no of [
    escape,
    () => {
      press(DISMISS.back);
    },
  ]) {
    // prettier-ignore
    press("Ask");
    expect(isSeen("Take back the role")).toBe(true);
    no();
    expect([document.querySelector("[data-question]"), dialogName()]).toEqual([null, "Role"]);
  }
  press(DISMISS.back);
  expect(dialogName()).toBe("Arif K.");
  expect(closed).not.toHaveBeenCalled();
});

it("takes no press begun within half a second of it opening, nor does what is under it once it goes", () => {
  vi.useFakeTimers();
  const pressed = vi.fn();
  const act1 = (name: string) => createElement("button", { type: "button", onClick: () => { pressed(name); } }, name); // prettier-ignore
  show(inDrawer(act1("Beneath"), createElement(Opens, { name: "Add leave", what: step("Leave", act1("Within")) })));
  const wait = () => {
    act(() => {
      vi.advanceTimersByTime(UNREAD_MS);
    });
  };
  // A drawer that has had no step in it is as it was.
  tap("Beneath");
  tap("Add leave");
  tap("Within");
  expect(pressed.mock.calls).toEqual([["Beneath"]]);
  wait();
  tap("Within");
  tap(DISMISS.back);
  tap("Beneath");
  expect(pressed.mock.calls).toEqual([["Beneath"], ["Within"]]);
  wait();
  tap("Beneath");
  expect(pressed).toHaveBeenCalledTimes(3);
});

it("takes Enter at once from a person who has typed in it, and from no other", () => {
  vi.useFakeTimers();
  draw();
  press("Add leave");
  /** Enter in the box, which the browser makes a click on the form's own button. */
  const enter = () => {
    const box = named("From");
    const save = document.createElement("button");
    box.closest("form")?.append(save);
    act(() => {
      box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      save.click();
    });
    save.remove();
  };
  enter();
  expect(stepSent).not.toHaveBeenCalled();
  // Typed in another of its boxes than the one Enter is pressed in.
  const other = document.createElement("input");
  named("From").closest("form")?.append(other);
  act(() => {
    other.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  enter();
  expect(stepSent).toHaveBeenCalledOnce();
});

it("goes one step back at a time where a step opens another", async () => {
  const further = createElement(Opens, {
    name: "Further",
    what: step("Second", createElement("input", { "aria-label": "Last" })),
  });
  show(inDrawer(createElement(Opens, { name: "Open", what: step("First", further) })));
  press("Open");
  press("Further");
  expect([dialogName(), isSeen("First"), isSeen("Arif K.")]).toEqual(["Second", false, false]);
  expect(document.activeElement).toBe(named("Second"));
  expect(named("Last").closest<HTMLElement>("[data-drawer-body]")?.dataset.step).toBe("in");
  press(DISMISS.back);
  await frames();
  expect([dialogName(), document.activeElement]).toEqual(["First", named("Further")]);
  press(DISMISS.back);
  await frames();
  expect([dialogName(), document.activeElement]).toEqual(["Arif K.", named("Open")]);
});

it("stays while something is on its way, by every way out", () => {
  draw();
  press("Add leave");
  let answered: () => void = () => undefined;
  act(() => {
    answered = writeSent();
  });
  escape();
  press(DISMISS.back);
  expect(() => named(CLOSE)).toThrow();
  expect([dialogName(), closed.mock.calls.length]).toEqual(["Leave", 0]);
  act(answered);
  press(DISMISS.back);
  expect(dialogName()).toBe("Arif K.");
});

it("keeps its place as the window crosses to a phone's width, where Back goes one step and then closes", async () => {
  const turnTo = windowAt(false);
  draw();
  press("Add leave");
  const from = named("From") as HTMLInputElement;
  from.value = "12 March";
  turnTo(true);
  expect([dialogName(), named("From")]).toEqual(["Leave", from]);
  await back();
  expect([dialogName(), closed.mock.calls.length]).toEqual(["Arif K.", 0]);
  await back();
  expect(closed).toHaveBeenCalledOnce();
});

it("closes a calendar alone on Escape, and stays", async () => {
  const picker = createElement(DatePicker, { label: "First day", value: "2026-12-29", onDay: () => undefined });
  show(inDrawer(createElement(Opens, { name: "Add leave", what: step("Leave", picker) })));
  press("Add leave");
  const box = document.querySelector<HTMLInputElement>("dialog input");
  await openPanel(box);
  const days = () => document.querySelectorAll("[data-day]").length;
  expect(days()).toBeGreaterThan(0);
  act(() => {
    box?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  });
  expect([days(), dialogName()]).toEqual([0, "Leave"]);
});
