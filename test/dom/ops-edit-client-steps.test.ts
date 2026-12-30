// "Edit client" (apps/ops/src/clients/EditClient.tsx) is one drawer from the name to the merge: the search is a step
// over the name and the merge a step over the search, each as it was left on the way back, and Back never closes it.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clientsApi } from "../../apps/ops/src/clients/clients-api.ts";
import { EditClient } from "../../apps/ops/src/clients/EditClient.tsx";
import { clientEdit as copy } from "../../apps/ops/src/content/client-edit.ts";
import { CLOSE, DISMISS } from "../../packages/ui/words.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { buttonIn, press, settle, top, type } from "./in-a-drawer.ts";

openDialogsAsJsdomCan();

const CLIENT = { id: "c1", name: "Rohit Malhotra", mobile: "+919810000001", secondNumbers: [] };
const OTHER = { id: "c2", name: "Rohit M", mobile: "+919810000002", second_number: null, city: "Delhi" };

vi.mock("../../apps/ops/src/lib/access.ts", async (original) => ({
  ...(await original<object>()),
  useAccess: () => ({ mayCall: () => true, reaches: () => true }),
}));
vi.mock("../../apps/ops/src/lib/clients-found.ts", async (original) => ({
  ...(await original<object>()),
  useClientsFound: (text: string) => ({
    clients: text === "" ? [] : [{ ...OTHER, same_address: false, not_a_client: false, stage: "lead" }],
    ...{ state: "settled", more: false, requestId: null, retry: () => undefined },
  }),
}));

const recordOf = ({ id, name, mobile }: { id: string; name: string; mobile: string }) => ({
  ...{ id, name, mobile, client_since: null, lead_since: null, visits: 0, messages: 0, paid: 0 },
  after: { name, mobile, second_numbers: [], address: null, visits: 0, paid: 0, messages: 0 },
});

let root: Root;
beforeEach(async () => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  const both = { ok: true, body: { records: [recordOf(CLIENT), recordOf(OTHER)] } };
  vi.spyOn(clientsApi, "recordsToMerge").mockResolvedValue(both as never);
  const heard = { onNamed: vi.fn(), onNumbers: vi.fn(), onMerged: vi.fn() };
  act(() => {
    root.render(createElement(EditClient, { client: CLIENT, ...heard }));
  });
  await press(copy.open);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

/** The part of the drawer in view: the last step in, else the name. */
const shown = () => [...top().querySelectorAll("[data-drawer-part]")].find((part) => !part.closest("[hidden]"));
const title = () => shown()?.querySelector("h2")?.textContent;
const within = async (words: string) => {
  const button = [...(shown()?.querySelectorAll("button") ?? [])].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent).includes(words) || each.textContent.includes(words),
  );
  if (button === undefined) throw new Error(`no button in view called ${words}`);
  act(() => {
    button.focus();
    button.click();
  });
  await settle();
};
const boxes = () => [...top().querySelectorAll<HTMLInputElement>("input:not([type=radio], [type=checkbox])")];

it("goes from the name to the merge and back in one drawer, each step as it was left", async () => {
  const [drawer] = document.querySelectorAll("dialog");
  type("Rohit Mehrotra");
  await within(copy.merge.open);
  expect(title()).toBe(copy.merge.with(CLIENT.name));
  type("rohit", 1);
  await settle();
  await within(OTHER.name);
  expect(title()).toBe(copy.merge.title);
  expect([...document.querySelectorAll("dialog")]).toEqual([drawer]);

  await within(DISMISS.back);
  expect(title()).toBe(copy.merge.with(CLIENT.name));
  await within(DISMISS.back);
  expect(title()).toBe(copy.open);
  expect([...document.querySelectorAll("dialog")]).toEqual([drawer]);
  expect(boxes().map((box) => box.value)).toEqual(["Rohit Mehrotra"]);
  await within(copy.merge.open);
  expect(boxes().map((box) => box.value)).toEqual(["Rohit Mehrotra", "rohit"]);
});

it("closes whole by the cross from the last step, and holds Merge alone at its foot", async () => {
  await within(copy.merge.open);
  type("rohit", 1);
  await settle();
  await within(OTHER.name);
  const foot = shown()?.querySelector("[data-panel-foot]");
  expect([...(foot?.querySelectorAll("button") ?? [])].map((each) => each.textContent)).toEqual([copy.merge.send]);
  await within(CLOSE);
  expect(document.querySelectorAll("dialog")).toHaveLength(0);
  expect(buttonIn(document.body, copy.open)).toBeDefined();
});
