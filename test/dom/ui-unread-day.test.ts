// A day's or a time's box whose words name none holds back what it is sent with (packages/ui/marked.ts), in the forms
// that do without the browser's own hold: a row changed where it reads, a form that adds, and a button's press. The box
// holds no day then, which would be sent as one taken away.

import { act, createElement, Fragment, useState, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AddForm } from "../../packages/ui/AddForm.tsx";
import { CheckPanel } from "../../packages/ui/CheckPanel.tsx";
import { DatePicker } from "../../packages/ui/DatePicker.tsx";
import { Drawer } from "../../packages/ui/Drawer.tsx";
import { EditableRow } from "../../packages/ui/EditableRow.tsx";
import { QuestionPlace } from "../../packages/ui/question-place.ts";
import { QuestionDrawer } from "../../packages/ui/QuestionDrawer.tsx";
import { TimePicker } from "../../packages/ui/TimePicker.tsx";
import { useMissing } from "../../packages/ui/useMissing.ts";
import { review } from "../../packages/ui/words.ts";
import "../../packages/ui/picker-panels.ts";
import "../../packages/ui/TimeGrid.tsx";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

openDialogsAsJsdomCan();

vi.mock("../../packages/web-kit/clock.ts", () => ({ apiNow: () => Date.parse("2026-10-10T06:00:00Z") }));

const sent = vi.fn<(day: string) => void>();
const HELD = "2026-10-20";

let page: HTMLDivElement;
let root: Root;
beforeEach(() => {
  sent.mockClear();
  Element.prototype.scrollIntoView = vi.fn();
  HTMLDialogElement.prototype.showModal = function show() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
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

function Pressed({ time }: { readonly time?: boolean }) {
  const [value, setValue] = useState(time === true ? "09:30" : HELD);
  const missing = useMissing({});
  const send = missing.press(() => {
    sent(value);
  });
  const box =
    time === true
      ? createElement(TimePicker, { label: "At", value, onTime: setValue })
      : createElement(DatePicker, { label: "Ends", value, onDay: setValue });
  return createElement("form", { noValidate: true, onSubmit: send }, box, createElement("button", null, "Save"));
}

function Adding() {
  const [value, setValue] = useState(HELD);
  const form: ComponentProps<typeof AddForm<null>> = {
    title: "Add a leave",
    words: { add: "Add" },
    errors: {},
    boxes: [],
    send: () => {
      sent(value);
      return Promise.resolve({ ok: true, status: 200, body: null });
    },
    onAdded: () => undefined,
    onCancel: null,
    children: createElement(DatePicker, { label: "Ends", value, onDay: setValue }),
  };
  return createElement(AddForm<null>, form);
}

const Row = () =>
  createElement(EditableRow<string>, {
    label: "Training ends",
    value: "20 Oct",
    words: { change: "Change", save: "Save", saved: "Saved", now: "Now" },
    mayChange: true,
    start: () => HELD,
    save: (day: string) => {
      sent(day);
      return Promise.resolve(null);
    },
    children: (control, day, onDay) =>
      createElement(DatePicker, { ...control, label: "Training ends", value: day, onDay }),
  });

const box = (): HTMLInputElement => {
  const found = document.querySelector("input");
  if (found === null) throw new Error(`no box in ${page.innerHTML}`);
  return found;
};
/** Words typed, then Save pressed with the mouse: the box is left first. */
async function typeAndSave(words: string) {
  act(() => {
    box().focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box(), words);
    box().dispatchEvent(new Event("input", { bubbles: true }));
  });
  act(() => {
    box().blur();
  });
  await act(async () => {
    document.querySelector("form")?.requestSubmit();
    await Promise.resolve();
  });
}

it.each([
  ["a row changed where it reads", Row, "soon", "21 Oct 2026", "2026-10-21"],
  ["a form that adds", Adding, "31 Feb", "21 Oct 2026", "2026-10-21"],
  ["a button's press", Pressed, "2", "21 Oct 2026", "2026-10-21"],
  ["a button's press with a time", () => createElement(Pressed, { time: true }), "soon", "10:15 am", "10:15"],
] as const)("%s sends nothing until its words name one", async (_name, Form, wrong, right, value) => {
  act(() => {
    root.render(createElement(Form));
  });
  if (page.querySelector("form") === null) {
    act(() => {
      page.querySelector("button")?.click();
    });
  }
  await typeAndSave(wrong);
  expect(sent).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(box());
  expect(box().value).toBe(wrong);
  expect(document.querySelector('[role="alert"]')).not.toBeNull();
  await typeAndSave(right);
  expect(sent.mock.calls).toEqual([[value]]);
});

it("says why only once the press that left the box has landed, so nothing moves from under it", () => {
  act(() => {
    root.render(createElement(Pressed));
  });
  const on = (target: Element, type: string) => {
    act(() => {
      target.dispatchEvent(new Event(type, { bubbles: true }));
    });
  };
  const save = [...page.querySelectorAll("button")].at(-1) ?? page;
  act(() => {
    box().focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box(), "soon");
    box().dispatchEvent(new Event("input", { bubbles: true }));
  });
  on(save, "mousedown");
  act(() => {
    box().blur();
  });
  expect(page.querySelector('[role="alert"]')).toBeNull();
  on(save, "mouseup");
  expect(page.querySelector('[role="alert"]')).not.toBeNull();
  expect(sent).not.toHaveBeenCalled();
});

