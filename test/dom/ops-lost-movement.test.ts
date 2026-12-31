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
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const ME = "asha.menon@example.test";
vi.mock("../../apps/ops/src/lib/access.ts", () => ({
  useAccess: () => ({ mayCall: () => true }),
  whoami: () => Promise.resolve({ ok: true, body: { signed_in_as: ME.toUpperCase() } }),
}));
openDialogsAsJsdomCan();
Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

type Movement = Stock["movements"][number];
const START = { ...(STOCK as unknown as Stock), movements: [] };
/** 4:12 pm in India, and a minute on for each movement after it. */
const FIRST = Date.parse("2026-09-24T10:42:00.000Z");

let how: ("ok" | "landed" | "never")[];
let ledger: Movement[];
let keys: string[];
let page: HTMLElement;
let root: Root;
let opened: number;

interface Body {
  readonly consumable_code: string;
  readonly quantity?: number;
  readonly counted?: number;
  readonly from?: string;
  readonly place_id?: string;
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
  return { at, consumable_code, ...of[kind], by, note: null };
}

const KIND_AT: Readonly<Record<string, Kind>> = {
  deliveries: "delivery",
  transfers: "transfer",
  counts: "count",
  "write-offs": "write_off",
};

const stockNow = (): Stock => ({ ...START, movements: ledger.toReversed() });

function api(url: string, init: RequestInit): Promise<Response> {
  const key = new Headers(init.headers).get("Idempotency-Key") ?? "";
  const does = how.shift() ?? "ok";
  if (does === "never") return Promise.reject(new TypeError("lost"));
  if (!keys.includes(key)) {
    const kind = KIND_AT[url.split("/").at(-1) ?? ""] ?? "count";
    ledger.push(rowOf(kind, JSON.parse(init.body as string) as Body, ME));
  }
  keys.push(key);
  if (does === "landed") return Promise.reject(new TypeError("lost"));
  return Promise.resolve(Response.json(stockNow()));
}

beforeEach(() => {
  [how, ledger, keys, opened] = [[], [], [], 0];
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
  client.letGo("/api/stock");
});

/** A form opened anew, on the stock as it is read then. */
function open(kind: Kind): void {
  opened += 1;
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
