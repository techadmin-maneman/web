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
import { forgetSaid, hearSaid, saidNow } from "../../packages/ui/say.ts";
import { dataChanged } from "../../packages/ui/useLoad.ts";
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
/** What the console's list answers. */
const standing = vi.hoisted((): { now: unknown; letGo: number } => ({ now: null, letGo: 0 }));
const readList = () => Promise.resolve(lists.length > 1 ? lists.shift() : lists[0]);
const held = (body: unknown) =>
  new Promise((answer) => {
    sent.push({ body: body as Sent["body"], answer });
  });

vi.mock("../../apps/ops/src/technicians/technicians-api.ts", () => ({
  techniciansApi: {
    standingLeave: () => Promise.resolve(standing.now),
    cancelLeave: () => Promise.resolve({ ok: true, body: {} }),
    letLeaveGo: () => {
      standing.letGo += 1;
    },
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
const { READ_WAITS_MS } = await import("../../apps/ops/src/lib/may-be-in.ts");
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

/** The console's list, with leave of these IDs on the days the page chooses. */
const standingOf = (...ids: readonly string[]) => ({
  ok: true,
  body: {
    leave: ids.map((id) => ({
      id,
      from: "2027-10-12",
      to: "2027-10-14",
      from_time: null,
      to_time: null,
      note: null,
      jobs: [],
    })),
  },
});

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
const CONSOLE = {
  where: "the console",
  draw: createElement(Leave, { technician: TECHNICIAN }),
  opens: technicians.leave.addLabel(TECHNICIAN.name),
  sends: technicians.leave.save,
};
const SURFACES = [TECH_APP, CONSOLE];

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
  standing.now = standingOf();
  standing.letGo = 0;
  lists.splice(0, lists.length, listOf());
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(async () => {
  act(() => {
    root.unmount();
  });
  page.remove();
  // A read still to come rings on this clock, or the next test's waits for it for ever.
  await vi.advanceTimersByTimeAsync(READ_WAITS_MS);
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
      const label = [...document.querySelectorAll("label")].find((each) => each.textContent === name);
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

const record = async (how: unknown) => {
  await act(async () => {
    button(technicians.leave.save)?.click();
    await answered();
  });
  await answer(sent.length - 1, how);
  await act(answered);
};
const drawer = () => document.querySelector("dialog");

it.each([
  { list: "holds it", now: standingOf("leave-1"), isRecorded: true },
  { list: "holds nothing, as it was taken back since", now: standingOf(), isRecorded: false },
  { list: "cannot be read", now: UNANSWERED, isRecorded: true },
])("says leave is recorded unless the list read after it is without it: it $list", async ({ now, isRecorded }) => {
  await drawn(CONSOLE);
  standing.now = now;
  await record({ ok: true, body: { id: "leave-1", jobs: [] } });
  expect(drawer() === null).toBe(isRecorded);
  expect(document.body.textContent.includes(technicians.leave.errors.unconfirmed)).toBe(!isRecorded);
});

it("says leave is recorded where the list read after it is slow to come, its drawer held no longer", async () => {
  await drawn(CONSOLE);
  standing.now = new Promise(() => undefined);
  vi.useFakeTimers({ now: Date.now(), toFake: ["Date", "setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  await record({ ok: true, body: { id: "leave-1", jobs: [] } });
  expect(drawer()).not.toBeNull();
  await act(() => vi.advanceTimersByTimeAsync(READ_WAITS_MS));
  expect(drawer()).toBeNull();
  expect(document.body.textContent).not.toContain(technicians.leave.errors.unconfirmed);
});

it.each([
  { late: "without it", list: standingOf(), ...{ isBack: false, says: true } },
  { late: "with it", list: standingOf("leave-1"), ...{ isBack: false, says: false } },
  { late: "without it, leave taken back since", list: standingOf(), ...{ isBack: true, says: false } },
])("says once a slow list comes $late whether leave did not stand", async ({ list, isBack, says }) => {
  await drawn(CONSOLE);
  let come: (list: unknown) => void = () => undefined;
  standing.now = new Promise((resolve) => (come = resolve));
  vi.useFakeTimers({ now: Date.now(), toFake: ["Date", "setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  await record({ ok: true, body: { id: "leave-1", jobs: [] } });
  await act(() => vi.advanceTimersByTimeAsync(READ_WAITS_MS));
  forgetSaid();
  hearSaid();
  if (isBack) {
    standing.now = standingOf("leave-0");
    act(() => {
      dataChanged();
    });
    await act(() => vi.advanceTimersByTimeAsync(READ_WAITS_MS));
    await act(async () => {
      const period = technicians.leave.period("2027-10-12", "2027-10-14");
      const taking = button(technicians.leave.takeLabel(period, TECHNICIAN.name));
      if (taking === undefined) throw new Error(`no leave to take back: ${page.textContent}`);
      taking.click();
      await vi.advanceTimersByTimeAsync(10);
    });
    forgetSaid();
    hearSaid();
  }
  await act(async () => {
    come(list);
    await vi.advanceTimersByTimeAsync(10);
  });
  const said = `${TECHNICIAN.name}: ${technicians.errors.unconfirmed}`;
  expect(saidNow()?.words === said).toBe(says);
});

it("says leave with no answer is not confirmed, reading the list behind its drawer again", async () => {
  for (const unsaid of UNSAID) {
    standing.now = standingOf();
    await act(async () => {
      root.render(cloneElement(CONSOLE.draw, { key: unsaid.status }));
      await answered();
    });
    act(() => button(technicians.leave.addLabel(TECHNICIAN.name))?.click());
    await chooseDays(DATES.dates, { from: "12 Oct 2027", to: "14 Oct 2027" });
    standing.now = standingOf("leave-1");
    await record(unsaid);
    expect(drawer()?.textContent).toContain(technicians.leave.errors.unconfirmed);
    expect(page.querySelectorAll("li"), String(unsaid.status)).toHaveLength(1);
  }
});

it("lets go of an unanswered leave's key once leave is taken back, so the same days again are new leave", async () => {
  standing.now = standingOf("leave-1");
  await act(async () => {
    root.render(CONSOLE.draw);
    await answered();
  });
  await act(async () => {
    button(technicians.leave.takeLabel(technicians.leave.period("2027-10-12", "2027-10-14"), TECHNICIAN.name))?.click();
    await answered();
  });
  expect(standing.letGo).toBe(1);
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