it("sends what is typed by a press that leaves the keyboard in the box, as a finger's may", async () => {
  act(() => {
    root.render(createElement(Pressed));
  });
  type(box(), "21 Oct 2026");
  const save = page.querySelector<HTMLButtonElement>("form > button");
  for (const each of ["mousedown", "mouseup"])
    act(() => {
      save?.dispatchEvent(new Event(each, { bubbles: true }));
    });
  await act(async () => {
    save?.click();
    await Promise.resolve();
  });
  expect(document.activeElement).toBe(box());
  expect(sent.mock.calls).toEqual([["2026-10-21"]]);
});

describe("a press that is never let go, as a dragged link's or a menu's may be", () => {
  const press = (target: Element, type: string) => {
    act(() => {
      target.dispatchEvent(new Event(type, { bubbles: true }));
    });
  };
  const save = () => page.querySelector<HTMLButtonElement>("form > button") ?? page;
  beforeEach(() => {
    act(() => {
      root.render(createElement(Pressed));
    });
  });

  it.each(["keydown", "dragend", "mousedown", "click"])("leaves the day to the next %s", async (next) => {
    type(box(), "21 Oct 2026");
    press(document.body, "mousedown");
    leave();
    if (next !== "click") press(save(), next);
    if (next === "mousedown") press(save(), "mouseup");
    await act(async () => {
      save().click();
      await Promise.resolve();
    });
    expect(sent.mock.calls).toEqual([["2026-10-21"]]);
  });

  it("holds nothing back once the keyboard is used", () => {
    press(document.body, "mousedown");
    type(box(), "soon");
    press(box(), "keydown");
    leave();
    expect(page.querySelector('[role="alert"]')).not.toBeNull();
  });
});

it("reads nothing while its words are selected by a drag that ends outside it", () => {
  act(() => {
    root.render(createElement(Pressed));
  });
  type(box(), "5 Jan");
  for (const [target, type] of [
    [box(), "mousedown"],
    [document.body, "mouseup"],
  ] as const)
    act(() => {
      target.dispatchEvent(new Event(type, { bubbles: true }));
    });
  expect(box().value).toBe("5 Jan");
});

it("sends no day where the box is emptied, as one taken away", async () => {
  act(() => {
    root.render(createElement(Pressed));
  });
  await typeAndSave("");
  expect(sent.mock.calls).toEqual([[""]]);
});

