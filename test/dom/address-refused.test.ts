// The client app's address form, when the API will not save the address: a pincode we do not come to says
// so on the pincode and offers the waitlist; a move to another city while a visit is booked offers a message to ops.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Address } from "../../apps/app/src/api.ts";
import { NotServedStep } from "../../apps/app/src/booking/steps/AddressStep.tsx";
import { AddressSheet } from "../../apps/app/src/profile/AddressSheet.tsx";
import { answered } from "./render-hook.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { plain } from "../node/front-ends/plain-text.ts";

const IN_MUMBAI: Address = {
  line1: "Sea View",
  line2: null,
  locality: "Bandra West",
  city: "Mumbai",
  pincode: "400050",
  access_notes: null,
  building: null,
  flat: "G-201",
  floor: null,
  tower: null,
  landmark: null,
  place_id: null,
};

let page: HTMLElement;
let root: Root;
let saved: number;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  saved = 0;
  openDialogsAsJsdomCan();
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

/** Every save is answered with this refusal. */
function refuseWith(status: number, code: string) {
  vi.stubGlobal(
    "fetch",
    contractChecked("client", () => Promise.resolve(Response.json({ error: { code, request_id: "r-1" } }, { status }))),
  );
}

async function save() {
  act(() => {
    root.render(
      createElement(AddressSheet, {
        address: IN_MUMBAI,
        saveLabel: "Save",
        onSaved: () => {
          saved += 1;
        },
        onClose: () => undefined,
      }),
    );
  });
  const form = page.querySelector("form");
  if (form === null) throw new Error("No address form on the page.");
  act(() => {
    form.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true }));
  });
  // The answer arrives a few turns of the event loop later, and React draws it as each turn's act ends.
  for (let turn = 0; turn < 20 && page.querySelector('[role="alert"]') === null; turn += 1) {
    await answered();
  }
}

const link = (name: string) => [...page.querySelectorAll("a")].find((each) => each.textContent === name);

describe("a step's address", () => {
  it("is saved by the button at the step's foot, which says there why it was not", async () => {
    refuseWith(409, "visit_booked");
    act(() => {
      root.render(
        createElement(NotServedStep, { address: IN_MUMBAI, onSaved: () => undefined, onClose: () => undefined }),
      );
    });
    const foot = page.querySelector("[data-panel-foot]");
    act(() => {
      foot?.querySelector("button")?.click();
    });
    for (let turn = 0; turn < 20 && foot?.querySelector('[role="alert"]') === null; turn += 1) await answered();
    expect(foot?.querySelector('[role="alert"]')?.textContent).toContain("You have a visit booked here.");
    expect(page.querySelectorAll('button[type="submit"]')).toHaveLength(1);
  });
});

describe("an address the API will not save", () => {
  it("says we do not come to its pincode, marks the pincode, and offers the waitlist", async () => {
    refuseWith(422, "not_served");
    await save();

    expect(plain(page.querySelector('[role="alert"]')?.textContent)).toContain("We don’t come to 400050 yet.");
    const pincode = page.querySelector("#address-pincode");
    expect(pincode?.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(pincode);
    expect(link("Join the waitlist")?.getAttribute("href")).toBe("http://127.0.0.1:4321/book");
    expect(saved).toBe(0);
  });

  it("asks a client moving to another city while a visit is booked to message us first", async () => {
    refuseWith(409, "visit_booked");
    await save();

    expect(page.querySelector('[role="alert"]')?.textContent).toContain(
      "You have a visit booked here. Message us to move.",
    );
    const chat = page.querySelector<HTMLAnchorElement>('[role="alert"] a');
    expect(chat?.textContent).toContain("Message us");
    expect([chat?.href.includes("wa.me"), chat?.target]).toEqual([true, "_blank"]);
    expect(saved).toBe(0);
  });
});
