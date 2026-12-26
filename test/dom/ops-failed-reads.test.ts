// A read that failed says so where its figures would stand, with Try again: Money's four figures
// (apps/ops/src/ledger/MoneyFigures.tsx) and what is stored, among the console's own rules
// (apps/ops/src/settings/Rules.tsx). And a pincode that is no pincode takes the press to its box
// (apps/ops/src/areas/AddPincode.tsx).

import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { forgetKept } from "@maneman/ui/useLoad";
import { AddPincode } from "../../apps/ops/src/areas/AddPincode.tsx";
import { areas } from "../../apps/ops/src/content/areas.ts";
import { MoneyFigures } from "../../apps/ops/src/ledger/MoneyFigures.tsx";
import { Storage } from "../../apps/ops/src/settings/Rules.tsx";
import { states } from "../../packages/ui/words.ts";
import { contractChecked } from "./contract-fetch.ts";
import { answered } from "./render-hook.ts";

const copy = areas.add;

let page: HTMLDivElement;
let root: Root;
const called = vi.fn<(path: string) => void>();

const show = async (part: ReactNode) => {
  act(() => {
    root.render(part);
  });
  await answered();
};

const button = (name: string) => [...page.querySelectorAll("button")].find((each) => each.textContent === name);

function type(label: string, value: string) {
  const at = [...page.querySelectorAll("label")].find((each) => each.textContent === label);
  const box = page.querySelector<HTMLInputElement | HTMLSelectElement>(`#${CSS.escape(at?.htmlFor ?? "")}`);
  if (box === null) throw new Error(`no box ${label}`);
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), "value")?.set?.call(box, value);
    box.dispatchEvent(new Event(box instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
  return box;
}

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  HTMLElement.prototype.scrollIntoView = () => undefined;
  called.mockClear();
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url) => {
      called(new URL(url, "https://ops.maneman.test").pathname);
      return Response.json({ error: { code: "internal_error", request_id: "r-1" } }, { status: 500 });
    }),
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  forgetKept();
  vi.unstubAllGlobals();
});

it.each([
  ["Money's figures", MoneyFigures, "/api/payments"],
  ["what is stored", Storage, "/api/storage"],
])("says %s could not be read, and reads again", async (_, part, path) => {
  await show(createElement(part));
  expect(page.textContent).toContain(states.failed);
  const reads = () => called.mock.calls.filter(([each]) => each === path).length;
  const before = reads();
  expect(before).toBeGreaterThan(0);
  act(() => {
    button(states.retry)?.click();
  });
  await answered();
  expect(reads()).toBeGreaterThan(before);
});

it("takes the press to the box that holds no pincode, and sends nothing", async () => {
  await show(createElement(AddPincode, { pincode: null, cities: ["Gurgaon"], onAdded: vi.fn() }));
  const box = type(copy.pincode, "12");
  type(copy.area, "Sector 45");
  type(copy.city, "Gurgaon");
  act(() => {
    button(copy.add)?.click();
  });
  await answered();
  expect(document.activeElement).toBe(box);
  expect(box.getAttribute("aria-invalid")).toBe("true");
  expect(called).not.toHaveBeenCalled();
});