/** Typed as a finger or a keyboard does it, the keyboard left in the box. */
function type(into: HTMLInputElement, words: string) {
  act(() => {
    into.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(into, words);
    into.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const leave = () => {
  act(() => {
    box().blur();
  });
};
const press = async (words: string) => {
  await act(async () => {
    [...document.querySelectorAll("button")].find((each) => each.textContent === words)?.click();
    await Promise.resolve();
  });
};

/** A screen of a phone app: its button stands in no form, and another form is on the page. */
function Screen() {
  const [value, setValue] = useState("");
  const [other, setOther] = useState("");
  const missing = useMissing({});
  return createElement(
    "main",
    null,
    createElement(DatePicker, { label: "Fitted", value, onDay: setValue }),
    createElement(
      "form",
      { id: "other" },
      createElement(DatePicker, { label: "Other", value: other, onDay: setOther }),
    ),
    createElement(
      "button",
      {
        onClick: missing.press(() => {
          sent(value);
        }),
      },
      "Close",
    ),
  );
}

it("holds a button that stands in no form by the page's own boxes, and not by another form's", async () => {
  act(() => {
    root.render(createElement(Screen));
  });
  const other = page.querySelector<HTMLInputElement>("#other input") ?? box();
  type(other, "31 Feb");
  type(box(), "31 Feb");
  leave();
  await press("Close");
  expect(sent).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(box());
  type(box(), "");
  leave();
  await press("Close");
  expect(other.value).toBe("31 Feb");
  expect(sent.mock.calls).toEqual([[""]]);
});

/** A form whose check is up while its box, empty, stays live. */
function Checked({ back }: { readonly back: () => void }) {
  const [value, setValue] = useState("");
  const boxes = createElement(
    Fragment,
    null,
    createElement(DatePicker, { label: "Expires", value, onDay: setValue }),
    createElement(CheckPanel, {
      lines: ["1 to 2"],
      busy: false,
      onBack: back,
      onSend: () => {
        sent(value);
      },
    }),
  );
  const drawer: ComponentProps<typeof Drawer> = { title: "Receive", onClose: () => undefined, children: boxes };
  return createElement(QuestionPlace, { value: QuestionDrawer }, createElement(Drawer, drawer));
}

it("takes a check back to a box that was empty, and is typed in with words for no day", async () => {
  const back = vi.fn();
  act(() => {
    root.render(createElement(Checked, { back }));
  });
  await act(async () => {
    await vi.dynamicImportSettled();
  });
  // Typing behind the check is No to it; this form leaves it up, and its press then says No again.
  type(box(), "31 Feb");
  leave();
  expect(back).toHaveBeenCalledTimes(1);
  await press(review.send);
  expect(sent).not.toHaveBeenCalled();
  expect(back).toHaveBeenCalledTimes(2);
  type(box(), "21 Oct 2026");
  leave();
  await press(review.send);
  expect(sent.mock.calls).toEqual([["2026-10-21"]]);
});

/** A box whose day the page may give, or turn off. */
let give: (change: { readonly value?: string; readonly disabled?: boolean }) => void;
function Given() {
  const [now, setNow] = useState<{ value: string; disabled: boolean }>({ value: HELD, disabled: false });
  give = (change) => {
    act(() => {
      setNow({ ...now, ...change });
    });
  };
  const onDay = (value: string) => {
    setNow({ ...now, value });
  };
  return createElement(DatePicker, { label: "Ends", value: now.value, disabled: now.disabled, onDay });
}
const isHeld = () => page.querySelector("[data-untaken]:enabled") !== null;

it("keeps words being typed as the page gives another day, and gives way to it once they are left", () => {
  act(() => {
    root.render(createElement(Given));
  });
  type(box(), "31 Feb");
  give({ value: "2026-10-22" });
  expect(box().value).toBe("31 Feb");
  leave();
  // The "" it passes on itself takes no words away.
  expect(box().value).toBe("31 Feb");
  expect(isHeld()).toBe(true);
  give({ value: "2026-10-23" });
  expect(box().value).toContain("23 Oct");
  expect(isHeld()).toBe(false);
});

it("drops its words as it is turned off, and holds nothing", () => {
  act(() => {
    root.render(createElement(Given));
  });
  type(box(), "31 Feb");
  leave();
  give({ disabled: true });
  expect(box().value).toBe("");
  expect(isHeld()).toBe(false);
  give({ disabled: false });
  expect(box().value).toBe("");
});

it("takes a day as its form stands once the press has landed, and undoes nothing changed meanwhile", () => {
  let name = "";
  function Drafted() {
    const [draft, setDraft] = useState({ name: "before", day: "" });
    ({ name } = draft);
    return createElement(
      "div",
      null,
      createElement(DatePicker, {
        label: "Ends",
        value: draft.day,
        onDay: (day: string) => {
          setDraft({ ...draft, day });
        },
      }),
      createElement(
        "button",
        {
          onMouseDown: () => {
            setDraft({ ...draft, name: "after" });
          },
        },
        "Name",
      ),
    );
  }
  act(() => {
    root.render(createElement(Drafted));
  });
  type(box(), "21 Oct 2026");
  const button = [...page.querySelectorAll("button")].at(-1) ?? page;
  act(() => {
    button.dispatchEvent(new Event("mousedown", { bubbles: true }));
  });
  leave();
  act(() => {
    button.dispatchEvent(new Event("mouseup", { bubbles: true }));
  });
  act(() => {
    button.dispatchEvent(new Event("click", { bubbles: true }));
  });
  expect(box().value).toContain("21 Oct");
  expect(name).toBe("after");
});

it("reads the words typed in a sheet as it is closed by its cross", async () => {
  act(() => {
    root.render(
      createElement(() => {
        const [value, setValue] = useState("");
        return createElement(DatePicker, { label: "Ends", value, sheet: true, onDay: setValue });
      }),
    );
  });
  await act(async () => {
    box().click();
    await vi.dynamicImportSettled();
  });
  const typed = page.querySelector<HTMLInputElement>("dialog input") ?? box();
  expect(typed).not.toBe(box());
  // Its box is not heard to lose the keyboard, as where the sheet goes with it.
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(typed, "21 Oct 2026");
    typed.dispatchEvent(new Event("input", { bubbles: true }));
  });
  act(() => {
    page.querySelector("dialog")?.close();
  });
  expect(box().value).toMatch(/^Wed 21 Oct/);
});
