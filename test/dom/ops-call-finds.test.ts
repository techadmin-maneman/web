// What a call finds out and how often it is tried, in its drawer (apps/ops/src/flows/CallFinds.tsx): what each change
// keeps, and what is said where it may not be kept. Every word is made up.

import { act, createElement, useState, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Ask } from "@rules/policy/flow-asks.ts";
import type { Length } from "@rules/policy/flows.ts";
import { callSaid as copy } from "../../apps/ops/src/content/call-said.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { CallFinds, LateRow, TriesRow, type Keep } from "../../apps/ops/src/flows/CallFinds.tsx";
import { askOf, keyFor, missingIn, saysLate } from "../../apps/ops/src/flows/finds.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

const DEMO: Ask = { key: "wants_demo", name: "Wants a demo", type: "yes_no" };
const ABOUT: Ask = { key: "asked_about", name: "Asked about", type: "one_of", options: ["Looks", "Sport"] };

const typed = (name: string, type: Ask["type"]) => ({ name, type, choices: "" });

let page: HTMLDivElement;
let root: Root;

const show = (element: ReactElement) =>
  act(() => {
    root.render(element);
    return Promise.resolve();
  });
const button = (label: string): HTMLButtonElement => {
  const found = [...page.querySelectorAll("button")].find(
    (each) => each.getAttribute("aria-label") === label || each.textContent.trim() === label,
  );
  if (found === undefined) throw new Error(`no button ${label}`);
  return found;
};
const press = (label: string) =>
  act(async () => {
    button(label).click();
    await Promise.resolve();
  });
