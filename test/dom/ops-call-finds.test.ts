// What a call finds out and how often it is tried, in its drawer (apps/ops/src/flows/CallFinds.tsx): what each change
// keeps, and what is said where it may not be kept. Every word is made up.

import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Ask } from "@rules/policy/flows.ts";
import { callSaid as copy } from "../../apps/ops/src/content/call-said.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { CallFinds, TriesRow, type Keep } from "../../apps/ops/src/flows/CallFinds.tsx";
import { askOf, keyFor, missingIn } from "../../apps/ops/src/flows/finds.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

const DEMO: Ask = { key: "wants_demo", name: "Wants a demo", type: "yes_no" };
const ABOUT: Ask = { key: "asked_about", name: "Asked about", type: "one_of", options: ["Looks", "Sport"] };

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
    expect(keyFor("Day that suits?", [])).toBe("day_that_suits");
    expect(keyFor("Wants a demo!", [{ ...DEMO, key: "wants_a_demo" }])).toBe("wants_a_demo_2");
    expect(keyFor("कौन सा दिन", [])).toBe("answer");
    expect(askOf({ name: " Which ", type: "one_of", choices: "Looks, , Sport " }, "asked_about")).toEqual({
      ...ABOUT,
      name: "Which",
    });
  });

  it("needs a name, and two choices where it is one of a list", () => {
    expect(missingIn({ name: " ", type: "day", choices: "" })).toBe("name");
    expect(missingIn({ name: "Asked about", type: "one_of", choices: "Looks, " })).toBe("choices");
    expect(missingIn({ name: "Asked about", type: "day", choices: "" })).toBeNull();
  });

  it("is taken out, and one more is added after the others", async () => {
    const keep = vi.fn<Keep<Ask[]>>(() => Promise.resolve({ ok: true }));
    await show(createElement(CallFinds, { asks: [DEMO, ABOUT], keep }));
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
      Promise.resolve({ ok: false, code: "invalid_request", fields: ["asks.1.asked_twice"] }),
    );
    await show(createElement(CallFinds, { asks: [DEMO, ABOUT], keep }));
    await press(copy.finds.remove(ABOUT.name));
    expect(page.textContent).toContain(copy.errors.asked_twice);
    expect(page.textContent).toContain(ABOUT.name);
  });

  it("only reads for those who may not change it", async () => {
    await show(createElement(CallFinds, { asks: [DEMO, ABOUT], keep: null }));
    expect(page.querySelectorAll("button")).toHaveLength(0);
    expect(page.textContent).toContain("Looks, Sport");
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
    await type(1, "0");
    await press(EDITING.save);
    expect(page.textContent).toContain(copy.tries.notApart(72));
    expect(keep).not.toHaveBeenCalled();
    await type(1, "5");
    await press(EDITING.save);
    expect(keep).toHaveBeenCalledWith({ tries: 4, hours_apart: 5 });
  });
});
