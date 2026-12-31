// A service's own price and length for an add-on, saved together (apps/ops/src/prices/own-figures.ts), where an answer
// is lost or one of the two is refused: a few orders by name, then random ones. Whatever the order, what is said to be
// saved is what the API holds, boxes put back leave each day at the price it had, and an Undo gives back all that stood as
// the step opened. The API here keeps what it is sent, answers a key it has had again from there, and the page is read
// after every save, as ours are. Every figure is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { putBack, saveFresh } from "../../apps/ops/src/api.ts";
import { OwnVisit } from "../../apps/ops/src/prices/AddOnVisits.tsx";
import { oneUndo } from "../../packages/ui/one-undo.ts";
import { hush, saidNow } from "../../packages/ui/say.ts";
import { DISMISS, EDITING } from "../../packages/ui/words.ts";
import { plainDay } from "../../packages/web-kit/plain-date.ts";
import { PRICE_ROWS, SERVICES } from "../../e2e/ops/fixtures/settings.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { answered } from "./render-hook.ts";

vi.mock("../../apps/ops/src/lib/access.ts", () => ({ useAccess: () => ({ mayCall: () => true }) }));
drawMessages(oneUndo(putBack, saveFresh));

const SEEDS = 24;
const STEPS = 50;
const TODAY = "2027-09-16";
const TOMORROW = "2027-09-17";
const LATER = "2027-10-01";
const DAYS = [TODAY, TOMORROW, LATER];
/** The same days as their box reads them. */
const DAY_WORDS = DAYS.map(plainDay);
const USUAL = { amount: 200_000, minutes: 15 };
const ITEM = { item: "add_on:beard:service", tier: "standard" };

/** What the API holds: the service's own prices by their day, and its own length. */
interface Held {
  readonly prices: Readonly<Record<string, number>>;
  readonly minutes: number | null;
}
type Fate = "kept" | "refused" | "lost" | "never came";
interface Write {
  readonly path: string;
  readonly body: Readonly<Record<string, unknown>>;
  readonly end: (fate: Fate) => void;
}

const STARTS: readonly Held[] = [
  { prices: {}, minutes: null },
  { prices: { "2027-01-01": 200_000 }, minutes: 20 },
  { prices: { "2027-01-01": 200_000, [LATER]: 230_000 }, minutes: 20 },
  { prices: { [LATER]: 230_000 }, minutes: null },
];

let held: Held;
let keys: Map<string, unknown>;
let out: Write[];
let page: HTMLElement;
let root: Root;

const without = (day: string) => Object.fromEntries(Object.entries(held.prices).filter(([each]) => each !== day));
const figure = (amount: number | undefined) => (amount === undefined ? null : { amount, gst_percent: 5 });

/** One write as the API does it; a code where it refuses. */
function done(path: string, body: Readonly<Record<string, unknown>>): object | string {
  if (path.endsWith("/minutes")) {
    const minutes = body.minutes as number | null;
    if (minutes === 0) return "invalid_request";
    held = { ...held, minutes };
    return SERVICES;
  }
  const day = body.valid_from as string;
  const was = held.prices[day];
  if (path === "/api/prices") {
    if (day <= TODAY && Object.keys(held.prices).some((each) => each <= TODAY)) return "invalid_request";
    held = { ...held, prices: { ...held.prices, [day]: body.amount as number } };
    return { prices: PRICE_ROWS, replaced: figure(was) };
  }
  const holds = (body.holds ?? body.was_holds) as { readonly amount: number };
  if (was !== holds.amount) return "not_found";
  held = {
    ...held,
    prices: path.endsWith("/withdraw") ? without(day) : { ...held.prices, [day]: body.amount as number },
  };
  if (path.endsWith("/withdraw")) return { prices: PRICE_ROWS, undo: { ...ITEM, ...figure(was), valid_from: day } };
  return { prices: PRICE_ROWS };
}