const type = (at: number, value: string) =>
  act(() => {
    const box = page.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select")[at];
    if (box === undefined) throw new Error(`no box ${String(at)}`);
    const proto = box instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(box, value);
    box.dispatchEvent(new Event(box instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
    return Promise.resolve();
  });

/** What each box is refused for, as a screen reader is told it; null where it is not. */
const marked = () =>
  [...page.querySelectorAll("input, select")].map((box) =>
    box.getAttribute("aria-invalid") === "true"
      ? (document.getElementById(box.getAttribute("aria-describedby") ?? "")?.textContent ?? "")
      : null,
  );
/** The answers, each kept as it is changed. */
function Answers({ first }: { first: readonly Ask[] }) {
  const [asks, setAsks] = useState(first);
  const keep = (next: Ask[]) => {
    setAsks(next);
    return Promise.resolve({ ok: true } as const);
  };
  return createElement(CallFinds, { asks, used: [], keep });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});
afterEach(async () => {
  await act(() => {
    root.unmount();
    return Promise.resolve();
  });
  page.remove();
  vi.unstubAllGlobals();
});

describe("an answer a call finds out", () => {
  it("gets a key of its own from its name, and keeps the one it has as its name changes", () => {
    expect(keyFor(typed("Day that suits?", "day"), [], [])).toBe("day_that_suits");
    expect(keyFor(typed("Wants a demo!", "yes_no"), [{ ...DEMO, key: "wants_a_demo" }], [])).toBe("wants_a_demo_2");
    expect(keyFor(typed("कौन सा दिन", "day"), [], [])).toBe("answer");
    expect(askOf({ name: " Which ", type: "one_of", choices: "Looks, , Sport " }, "asked_about")).toEqual({
      ...ABOUT,
      name: "Which",
    });
  });

  it("has its old key back as the same name and type, and any other takes no key once used", () => {
    const day: Ask = { key: "answer", name: "कौन सा दिन", type: "day" };
    expect(keyFor(typed(" wants a demo", "yes_no"), [ABOUT], [DEMO, day])).toBe("wants_demo");
    expect(keyFor(typed("कौन सा दिन", "day"), [], [DEMO, day])).toBe("answer");
    expect(keyFor(typed("कौन सा दिन", "words"), [], [day])).toBe("answer_2");
    expect(keyFor(typed("कौन सा समय", "day"), [], [day])).toBe("answer_2");
    expect(keyFor(typed("कौन सा दिन", "day"), [day], [day])).toBe("answer_2");
  });

  it("needs a name, and two choices where it is one of a list", () => {
    expect(missingIn({ name: " ", type: "day", choices: "" })).toBe("name");
    expect(missingIn({ name: "Asked about", type: "one_of", choices: "Looks, " })).toBe("choices");
    expect(missingIn({ name: "Asked about", type: "day", choices: "" })).toBeNull();
  });

  it("is taken out, and one more is added after the others", async () => {
    const keep = vi.fn<Keep<Ask[]>>(() => Promise.resolve({ ok: true }));
    await show(createElement(CallFinds, { asks: [DEMO, ABOUT], used: [], keep }));
    await press(copy.finds.remove(DEMO.name));
    expect(keep).toHaveBeenLastCalledWith([ABOUT]);
    await press(copy.finds.add);
    await press(copy.finds.add);
    expect(keep).toHaveBeenCalledTimes(1);
    expect(page.textContent).toContain(copy.errors.name);
    await type(0, "Day that suits");
    await type(1, "day");
    await press(copy.finds.add);
    expect(keep).toHaveBeenLastCalledWith([
      DEMO,
      ABOUT,
      { key: "day_that_suits", name: "Day that suits", type: "day" },
    ]);
  });

  it("says why it was refused, and keeps the others as they were", async () => {
    const keep = vi.fn<Keep<Ask[]>>(() =>
      Promise.resolve({ ok: false, code: "invalid_request", fields: ["asks.1.name.asked_twice"] }),
    );
    await show(createElement(CallFinds, { asks: [DEMO, ABOUT], used: [], keep }));
    await press(copy.finds.remove(ABOUT.name));
    expect(page.textContent).toContain(copy.errors.asked_twice);
    expect(page.textContent).toContain(ABOUT.name);
  });

  it("marks the box that was refused: its name, or the choices of a list", async () => {
    await show(
      createElement(CallFinds, { asks: [ABOUT], used: [], keep: () => Promise.resolve({ ok: true as const }) }),
    );
    await press(`${EDITING.change} ${copy.finds.answer(1)}`);
    await type(2, "Looks");
    await press(EDITING.save);
    expect(marked()).toEqual([null, null, copy.errors.choices]);
    // Being put right, it is still the one that was refused.
    await type(2, "Looks, Sport");
    expect(marked()).toEqual([null, null, copy.errors.choices]);
    await type(0, " ");
    await press(EDITING.save);
    expect(marked()).toEqual([copy.errors.name, null, null]);
  });

  it.each([
    ["asks.0.name.price", [copy.errors.price, null, null]],
    ["asks.0.choices.price", [null, null, copy.errors.price]],
    ["asks.0.choices.choice_twice", [null, null, copy.errors.choice_twice]],
    ["asks.0.choices.too_many_choices", [null, null, copy.errors.too_many_choices]],
  ])("marks the box the server refused, in its row and as one is added: %s", async (field, says) => {
    const keep = () => Promise.resolve({ ok: false, code: "invalid_request", fields: [field] } as const);
    await show(createElement(CallFinds, { asks: [ABOUT], used: [], keep }));
    await press(`${EDITING.change} ${copy.finds.answer(1)}`);
    await press(EDITING.save);
    expect(marked()).toEqual(says);
    await show(createElement(CallFinds, { key: "adding", asks: [], used: [], keep }));
    await press(copy.finds.add);
    await type(0, "Asked about");
    await type(1, "one_of");
    await type(2, "Looks, Sport");
    await press(copy.finds.add);
    expect(marked()).toEqual(says);
  });

  it("leaves the keyboard on the next one's cross, on the last's, then on Add", async () => {
    const DAY: Ask = { key: "day", name: "Day that suits", type: "day" };
    await show(createElement(Answers, { first: [DEMO, ABOUT, DAY] }));
    const takeOut = async (name: string) => {
      button(copy.finds.remove(name)).focus();
      await press(copy.finds.remove(name));
      return document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent;
    };
    expect(await takeOut(DEMO.name)).toBe(copy.finds.remove(ABOUT.name));
    expect(await takeOut(DAY.name)).toBe(copy.finds.remove(ABOUT.name));
    expect(await takeOut(ABOUT.name)).toBe(copy.finds.add);
  });

  it("gives the keyboard back to its own cross where it was not taken out", async () => {
    const keep = () => Promise.resolve({ ok: false, code: "invalid_request", fields: ["flow"] } as const);
    await show(createElement(CallFinds, { asks: [DEMO, ABOUT], used: [], keep }));
    button(copy.finds.remove(ABOUT.name)).focus();
    const pressed = press(copy.finds.remove(ABOUT.name));
    // As a browser does with a button out of use, which jsdom leaves the keyboard on.
    button(copy.finds.remove(ABOUT.name)).blur();
    await pressed;
    expect(document.activeElement).toBe(button(copy.finds.remove(ABOUT.name)));
  });

  it("only reads for those who may not change it", async () => {
    await show(createElement(CallFinds, { asks: [DEMO, ABOUT], used: [], keep: null }));
    expect(page.querySelectorAll("button")).toHaveLength(0);
    expect(page.textContent).toContain("Looks, Sport");
  });
});

describe("how late a call may go", () => {
  it("is one of a few lengths, with the one it has among them", async () => {
    const keep = vi.fn<Keep<{ longest: Length }>>(() => Promise.resolve({ ok: true }));
    await show(createElement(LateRow, { longest: { hours: 24 }, keep }));
    expect(page.textContent).toContain(copy.late.label);
    expect(page.textContent).toContain("Up to a day later");
    await act(async () => {
      page.querySelector("button")?.click();
      await Promise.resolve();
    });
    expect([...page.querySelectorAll("option")].map(({ textContent }) => textContent)).toEqual([
      "Up to 4 hours later",
      "Up to a day later",
      "Up to 2 days later",
    ]);
    for (const [says, hours] of [
      ["Up to 4 hours later", 4],
      ["Up to 2 days later", 48],
    ] as const) {
      await type(0, says);
      await press(EDITING.save);
      expect(keep).toHaveBeenLastCalledWith({ longest: { hours } });
      await act(async () => {
        page.querySelector("button")?.click();
        await Promise.resolve();
      });
    }
  });

  it("reads as it is where it is no choice of these, or a setting's", () => {
    expect(saysLate({ minutes: 90 })).toBe("Up to 90 minutes later");
    expect(saysLate({ hours: 1 })).toBe("Up to 1 hour later");
    expect([24, 36, 72].map((hours) => saysLate({ hours }))).toEqual([
      "Up to a day later",
      "Up to 36 hours later",
      "Up to 3 days later",
    ]);
    // A day is 24 hours, so one kept in days reads as the same length in hours does.
    expect([1, 2, 3].map((days) => saysLate({ days }))).toEqual([24, 48, 72].map((hours) => saysLate({ hours })));
    expect(saysLate({ days: { setting: "check_in_days" } })).toBe(copy.late.set);
  });
});

describe("how often a call is tried", () => {
  it("keeps whole numbers a call may have, and says which those are", async () => {
    const keep = vi.fn<Keep<{ tries: number; hours_apart: number }>>(() => Promise.resolve({ ok: true }));
    await show(createElement(TriesRow, { step: { tries: 3, hours_apart: 2 }, keep }));
    expect(page.textContent).toContain("3 at most, 2 hours apart");
    await act(async () => {
      page.querySelector("button")?.click();
      await Promise.resolve();
    });
    await type(0, "11");
    await press(EDITING.save);
    expect(page.textContent).toContain(copy.tries.notTries(10));
    await type(0, "4");
    expect(marked()).toEqual([copy.tries.notTries(10), null]);
    await type(1, "0");
    await press(EDITING.save);
    expect(marked()).toEqual([null, copy.tries.notApart(72)]);
    expect(keep).not.toHaveBeenCalled();
    await type(1, "5");
    await press(EDITING.save);
    expect(keep).toHaveBeenCalledWith({ tries: 4, hours_apart: 5 });
  });
});
