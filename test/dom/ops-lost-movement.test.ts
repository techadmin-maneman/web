// A movement recorded by hand whose answer never came (apps/ops/src/stock/lost-movements.ts, StockForm.tsx): in a form
// opened since, the check says so where it landed, and Confirm records a second; where it did not, the same press is
// written once. The API here keeps each write's key, as ours does.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { client, type Stock } from "../../apps/ops/src/api.ts";
import { stock as copy } from "../../apps/ops/src/content/stock.ts";
import type { Kind } from "../../apps/ops/src/stock/movement-draft.ts";
import { stockApi } from "../../apps/ops/src/stock/stock-api.ts";
import { StockForm } from "../../apps/ops/src/stock/StockForm.tsx";
import { STOCK } from "../../e2e/ops/fixtures/stock.ts";
import { Drawer } from "../../packages/ui/Drawer.tsx";
import { QuestionPlace } from "../../packages/ui/question-place.ts";
import { QuestionDrawer } from "../../packages/ui/QuestionDrawer.tsx";
import { DISMISS, review } from "../../packages/ui/words.ts";
import { clockOf } from "../../packages/web-kit/dates.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";
import { seeded } from "./seeded.ts";

const ME = "asha.menon@example.test";
vi.mock("../../apps/ops/src/lib/access.ts", () => ({
  useAccess: () => ({ mayCall: () => true }),
  whoami: () => Promise.resolve({ ok: true, body: { signed_in_as: ME.toUpperCase() } }),
}));
openDialogsAsJsdomCan();
Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

type Movement = Stock["movements"][number];
const FIXED = STOCK as unknown as Stock;
/** Both technicians' kits take stock. */
const START = { ...FIXED, movements: [], places: FIXED.places.map((place) => ({ ...place, active: true })) };
const KITS = START.places.filter(({ kind }) => kind === "kit").map(({ id }) => id);
/** 4:12 pm in India, and a minute on for each movement after it. */
const FIRST = Date.parse("2026-09-24T10:42:00.000Z");

let how: ("ok" | "landed" | "never")[];
let ledger: Movement[];
/** The transfers sent, each on its way until it is received. */
let transfers: Stock["in_transit"][number][];
/** Where each transfer went, received since or not. */
let sentEver: string[];
let keys: string[];
let page: HTMLElement;
let root: Root;
let opened: number;

interface Body {
  readonly consumable_code: string;
  readonly quantity?: number;
  readonly counted?: number;
  readonly from?: string;
  readonly to?: string;
  readonly place_id?: string;
  readonly note?: string | null;
}

/** The row a write makes at once, as the API's ledger has it. */
function rowOf(kind: Kind, body: Body, by: string): Movement {
  const { consumable_code, quantity = body.counted ?? 0 } = body;
  const of = {
    delivery: { place_id: "central", quantity, reason: "received" },
    transfer: { place_id: body.from ?? "", quantity: -quantity, reason: "transferred" },
    count: { place_id: body.place_id ?? "", quantity, reason: "counted" },
    write_off: { place_id: body.place_id ?? "", quantity: -quantity, reason: "written_off" },
  } as const;
  const at = new Date(FIRST + ledger.length * 60_000).toISOString();
  return { at, consumable_code, ...of[kind], by, note: body.note ?? null };
}

const KIND_AT: Readonly<Record<string, Kind>> = {
  deliveries: "delivery",
  transfers: "transfer",
  counts: "count",
  "write-offs": "write_off",
};

const stockNow = (): Stock => ({ ...START, movements: ledger.toReversed(), in_transit: [...transfers] });

function api(url: string, init: RequestInit): Promise<Response> {
  const key = new Headers(init.headers).get("Idempotency-Key") ?? "";
  const does = how.shift() ?? "ok";
  if (does === "never") return Promise.reject(new TypeError("lost"));
  if (!keys.includes(key)) {
    const kind = KIND_AT[url.split("/").at(-1) ?? ""] ?? "count";
    const body = JSON.parse(init.body as string) as Body;
    const row = rowOf(kind, body, ME);
    ledger.push(row);
    const { at, consumable_code, place_id: from } = row;
    const way = { id: `t-${String(ledger.length)}`, from, to: body.to ?? "", sent_at: at, sent_by: ME };
    if (kind === "transfer") {
      transfers.push({ ...way, consumable_code, quantity: -row.quantity });
      sentEver.push(way.to);
    }
  }
  keys.push(key);
  if (does === "landed") return Promise.reject(new TypeError("lost"));
  return Promise.resolve(Response.json(stockNow()));
}

