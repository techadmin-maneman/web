// What Undo sends for each value the console puts back in a way of its own (docs/decisions/0474-a-value-changes-in-a-step-with-undo.md):
// the row's Change pressed, a value typed, Save, then Undo, and the writes read. Every name and number is made up.

import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CityRecord } from "../../apps/ops/src/cities/CityRecord.tsx";
import { Zones } from "../../apps/ops/src/cities/Zones.tsx";
import { HairProfile } from "../../apps/ops/src/clients/HairProfile.tsx";
import { cities as cityWords } from "../../apps/ops/src/content/cities.ts";
import { clients } from "../../apps/ops/src/content/clients.ts";
import { settings } from "../../apps/ops/src/content/settings.ts";
import { targets as targetWords } from "../../apps/ops/src/content/targets.ts";
import { technicianPay } from "../../apps/ops/src/content/technician-pay.ts";
import { technicians } from "../../apps/ops/src/content/technicians.ts";
import { words } from "../../apps/ops/src/content/words.ts";
import { ConsumableRecord } from "../../apps/ops/src/items/ConsumableRecord.tsx";
import { OwnVisit } from "../../apps/ops/src/prices/AddOnVisits.tsx";
import { PriceRow } from "../../apps/ops/src/prices/PriceRow.tsx";
import { SupplierItems } from "../../apps/ops/src/suppliers/SupplierItems.tsx";
import { TargetsScreen } from "../../apps/ops/src/targets/TargetsScreen.tsx";
import { GradeFromRow } from "../../apps/ops/src/technician-pay/GradeFrom.tsx";
import { GradeRecord } from "../../apps/ops/src/technician-pay/PayForms.tsx";
import { Hours } from "../../apps/ops/src/technicians/TechnicianHours.tsx";
import { WordRecord } from "../../apps/ops/src/words/WordForm.tsx";
import { EDITING } from "../../packages/ui/words.ts";
import { HAIR_PROFILE } from "../../e2e/ops/fixtures/clients.ts";
import { PRICE_ROWS, SERVICE_AREA, SERVICES } from "../../e2e/ops/fixtures/settings.ts";
import { CONSUMABLES } from "../../e2e/ops/fixtures/stock.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { answered } from "./render-hook.ts";

vi.mock("../../apps/ops/src/lib/access.ts", () => ({ useAccess: () => ({ mayCall: () => true }) }));
drawMessages();

const TODAY = "2027-09-16";
const TOMORROW = "2027-09-17";
const LATER = "2027-10-01";

const PAY = {
  ...{ today: TODAY, max_amount: 10_000_000, kinds: ["service"], cities: ["Gurgaon"] },
  grades: [
    { id: "g1", name: "Junior", technicians: 1 },
    { id: "g2", name: "Senior", technicians: 0 },
  ],
  ...{ technicians: [{ id: "t1", name: "Imran Qureshi", grade_id: "g1" }], rate_history: [] },
  rates: [
    { grade_id: "g1", kind: "service", city: null, amount: 45_000, effective_from: LATER },
    { grade_id: "g1", kind: "service", city: null, amount: 40_000, effective_from: "2027-01-01" },
  ],
  grade_history: [{ technician_id: "t1", grade_id: "g2", effective_from: LATER, changed_by: "a", changed_at: "" }],
};
/** What each write is answered with where its test gives nothing else: the row reads its own from what it was drawn with. */
const ANSWERS: readonly (readonly [string, unknown])[] = [
  ["/api/prices", { prices: PRICE_ROWS }],
  ["/api/add-ons/", SERVICES],
  ["/api/technician-pay/", { ...PAY, rates: [], grade_history: [], grades: [], technicians: [] }],
  ["/api/suppliers/", { suppliers: [], consumables: [], gst_rates: [5, 18] }],
  ["/api/consumables/", CONSUMABLES],
  ["/api/technicians/", { days: [] }],
  ["/api/zones/", { zones: ["North", "West"] }],
];

let page: HTMLElement;
let root: Root;
let sent: { readonly path: string; readonly body: unknown }[];
let reply: (path: string) => unknown;

const done = () => Promise.resolve();
const nothing = () => undefined;

beforeEach(() => {
  openDialogsAsJsdomCan();
  sent = [];
  reply = (path) => ANSWERS.find(([start]) => path.startsWith(start))?.[1];
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url, init) => {
      if ((init.method ?? "GET") !== "GET") {
        sent.push({ path: url, body: typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : null });
      }
      return Response.json(reply(url));
    }),
  );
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

async function show(element: ReactElement): Promise<void> {
  await act(async () => {
    root.render(element);
    await answered();
  });
}
const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (each) => each.closest("[hidden]") === null && (each.getAttribute("aria-label") ?? each.textContent) === name,
  );
