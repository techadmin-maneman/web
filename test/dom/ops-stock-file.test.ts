// Upload movements (apps/ops/src/stock/UploadMovements.tsx, upload-run.ts): a file asks before its rows are recorded, and
// one whose answer was lost goes on from the request that was, so each row is recorded once; what is said of it stands
// beside another file, or none, by whether that begins as it did. The API here keeps each request's key, as ours does.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Stock } from "../../apps/ops/src/api.ts";
import { stock as copy } from "../../apps/ops/src/content/stock.ts";
import { UploadMovements } from "../../apps/ops/src/stock/UploadMovements.tsx";
import { QuestionPlace } from "../../packages/ui/question-place.ts";
import { QuestionDrawer } from "../../packages/ui/QuestionDrawer.tsx";
import { forgetSaid, hearSaid, saidNow } from "../../packages/ui/say.ts";
import { DISMISS, files } from "../../packages/ui/words.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";
import { seeded } from "./seeded.ts";

vi.mock("../../apps/ops/src/lib/access.ts", () => ({ useAccess: () => ({ mayCall: () => true }) }));
openDialogsAsJsdomCan();
Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const words = copy.upload;
const place = (id: string, name: string, kind: string) => ({ id, name, kind, city: null, active: true });
const TAPE = { code: "tape", name: "Tape strips", unit: "strip", sku: "strip", sku_size: 1, hair_system: false };
const holding = { consumable_code: "tape", place_id: "central", quantity: 100 };
const STOCK = {
  consumables: [TAPE],
  places: [place("central", "Warehouse", "warehouse"), place("store", "North stockroom", "stockroom")],
  other_places: [],
  holdings: [holding],
  recordable_places: null,
  max_quantity: 100_000,
} as unknown as Stock;
const holds = (quantity: number): Stock => ({ ...STOCK, holdings: [{ ...holding, quantity }] }) as unknown as Stock;

const HEAD = "Movement,Place ID,Item code,Quantity,Expires,Note";
/** `many` counts of tape, each of its own figure: rows 2 and on. */
const counts = (many: number, from = 1, expires = "2027-03-31") =>
  Array.from({ length: many }, (_, at) => `count,central,tape,${String(from + at)},${expires},`);

type How = "ok" | "landed" | "never" | "unavailable" | { readonly refusedAt: number };
let plan: How[];
let requests: number;
let recorded: string[];
let keys: Set<string>;
let page: HTMLDivElement;
let root: Root;

function api(_url: string, init: RequestInit): Promise<Response> {
  const { movements } = JSON.parse(init.body as string) as { movements: readonly unknown[] };
  const key = new Headers(init.headers).get("Idempotency-Key") ?? "";
  const how = plan.shift() ?? "ok";
  requests += 1;
  const refusal = Response.json({ error: { code: "unavailable", request_id: "r" } }, { status: 503 });
  if (how === "unavailable") return Promise.resolve(refusal);
  if (how === "never") return Promise.reject(new TypeError("lost"));
  const kept = typeof how === "object" ? movements.slice(0, how.refusedAt) : movements;
  if (!keys.has(key)) recorded.push(...kept.map((each) => JSON.stringify(each)));
  keys.add(key);
  if (how === "landed") return Promise.reject(new TypeError("lost"));
  const refused = typeof how === "object" ? { index: how.refusedAt, fields: ["quantity.held"] } : null;
  return Promise.resolve(Response.json({ recorded: kept.length, refused }, { status: 201 }));
}

