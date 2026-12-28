// How late a call may go and how often it is tried, in its drawer (apps/ops/src/flows/CallTimes.tsx): what each change
// keeps, and what is said where it may not be kept.

import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Length } from "@rules/policy/flows.ts";
import { callSaid as copy } from "../../apps/ops/src/content/call-said.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { LateRow, TriesRow, type Keep } from "../../apps/ops/src/flows/CallTimes.tsx";
import { saysLate } from "../../apps/ops/src/flows/finds.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

let page: HTMLDivElement;
let root: Root;

const show = (element: ReactElement) =>
  act(() => {
    root.render(element);
    return Promise.resolve();
  });
const button = (label: string): HTMLButtonElement => {
  const found = [...document.querySelectorAll("button")].find(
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
    const box = document.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select")[at];
    if (box === undefined) throw new Error(`no box ${String(at)}`);
    const proto = box instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(box, value);
    box.dispatchEvent(new Event(box instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
    return Promise.resolve();
  });

/** What each box is refused for, as a screen reader is told it; null where it is not. */
const marked = () =>
  [...document.querySelectorAll("input, select")].map((box) =>
    box.getAttribute("aria-invalid") === "true"
      ? (document.getElementById(box.getAttribute("aria-describedby")?.split(" ")[0] ?? "")?.textContent ?? "")
      : null,
  );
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
    expect([...document.querySelectorAll("option")].map(({ textContent }) => textContent)).toEqual([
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
    expect(document.body.textContent).toContain(copy.tries.notTries(10));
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
