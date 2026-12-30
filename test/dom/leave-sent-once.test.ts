// Leave asked for in the technician app (apps/tech/src/me/LeaveScreen.tsx) and recorded on the console
// (apps/ops/src/technicians/TechnicianLeave.tsx) while the answer is on its way: two taps ask once, the days sent are the
// ones the box said as it was pressed, and a refusal keeps the days that stand there. Every name and day is made up.

import { act, cloneElement, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { TechnicianSummary } from "../../apps/ops/src/api.ts";
import { technicians } from "../../apps/ops/src/content/technicians.ts";
import { leave as techCopy } from "../../apps/tech/src/content.ts";
import { SessionContext, type Session } from "../../apps/tech/src/session.ts";
import { DATES } from "../../packages/ui/date-words.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { chooseDays, openPanel } from "./pickers.ts";
import { answered } from "./render-hook.ts";

interface Sent {
  readonly body: { readonly from: string; readonly to: string };
  readonly answer: (how: unknown) => void;
}
const sent = vi.hoisted(() => [] as Sent[]);
/** What the technician's list answers, each time it is read; the last one stands. */
const lists = vi.hoisted(() => [] as unknown[]);
const readList = () => Promise.resolve(lists.length > 1 ? lists.shift() : lists[0]);
const held = (body: unknown) =>
  new Promise((answer) => {
    sent.push({ body: body as Sent["body"], answer });
  });

vi.mock("../../apps/ops/src/technicians/technicians-api.ts", () => ({
  techniciansApi: {
    standingLeave: () => Promise.resolve({ ok: true, body: { leave: [] } }),
    recordLeave: (_id: string, body: unknown) => held(body),
  },
}));
vi.mock("../../apps/tech/src/api.ts", async (original) => ({
  ...(await original<object>()),
  api: {
    leave: () => readList(),
    askLeave: (body: unknown) => held(body),
  },
}));

const { Leave } = await import("../../apps/ops/src/technicians/TechnicianLeave.tsx");
const { LeaveScreen } = await import("../../apps/tech/src/me/LeaveScreen.tsx");

const TECHNICIAN = { id: "t-1", name: "Imran Qureshi" } as TechnicianSummary;
const SESSION = { offline: false, noNetwork: false } as Session;
const REFUSED = { ok: false, code: "internal_error", status: 500, requestId: null };

const UNANSWERED = { ...REFUSED, code: "unconfirmed", status: 0 };
/** Each way nothing says what became of an ask: no answer, a fault after the write, and Cloudflare giving up on one. */
const UNSAID = [UNANSWERED, REFUSED, { ...REFUSED, code: "unknown", status: 524 }];

/** The list with these asks on it, each for the days the page chooses, of its first kind and with no reason. */
const listOf = (...asks: readonly object[]) => ({
  ok: true,
  body: {
    requests: asks.map((ask) => ({ ...ASK, ...ask })),
    balances: null,
  },
});
const ASK = {
  id: "ask-1",
  from: "2027-10-12",
  to: "2027-10-14",
  note: null,
  state: "asked",
  requested_at: "2027-10-01T06:00:01.000Z",
  leave_type: "casual",
};

let page: HTMLDivElement;
let root: Root;

const button = (words: string) =>
  [...document.querySelectorAll("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === words,
  );
const daysBox = () => document.querySelector<HTMLButtonElement>(`button[aria-label^="${DATES.dates}: "]`);
const answer = (at: number, how: unknown) =>
  act(async () => {
    sent[at]?.answer(how);
    await answered();
  });

/** Each surface: its form drawn, and the button that sends it. */
const TECH_APP = {
  where: "the technician app",
  draw: createElement(SessionContext, { value: SESSION }, createElement(LeaveScreen)),
  opens: null,
  sends: techCopy.ask,
};
const SURFACES = [
  TECH_APP,
  {
    where: "the console",
    draw: createElement(Leave, { technician: TECHNICIAN }),
    opens: technicians.leave.addLabel(TECHNICIAN.name),
    sends: technicians.leave.save,
  },
];

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  vi.useFakeTimers({ now: new Date("2027-10-01T06:00:00Z"), toFake: ["Date"] });
  // Who is signed in is unknown, so every action is shown and the API refuses what it must.
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", () => Promise.reject(new TypeError("offline"))),
  );
  sent.length = 0;
  lists.splice(0, lists.length, listOf());
  page = document.createElement("div");
  document.body.append(page);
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

async function drawn({ draw, opens }: (typeof SURFACES)[number]) {
  await act(async () => {
    root.render(draw);
    await answered();
  });
  if (opens !== null) act(() => button(opens)?.click());
  await chooseDays(DATES.dates, { from: "12 Oct 2027", to: "14 Oct 2027" });
}

it.each(SURFACES)("asks once for two taps at once, in $where", async (surface) => {
  await drawn(surface);
  await act(async () => {
    button(surface.sends)?.click();
    button(surface.sends)?.click();
    await answered();
  });
  act(() => button(surface.sends)?.click());
  expect(sent.map(({ body }) => [body.from, body.to])).toEqual([["2027-10-12", "2027-10-14"]]);
});

it.each(SURFACES)("keeps the days chosen as the answer was on its way, once refused, in $where", async (surface) => {
  await drawn(surface);
  await act(async () => {
    button(surface.sends)?.click();
    await answered();
  });
  await chooseDays(DATES.dates, { from: "19 Oct 2027", to: "20 Oct 2027" });
  // The calendar open again as the answer comes, and closed after it.
  await openPanel(daysBox());
  await answer(0, REFUSED);
  await act(async () => {
    button(surface.sends)?.click();
    await answered();
  });
  expect(sent.map(({ body }) => [body.from, body.to])).toEqual([
    ["2027-10-12", "2027-10-14"],
    ["2027-10-19", "2027-10-20"],
  ]);
});

it("sends part of a day just past as that day, and one soon to come as next year's", async () => {
  const { leave } = technicians;
  for (const [typed, day] of [
    ["27 Dec", "2027-12-27"],
    ["5 Jan", "2028-01-05"],
  ] as const) {
    vi.setSystemTime(new Date("2027-12-28T06:00:00Z"));
    sent.length = 0;
    await act(async () => {
      root.render(createElement(Leave, { technician: TECHNICIAN, key: day }));
      await answered();
    });
    act(() => button(leave.addLabel(TECHNICIAN.name))?.click());
    for (const [name, words] of [
      [leave.day, typed],
      [leave.fromTime, "2:00 pm"],
      [leave.toTime, "4:00 pm"],
    ] as const) {
      const label = [...page.querySelectorAll("label")].find((each) => each.textContent === name);
      const box = document.getElementById(label?.htmlFor ?? "") as HTMLInputElement;
      act(() => {
        box.focus();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, words);
        box.dispatchEvent(new Event("input", { bubbles: true }));
      });
      act(() => {
        box.blur();
      });
    }
    await act(async () => {
      button(leave.save)?.click();
      await answered();
    });
    expect(sent.map(({ body }) => body.from)).toEqual([day]);
  }
});

