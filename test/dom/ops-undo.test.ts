// What Undo sends for each value the console puts back in a way of its own (docs/decisions/0477-a-value-changes-in-a-step-with-undo.md):
// the row's Change pressed, a value typed, Save, then Undo, and the writes read. Every name and number is made up.

import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { putBack, saveFresh } from "../../apps/ops/src/api.ts";
import { CitiesScreen } from "../../apps/ops/src/cities/CitiesScreen.tsx";
import { CityRecord } from "../../apps/ops/src/cities/CityRecord.tsx";
import { Zones } from "../../apps/ops/src/cities/Zones.tsx";
import { HairProfile } from "../../apps/ops/src/clients/HairProfile.tsx";
import { LostReason } from "../../apps/ops/src/clients/LostReason.tsx";
import { cities as cityWords } from "../../apps/ops/src/content/cities.ts";
import { clients } from "../../apps/ops/src/content/clients.ts";
import { packagesCopy } from "../../apps/ops/src/content/packages.ts";
import { purchasing } from "../../apps/ops/src/content/purchasing.ts";
import { settings } from "../../apps/ops/src/content/settings.ts";
import { targets as targetWords } from "../../apps/ops/src/content/targets.ts";
import { technicians } from "../../apps/ops/src/content/technicians.ts";
import { words } from "../../apps/ops/src/content/words.ts";
import { ConsumableRecord } from "../../apps/ops/src/items/ConsumableRecord.tsx";
import { OwnVisit } from "../../apps/ops/src/prices/AddOnVisits.tsx";
import { PriceRow } from "../../apps/ops/src/prices/PriceRow.tsx";
import { ListEditor } from "../../apps/ops/src/settings/ListEditor.tsx";
import { QcPoints } from "../../apps/ops/src/settings/QcPoints.tsx";
import { RuleRows } from "../../apps/ops/src/settings/RuleFields.tsx";
import { settingsApi } from "../../apps/ops/src/settings/settings-api.ts";
import { SupplierItems } from "../../apps/ops/src/suppliers/SupplierItems.tsx";
import { TargetsScreen } from "../../apps/ops/src/targets/TargetsScreen.tsx";
import { GradeFromRow } from "../../apps/ops/src/technician-pay/GradeFrom.tsx";
import { GradeRecord } from "../../apps/ops/src/technician-pay/PayForms.tsx";
import { Hours } from "../../apps/ops/src/technicians/TechnicianHours.tsx";
import { WordRecord } from "../../apps/ops/src/words/WordForm.tsx";
import { oneUndo } from "../../packages/ui/one-undo.ts";
import { undoBegun } from "../../packages/ui/undo-out.ts";
import { EDITING, review } from "../../packages/ui/words.ts";
import { plainDay } from "../../packages/web-kit/plain-date.ts";
import { HAIR_PROFILE } from "../../e2e/ops/fixtures/clients.ts";
import { PRICE_ROWS, QC_POINTS, SERVICE_AREA, SERVICES } from "../../e2e/ops/fixtures/settings.ts";
import { CONSUMABLES } from "../../e2e/ops/fixtures/stock.ts";
import { UNCONFIRMED } from "../../apps/ops/src/content/common.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { answered } from "./render-hook.ts";

vi.mock("../../apps/ops/src/lib/access.ts", () => ({ useAccess: () => ({ mayCall: () => true }) }));
drawMessages(oneUndo(putBack, saveFresh));

const TODAY = "2027-09-16";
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
      const answer = reply(url);
      return answer instanceof Response ? answer : Response.json(answer);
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
const refused = (code: string, fields: readonly string[] = []) =>
  Response.json({ error: { code, request_id: "r", fields } }, { status: code === "not_found" ? 404 : 400 });
/** What Undo sends: the writes after it is pressed, which begin in the press's own turn or would keep an older key. */
async function undone(together = 1): Promise<typeof sent> {
  const before = sent.length;
  let atOnce = 0;
  await act(async () => {
    button("Undo")?.click();
    atOnce = sent.length - before;
    await answered();
  });
  expect(atOnce).toBe(together);
  return sent.slice(before);
}
/** An act that sends its record whole: nothing goes until an Undo has ended, then once. */
async function waitsForUndo(act_: string): Promise<void> {
  let end: () => void = nothing;
  act(() => {
    end = undoBegun();
  });
  try {
    await press(act_);
    expect(sent).toEqual([]);
  } finally {
    act(end);
  }
  await press(act_);
  expect(sent).toHaveLength(1);
}
const hasUndo = () => button("Undo") !== undefined;