const refusal = (code: string) =>
  Response.json({ error: { code, request_id: "r", fields: [] } }, { status: code === "not_found" ? 404 : 400 });

function api(path: string, init: RequestInit): Promise<Response> {
  const key = new Headers(init.headers).get("Idempotency-Key") ?? "";
  const body = JSON.parse(typeof init.body === "string" ? init.body : "{}") as Write["body"];
  return new Promise((give, lose) => {
    const end = (fate: Fate) => {
      out = out.filter((each) => each.end !== end);
      if (fate === "never came") lose(new TypeError("lost"));
      else if (fate === "refused") give(refusal("invalid_request"));
      else {
        const answer = keys.get(key) ?? done(path, body);
        keys.set(key, answer);
        if (fate === "lost") lose(new TypeError("lost"));
        else give(typeof answer === "string" ? refusal(answer) : Response.json(answer));
      }
    };
    out.push({ path, body, end });
  });
}

/** The row, drawn with what the API holds now. */
function draw(): void {
  const price = (amount: number, day: string, isInForce: boolean) => ({
    ...{ ...ITEM, gst_percent: 5, amount, valid_from: day, in_force: isInForce },
  });
  const days = Object.keys(held.prices).sort().reverse();
  const now = days.find((day) => day <= TODAY);
  const prices = days.map((day) => price(held.prices[day] ?? 0, day, day === now));
  const own = days.length === 0 && held.minutes === null ? undefined : { prices, minutes: held.minutes };
  root.render(
    createElement(OwnVisit, {
      ...{ addOn: { code: "beard", name: "Beard trim" }, mayChange: true, refresh },
      visit: { service: { kind: "service", tier: "standard", name: "Service visit" }, own },
      usual: { price: price(USUAL.amount, "2027-01-01", true), minutes: USUAL.minutes, today: TODAY },
    } as never),
  );
}
const refresh = () => {
  draw();
  return Promise.resolve();
};

