// The Timeline opened by a link to one of its calls (apps/ops/src/clients/call-asked.ts): that call's drawer, once, and
// nothing for a call that is not among its lines. Everything in it is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { callPath } from "../../apps/ops/src/clients/call-asked.ts";
import { clientsApi } from "../../apps/ops/src/clients/clients-api.ts";
import { ClientTimeline } from "../../apps/ops/src/clients/Timeline.tsx";
import type { Line } from "../../apps/ops/src/clients/timeline-words.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

vi.mock("../../apps/ops/src/lib/access.ts", async (actual) => ({
  ...(await actual<typeof import("../../apps/ops/src/lib/access.ts")>()),
  useAccess: () => ({ mayCall: () => false }),
}));

const AT = "2027-09-22T05:10:00.000Z";
const LINES: Line[] = [
  {
    ...{ kind: "call_to_us", id: "call-1", at: AT, by: { side: "client", name: null }, result: "done", seconds: 60 },
    ...{ text: null, found: [], passed: null, told_problem: false, new_lead: false, led_to: [], visit: null },
  },
  {
    ...{ kind: "visit", id: "booked v-1", at: AT, by: { side: "assistant", name: null }, event: "booked", text: null },
    ...{ visit_id: "v-1", type: "consultation", start: AT, was_start: null },
  },
];
let page: HTMLDivElement;
let root: Root;
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  vi.spyOn(clientsApi, "timeline").mockResolvedValue({ ok: true, status: 200, cached: false, body: { lines: LINES } });
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.restoreAllMocks();
});

async function opened(call: string | null): Promise<HTMLDialogElement | null> {
  window.history.replaceState(null, "", call === null ? "/clients/c-1/timeline" : callPath("c-1", call));
  await act(async () => {
    root.render(createElement(ClientTimeline, { clientId: "c-1", name: "Rohit Malhotra", isLead: false }));
    await Promise.resolve();
  });
  return document.querySelector("dialog");
}

it("opens the call its address names, and forgets it once the drawer is closed", async () => {
  const drawer = await opened("call-1");
  expect(drawer?.textContent).toContain("Call to us");
  await act(async () => {
    drawer?.querySelector<HTMLButtonElement>("button[aria-label]")?.click();
    await Promise.resolve();
  });
  expect(window.location.pathname + window.location.search).toBe("/clients/c-1/timeline");
});

it.each(["another-call", null])("opens the Timeline alone for %s", async (call) => {
  expect(await opened(call)).toBeNull();
  expect(page.textContent).toContain("Assistant");
});