beforeEach(() => {
  [how, ledger, transfers, sentEver, keys, opened] = [[], [], [], [], [], 0];
  vi.useFakeTimers({ toFake: ["Date"], now: FIRST });
  vi.stubGlobal("fetch", contractChecked("ops", api));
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
  vi.useRealTimers();
  client.letGo("/api/stock");
});

/** A form opened anew, on the stock as it is read then. */
function open(kind: Kind): void {
  opened += 1;
  draw(kind);
}

/** The form open now, on the stock as the page has read it since. */
function draw(kind: Kind): void {
  const form = createElement(StockForm, { stock: stockNow(), kinds: [kind], onRecorded: () => undefined });
  const drawer = createElement(Drawer, {
    key: opened,
    title: copy.record.title,
    onClose: () => undefined,
    children: form,
  });
  act(() => {
    root.render(createElement(QuestionPlace, { value: QuestionDrawer }, drawer));
  });
}

const press = async (name: string) => {
  const at = [...document.querySelectorAll("button")].find((each) => each.textContent === name);
  if (at === undefined) throw new Error(`no button "${name}"`);
  await act(async () => {
    at.click();
    await answered();
  });
};
const type = (label: string, words: string) => {
  const box = [...document.querySelectorAll("label")].find((at) => at.textContent.startsWith(label))?.control;
  if (!(box instanceof HTMLInputElement)) throw new Error(`no box "${label}"`);
  act(() => {
    Reflect.set(HTMLInputElement.prototype, "value", words, box);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
/** Chooses where a transfer goes. */
const sendTo = (place: string) => {
  const box = [...document.querySelectorAll("label")].find((at) => at.textContent === copy.record.to)?.control;
  if (!(box instanceof HTMLSelectElement)) throw new Error("no destination");
  act(() => {
    box.value = place;
    box.dispatchEvent(new Event("change", { bubbles: true }));
  });
};
const check = async (kind: Kind, amount: string) => {
  type(kind === "count" ? copy.record.counted : copy.record.quantity, amount);
  if (kind === "write_off") type(copy.record.lossNote, "Torn");
  await press(copy.record.check);
};
const said = () => document.querySelector("[data-question]")?.textContent ?? "";
const ALREADY = copy.confirm.already("4:12 pm");

it.each(["delivery", "transfer", "write_off"] as const)(
  "says a %s that landed is recorded already, and records a second at Confirm",
  async (kind) => {
    how = ["landed"];
    open(kind);
    await check(kind, "3");
    expect(said()).not.toContain(ALREADY);
    await press(review.send);
    open(kind);
    await check(kind, "3");
    expect(said()).toContain(ALREADY);
    // Back leaves it at one.
    await press(DISMISS.back);
    expect(ledger).toHaveLength(1);
    await press(copy.record.check);
    await press(review.send);
    expect(ledger).toHaveLength(2);
    // The second is answered, so a third says nothing.
    open(kind);
    await check(kind, "3");
    expect(said()).not.toContain(ALREADY);
  },
);

it.each(["delivery", "write_off"] as const)("records a %s that never landed once, from another form", async (kind) => {
  how = ["never", "landed", "ok"];
  open(kind);
  await check(kind, "3");
  await press(review.send);
  // Someone else's of the same size is not it.
  const [item] = START.consumables;
  const first = item?.code ?? "";
  const place = START.places.find(({ active }) => active)?.id ?? "";
  ledger.push(
    rowOf(kind, { consumable_code: first, quantity: 3 * (item?.sku_size ?? 1), place_id: place }, "rohan@example.test"),
  );
  open(kind);
  await check(kind, "3");
  expect(said()).not.toContain(ALREADY);
  await press(review.send);
  // The answer lost again, and pressed again where it stands: the same movement.
  await press(copy.record.check);
  expect(said()).not.toContain(ALREADY);
  await press(review.send);
  expect(ledger.filter(({ by }) => by === ME)).toHaveLength(1);
});

/** Opens a form, fills it as told, and presses Check. */
const filled = async (kind: Kind, fill: () => void) => {
  open(kind);
  fill();
  await check(kind, "3");
};
const [IMRAN = "", SAMEER = ""] = KITS;

it("says nothing of a transfer to one where the like one went to another", async () => {
  how = ["never"];
  const toImran = () => {
    sendTo(IMRAN);
  };
  await filled("transfer", toImran);
  await press(review.send);
  await filled("transfer", () => {
    sendTo(SAMEER);
  });
  await press(review.send);
  await filled("transfer", toImran);
  expect(said()).not.toContain("Already recorded");
  expect(said()).not.toContain(copy.confirm.unsure);
  // Received since, where it went is no longer shown: the check claims nothing, and says where to look.
  transfers = [];
  await filled("transfer", toImran);
  expect(said()).not.toContain("Already recorded");
  expect(said()).toContain(copy.confirm.unsure);
  await press(review.send);
  expect(transfers.map(({ to }) => to)).toEqual([IMRAN]);
});

it("says nothing of a delivery where the like one had another note", async () => {
  how = ["never"];
  const noted = (note: string) => () => {
    type(copy.record.note, note);
  };
  await filled("delivery", noted("Van A"));
  await press(review.send);
  await filled("delivery", noted("Van B"));
  await press(review.send);
  await filled("delivery", noted("Van A"));
  expect(said()).not.toContain("Already recorded");
  expect(said()).not.toContain(copy.confirm.unsure);
  await press(review.send);
  expect(ledger.map(({ note }) => note)).toEqual(["Van B", "Van A"]);
});

it.each([
  ["a lot was named for it", "LOT-1", ["landed"]],
  ["another lot went since", "", ["never", "ok"]],
] as const)("claims nothing of a delivery where %s, and says where to look", async (_when, lot, answers) => {
  how = [...answers];
  const ofLot = (code: string) => () => {
    type(copy.record.lot, code);
  };
  await filled("delivery", ofLot(lot));
  await press(review.send);
  if (answers.length === 2) {
    await filled("delivery", ofLot("LOT-2"));
    await press(review.send);
  }
  await filled("delivery", ofLot(lot));
  expect(said()).not.toContain("Already recorded");
  expect(said()).toContain(copy.confirm.unsure);
  // Answered, so nothing of it is remembered by the next test.
  await press(review.send);
});

it("names the day of one recorded before today", async () => {
  how = ["landed"];
  await filled("delivery", () => undefined);
  await press(review.send);
  vi.setSystemTime(FIRST + 24 * 60 * 60 * 1000);
  await filled("delivery", () => undefined);
  expect(said()).toContain(copy.confirm.already("Thu 24 Sep, 4:12 pm"));
  // Answered, so nothing of it is remembered by the next test.
  await press(review.send);
});

it("looks for the second afresh where its answer is lost too", async () => {
  how = ["landed", "landed"];
  open("delivery");
  await check("delivery", "3");
  await press(review.send);
  open("delivery");
  await check("delivery", "3");
  await press(review.send);
  expect(ledger).toHaveLength(2);
  open("delivery");
  await check("delivery", "3");
  expect(said()).toContain(copy.confirm.already("4:13 pm"));
});

it("writes a count of the same figure anew from a form opened since", async () => {
  how = ["landed"];
  open("count");
  await check("count", "3");
  await press(review.send);
  open("count");
  await check("count", "3");
  await press(review.send);
  expect(new Set(keys).size).toBe(2);
});

it("lets go no key of To send's, which goes to the same address", async () => {
  how = ["landed", "landed"];
  open("transfer");
  await check("transfer", "3");
  await press(review.send);
  const { consumable_code, quantity } = ledger[0] ?? { consumable_code: "", quantity: 0 };
  const [from, to] = START.places.filter(({ active }) => active).map(({ id }) => id);
  const listed = {
    ...{ consumable_code, quantity: -quantity, from: from ?? "", to: to ?? "" },
    listed_at: "2026-09-24T10:00:00.000Z",
  };
  await stockApi.recordTransfer(listed);
  open("transfer");
  await check("transfer", "3");
  await press(review.send);
  await stockApi.recordTransfer(listed);
  expect(keys.at(-1)).toBe(keys[1]);
});

it.each(Array.from({ length: 40 }, (_, seed) => seed))(
  "writes each movement once, and says only what landed, whatever comes between: seed %i",
  async (seed) => {
    const one = seeded(seed);
    const kind = one(["delivery", "transfer", "write_off"] as const);
    /** What should be so: our rows written, the row a movement whose answer is lost became, and the row the form says. */
    const so = { ours: 0, lost: null as Movement | null, already: null as Movement | null };
    const reopen = async () => {
      open(kind);
      await check(kind, "4");
      so.already = so.lost;
    };
    await reopen();
    for (let step = 0; step < 12; step += 1) {
      const does = one(["ok", "landed", "landed", "never", "back", "again", "theirs"] as const);
      if (does === "again") await reopen();
      else if (does === "theirs") {
        const like = ledger.find(({ by }) => by === ME);
        if (like !== undefined)
          ledger.push({ ...like, at: new Date(FIRST + ledger.length * 60_000).toISOString(), by: "r@example.test" });
      } else if (does === "back") {
        await press(DISMISS.back);
        await press(copy.record.check);
      } else {
        how = [does];
        await press(review.send);
        const before = so.already === null ? so.lost : null;
        if (does !== "never" && before === null) so.ours += 1;
        const row = before ?? (does === "never" ? null : (ledger.at(-1) ?? null));
        [so.lost, so.already] = [does === "ok" ? null : row, null];
        if (does === "ok") await reopen();
        else await press(copy.record.check);
      }
      draw(kind);
      const at = `step ${String(step)}, ${does}`;
      expect(ledger.filter(({ by }) => by === ME).length, at).toBe(so.ours);
      const says = so.already === null ? null : copy.confirm.already(clockOf(so.already.at));
      if (says === null) expect(said(), at).not.toContain("Already recorded");
      else expect(said(), at).toContain(says);
    }
    // Answered, so nothing of this run is remembered by the next.
    await press(review.send);
  },
);

it.each(Array.from({ length: 40 }, (_, seed) => seed))(
  "claims a movement is recorded only where it is, two unlike in one thing alone: seed %i",
  async (seed) => {
    const one = seeded(seed);
    const kind = one(["delivery", "transfer"] as const);
    /** The two: to one technician or the other, or noted one way or the other. */
    const each = kind === "transfer" ? KITS : ["Van A", "Van B"];
    const so = { at: 0, lost: new Map<number, { landed: boolean }>(), wrote: [0, 0] };
    const reopen = async () => {
      open(kind);
      if (kind === "transfer") sendTo(each[so.at] ?? "");
      else type(copy.record.note, each[so.at] ?? "");
      await check(kind, "5");
    };
    const wrote = () =>
      each.map((of) =>
        kind === "transfer"
          ? sentEver.filter((to) => to === of).length
          : ledger.filter(({ note }) => note === of).length,
      );
    for (let step = 0; step < 10; step += 1) {
      so.at = one([0, 1] as const);
      if (one([false, false, true] as const)) transfers = [];
      await reopen();
      const lost = so.lost.get(so.at);
      const at = `step ${String(step)}`;
      if (said().includes("Already recorded")) expect(lost?.landed, at).toBe(true);
      const isWarned = said().includes("Already recorded") || said().includes(copy.confirm.unsure);
      if (lost?.landed === true) expect(isWarned, at).toBe(true);
      const does = one(["ok", "landed", "never"] as const);
      how = [does];
      await press(review.send);
      // One that may be there already goes as a second; one that never landed goes again as itself.
      if (does !== "never") so.wrote[so.at] = (so.wrote[so.at] ?? 0) + 1;
      if (does === "ok") so.lost.delete(so.at);
      else so.lost.set(so.at, { landed: does === "landed" || (lost?.landed === true && !isWarned) });
      expect(wrote(), at).toEqual(so.wrote);
    }
    for (const at of [0, 1]) {
      [so.at, how] = [at, []];
      await reopen();
      await press(review.send);
    }
  },
);