beforeEach(() => {
  forgetSaid();
  hearSaid();
  [plan, requests, recorded, keys] = [[], 0, [], new Set()];
  vi.stubGlobal("fetch", contractChecked("ops", api));
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  draw(STOCK);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function draw(stock: Stock): void {
  const drawn = createElement(UploadMovements, { stock, onRecorded: () => undefined });
  act(() => {
    root.render(createElement(QuestionPlace, { value: QuestionDrawer }, drawn));
  });
}

const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (at) => (at.textContent === name || at.getAttribute("aria-label") === name) && at.closest("[hidden]") === null,
  );
const press = async (name: string) => {
  const at = button(name);
  if (at === undefined) throw new Error(`no button "${name}"`);
  await act(async () => {
    at.click();
    await answered();
  });
};
const choose = async (...rows: string[]) => {
  const box = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (box === null) throw new Error("no file box");
  const file = new File([[HEAD, ...rows].join("\n")], "stock.csv", { type: "text/csv" });
  Object.defineProperty(box, "files", { value: [file], configurable: true });
  await act(async () => {
    box.dispatchEvent(new Event("change", { bubbles: true }));
    await answered();
  });
};
const question = () => document.querySelector("[data-question] h3")?.textContent ?? null;
const says = (line: string) =>
  [...document.querySelectorAll('dialog [role="alert"]')].some((at) => at.textContent === line);
const said = () => document.querySelector("dialog")?.textContent ?? "";
/** Asks, and says Yes. */
const record = async (many: number) => {
  await press(words.submit(many));
  expect(question()).toBe(`${words.submit(many)}?`);
  // The question's own button: the foot's has stepped aside for it.
  const [, yes] = document.querySelectorAll<HTMLButtonElement>('dialog [role="group"][aria-labelledby] button');
  await act(async () => {
    yes?.click();
    await answered();
  });
};
const closeDrawer = () => press(DISMISS.cancel);
const each = (rows: number) => new Set(recorded).size === rows && recorded.length === rows;

it("asks before anything is recorded, and No or another file sends nothing", async () => {
  await press(words.title);
  await choose(...counts(3));
  await press(words.submit(3));
  expect(question()).toBe("Record 3 movements?");
  await press(DISMISS.cancel);
  expect(question()).toBeNull();
  await press(words.submit(3));
  await press(files.remove);
  expect(question()).toBeNull();
  expect(requests).toBe(0);
  await choose(...counts(3));
  await record(3);
  expect(each(3)).toBe(true);
  expect(document.querySelector("dialog")).toBeNull();
});

it.each(["landed", "never", "unavailable"] as const)(
  "goes on from the request that was lost, %s, and records each row once",
  async (how) => {
    plan = ["ok", how];
    await press(words.title);
    await choose(...counts(60));
    await record(60);
    expect(question()).toBeNull();
    expect(says(words.unsure(26, 51))).toBe(true);
    await record(35);
    expect(each(60)).toBe(true);
    expect(saidNow()?.words).toBe(words.done(60));
  },
);

it("keeps its place where the same movements are chosen again, their days written another way", async () => {
  plan = ["ok", "landed"];
  await press(words.title);
  await choose(...counts(60));
  await record(60);
  await choose(...counts(60, 1, "31/03/2027"));
  expect(says(words.unsure(26, 51))).toBe(true);
  await record(35);
  expect(each(60)).toBe(true);
});

it("starts another file at its first row", async () => {
  plan = ["landed"];
  await press(words.title);
  await choose(...counts(20));
  await record(20);
  await choose(...counts(5, 500));
  expect(says(words.unsure(null, 21))).toBe(false);
  await record(5);
  expect(recorded).toHaveLength(25);
});

it("lost twice, holds the same place", async () => {
  plan = ["landed", "never"];
  await press(words.title);
  await choose(...counts(20));
  await record(20);
  await record(20);
  expect(says(words.unsure(null, 21))).toBe(true);
  await record(20);
  expect(each(20)).toBe(true);
});

it("says what to do in the drawer opened again, whole for the same file, and nothing for one unlike it", async () => {
  plan = ["ok", "landed"];
  await press(words.title);
  await choose(...counts(60));
  await record(60);
  await closeDrawer();
  await press(words.title);
  expect(said()).toContain(words.unsure(26, 51));
  await choose(...counts(5, 500));
  expect(said()).not.toContain(words.look);
  await choose(...counts(60));
  expect(says(words.unsure(26, 51))).toBe(true);
  // The rows found in Latest movements deleted, the rest go.
  await choose(...counts(10, 51));
  await record(10);
  expect(each(60)).toBe(true);
  await press(words.title);
  expect(said()).not.toContain(words.look);
});

it("records none twice where the rows that may have landed are left in", async () => {
  plan = ["ok", "landed"];
  await press(words.title);
  await choose(...counts(60));
  await record(60);
  await closeDrawer();
  await press(words.title);
  await choose(...counts(35, 26));
  await record(35);
  expect(each(60)).toBe(true);
});

const lost = (many: number) => `write_off,central,tape,${String(many)},,Torn`;

it("says it beside a row refused as held: whole where the file begins with what landed, else what to do alone", async () => {
  plan = ["ok", "never"];
  await press(words.title);
  await choose(lost(90), ...counts(24), ...counts(5, 100));
  await record(30);
  await closeDrawer();
  draw(holds(10));
  await press(words.title);
  await choose(lost(90), ...counts(24), ...counts(5, 100));
  expect(said()).toContain(words.whys.held);
  expect(says(words.unsure(26, 31))).toBe(true);
  await choose(lost(80));
  expect(says(words.look)).toBe(true);
  expect(says(words.unsure(26, 31))).toBe(false);
});

it("names what landed over the whole file where a row is refused after it went on", async () => {
  plan = ["ok", "landed"];
  await press(words.title);
  await choose(...counts(60));
  await record(60);
  plan = ["ok", { refusedAt: 3 }];
  await record(35);
  expect(says(words.stopped(53, 55, words.whys.held))).toBe(true);
  expect(button(words.submit(0))).toBeDefined();
});

it("sends nothing a day after the request that was lost, and lets the file go", async () => {
  plan = ["ok", "landed"];
  await press(words.title);
  await choose(...counts(60));
  await record(60);
  const sent = requests;
  vi.useFakeTimers({ now: Date.now() + 23 * 60 * 60 * 1000, toFake: ["Date"] });
  await press(words.submit(35));
  expect(question()).toBeNull();
  expect(requests).toBe(sent);
  expect(button(words.submit(0))).toBeDefined();
  expect(says(words.unsure(26, 51))).toBe(true);
});

it.each(Array.from({ length: 40 }, (_, seed) => seed))(
  "records each row of a file once, whatever is lost and however it goes on: seed %i",
  async (seed) => {
    const one = seeded(seed);
    const all = one([1, 25, 26, 50, 60, 80] as const);
    /** The file in the box: its first row, and how many of its rows are recorded for sure. */
    let first = 1;
    let sure = 0;
    await press(words.title);
    await choose(...counts(all));
    for (let step = 0; step < 30 && recorded.length < all + 1; step += 1) {
      const many = all - first + 1;
      const left = many - sure;
      const asked = Math.ceil(left / 25);
      // Every request answered but the last of those planned; past the sixth press, all are.
      const good = one([0, 0, 1, 2] as const);
      const isLost = step < 6 && good < asked;
      plan = [
        ...Array.from({ length: good }, () => "ok" as const),
        ...(isLost ? [one(["landed", "never", "unavailable"] as const)] : []),
      ];
      await record(left);
      const at = `press ${String(step)} of ${String(all)}`;
      expect(new Set(recorded).size, at).toBe(recorded.length);
      if (!isLost) break;
      sure += good * 25;
      expect(says(words.unsure(sure === 0 ? null : sure + 1, Math.min(sure + 25, many) + 1)), at).toBe(true);
      const then = one(["press again", "same file", "opened again"] as const);
      if (then === "same file") await choose(...counts(many, first, "31/03/2027"));
      if (then === "opened again") {
        await closeDrawer();
        await press(words.title);
        // As the line says: the rows found in Latest movements are deleted from the file.
        [first, sure] = [recorded.length + 1, 0];
        if (first > all) break;
        await choose(...counts(all - first + 1, first));
      }
    }
    expect(each(all)).toBe(true);
  },
);