describe("the Undo of a figure that holds from a day", () => {
  const price = { item: "service", tier: "standard", gst_percent: 5, valid_from: "2027-01-01", amount: 200_000 };
  const priceRow = {
    ...{ label: "Service visit", item: "service", tier: "standard", today: TODAY, mayChange: true, unpriced: "None" },
    ...{ prices: [{ ...price, in_force: true }], onSaved: done },
  };
  const SERVICE = { kind: "service", tier: "standard", name: "Service visit" };
  const ownVisit = {
    ...{ addOn: { code: "beard", name: "Beard trim" }, visit: { service: SERVICE, own: undefined }, mayChange: true },
    ...{ usual: { price: { ...price, in_force: true }, minutes: 15, today: TODAY }, refresh: done },
  };
  const grade = { pay: PAY, grade: PAY.grades[0], city: null, onSaved: nothing, onDeleted: nothing };
  const gradeFrom = { label: "Pay grade", pay: PAY, technicianId: "t1", mayChange: true, onSaved: nothing };

  const SENIOR = "6f1c2a34-0b7d-4c1e-9a55-3f2b8d7e6a10";
  const day = { item: "service", tier: "standard", valid_from: "2027-09-17" };
  const holds = { amount: 220_000, gst_percent: 5 };
  const rate = { grade_id: "g1", city: null, kind: "service", from: TODAY };
  const colleagues = { amount: 210_000, gst_percent: 5 };
  const back = { ...day, ...colleagues, was_valid_from: day.valid_from, was_holds: holds };
  const priceIs = createElement(PriceRow, priceRow as never);
  const rateIs = createElement(GradeRecord, grade as never);
  const gradeIs = createElement(GradeFromRow, gradeFrom as never);

  it.each([
    ["a price typed with a comma is withdrawn", priceIs, "2,200", null, ["/api/prices/withdraw", { ...day, holds }]],
    ["a price it wrote over is set again", priceIs, "2200", colleagues, ["/api/prices/correct", back]],
    ["a price that wrote over itself has none", priceIs, "2200", holds, null],
    [
      "a rate goes back",
      rateIs,
      "500",
      { was: 41_000, on_day: true },
      ["/api/technician-pay/rates", { ...rate, amount: 41_000 }],
    ],
    [
      "a rate goes back to none",
      rateIs,
      "500",
      { was: null, on_day: false },
      ["/api/technician-pay/rates", { ...rate, amount: null }],
    ],
    ["a rate that wrote over itself has none", rateIs, "500", { was: 50_000, on_day: true }, null],
    [
      "a grade goes back",
      gradeIs,
      "g2",
      { was: SENIOR, on_day: false },
      ["/api/technician-pay/technicians/t1", { grade_id: SENIOR, from: TODAY }],
    ],
    [
      "a first price of a service's own, from today, has none",
      createElement(OwnVisit, ownVisit as never),
      "700",
      null,
      null,
    ],
  ] as const)("%s", async (_name, element, typed, replaced, undoes) => {
    const plain = reply;
    reply = (path) => {
      const isDated = path === "/api/prices" || path.startsWith("/api/technician-pay/");
      if (path === "/api/prices/withdraw") return { prices: PRICE_ROWS, undo: { ...day, ...holds } };
      if (path.startsWith("/api/prices/")) return { prices: PRICE_ROWS };
      return isDated ? { ...(plain(path) as object), replaced } : plain(path);
    };
    await show(element);
    // A grade's own name stands above its rates.
    const pencils = [...page.querySelectorAll(`button[aria-label^="${EDITING.change} "]`)];
    const label = pencils.at(-1)?.getAttribute("aria-label") ?? "";
    await change(label.slice(EDITING.change.length + 1), { 0: typed });
    expect(sent).toHaveLength(1);
    expect(hasUndo()).toBe(undoes !== null);
    if (undoes !== null) expect(await undone()).toEqual([{ path: undoes[0], body: undoes[1] }]);
  });

  it.each([
    ["set again or withdrawn by a colleague since", null, "not_found", [], packagesCopy.price.changed],
    ["in force since midnight", null, "invalid_request", ["valid_from"], packagesCopy.price.notWithdrawn.valid_from],
    [
      "that wrote over a colleague's, in force since midnight",
      colleagues,
      "invalid_request",
      ["was_valid_from"],
      packagesCopy.price.notWithdrawn.valid_from,
    ],
  ])("says by its name why a price %s stands", async (_name, replaced, code, fields, why) => {
    reply = (path) => (path === "/api/prices" ? { prices: PRICE_ROWS, replaced } : refused(code, fields));
    await show(priceIs);
    await change("Service visit", { 0: "2200" });
    await undone();
    expect(document.querySelector("[data-messages]")?.textContent).toContain(`Service visit: ${why}`);
  });

  describe("on an add-on's own visit", () => {
    const minutes = "/api/add-ons/beard/services/service/standard/minutes";
    const item = "add_on:beard:service";
    const own = { ...price, item, in_force: true };
    const toCome = { ...own, amount: 230_000, valid_from: LATER, in_force: false };
    const withdrawn = { item, tier: "standard", valid_from: "2027-09-17", holds };
    const setTo = async (prices: readonly object[] | null, typed: Readonly<Record<number, string>>) => {
      const visit = { service: SERVICE, own: prices === null ? undefined : { prices, minutes: 20 } };
      await show(createElement(OwnVisit, { ...ownVisit, visit } as never));
      const label = page.querySelector(`button[aria-label^="${EDITING.change} "]`)?.getAttribute("aria-label") ?? "";
      await change(label.slice(EDITING.change.length + 1), typed);
    };

    it.each([
      ["none of its own", null, null],
      ["its own, a price to come left as it is", [toCome, own], 20],
    ])("a length alone goes back to %s", async (_name, prices, was) => {
      await setTo(prices, { 3: "25" });
      expect(sent).toEqual([{ path: minutes, body: { minutes: 25 } }]);
      expect(await undone()).toEqual([{ path: minutes, body: { minutes: was } }]);
    });

    it("both go back at once, and why the price stands is said though the length is back", async () => {
      reply = (path) => {
        if (path === "/api/prices") return { prices: PRICE_ROWS, replaced: null };
        return path === "/api/prices/withdraw" ? refused("not_found") : SERVICES;
      };
      await setTo([own], { 0: "2200", 3: "25" });
      expect(sent).toHaveLength(2);
      expect(await undone(2)).toEqual([
        { path: "/api/prices/withdraw", body: withdrawn },
        { path: minutes, body: { minutes: 20 } },
      ]);
      expect(document.querySelector("[data-messages]")?.textContent).toContain(packagesCopy.price.changed);
    });

    it("has none where its price, in force since today, cannot be taken back", async () => {
      reply = (path) => (path === "/api/prices" ? { prices: PRICE_ROWS, replaced: null } : SERVICES);
      await setTo(null, { 0: "700", 3: "25" });
      expect([sent.length, hasUndo()]).toEqual([2, false]);
    });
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
      ...{ city: { ...GURGAON, ...over }, cities: CITIES, reread: done, onKept: nothing, onDeleted: nothing },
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

  it("puts back what its box opened with, though the list was read with the new value before a second save", async () => {
    reply = () => ({ city: { ...whole, sort: 1, zone: "West" } });
    await show(city({}));
    await press(`${EDITING.change} ${cityWords.form.zone}`);
    type(0, "West");
    await show(city({ zone: "West" }));
    await press(EDITING.save);
    expect(await undone()).toEqual([{ path: "/api/cities/Gurgaon", body: whole }]);
  });

  it("waits for an Undo before the question of a city switched off sends the city whole", async () => {
    const pincodes = [{ ...SERVICE_AREA.pincodes[0], city: "Gurgaon", served: true }];
    reply = (path) => {
      if (path.includes("stop-impact")) return { visits: 0, clients: 0 };
      if (path.includes("launches")) return { launches: [] };
      return path.includes("service-area") ? { ...SERVICE_AREA, pincodes } : { city: { ...whole, sort: 1 } };
    };
    await show(city({}));
    await press(`${EDITING.change} ${cityWords.form.active}`);
    type(0, "no");
    await press(EDITING.save);
    await waitsForUndo(review.send);
  });

  it("gives a zone its name back, and opens no drawer to do it", async () => {
    await show(createElement(Zones, { cities: CITIES, reread: done } as never));
    await press("North");
    await change(cityWords.zones.name, { 0: "North West" });
    await show(createElement(Zones, { cities: { ...CITIES, zones: ["North West", "West"] }, reread: done } as never));
    expect(hasUndo()).toBe(true);
    const close = [...document.querySelectorAll("dialog[open] button")].find((each) =>
      each.getAttribute("aria-label")?.startsWith("Close"),
    );
    act(() => {
      (close as HTMLButtonElement | undefined)?.click();
    });
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(await undone()).toEqual([{ path: "/api/zones/North%20West", body: { name: "North" } }]);
    expect(document.querySelector("dialog[open]")).toBeNull();
  });
});

describe("a record sent whole is put back whole", () => {
  it("a supplier's item, a figure that was not set included", async () => {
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
    await change(settings.suppliers.item.rows.pack, { 0: "12" });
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

  it("a hair profile whose save got no answer is said to be unconfirmed, never to have failed", async () => {
    reply = () => HAIR_PROFILE;
    await show(createElement(HairProfile, { clientId: "c1" }));
    reply = () => {
      throw new TypeError("lost");
    };
    await press(`${EDITING.change} ${clients.profile.rows.skin_and_allergies}`);
    type(0, "None known");
    await press(clients.profile.save);
    expect(sent).toHaveLength(1);
    expect(document.body.textContent).toContain(UNCONFIRMED);
    expect(document.body.textContent).not.toContain(clients.profile.failed);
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

describe("an act of a list or a rule that sends it whole waits for an Undo", () => {
  const JOB = settings.jobSheet;
  it.each([JOB.down("Glue"), JOB.up("Tape"), JOB.remove("Glue"), JOB.putBack("Clips")])("%s", async (name) => {
    const items = ["Glue", "Tape"].map((label) => ({ code: label, label }));
    const list = { items, retired: [{ code: "Clips", label: "Clips" }], set_by: null, set_at: null };
    const send = (next: unknown) => {
      sent.push({ path: "list", body: next });
      return Promise.resolve({ ok: true, body: {} });
    };
    const given = {
      id: "reasons",
      title: "Reasons",
      addLabel: "Add",
      itemLabel: String,
      list,
      most: 12,
      longest: 80,
      send,
    };
    await show(createElement(ListEditor, { ...given, onSaved: nothing } as never));
    await waitsForUndo(name);
  });

  it("another key of a rule", async () => {
    const bounds = { min: 1, max: 1000, unit: "rupees", bounds: {} };
    const rule = { name: "po_rupees_to_one", kind: "number", keys: "open", value: { USD: 84 }, default: {}, ...bounds };
    vi.spyOn(settingsApi, "setSetting").mockImplementation((path, body) => {
      sent.push({ path, body });
      return Promise.resolve({ ok: true, body: rule } as never);
    });
    await show(createElement(RuleRows, { rule, mayChange: true, onSaved: nothing } as never));
    type(0, "EUR");
    type(1, "90");
    await waitsForUndo(settings.rules.add);
    expect(sent).toEqual([{ path: rule.name, body: { USD: 84, EUR: 90 } }]);
  });
});

it("a rule in rupees has Rs. in its box, takes a comma, and goes back whole, its other keys with it", async () => {
  const bounds = { min: 1, max: 10_000, unit: "rupees", bounds: {} };
  const value = { USD: 84, EUR: 90 };
  const rule = { name: "po_rupees_to_one", kind: "number", keys: "open", value, default: {}, ...bounds };
  vi.spyOn(settingsApi, "setSetting").mockImplementation((path, body) => {
    sent.push({ path, body });
    return Promise.resolve({ ok: true, body: rule } as never);
  });
  await show(createElement(RuleRows, { rule, mayChange: true, onSaved: nothing } as never));
  await press(`${EDITING.change} USD`);
  const form = boxes()[0]?.closest("form");
  expect([form?.textContent.includes("Rs."), form?.textContent.includes("rupees")]).toEqual([true, false]);
  type(0, "1,200");
  await press(EDITING.save);
  expect(sent).toEqual([{ path: rule.name, body: { ...value, USD: 1200 } }]);
  expect(await undone()).toEqual([{ path: rule.name, body: value }]);
});

describe("why a client is not going ahead", () => {
  const visit = { id: "v1", type: "consultation", lost_reason: null, going_ahead: null };
  const reasons = [{ code: "price", label: "The price" }];
  const [undoneTo, closed] = [vi.fn(done), vi.fn()];
  const lost = createElement(LostReason, {
    visit,
    reasons,
    onUndone: undoneTo,
    onClose: closed,
  } as never);
  const path = "/api/visits/v1/lost-reason";

  it("is sent on Save alone, and Undo gives back that none was said", async () => {
    reply = () => ({ lost_reason: "price" });
    await show(lost);
    type(0, "price");
    expect(sent).toEqual([]);
    await press(EDITING.save);
    expect([sent, closed.mock.calls]).toEqual([[{ path, body: { lost_reason: "price" } }], [[true]]]);
    expect(await undone()).toEqual([{ path, body: { lost_reason: null } }]);
    expect(undoneTo).toHaveBeenCalledOnce();
  });

  it("goes under a new key for another reason, and under its own for the same one again", async () => {
    const keys: (string | null)[] = [];
    vi.stubGlobal(
      "fetch",
      contractChecked("ops", (_url, init) => {
        keys.push(new Headers(init.headers).get("Idempotency-Key"));
        return Promise.reject(new TypeError("lost"));
      }),
    );
    await show(
      createElement(LostReason, {
        visit: { ...visit },
        reasons: [...reasons, { code: "far", label: "Too far" }],
        onUndone: done,
        onClose: closed,
      } as never),
    );
    for (const reason of ["price", "price", "far", "price"]) {
      type(0, reason);
      await press(EDITING.save);
    }
    const [first, again, , last] = keys;
    expect([keys.length, again === first, last === first]).toEqual([4, true, false]);
  });

  it("goes back to the reason last kept, and takes the one before it, where the visit was not read again since", async () => {
    const [far, price] = [{ code: "far", label: "Too far" }, reasons[0]];
    const panel = () =>
      createElement(LostReason, {
        visit: { ...visit, lost_reason: price },
        ...{ reasons: [price, far], onUndone: undoneTo, onClose: closed },
      } as never);
    const unread = panel();
    const again = async (code: string) => {
      await show(createElement("i"));
      await show(unread);
      type(0, code);
      sent.length = 0;
      await press(EDITING.save);
      return sent.map(({ body }) => body);
    };
    reply = () => ({ lost_reason: "far" });
    expect(await again("far")).toEqual([{ lost_reason: "far" }]);
    expect(await again("price")).toEqual([{ lost_reason: "price" }]);
    expect(await undone()).toEqual([{ path, body: { lost_reason: "far" } }]);
    // Read again, the visit's own word stands.
    await show(createElement("i"));
    await show(panel());
    expect(document.querySelector("select")?.value).toBe("price");
  });

  it("closes on Save with nothing chosen, and says by its name why an Undo was refused", async () => {
    reply = () => ({ lost_reason: "price" });
    await show(lost);
    await press(EDITING.save);
    expect([sent, closed.mock.calls.at(-1)]).toEqual([[], [false]]);
    type(0, "price");
    await press(EDITING.save);
    reply = () => refused("not_found");
    await undone();
    const copy = clients.visits.lostReason;
    expect(document.querySelector("[data-messages]")?.textContent).toContain(`${copy.label}: ${copy.errors.not_found}`);
  });
});

describe("a record sent whole from a list that reads itself, whose every read fails since", () => {
  const RADIUS = cityWords.rules.names.checkin_radius_m;
  const listed = {
    ...{ name: "Gurgaon", state_code: "06", state: "Haryana", zone: "North", served: true, active: true, sort: 1 },
    ...{ technicians: 2, active_clients: 3, deletable: false },
  };
  const LIST = {
    ...{ cities: [listed], zones: ["North", "West"], deletable_zones: [], registrations: [], prices: [], today: TODAY },
    rules: [{ city: "Gurgaon", rule: "checkin_radius_m", value: 500 }],
    ...{ rule_names: ["checkin_radius_m"], national: { checkin_radius_m: 200, reminder_hour: 18 } },
  };
  const cityAnswer = () => {
    const { technicians: _t, active_clients: _c, deletable: _d, ...city } = listed;
    const last = sent.at(-1)?.body;
    return { city: { ...city, ...(last !== null && typeof last === "object" ? last : {}) } };
  };
  /** The reads the page opens with are answered; none after them. */
  async function openThenLose(element: ReactElement, list: unknown, kept: () => unknown): Promise<void> {
    let isLost = false;
    vi.stubGlobal(
      "fetch",
      contractChecked("ops", (url, init) => {
        if ((init.method ?? "GET") === "GET") {
          return isLost ? Promise.reject(new TypeError("lost")) : Response.json(list);
        }
        sent.push({ path: url, body: typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : null });
        return init.method === "DELETE" ? new Response(null, { status: 204 }) : Response.json(kept());
      }),
    );
    await show(element);
    isLost = true;
  }

  it("a city sends the zone it was just given with its next change, and what was put back after an Undo", async () => {
    await openThenLose(createElement(CitiesScreen), LIST, cityAnswer);
    await press(cityWords.list.open("Gurgaon"));
    await change(cityWords.form.zone, { 0: "West" });
    await change(cityWords.form.state, { 0: "Delhi" });
    expect(sent.at(-1)?.body).toMatchObject({ zone: "West", state: "Delhi" });
    expect((await undone())[0]?.body).toMatchObject({ zone: "West", state: "Haryana" });
    await change(cityWords.form.stateCode, { 0: "07" });
    expect(sent.at(-1)?.body).toMatchObject({ zone: "West", state: "Haryana", state_code: "07" });
  });

  it("a city renamed keeps its own figure, and an Undo of that figure never takes it away", async () => {
    let name = "Gurgaon";
    await openThenLose(createElement(CitiesScreen), LIST, () => {
      const last = sent.at(-1);
      if (last?.path.includes("/rules/") === true) return { city: name, rule: "checkin_radius_m", value: 300 };
      const answer = cityAnswer();
      name = answer.city.name;
      return answer;
    });
    await press(cityWords.list.open("Gurgaon"));
    const own = () => document.querySelector("dialog[open]")?.textContent.includes("500 metres");
    expect(own()).toBe(true);
    await change(cityWords.form.name, { 0: "Gurugram" });
    expect(own()).toBe(true);
    await undone();
    expect(own()).toBe(true);
    await change(cityWords.form.name, { 0: "Gurugram" });
    await change(RADIUS, { 0: "300" });
    expect(await undone()).toEqual([{ path: "/api/cities/Gurugram/rules/checkin_radius_m", body: { value: 500 } }]);
  });

  it("an arrival check sends the name it was just given", async () => {
    const copy = purchasing.points;
    await openThenLose(createElement(QcPoints), QC_POINTS, () => ({
      ...{ ...QC_POINTS.points[1], id: "q-knots" },
      ...(sent.at(-1)?.body as object),
    }));
    await press("Knot bleaching");
    await change(copy.name, { 0: "Knots" });
    await change(copy.checked, { 0: "yes" });
    expect(sent.at(-1)?.body).toEqual({ name: "Knots", checked: true });
    expect((await undone())[0]?.body).toEqual({ name: "Knots", checked: false });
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
  await press(words.versions.useLabel(plainDay("2027-09-01")));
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
  const name = targetWords.measures[measure as keyof typeof targetWords.measures];
  await press(`${EDITING.change} ${name}`);
  type(0, "1,50");
  await press(EDITING.save);
  expect([sent, document.body.textContent.includes(targetWords.errors.invalid_request)]).toEqual([[], true]);
  type(0, "40");
  await press(EDITING.save);
  expect(await undone()).toEqual([
    { path: "/api/targets/remove", body: { month: "2027-09", city: "Gurgaon", measure } },
  ]);
});
