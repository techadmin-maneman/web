// One press refused is said at the foot of the window by the name of the thing pressed, with the way to try it again
// (packages/ui/Refusal.tsx, RefusedPress): here a line of a list (apps/ops/src/settings/ListEditor.tsx), a technician
// switched on (apps/ops/src/technicians/TechnicianSwitch.tsx) and an answer to a call that waits for one
// (apps/ops/src/tasks/AskDecision.tsx), a shift gone on (apps/ops/src/care/CareTeam.tsx), an order closed short
// (apps/ops/src/purchasing/OrderActs.tsx) and an SOS handled (apps/ops/src/frame/SosBanner.tsx). Every name is made up.

import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CareTeamScreen } from "../../apps/ops/src/care/MessagesScreen.tsx";
import { technicians } from "../../apps/ops/src/content.ts";
import { callAsks } from "../../apps/ops/src/content/call-asks.ts";
import { care } from "../../apps/ops/src/content/care.ts";
import { purchasing } from "../../apps/ops/src/content/purchasing.ts";
import { PUT_BACK } from "../../apps/ops/src/content/put-back.ts";
import { settings } from "../../apps/ops/src/content/settings.ts";
import { shell } from "../../apps/ops/src/content/shell.ts";
import { SosBanner } from "../../apps/ops/src/frame/SosBanner.tsx";
import { OrderDrawer } from "../../apps/ops/src/purchasing/OrderDrawer.tsx";
import { BOOK, ORDER } from "../../e2e/ops/purchasing-book.ts";
import { ListEditor } from "../../apps/ops/src/settings/ListEditor.tsx";
import { AskDecision } from "../../apps/ops/src/tasks/AskDecision.tsx";
import { SwitchOn } from "../../apps/ops/src/technicians/TechnicianSwitch.tsx";
import { saidNow } from "../../packages/ui/say.ts";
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
  const status = { internal_error: 500, not_permitted: 403 }[code] ?? 409;
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", () => refusal(code, status)),
  );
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
/** The writes sent to `path`, each answered so; `also` answers what the screen reads after one. */
const answering = (
  path: string,
  reply: () => Response,
  also: (url: string) => Response | undefined = () => undefined,
) => {
  const sent: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url, init) => {
      if (url.endsWith("/api/whoami")) return refusal("unavailable", 503);
      if (!url.endsWith(path)) return also(url);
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

it("a shift not gone on is tried again as it was pressed, whatever the team reads since", async () => {
  let since: string | null = null;
  const sent: unknown[] = [];
  const me = {
    ...{ email: "ravi@maneman.test", on_team: true, name: "Ravi Sethi", clients: 3, weekly_off: [], leave: [] },
    ...{ off_today: false, covered_by: null, day_off: false, open_chats: 1, alert_devices: 2 },
  };
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url, init) => {
      if (url.endsWith("/api/care-team")) {
        return Response.json({ team: [{ ...me, on_shift_since: since }], me: me.email });
      }
      if (!url.endsWith("/api/care-team/shift")) return refusal("unavailable", 503);
      sent.push(init.body);
      // Written, and its answer an error all the same.
      since = "2026-09-21T03:30:00.000Z";
      return refusal("internal_error", 500);
    }),
  );
  await draw(createElement(CareTeamScreen));
  await press(care.team.goOn);
  expect(messages()).toContain("Ravi Sethi: ");

  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await answered();
  expect(button(care.team.goOff)).toBeDefined();
  await press(SAID.again);
  expect(sent).toEqual([JSON.stringify({ on: true }), JSON.stringify({ on: true })]);
});

it("an order not closed short says so in its question, each time it is refused", async () => {
  const orders = { ...BOOK, orders: [{ ...ORDER, state: "part_received" as const }] };
  // Read again after each, as it may have been closed all the same.
  const read = (url: string) => (url.endsWith("/api/purchase-orders") ? Response.json(orders) : undefined);
  const sent = answering("/close", () => refusal("internal_error", 500), read);
  await draw(
    createElement(OrderDrawer, {
      id: ORDER.id,
      orders,
      ...{ onOrders: vi.fn(), onSaid: vi.fn(), onClose: vi.fn() },
    }),
  );
  await press(purchasing.receive.close);
  const question = [...document.querySelectorAll("dialog")].at(-1);
  expect(question?.textContent).toContain(purchasing.receive.askClose(purchasing.number(7)));
  expect(sent).toHaveLength(0);
  const yes = [...(question?.querySelectorAll("button") ?? [])].find(
    (each) => each.textContent === purchasing.receive.close,
  );
  for (const times of [1, 2]) {
    act(() => yes?.click());
    await answered();
    expect(sent).toHaveLength(times);
    expect(question?.isConnected).toBe(true);
    expect(question?.querySelector("[role=alert]")?.textContent).toContain(purchasing.errors.unknown);
  }
});

const SOS = {
  ...{ id: "5e000000-0000-4000-8000-000000000001", technician: { name: "Imran Qureshi" }, visit: null },
  ...{ position: null, sent_at: "2026-09-21T06:41:00.000Z", safe_at: null },
};

/** The strip over the page, its press answered so, and how many are open once it has been. */
async function sosPressed(reply: () => Response, left: () => readonly (typeof SOS)[]) {
  const sent: string[] = [];
  let reads = 0;
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url) => {
      if (url.endsWith("/api/sos")) {
        reads += 1;
        return Response.json({ open: reads === 1 ? [SOS] : left() });
      }
      if (!url.endsWith("/handled")) return refusal("unavailable", 503);
      sent.push(url);
      return reply();
    }),
  );
  await draw(createElement("main", { id: "content", tabIndex: -1 }, createElement(SosBanner)));
  // Who is signed in is read first, and then what is open.
  await answered();
  button(shell.sos.handled)?.focus();
  await press(shell.sos.handled);
  return { sent, reads: () => reads };
}

it("an SOS not marked handled says so by the technician's name each time, and its strip stays", async () => {
  const { sent, reads } = await sosPressed(
    () => refusal("internal_error", 500),
    () => [SOS],
  );
  const words = () => saidNow()?.words.replaceAll("\u00a0", " ") ?? "";
  const said = withoutRetry(`Imran Qureshi: ${PUT_BACK.unknown}`, states.retry);
  expect(words()).toContain(said);
  expect(reads()).toBe(2);
  expect(button(shell.sos.handled)).toBeDefined();
  await press(SAID.again);
  expect(sent).toHaveLength(2);
  expect(words()).toContain(said);
});

it("an SOS a colleague handled meanwhile is no refusal: its strip goes, and the keyboard goes on from the page", async () => {
  await sosPressed(
    () => refusal("not_found", 404),
    () => [],
  );
  expect(saidNow()).toBeNull();
  expect(button(shell.sos.handled)).toBeUndefined();
  expect(document.activeElement?.id).toBe("content");
});
