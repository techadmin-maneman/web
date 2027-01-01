// The foot of a task's drawer (apps/ops/src/tasks/TaskBar.tsx), by kind: every button of the task stands in it, the main
// one last and in words, the rest as icons, and No in words before a Yes. Every name and amount is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Task } from "../../apps/ops/src/api.ts";
import { tasks } from "../../apps/ops/src/content.ts";
import { kits } from "../../apps/ops/src/content/kits.ts";
import { TaskBar, TaskBarPlace } from "../../apps/ops/src/tasks/TaskBar.tsx";
import { TaskDrawer } from "../../apps/ops/src/tasks/TaskDetail.tsx";
import { saidNow } from "../../packages/ui/say.ts";
import { DISMISS, SAID } from "../../packages/ui/words.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { answered } from "./render-hook.ts";

const may = vi.hoisted(() => ({ call: (_route: string): boolean => true }));
vi.mock("../../apps/ops/src/lib/access.ts", async (actual) => ({
  ...(await actual<object>()),
  useAccess: () => ({ mayCall: (route: string) => may.call(route), reaches: () => true }),
  useMayCall: () => ({ has: (route: string) => may.call(route) }),
}));

const ANIL = "anil@maneman.in";
const SUBJECT = "Manoj Iyer";
const person = { id: "22000000-0000-4000-8000-000000000030", name: SUBJECT, mobile: "+919810000001" };
const technician = { technician_id: "33000000-0000-4000-8000-000000000001", technician_name: SUBJECT };
const owed = { group: "payment_owed", state: "sent", amount: 200_000, url: "https://rzp.io/i/example" };
const leave = { group: "leave_request", ...technician, leave_type: "sick", from: "2027-09-20", to: "2027-09-21" };
const item = { code: "glue", name: "Bonding glue", sku: "bottle", quantity: 1, held: 0, in_warehouse: 4 };

const FACTS = {
  owed,
  upi: { group: "upi_due", kind: "service", amount: 200_000, starts_at: "2027-09-16T07:30:00.000Z" },
  move: { group: "untold_move", starts_at: "2027-09-23T03:30:00.000Z", reason: "no_consent", said_no: false },
  leave,
  remedy: { group: "remedy_approval", visits: 2, reason: "late" },
  items: { group: "kit_request", ...technician, reason: null, note: null, items: [item] },
  written: { group: "staff_task_finance", written_by: ANIL },
} as const;

let page: HTMLElement;
let root: Root;
drawMessages();

const part = () => document.querySelector<HTMLElement>("[data-drawer-part]:not([hidden])");
const foot = () => part()?.querySelector("[data-panel-foot]");
const nameOf = (each: Element) => (each.getAttribute("aria-label") ?? each.textContent).split(" · ")[0];
/** A button drawn as its icon alone still has its words, to be read out: it is told by its icon. */
const inWords = () => [...(foot()?.querySelectorAll("a, button") ?? [])].filter((each) => !each.querySelector("svg"));
const asIcons = () => [...(foot()?.querySelectorAll("a, button") ?? [])].filter((each) => each.querySelector("svg"));

async function show(facts: object, acting: object = {}) {
  const task = {
    ...{ id: "96000000-0000-4000-8000-000000000071", person: "technician_id" in facts ? null : person, facts },
    ...{ detail: null, since: "2027-09-16T07:30:00.000Z", due: "2027-09-17T07:30:00.000Z", owner: null },
  } as unknown as Task;
  act(() => {
    root.render(
      createElement(TaskDrawer, {
        ...{ group: task.facts.group, task, subject: SUBJECT, now: new Date("2027-09-16T08:00:00.000Z") },
        acting: {
          ...{ me: ANIL, staff: [ANIL], mayOwn: true, closable: false, snoozable: true, owner: null },
          ...{ asked: { stands: null, onStands: vi.fn() }, onOwner: vi.fn(), onClosed: vi.fn(), ...acting },
        },
        onDismiss: vi.fn(),
      }),
    );
  });
  // An item request's part loads as one is first opened.
  await act(async () => {
    await vi.dynamicImportSettled();
    await answered();
  });
}

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  may.call = () => true;
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

