// A technician's phone stopped on the console (apps/ops/src/technicians/TechnicianPhones.tsx) where the answer was lost,
// sign-in then allowed again, and the phone stopped once more: the second stop is sent as a new one, under a key of its
// own, so it is done and not answered from the first. Every name and phone is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Technician } from "../../apps/ops/src/api.ts";
import { technicians } from "../../apps/ops/src/content/technicians.ts";
import { Phones } from "../../apps/ops/src/technicians/TechnicianPhones.tsx";
import { techniciansApi } from "../../apps/ops/src/technicians/technicians-api.ts";
import { contractChecked, notTheApi } from "./contract-fetch.ts";
import { answered } from "./render-hook.ts";

const TECHNICIAN = {
  ...{ id: "11111111-1111-4111-8111-111111111112", name: "Farid Sethi", devices: [] },
  ...{ sign_in_stopped_at: "2027-10-01T06:00:00.000Z" },
} as unknown as Technician;
const stops = {
  ...{ isUnsure: () => false, withStops: (technician: Technician) => technician },
  ...{ stopped: () => Promise.resolve(true), allowed: () => undefined },
};
const DEVICE = "22222222-2222-4222-8222-222222222223";

let page: HTMLElement;
let root: Root;
let keys: (string | null)[];

beforeEach(() => {
  keys = [];
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url, init) => {
      if (url.endsWith("/allow-sign-in")) return Response.json({ allowed: true });
      if (!url.endsWith("/revoke")) return notTheApi();
      keys.push(new Headers(init.headers).get("Idempotency-Key"));
      return Promise.reject(new TypeError("Failed to fetch"));
    }),
  );
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

it("stops a phone anew once its sign-in was allowed again", async () => {
  await techniciansApi.revokeDevice(TECHNICIAN.id, DEVICE);
  await techniciansApi.revokeDevice(TECHNICIAN.id, DEVICE);
  act(() => {
    root.render(createElement(Phones, { technician: TECHNICIAN, stops }));
  });
  const allow = [...page.querySelectorAll("button")].find((each) =>
    each.textContent.includes(technicians.phones.allow),
  );
  await act(async () => {
    allow?.click();
    await answered();
  });
  await techniciansApi.revokeDevice(TECHNICIAN.id, DEVICE);
  const [first, again, anew] = keys;
  expect(first).not.toBeNull();
  expect(again).toBe(first);
  expect(anew).not.toBe(first);
});