async function press(name: string): Promise<void> {
  const found = button(name);
  if (found === undefined) throw new Error(`no button "${name}"`);
  await act(async () => {
    found.click();
    await answered();
  });
}
/** The boxes of the step that is open, in order. */
const boxes = () => {
  const forms = [...document.querySelectorAll("form")].filter((each) => each.closest("[hidden]") === null);
  return [
    ...(forms
      .at(-1)
      ?.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input, select, textarea") ?? []),
  ];
};
function type(at: number, value: string): void {
  const box = boxes()[at];
  if (box === undefined) throw new Error(`no box ${String(at)}`);
  act(() => {
    box.focus();
    Reflect.set(Object.getPrototypeOf(box) as object, "value", value, box);
    box.dispatchEvent(new Event(box instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
  act(() => {
    box.blur();
  });
}
/** A row's value changed and saved: each box typed by its place in the step. */
async function change(
  label: string,
  typed: Readonly<Record<number, string>>,
  save: string = EDITING.save,
): Promise<void> {
  await press(`${EDITING.change} ${label}`);
  for (const [at, value] of Object.entries(typed)) type(Number(at), value);
  await press(save);
  expect(document.querySelector("[data-messages]")?.textContent).toContain(EDITING.saved);
}
/** What Undo sends: the writes after it is pressed. */
async function undone(): Promise<typeof sent> {
  const before = sent.length;
  await press("Undo");
  return sent.slice(before);
}
const hasUndo = () => button("Undo") !== undefined;

describe("a price's Undo", () => {
  const price = (valid_from: string, amount: number, in_force = false) => ({
    ...{ item: "service", tier: "standard", gst_percent: 5, valid_from, amount, in_force },
  });
  const row = (prices: readonly object[]) =>
    createElement(PriceRow, {
      ...{ label: "Service visit", item: "service", tier: "standard", today: TODAY, mayChange: true, unpriced: "None" },
      ...{ prices, onSaved: done },
    } as never);
  const day = { item: "service", tier: "standard", valid_from: TOMORROW };

  it("withdraws one from a day that had none", async () => {
    await show(row([price("2027-01-01", 200_000, true)]));
    await change("Service visit", { 0: "2200" });
    expect(await undone()).toEqual([{ path: "/api/prices/withdraw", body: day }]);
  });

  it("sets the one it replaced on that day again", async () => {
    await show(row([price(TOMORROW, 210_000), price("2027-01-01", 200_000, true)]));
    await change("Service visit", { 0: "2200" });
    expect(await undone()).toEqual([{ path: "/api/prices", body: { ...day, amount: 210_000, gst_percent: 5 } }]);
  });

  it("is none for a first, in force today", async () => {
    await show(row([]));
    await change("Service visit", { 0: "2200" });
    expect(sent).toMatchObject([{ body: { valid_from: TODAY } }]);
    expect(hasUndo()).toBe(false);
  });

  it("says why it was refused, by the row's name", async () => {
    await show(row([price("2027-01-01", 200_000, true)]));
    await change("Service visit", { 0: "2200" });
    vi.stubGlobal(
      "fetch",
      contractChecked("ops", () =>
        Response.json({ error: { code: "not_permitted", request_id: "r" } }, { status: 403 }),
      ),
    );
    await press("Undo");
    expect(document.querySelector("[data-messages]")?.textContent).toMatch(/^Service visit: ./);
  });
});

describe("an add-on's own visit's Undo", () => {
  const SERVICE = { kind: "service", tier: "standard", name: "Service visit" };
  const usual = { price: { amount: 50_000, gst_percent: 5, valid_from: "2027-01-01", in_force: true }, minutes: 15 };
  const priceOf = (amount: number) => ({ amount, gst_percent: 5, valid_from: "2027-01-01", in_force: true });
  const row = (own: object | undefined) =>
    createElement(OwnVisit, {
      ...{ addOn: { code: "beard", name: "Beard trim" }, visit: { service: SERVICE, own }, mayChange: true },
      ...{ usual: { ...usual, today: TODAY }, refresh: done },
    } as never);
  const label = () => {
    const pencil = [...document.querySelectorAll("button")].find((each) =>
      each.getAttribute("aria-label")?.startsWith(EDITING.change),
    );
    return (pencil?.getAttribute("aria-label") ?? "").slice(EDITING.change.length + 1);
  };
  const minutes = "/api/add-ons/beard/services/service/standard/minutes";

  it("sends its length alone where that alone changed", async () => {
    await show(row({ prices: [priceOf(60_000)], minutes: 20 }));
    await change(label(), { 3: "25" });
    expect(await undone()).toEqual([{ path: minutes, body: { minutes: 20 } }]);
  });

  it("gives back the usual length, and withdraws its price", async () => {
    await show(row({ prices: [priceOf(60_000)], minutes: null }));
    await change(label(), { 0: "700", 3: "25" });
    const back = await undone();
    expect(back).toMatchObject([
      { path: minutes, body: { minutes: null } },
      { path: "/api/prices/withdraw", body: { tier: "standard", valid_from: TOMORROW } },
    ]);
  });

  it("is none where its price is in force today", async () => {
    await show(row(undefined));
    await change(label(), { 0: "700", 3: "25" });
    expect(hasUndo()).toBe(false);
  });
});

describe("technicians' pay's Undo", () => {
  const rate = { grade_id: "g1", kind: "service", city: null };
  const KIND = technicianPay.kinds.service;
  const grade = () =>
    createElement(GradeRecord, {
      ...{ pay: PAY, grade: PAY.grades[0], city: null, onSaved: nothing, onDeleted: nothing },
    } as never);
  const gradeFrom = () =>
    createElement(GradeFromRow, {
      label: "Pay grade",
      pay: PAY,
      technicianId: "t1",
      mayChange: true,
      onSaved: nothing,
    } as never);

  it("sets a rate changed today back from today", async () => {
    await show(grade());
    await change(KIND, { 0: "500" });
    expect(await undone()).toEqual([
      { path: "/api/technician-pay/rates", body: { ...rate, amount: 40_000, from: TODAY } },
    ]);
  });

  it("sets a rate that was to come that day again, and has none for a later day that had none", async () => {
    await show(grade());
    await change(KIND, { 0: "500", 1: "1 Oct 2027" });
    expect(sent.at(-1)?.body).toEqual({ ...rate, amount: 50_000, from: LATER });
    expect(await undone()).toMatchObject([{ body: { amount: 45_000, from: LATER } }]);
    await change(KIND, { 0: "500", 1: "2 Oct 2027" });
    expect(hasUndo()).toBe(false);
  });

  it("does the same for a technician's grade", async () => {
    await show(gradeFrom());
    await change("Pay grade", { 0: "g2" });
    expect(await undone()).toMatchObject([{ path: "/api/technician-pay/technicians/t1", body: { grade_id: "g1" } }]);
    await change("Pay grade", { 0: "g1", 1: "1 Oct 2027" });
    expect(await undone()).toMatchObject([{ body: { grade_id: "g2", from: LATER } }]);
    await change("Pay grade", { 0: "g2", 1: "2 Oct 2027" });
    expect(hasUndo()).toBe(false);
  });
});

describe("a city's and a zone's Undo", () => {
  const GURGAON = {
    ...{ name: "Gurgaon", state_code: "06", state: "Haryana", zone: "North", served: true, active: true },
    deletable: false,
  };
  const CITIES = {
    ...{ cities: [GURGAON], zones: ["North", "West"], deletable_zones: [], rules: [], rule_names: [], national: {} },
  };
  const city = (over: object) =>
    createElement(CityRecord, {
      ...{ city: { ...GURGAON, ...over }, cities: CITIES, reread: done, onRenamed: nothing, onDeleted: nothing },
    } as never);
  const { deletable: _, ...whole } = GURGAON;

  it("sends the whole city as it was, by the name it has now", async () => {
    reply = (path) => ({ city: { ...whole, sort: 1, name: path.endsWith("Gurgaon") ? "Gurugram" : "Gurgaon" } });
    await show(city({}));
    await change(cityWords.form.name, { 0: "Gurugram" });
    expect(await undone()).toEqual([{ path: "/api/cities/Gurugram", body: whole }]);
  });

  it.each([
    ["was off", { active: false }],
    ["had no code for its state", { state_code: null }],
  ])("is none where the city %s", async (_name, over) => {
    // A city that is off asks what goes with it first, unless nothing does.
    reply = (path) =>
      path.includes("service-area") ? { ...SERVICE_AREA, pincodes: [] } : { city: { ...whole, sort: 1 } };
    await show(city(over));
    await change(cityWords.form.zone, { 0: "West" });
    expect(hasUndo()).toBe(false);
  });

  it("gives a zone its name back, and leaves another one open as it is", async () => {
    await show(createElement(Zones, { cities: CITIES, reread: done } as never));
    await press("North");
    await change(cityWords.zones.name, { 0: "North West" });
    const close = [...document.querySelectorAll("dialog[open] button")].find((each) =>
      each.getAttribute("aria-label")?.startsWith("Close"),
    );
    act(() => {
      (close as HTMLButtonElement | undefined)?.click();
    });
    await press("West");
    await press(`${EDITING.change} ${cityWords.zones.name}`);
    type(0, "Half a name");
    expect(await undone()).toEqual([{ path: "/api/zones/North%20West", body: { name: "North" } }]);
    expect(boxes()[0]?.value).toBe("Half a name");
  });
});

describe("a record sent whole is put back whole", () => {
  it("a supplier's item, its price not set again", async () => {
    const item = {
      ...{ consumable_code: "tape", their_code: "T-1", unit_price: null, gst_percent: 18 },
      ...{ pack_size: 1, minimum_order: 5, lead_time_days: null },
    };
    const supplier = { id: "s1", name: "Made Up Supplies", currency: "INR", items: [item] };
    const consumables = [{ code: "tape", name: "Tape", sku: "roll", sku_size: 1, unit: "roll" }];
    const suppliers = { suppliers: [supplier], consumables, gst_rates: [5, 18] };
    await show(createElement(SupplierItems, { suppliers, supplier, onSaved: nothing } as never));
    const opener = [...page.querySelectorAll("tbody button")][0]?.textContent ?? "";
    await press(opener);
    await change(settings.suppliers.item.rows.lead, { 0: "7" });
    expect(await undone()).toEqual([{ path: "/api/suppliers/s1/items", body: item }]);
  });

  it("a consumable's unit, with the SKU's word", async () => {
    const consumable = {
      ...{ code: "tape", name: "Tape", sku: "roll", sku_size: 10, unit: "strip", kind: "consumable", sku_cost: 5000 },
      ...{ hair_system: null, tool: false },
      ...{ reorder_kit: 1, reorder_store: 1, reorder_central: 1, shelf_life_days: null, retired_from: null },
    };
    const consumables = { consumables: [consumable], max_unit_cost: 10_000_000, today: TODAY };
    await show(
      createElement(ConsumableRecord, { consumable, consumables, onSaved: nothing, onDeleted: nothing } as never),
    );
    await change(settings.consumables.rows.unit, { 0: "sheet" });
    expect(await undone()).toEqual([{ path: "/api/consumables/tape", body: { unit: "strip", sku: "roll" } }]);
  });

  it("a hair profile, over the version just made", async () => {
    const latest = HAIR_PROFILE.latest;
    const JUST_MADE = "e2e00000-0000-4000-8000-0000000000d1";
    reply = () => HAIR_PROFILE;
    await show(createElement(HairProfile, { clientId: "c1" }));
    reply = () => ({ ...HAIR_PROFILE, latest: { ...latest, id: JUST_MADE } });
    await change(clients.profile.rows.skin_and_allergies, { 0: "None known" }, clients.profile.save);
    const [back] = await undone();
    expect(back?.body).toMatchObject({
      based_on: JUST_MADE,
      history: { skin_and_allergies: latest.history.skin_and_allergies },
    });
  });

  it("a technician's hours, each day at its own times", async () => {
    const hours = [
      { weekday: 1, starts: "09:00", ends: "18:00" },
      { weekday: 2, starts: "11:00", ends: "20:00" },
    ];
    const technician = { id: "t1", hours, home: null, radius_km: null };
    await show(createElement(Hours, { technician, onChange: done } as never));
    await press(`${EDITING.change} ${technicians.hours.title}`);
    act(() => {
      boxes()[0]?.click();
    });
    await press(EDITING.save);
    expect(sent.at(-1)?.body).toEqual({ days: [] });
    expect(await undone()).toEqual([{ path: "/api/technicians/t1/hours", body: { days: hours } }]);
  });
});

it("puts back the wording in force, not the earlier one its box opened with", async () => {
  const word = {
    ...{ key: "site:home/title", surface: "site", group: "Home", where: "title", reviewed: false, on_site: true },
    ...{ text: "First words", now: "Words in force", longest: 200, changed: null },
  };
  const earlier = {
    id: "e2e00000-0000-4000-8000-0000000000d2",
    text: "Earlier words",
    set_at: "2027-09-01T06:00:00Z",
    set_by: "karan@example.com",
  };
  reply = (path) => (path.includes("history") ? { versions: [earlier] } : { word });
  await show(createElement(WordRecord, { word, onSaved: nothing } as never));
  await press(words.versions.useLabel("Wed 1 Sep 2027"));
  await press(EDITING.save);
  expect(sent).toMatchObject([{ body: { text: "Earlier words" } }]);
  expect(await undone()).toEqual([{ path: "/api/words", body: { key: word.key, text: "Words in force" } }]);
});

it("removes a target that was not set before", async () => {
  const [measure = ""] = Object.keys(targetWords.measures);
  const list = {
    ...{ month: "2027-09", first_month: "2027-08", last_month: "2027-10", cities: ["Gurgaon"], measures: [measure] },
    targets: [],
  };
  reply = (path) => (path.includes("progress") ? { month: "2027-09", progress: [] } : list);
  await show(createElement(TargetsScreen));
  await change(targetWords.measures[measure as keyof typeof targetWords.measures], { 0: "40" });
  expect(await undone()).toEqual([
    { path: "/api/targets/remove", body: { month: "2027-09", city: "Gurgaon", measure } },
  ]);
});