const LEFT = [tasks.owner.take, tasks.owner.give, tasks.snooze.button];
it.each([
  ["a payment owed", FACTS.owed, [tasks.link.copy, tasks.upi.open], [tasks.link.resend]],
  ["one whose link was refused", { ...owed, state: "refused" }, [], [tasks.upi.open]],
  ["a payment by UPI", FACTS.upi, [], [tasks.upi.open]],
  ["leave asked for", FACTS.leave, [], [tasks.leave.decline, tasks.leave.approve]],
  ["a remedy", FACTS.remedy, [], [tasks.remedy.decline, tasks.remedy.approve]],
  ["items asked for", FACTS.items, [], [kits.decline.open, kits.tab.send]],
  ["one the team wrote", FACTS.written, [], [tasks.write.doneLabel(tasks.write.done)]],
])("%s has every button at its foot, its main one last", async (_, facts, icons, words) => {
  await show(facts);
  expect(part()?.querySelector("[data-drawer-body] button")).toBeNull();
  expect(asIcons().map(nameOf)).toEqual([...LEFT, ...icons]);
  expect(inWords().map(nameOf)).toEqual(words);
});

it("a move not heard of is told by phone, or for one who may not say so, followed to where it is decided", async () => {
  await show(FACTS.move);
  expect(inWords().map(nameOf)).toEqual([tasks.call.told]);
  expect(asIcons()).toHaveLength(LEFT.length + 2);
  may.call = (route) => !route.endsWith("/told");
  await show(FACTS.move);
  expect(inWords().map(nameOf)).toEqual([tasks.decide.untold_move]);
});

it("one who only sees a task has its facts and no foot", async () => {
  may.call = () => false;
  await show(FACTS.leave, { mayOwn: false });
  expect(part()?.querySelector("select")).toBeNull();
  expect(part()?.textContent).toContain("Sick");
  expect(part()?.querySelector("[data-panel-foot] :is(a, button)")).toBeNull();
});

it("a step takes the drawer's place, one drawer at a time, and Back shows the task", async () => {
  await show(FACTS.items);
  for (const words of [tasks.owner.give, kits.decline.open]) {
    const opener = [...asIcons(), ...inWords()].find((each) => nameOf(each) === words) as HTMLElement;
    await act(async () => {
      opener.click();
      await vi.dynamicImportSettled();
      await answered();
    });
    expect(document.querySelectorAll("dialog")).toHaveLength(1);
    expect(part()?.querySelector("h2")?.textContent).not.toBe(SUBJECT);
    act(() => {
      part()?.querySelector<HTMLElement>(`[aria-label="${DISMISS.back}"]`)?.click();
    });
    expect(part()?.querySelector("h2")?.textContent).toBe(SUBJECT);
  }
});

/** Every write refused by a fault of ours; what each was sent. */
function refuseAll(): unknown[] {
  const sent: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (_url: string, init?: RequestInit) => {
      sent.push(JSON.parse(init?.body as string));
      return Promise.resolve(Response.json({ error: { code: "internal_error", request_id: "r" } }, { status: 500 }));
    }),
  );
  return sent;
}
const buttonOf = (words: string) => [...document.querySelectorAll("button")].find((each) => nameOf(each) === words);
const press = (words: string) =>
  act(async () => {
    buttonOf(words)?.click();
    await answered();
  });