it.each([
  { list: "holds it", lists: [listOf(), listOf({})], arrived: true },
  { list: "holds nothing", lists: [listOf()], arrived: false },
  { list: "held one like it before the press, still with ops", lists: [listOf({})], arrived: true },
  {
    list: "holds it, declined since",
    lists: [listOf(), listOf({ state: "declined" })],
    arrived: true,
  },
  {
    list: "holds one like it declined before the press",
    lists: [listOf({ state: "declined", requested_at: "2027-10-01T05:59:00.000Z" })],
    arrived: false,
  },
  {
    list: "holds one like it approved just before",
    lists: [listOf({ state: "approved", requested_at: "2027-10-01T05:51:00.000Z" })],
    arrived: true,
  },
  {
    list: "holds one like it approved long before",
    lists: [listOf({ state: "approved", requested_at: "2027-10-01T05:49:00.000Z" })],
    arrived: false,
  },
  { list: "holds one for other days", lists: [listOf(), listOf({ to: "2027-10-15" })], arrived: false },
  { list: "holds one of another kind", lists: [listOf(), listOf({ leave_type: "sick" })], arrived: false },
  { list: "holds one with another reason", lists: [listOf(), listOf({ note: "A wedding" })], arrived: false },
  { list: "cannot be read either", lists: [listOf(), UNANSWERED], arrived: false },
  { list: "was not known, and holds it", lists: [UNANSWERED, listOf({})], arrived: true },
])("says an unanswered ask was sent only where the list has it: it $list", async ({ lists: read, arrived }) => {
  for (const unsaid of UNSAID) {
    sent.length = 0;
    lists.splice(0, lists.length, ...read);
    await drawn({ ...TECH_APP, draw: cloneElement(TECH_APP.draw, { key: String(unsaid.status) }) });
    await act(async () => {
      button(techCopy.ask)?.click();
      await answered();
    });
    await answer(0, unsaid);
    await act(answered);
    expect(page.textContent.includes(techCopy.notDone), String(unsaid.status)).toBe(!arrived);
  }
});

// Ops declining an ask is their answer to it, so the same days asked for again are a new ask, which must reach them.
it("sends the same days again once ops have declined them, and says it went only once it has", async () => {
  const declined = { state: "declined", requested_at: "2027-10-01T05:59:00.000Z" };
  const press = async () => {
    await act(async () => {
      button(techCopy.ask)?.click();
      await answered();
    });
  };
  await drawn(TECH_APP);
  await press();
  await answer(0, listOf({ requested_at: "2027-10-01T05:59:00.000Z" }));
  expect(page.textContent).toContain(techCopy.states.asked);

  // Opened again, with ops' answer on it.
  lists.splice(0, lists.length, listOf(declined));
  await drawn({ ...TECH_APP, draw: cloneElement(TECH_APP.draw, { key: "declined" }) });
  expect(page.textContent).toContain(techCopy.states.declined);
  await press();
  await answer(1, UNANSWERED);
  await act(answered);
  expect(page.textContent).toContain(techCopy.notDone);

  await press();
  await answer(2, listOf({ id: "ask-2" }, declined));
  expect(page.textContent).not.toContain(techCopy.notDone);
  expect(page.textContent).toContain(techCopy.states.asked);
  expect(sent.map(({ body }) => [body.from, body.to])).toEqual(Array(3).fill(["2027-10-12", "2027-10-14"]));
});

it("asks the list nothing where the API said the days are wrong", async () => {
  await drawn(TECH_APP);
  lists.splice(0, lists.length, listOf({}));
  await act(async () => {
    button(techCopy.ask)?.click();
    await answered();
  });
  await answer(0, { ...REFUSED, code: "invalid_request", status: 400 });
  await act(answered);
  expect(page.textContent).toContain(techCopy.badDates);
});
