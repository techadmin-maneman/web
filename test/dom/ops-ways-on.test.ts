// The ways on from a client's page and a visit's drawer: a task open on a client leads to no tab that is open already
// (apps/ops/src/clients/OpenTasks.tsx), and two calls of one visit are told apart where they are read out
// (apps/ops/src/lib/on-a-call.tsx). Every name is made up.

import { act, createElement, Fragment, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OpenTasks } from "../../apps/ops/src/clients/OpenTasks.tsx";
import { tasks } from "../../apps/ops/src/content.ts";
import { callRowsOf } from "../../apps/ops/src/lib/on-a-call.tsx";
import { CLIENT_TABS, clientPath, type ClientTab } from "../../apps/ops/src/route.ts";
import { EVERY_KIND } from "../../e2e/ops/fixtures/every-task.ts";
import { ROUTE_NEEDS } from "../../src/policy/console-routes.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

/** Whoever may do anything here. */
const WHO = {
  signed_in_as: "ops@localhost",
  sign_out: null,
  staff: { enforced: false, listed: false, roles: [], may_call: Object.keys(ROUTE_NEEDS) },
  cities: ["Gurgaon"],
  every_city: true,
};
const CLIENT = "22000000-0000-4000-8000-000000000001";
/** Every kind of task, each of the one client. */
const BOARD = {
  ...EVERY_KIND,
  groups: EVERY_KIND.groups.map((group) => ({
    ...group,
    tasks: group.tasks.map((task) => ({ ...task, person: { id: CLIENT, name: "Rohit Malhotra" } })),
  })),
};

let page: HTMLDivElement;
let root: Root;

beforeEach(() => {
  openDialogsAsJsdomCan();
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string) => Promise.resolve(Response.json(url.endsWith("/api/whoami") ? WHO : BOARD))),
  );
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

const draw = async (drawn: ReactNode) => {
  await act(async () => {
    root.render(drawn);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};
const leadTo = () => [...page.querySelectorAll("a")].map((link) => link.getAttribute("href"));

describe.each([
  ["a laptop", false],
  ["a phone", true],
])("on %s, a client's open tasks", (_where, isPhone) => {
  beforeEach(() => {
    const nobody = { addEventListener: () => undefined, removeEventListener: () => undefined };
    vi.stubGlobal("matchMedia", () => ({ matches: isPhone, ...nobody }));
  });

  const open = async (tab: ClientTab) => {
    await draw(createElement(OpenTasks, { key: tab, clientId: CLIENT, tab, name: "Rohit" }));
    await vi.waitFor(() => {
      expect(page.textContent).toContain(tasks.groups.told_moved);
    });
  };

  it("lead to another tab of theirs, and never to the one that is open", async () => {
    const elsewhere = new Set<string | null>();
    for (const tab of CLIENT_TABS) {
      await open(tab);
      expect(leadTo(), tab).not.toContain(clientPath(CLIENT, tab));
      for (const each of leadTo()) elsewhere.add(each);
    }
    expect([...elsewhere]).toContain(clientPath(CLIENT, "follow-up"));
  });
});

it("a visit's two calls are told apart by the words of their links alone", async () => {
  const on = (call: string) => ({ at: "2026-12-21T13:20:00.000Z", call });
  const marks = { booked: on("c-1"), moved: { ...on("c-2"), was_start: "2026-12-24T05:30:00.000Z" } };
  await draw(callRowsOf(marks, CLIENT).map(({ key, value }) => createElement(Fragment, { key }, value)));
  const links = [...page.querySelectorAll("a")].map((link) => link.textContent);
  expect(links).toEqual(["Booked · On a call", "Moved · On a call"]);
});
