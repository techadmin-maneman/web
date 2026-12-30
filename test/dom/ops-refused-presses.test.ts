// One press refused is said at the foot of the window by the name of the thing pressed, with the way to try it again
// (packages/ui/Refusal.tsx, RefusedPress): here a line of a list (apps/ops/src/settings/ListEditor.tsx), a technician
// switched on (apps/ops/src/technicians/TechnicianSwitch.tsx), an answer to a call that waits for one
// (apps/ops/src/tasks/AskDecision.tsx) and an SOS handled (apps/ops/src/frame/SosBanner.tsx). Every name is made up.

import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { technicians } from "../../apps/ops/src/content.ts";
import { callAsks } from "../../apps/ops/src/content/call-asks.ts";
import { PUT_BACK } from "../../apps/ops/src/content/common.ts";
import { settings } from "../../apps/ops/src/content/settings.ts";
import { shell } from "../../apps/ops/src/content/shell.ts";
import { SosBanner } from "../../apps/ops/src/frame/SosBanner.tsx";
import { ListEditor } from "../../apps/ops/src/settings/ListEditor.tsx";
import { AskDecision } from "../../apps/ops/src/tasks/AskDecision.tsx";
import { SwitchOn } from "../../apps/ops/src/technicians/TechnicianSwitch.tsx";
import { SAID, states, withoutRetry } from "../../packages/ui/words.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { answered } from "./render-hook.ts";

const refusal = (code: string, status: number) => Response.json({ error: { code, request_id: "r" } }, { status });

let page: HTMLDivElement;
let root: Root;

const draw = async (element: ReactElement) => {
  act(() => {
    root.render(element);
  });
  await answered();
};
const messages = () => document.querySelector("[data-messages]")?.textContent.replaceAll("\u00a0", " ") ?? "";
const button = (words: string) =>
  [...document.querySelectorAll("button")].find((each) =>
    [each.textContent.trim(), each.getAttribute("aria-label")].includes(words),
  );
const press = async (words: string) => {
  const found = button(words);
  if (found === undefined) throw new Error(`no button "${words}"`);
  act(() => {
    found.click();
  });
  await answered();
};

drawMessages();

beforeEach(() => {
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

type Editor = Parameters<typeof ListEditor>[0];
const LIST: Editor["list"] = {
  ...{ set_by: null, set_at: null, retired: [] },
  items: [
    { code: "a", label: "Wash the base" },
    { code: "b", label: "Trim the edge" },
  ],
};

it("a line refused is said by its own name, and tried again only while its list stands as it was", async () => {
  const send = vi.fn(() => Promise.resolve({ ok: false as const, code: "internal_error", fields: [] }));
  const editor = (list: Editor["list"]) =>
    createElement(ListEditor, {
      ...{ id: "steps", title: "Steps", addLabel: "Add a step", itemLabel: String, most: 9, longest: 80, list },
      ...{ send, onSaved: () => undefined },
    } as unknown as Editor);
  await draw(editor(LIST));
  await press(settings.jobSheet.remove("Trim the edge"));
  expect(messages()).toContain("Trim the edge: ");
  expect(page.textContent).not.toContain(settings.jobSheet.errors.unknown);

  await press(SAID.again);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);

  await draw(editor({ ...LIST, items: [...LIST.items, { code: "c", label: "Dry it" }] }));
  expect(button(SAID.again)).toBeUndefined();
});

it.each([
  ["internal_error", true],
  ["number_in_use", false],
  ["not_permitted", false],
])("a technician not switched on for %s is named, tried again: %s", async (code, isOffered) => {
  vi.stubGlobal("fetch", () => Promise.resolve(refusal(code, code === "internal_error" ? 500 : 409)));
  const technician = { id: "96000000-0000-4000-8000-000000000001", name: "Farid Khan" };
  await draw(
    createElement(SwitchOn, { technician, onSwitchedOn: () => Promise.resolve() } as unknown as Parameters<
      typeof SwitchOn
    >[0]),
  );
  await press(technicians.switchOn.openLabel("Farid Khan"));
  expect(messages()).toContain("Farid Khan: ");
  expect(button(SAID.again) !== undefined).toBe(isOffered);
});

/** What the page sends to the path that ends so, each answered by `reply`: the bodies. */
const answering = (path: string, reply: () => Response) => {
  const sent: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url, init) => {
      if (url.endsWith("/api/whoami")) return refusal("internal_error", 500);
      if (!url.endsWith(path)) return Response.json({ open: [SOS] });
      sent.push(init.body);
      return reply();
    }),
  );
  return sent;
};

it("an answer to a call refused is said by whose call it is, and the same answer tried again", async () => {
  let isDown = true;
  const stands = { outcome: "dont_call", decided_by: "ops@localhost" };
  const sent = answering("/decision", () => (isDown ? refusal("internal_error", 500) : Response.json(stands)));
  const onDecided = vi.fn();
  await draw(
    createElement(AskDecision, {
      ...{ task: { id: "97000000-0000-4000-8000-000000000471" }, subject: "Rohit Malhotra", me: "ops@localhost" },
      ...{ asked: { stands: null, onStands: vi.fn() }, onDecided, lateBeneath: true },
    } as unknown as Parameters<typeof AskDecision>[0]),
  );
  await press(callAsks.dontCallLabel("Rohit Malhotra"));
  expect(messages()).toContain(withoutRetry(`Rohit Malhotra: ${callAsks.errors.unknown}`, states.retry));
  expect(page.textContent).not.toContain("That didn’t work");
  isDown = false;
  await press(SAID.again);
  expect(sent).toEqual([JSON.stringify({ decision: "dont_call" }), JSON.stringify({ decision: "dont_call" })]);
  expect(onDecided).toHaveBeenCalledOnce();
});

const SOS = {
  ...{ id: "5e000000-0000-4000-8000-000000000001", technician: { name: "Imran Qureshi" }, visit: null },
  ...{ position: null, sent_at: "2026-09-21T06:41:00.000Z", safe_at: null },
};

it.each([
  ["internal_error", 500, withoutRetry(`Imran Qureshi: ${PUT_BACK.unknown}`, states.retry)],
  ["not_found", 404, ""],
])("an SOS not marked handled for %s says so by the technician's name, or nothing", async (code, status, said) => {
  const sent = answering("/handled", () => refusal(code, status));
  await draw(createElement(SosBanner));
  // Who is signed in is read first, and then what is open.
  await answered();
  await press(shell.sos.handled);
  const shown = [...document.querySelectorAll("[data-messages] > :not([data-going])")].map((each) => each.textContent);
  expect(shown.join("").replaceAll("\u00a0", " ")).toContain(said);
  if (said === "") {
    expect(shown).toEqual([]);
    return;
  }
  await press(SAID.again);
  expect(sent).toHaveLength(2);
});
