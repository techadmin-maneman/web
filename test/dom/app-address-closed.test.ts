// The client app's address, as its form closes: the button pressed keeps the keyboard until the form has gone, and only
// then does the section's heading take it, however soon the browser's next frame comes.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { Address } from "../../apps/app/src/api.ts";
import { profile } from "../../apps/app/src/content.ts";
import { AddressSection } from "../../apps/app/src/profile/AddressSection.tsx";

const HOME: Address = {
  line1: "Palm Grove Society",
  line2: null,
  locality: "Sector 65",
  city: "Gurgaon",
  pincode: "122018",
  access_notes: null,
  building: null,
  flat: "House 4417",
  floor: null,
  tower: null,
  landmark: null,
  place_id: null,
};

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it("hands the keyboard to the section's heading once the form has gone", () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (now: FrameRequestCallback) => {
    now(0);
    return 0;
  });
  Element.prototype.scrollIntoView = () => undefined;
  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);
  act(() => {
    root.render(
      createElement(AddressSection, { address: HOME, givenToOps: null, pinned: true, onSaved: () => undefined }),
    );
  });
  const press = (name: string) => {
    const button = [...page.querySelectorAll("button")].find((each) => each.textContent.includes(name));
    if (button === undefined) throw new Error(`no button says ${name}`);
    act(() => {
      button.focus();
      button.click();
    });
  };
  press(profile.editAddress);
  press(profile.form.cancel);
  expect(page.querySelector("form")).toBeNull();
  expect(document.activeElement).toBe(page.querySelector("#where"));
  act(() => {
    root.unmount();
  });
});