beforeEach(() => {
  openDialogsAsJsdomCan();
  keys = new Map();
  out = [];
  vi.stubGlobal("fetch", contractChecked("ops", api));
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});
afterEach(async () => {
  await answer("never came");
  act(() => {
    const said = saidNow();
    if (said !== null) hush(said);
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

const turn = (work: () => unknown) =>
  act(async () => {
    work();
    await answered();
  });
/** Every write that is out, answered in one way. */
const answer = (fate: Fate) =>
  turn(() => {
    for (const each of out) each.end(fate);
  });
const buttons = () => [...document.querySelectorAll("button")].filter((each) => each.closest("[hidden]") === null);
const press = (name: string) =>
  turn(() => {
    const found = buttons().find((each) => (each.getAttribute("aria-label") ?? each.textContent).startsWith(name));
    if (found === undefined) throw new Error(`no button "${name}"`);
    found.click();
  });
/** The boxes of the step, which opens in the panel over the page. */
const boxes = () =>
  [...document.querySelectorAll<HTMLInputElement>("form input")].filter((each) => each.closest("[hidden]") === null);
const read = () => boxes().map((box) => box.value);
const [PRICE, , DAY, MINUTES] = [0, 1, 2, 3];
const type = (at: number, value: string) =>
  turn(() => {
    const box = boxes()[at];
    box?.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, value);
    box?.dispatchEvent(new Event("input", { bubbles: true }));
    box?.blur();
  });
const open = async (start: Held) => {
  held = start;
  await turn(draw);
  await press(EDITING.change);
};
/** Saved, each write it sends in turn answered as given; what they were. */
async function save(...fates: readonly Fate[]): Promise<unknown[]> {
  const sent: unknown[] = [];
  await press(EDITING.save);
  for (const fate of fates) {
    sent.push(...out.map(({ body }) => body.amount ?? body.minutes));
    await answer(fate);
  }
  expect(out).toEqual([]);
  return sent;
}
const hasUndo = () => saidNow()?.undo !== undefined;
/** What each day's price is. */
const byDay = ({ prices }: Held) => {
  const days = Object.keys(prices).sort().reverse();
  return DAYS.map((day) => prices[days.find((each) => each <= day) ?? ""] ?? USUAL.amount);
};

describe("a step whose answer was lost, or half of which was refused", () => {
  const [none, , toCome] = STARTS as readonly [Held, Held, Held, Held];

  it("never brings a price to come forward, its length kept and the price typed beside it put back", async () => {
    await open(toCome);
    await type(PRICE, "2200");
    await type(MINUTES, "25");
    expect(await save("kept", "refused")).toEqual([25, 220_000]);
    await type(PRICE, "2300");
    expect(await save("kept")).toEqual([20 + 5]);
    expect(held).toEqual({ ...toCome, minutes: 25 });
    await press("Undo");
    await answer("kept");
    expect(held).toEqual(toCome);
  });

  it("sends nothing, the new length neither, for a price with a comma that groups nothing", async () => {
    await open(toCome);
    await type(PRICE, "1,50");
    await type(MINUTES, "25");
    expect(await save()).toEqual([]);
    expect(boxes()[PRICE]?.getAttribute("aria-invalid")).toBe("true");
    expect(held).toEqual(toCome);
  });

  it("sends the length its box opened with, typed back after another was lost", async () => {
    await open(toCome);
    await type(MINUTES, "25");
    await save("lost");
    await type(MINUTES, "20");
    expect(await save("kept")).toEqual([20]);
    expect(held).toEqual(toCome);
  });

  it("says no Undo of the length alone where a first price from today was kept, its answer lost", async () => {
    await open(none);
    await type(PRICE, "700");
    await type(MINUTES, "25");
    await save("kept", "lost");
    expect(await save("kept", "kept")).toEqual([25, 70_000]);
    expect([held, hasUndo()]).toEqual([{ prices: { [TODAY]: 70_000 }, minutes: 25 }, false]);
  });

  it("gives the day of a lost price what it held, the boxes put back", async () => {
    await open(toCome);
    await type(PRICE, "2200");
    await save("lost");
    await type(PRICE, "2300");
    expect(await save("kept")).toEqual([200_000]);
    expect([byDay(held), hasUndo()]).toEqual([byDay(toCome), false]);
  });

  it("takes a lost price back to none where it is sent again, and not where another was", async () => {
    await open(toCome);
    await type(PRICE, "2200");
    await save("lost");
    await save("kept");
    await press("Undo");
    await answer("kept");
    expect(held).toEqual(toCome);
    await press(EDITING.change);
    await type(PRICE, "2200");
    await save("lost");
    await type(PRICE, "2100");
    await save("lost");
    await save("kept");
    expect([held.prices[TOMORROW], hasUndo()]).toEqual([210_000, false]);
  });
});

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** How often the runs reached what they are for. */
const reached = { undone: 0, "lost, then saved": 0, "put back": 0 };

/** What the run did, for a failure to name. */
let acts: string[] = [];

/** One person's run: what they do next, chosen by the numbers, each act checked as it ends. */
function aRun(next: () => number) {
  let was: { readonly held: Held; readonly boxes: readonly string[] } = { held, boxes: [] };
  let typed: readonly string[] = [];
  /** The prices whose answers were lost, as they were sent. */
  let lost: string[] = [];
  let hasSentLength = false;
  let isUndoing = false;

  const change = async () => {
    await press(EDITING.change);
    was = { held, boxes: read() };
    [lost, hasSentLength] = [[], false];
  };
  const save = async () => {
    typed = read();
    await press(EDITING.save);
    if (boxes().length === 0) check();
  };
  const priceOf = (all: readonly string[]) =>
    [Number(all[PRICE]) * 100, DAYS[DAY_WORDS.indexOf(all[DAY] ?? "")]].join();
  /** The step has closed, so it is said to be saved. */
  const check = () => {
    expect(held.minutes ?? USUAL.minutes).toBe(Number(typed[MINUTES]));
    const isPutBack = priceOf(typed) === priceOf(was.boxes) && lost.at(-1) !== priceOf(typed);
    const lostDays = new Set(lost.map((each) => each.split(",")[1]));
    if (isPutBack && (lost.length > 0 || hasSentLength)) {
      // Two days each with a price lost: the page shows the first, still to come, with its own Withdraw.
      if (lostDays.size <= 1) expect(byDay(held)).toEqual(byDay(was.held));
      reached["put back"] += 1;
    } else expect(byDay(held)[DAY_WORDS.indexOf(typed[DAY] ?? "")]).toBe(Number(typed[PRICE]) * 100);
    if (lost.length > 0) reached["lost, then saved"] += 1;
    const isChanged = JSON.stringify(held) !== JSON.stringify(was.held);
    const day = DAYS[DAY_WORDS.indexOf(typed[DAY] ?? "")] ?? "";
    // One that wrote over its own figure has none: what stood before it is not known.
    const isItself = was.held.prices[day] === Number(typed[PRICE]) * 100;
    if (lost.length === 0 && isChanged && day !== TODAY && !isItself) expect(hasUndo()).toBe(true);
  };
  const ends = (fate: Fate) => async () => {
    const isLength = out[0]?.path.endsWith("/minutes") === true;
    if (isLength) hasSentLength = true;
    else if (fate === "lost" || fate === "never came") lost.push([out[0]?.body.amount, out[0]?.body.valid_from].join());
    await answer(fate);
    if (boxes().length === 0) check();
  };
  const undo = async () => {
    await press("Undo");
    isUndoing = true;
  };
  const undone = async () => {
    await answer("kept");
    isUndoing = false;
    reached.undone += 1;
    expect(held).toEqual(was.held);
    await turn(draw);
  };
  const types = [
    ...["2000", "2200", "2300"].map((value) => [PRICE, value] as const),
    ...DAY_WORDS.slice(1).map((value) => [DAY, value] as const),
    ...["15", "20", "25"].map((value) => [MINUTES, value] as const),
  ];
  const retype = async () => {
    const [at, value] = types[Math.floor(next() * types.length)] ?? [PRICE, "2200"];
    acts.push(`${value}:`);
    await type(at, value);
  };
  const putBack = async () => {
    for (const at of [PRICE, DAY]) await type(at, was.boxes[at] ?? "");
  };
  return (): Readonly<Record<string, () => Promise<unknown>>> => {
    if (isUndoing) return { undone };
    if (out.length > 0) {
      return {
        kept: ends("kept"),
        "kept too": ends("kept"),
        refused: ends("refused"),
        lost: ends("lost"),
        "never came": ends("never came"),
      };
    }
    if (boxes().length > 0) {
      return { save, "save it": save, "save again": save, putBack, "put it back": putBack, cancel: () => press(DISMISS.cancel), retype, "type it": retype, "type again": retype }; // prettier-ignore
    }
    return { change, ...(hasUndo() ? { undo, "undo it": undo } : {}) };
  };
}

it.each(Array.from({ length: SEEDS }, (_, seed) => seed + 1))(
  "says saved only of what is held, and goes back to all that was, seed %i",
  async (seed) => {
    held = STARTS[seed % STARTS.length] ?? held;
    await turn(draw);
    const next = numbers(seed);
    const now = aRun(next);
    acts = [];
    for (let step = 0; step < STEPS; step += 1) {
      const all = Object.entries(now());
      const [name, does] = all[Math.floor(next() * all.length)] ?? ["nothing", () => Promise.resolve()];
      acts.push(name);
      try {
        await does();
      } catch (error) {
        throw new Error(`after ${acts.join(", ")}`, { cause: error });
      }
    }
  },
);

it("reached an Undo, a save after a lost answer and boxes put back, many times", () => {
  expect(Math.min(...Object.values(reached)), JSON.stringify(reached)).toBeGreaterThan(10);
});