it("a type changed after a refusal is the one Try again sends", async () => {
  const sent = refuseAll();
  await show(FACTS.leave);
  await press(tasks.leave.approve);
  const type = part()?.querySelector("select");
  if (!type) throw new Error("no type to choose");
  act(() => {
    type.value = "unpaid";
    type.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await press(SAID.again);
  expect(sent).toEqual([
    { decision: "approved", leave_type: "sick" },
    { decision: "approved", leave_type: "unpaid" },
  ]);
});

it("a Take refused is not tried again as Hand back once the task is theirs", async () => {
  const sent = refuseAll();
  await show(FACTS.leave);
  await press(tasks.owner.take);
  expect(sent).toHaveLength(1);
  expect(buttonOf(SAID.again)).toBeDefined();
  await show(FACTS.leave, { owner: ANIL });
  expect(asIcons().map(nameOf)).toContain(tasks.owner.handBack);
  // A message is seen going, then gone.
  await vi.waitFor(() => {
    expect(buttonOf(SAID.again)).toBeUndefined();
  });
});

it("a Take refused is not offered again once the task is someone else's", async () => {
  refuseAll();
  await show(FACTS.leave);
  await press(tasks.owner.take);
  expect(buttonOf(SAID.again)).toBeDefined();
  await show(FACTS.leave, { owner: "priya@maneman.in" });
  expect(asIcons().map(nameOf)).toContain(tasks.owner.take);
  await vi.waitFor(() => {
    expect(buttonOf(SAID.again)).toBeUndefined();
  });
});

it("a press refused is said though the task changed hands while it was out, and is not offered again", async () => {
  let answer: (said: string | null) => void = () => undefined;
  const place = (owner: string | null) =>
    createElement(TaskBarPlace, {
      ...{ subject: SUBJECT, owner },
      children: createElement(TaskBar, {
        acts: [
          { id: "send", label: "Send", icon: "", work: () => new Promise<string | null>((given) => (answer = given)) },
        ],
      }),
    });
  act(() => {
    root.render(place(null));
  });
  await act(async () => {
    [...page.querySelectorAll("button")].find((each) => each.textContent === "Send")?.click();
    await answered();
  });
  act(() => {
    root.render(place("priya@maneman.in"));
  });
  await act(async () => {
    answer("Not now.");
    await answered();
  });
  expect(saidNow()?.words).toBe(`${SUBJECT}: Not now.`);
  expect(buttonOf(SAID.again)).toBeUndefined();
});

/** A bar with a press to send, a page to go to and a number to call. */
const barOf = (key: number, work: () => Promise<string | null>) =>
  createElement(TaskBarPlace, {
    subject: SUBJECT,
    children: createElement(TaskBar, {
      key,
      acts: [
        { id: "page", label: "Open", icon: "", to: "/dispatch" },
        { id: "call", label: "Call", icon: "", href: "tel:+919810000001" },
        { id: "send", label: "Send", icon: "", work },
      ],
    }),
  });

it("a link to another page waits while a press is on its way; a call does not", async () => {
  let answer: (said: string | null) => void = () => undefined;
  const work = () => new Promise<string | null>((given) => (answer = given));
  act(() => {
    root.render(barOf(1, work));
  });
  const links = () => [...page.querySelectorAll("a")].map((each) => each.getAttribute("href"));
  expect(links()).toEqual(["/dispatch", "tel:+919810000001"]);
  await act(async () => {
    [...page.querySelectorAll("button")].find((each) => each.textContent === "Send")?.click();
    await answered();
  });
  expect(links()).toEqual(["tel:+919810000001"]);
  await act(async () => {
    answer(null);
    await answered();
  });
  expect(links()).toHaveLength(2);
});

it("a bar drawn again does not say a refusal again", async () => {
  const refuses = () => Promise.resolve("Not now.");
  act(() => {
    root.render(barOf(1, refuses));
  });
  await act(async () => {
    [...page.querySelectorAll("button")].find((each) => each.textContent === "Send")?.click();
    await answered();
  });
  const first = saidNow();
  expect(first?.words).toContain("Not now.");
  act(() => {
    root.render(barOf(2, refuses));
  });
  expect(saidNow()?.nth).toBe(first?.nth);
});
