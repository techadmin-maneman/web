// The address given by phone (apps/ops/src/clients/GivenAddress.tsx), refused before it is sent: a pincode a digit short
// is a box already filled in, so what is said of it has to say six digits.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { ClientRecord } from "../../apps/ops/src/api.ts";
import { GivenAddressForm } from "../../apps/ops/src/clients/GivenAddress.tsx";
import { givenAddress } from "../../apps/ops/src/content/given-address.ts";

/** All but the last digit of their address, as the form reads it. */
const ADDRESS = {
  ...{ line1: "Sunrise Greens", line2: null, building: "Sunrise Greens", flat: "1203", floor: null, tower: null },
  ...{ landmark: null, locality: "Sector 65", city: "Gurgaon", pincode: "12200", access_notes: null },
} as NonNullable<ClientRecord["address"]>;

let page: HTMLDivElement;
let root: Root;
beforeEach(() => {
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

it("says a pincode is six digits, where five are typed", () => {
  const stay = () => undefined;
  act(() => {
    root.render(
      createElement(GivenAddressForm, { clientId: "client-1", address: ADDRESS, onSaved: stay, onCancel: stay }),
    );
  });
  act(() => {
    page.querySelector("form")?.requestSubmit();
  });
  const pincode = page.querySelector<HTMLInputElement>("input[aria-invalid]");
  expect(pincode?.value).toBe("12200");
  expect(page.querySelectorAll("[aria-invalid]")).toHaveLength(1);
  expect(page.textContent).toContain(givenAddress.invalid);
  expect(document.getElementById(pincode?.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
    givenAddress.missing.pincode,
  );
  expect(givenAddress.missing.pincode).toContain("6-digit");
});

it("says once above the buttons what is left out, and beneath each box what goes in it", () => {
  const stay = () => undefined;
  act(() => {
    root.render(
      createElement(GivenAddressForm, { clientId: "client-1", address: null, onSaved: stay, onCancel: stay }),
    );
  });
  act(() => {
    page.querySelector("form")?.requestSubmit();
  });
  expect(page.querySelectorAll("[aria-invalid]").length).toBeGreaterThan(1);
  expect([...page.querySelectorAll('[role="alert"]')].map((each) => each.textContent)).toEqual([givenAddress.invalid]);
  for (const said of Object.values(givenAddress.missing)) expect(page.textContent.split(said), said).toHaveLength(2);
});
