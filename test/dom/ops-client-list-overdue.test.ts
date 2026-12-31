// A client's next visit in the clients' list at a desk (apps/ops/src/clients/ClientList.tsx): one past its day is drawn
// as late, and one to come is not. Everyone here is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ClientList } from "../../apps/ops/src/clients/ClientList.tsx";
import { answered } from "./render-hook.ts";

// How a late day is drawn, told apart from the words beside it.
vi.mock("../../apps/ops/src/lib/Left.tsx", async (original) => ({
  ...(await original<object>()),
  Late: ({ children }: { children: string }) => createElement("mark", null, children),
}));

const client = (last: number, name: string, next_visit: string) => ({
  ...{ id: `11111111-1111-4111-8111-11111111111${String(last)}`, name, mobile: `+91981000441${String(last)}` },
  ...{ stage: "active", city: "Gurgaon", next_visit, under_way: false, package: null, paid: 0, own_patch: null },
});
const LISTED = {
  clients: [client(1, "Naveen Bahl", "2027-09-18T05:00:00.000Z"), client(2, "Sahil Mehra", "2027-09-25T05:00:00.000Z")],
  counts: { all: 2, booked: 2, nothing_booked: 0, needs: 1 },
  ...{ next_cursor: null, cities: ["Gurgaon"], packages: [], care_people: [] },
};

let page: HTMLElement;
let root: Root;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ now: new Date("2027-09-21T06:00:00Z"), toFake: ["Date"] });
  vi.stubGlobal("matchMedia", () => ({
    ...{ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined },
  }));
  vi.stubGlobal("fetch", (url: string) =>
    Promise.resolve(
      new URL(url, "https://ops.maneman.test").pathname === "/api/clients"
        ? Response.json(LISTED)
        : Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 }),
    ),
  );
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("draws a visit past its day as late, and one to come in plain words", async () => {
  await act(async () => {
    root.render(createElement(ClientList, { search: null, instead: null }));
    await answered();
  });
  const row = (name: string) => [...page.querySelectorAll("tbody tr")].find((each) => each.textContent.includes(name));
  expect(row("Naveen Bahl")?.querySelector("mark")?.textContent).toMatch(/^Overdue since/);
  expect(row("Sahil Mehra")?.textContent).toContain("25");
  expect(row("Sahil Mehra")?.querySelector("mark")).toBeNull();
});
