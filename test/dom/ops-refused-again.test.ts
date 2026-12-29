// A drawer whose Save is refused at once, with nothing asked of the API: each press that is refused brings the reason into
// view, the same words a second time too, as Save is pinned at the foot and may be far from them.

import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ServedPincode } from "../../apps/ops/src/api.ts";
import { PincodeDrawer } from "../../apps/ops/src/areas/PincodeDrawer.tsx";
import { technicians } from "../../apps/ops/src/content/technicians.ts";
import { AddTechnician } from "../../apps/ops/src/technicians/TechnicianForms.tsx";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const PINCODE: ServedPincode = {
  pincode: "122001",
  area: "Sector 14",
  neighbourhoods: [],
  city: "Gurgaon",
  served: true,
  launch_on: null,
  waiting: 0,
  to_alert: 0,
  paused_until: null,
  deletable: false,
};

let page: HTMLDivElement;
let root: Root;
const seen = vi.fn();

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", () => Promise.reject(new TypeError("not asked here"))),
  );
  HTMLElement.prototype.scrollIntoView = seen;
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

/** What the drawer says after each of two presses of Save, and how often it was brought into view by then. */
async function pressedTwice(drawer: ReactNode, save: string) {
  await act(async () => {
    root.render(drawer);
    await answered();
  });
  // What the browser asks for before it sends a form.
  act(() => {
    for (const box of document.querySelectorAll<HTMLInputElement>("input[required]")) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, "Asha");
      box.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  seen.mockClear();
  const told: [string | undefined, number][] = [];
  for (let press = 0; press < 2; press += 1) {
    await act(async () => {
      [...document.querySelectorAll("button")].find((each) => each.textContent === save)?.click();
      await answered();
    });
    told.push([[...document.querySelectorAll('[role="alert"]')].at(-1)?.textContent, seen.mock.calls.length]);
  }
  return told;
}

describe("a refusal answered at once", () => {
  it("is brought into view each time a pincode is refused", async () => {
    const drawer = createElement(PincodeDrawer, {
      ...{ pincode: PINCODE, onSave: () => "Not this day.", onDeleted: () => undefined, onClose: () => undefined },
    });
    expect(await pressedTwice(drawer, "Save")).toEqual([
      ["Not this day.", 1],
      ["Not this day.", 2],
    ]);
  });

  it("is brought into view each time a new technician's number cannot be read", async () => {
    const drawer = createElement(AddTechnician, {
      ...{ cities: ["Delhi"], onAdded: () => Promise.resolve(), onClose: () => undefined },
    });
    const said = technicians.errors.unreadable_mobile;
    expect(await pressedTwice(drawer, technicians.add.save)).toEqual([
      [said, 1],
      [said, 2],
    ]);
  });
});
