// The removals that answer what they took (apps/ops/src/lib/take-off.tsx;
// docs/decisions/0478-what-is-taken-off-is-put-back.md, item 8): each goes with one press, its Undo sends back just what the
// answer gave, and nothing is said to be off while the list shows it on. Every name and number is made up.

import { act, createElement, useState, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { putBack, saveFresh, type Partners, type Stock } from "../../apps/ops/src/api.ts";
import { CityPrices } from "../../apps/ops/src/cities/CityPrices.tsx";
import type { Cities } from "../../apps/ops/src/cities/types.ts";
import type { ClientAttribution } from "../../apps/ops/src/clients/clients-api.ts";
import { FoundUs } from "../../apps/ops/src/clients/FoundUs.tsx";
import { cities as citiesCopy } from "../../apps/ops/src/content/cities.ts";
import { PUT_BACK } from "../../apps/ops/src/content/put-back.ts";
import { foundUs } from "../../apps/ops/src/content/found-us.ts";
import { packagesCopy } from "../../apps/ops/src/content/packages.ts";
import { partners as partnersCopy } from "../../apps/ops/src/content/partners.ts";
import { settings } from "../../apps/ops/src/content/settings.ts";
import { stockPlaces } from "../../apps/ops/src/content/stock-places.ts";
import { HairSystems } from "../../apps/ops/src/packages/HairSystems.tsx";
import { PackageFoot } from "../../apps/ops/src/packages/PackageFoot.tsx";
import type { Packages } from "../../apps/ops/src/packages/packages-api.ts";
import { PriceRow } from "../../apps/ops/src/prices/PriceRow.tsx";
import { PartnerRecord } from "../../apps/ops/src/referrals/PartnerRecord.tsx";
import { PlacesPanel } from "../../apps/ops/src/stock/PlacesPanel.tsx";
import type { Suppliers } from "../../apps/ops/src/suppliers/suppliers-api.ts";
import { Blackouts } from "../../apps/ops/src/settings/Blackouts.tsx";
import { WindowTimes } from "../../apps/ops/src/settings/WindowTimes.tsx";
import { SupplierItems } from "../../apps/ops/src/suppliers/SupplierItems.tsx";
import { SupplierRecord } from "../../apps/ops/src/suppliers/SupplierRecord.tsx";
import { PACKAGES, PRICE_ROWS } from "../../e2e/ops/fixtures/settings.ts";
import { CONSUMABLES } from "../../e2e/ops/fixtures/stock.ts";
import { ROOM, withRoom } from "../../e2e/ops/stock-fixtures.ts";
import { oneUndo } from "../../packages/ui/one-undo.ts";
import { PageRefresh } from "../../packages/ui/refresh.ts";
import { SAID } from "../../packages/ui/words.ts";
import { plain } from "../node/front-ends/plain-text.ts";
import { contractChecked, olderApi } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { answered } from "./render-hook.ts";

vi.hoisted(() => vi.useFakeTimers({ now: new Date("2027-09-21T06:00:00Z"), toFake: ["Date"] }));
vi.mock("../../apps/ops/src/lib/access.ts", () => ({ useAccess: () => ({ mayCall: () => true }) }));
drawMessages(oneUndo(putBack, saveFresh));

const ID = "7b0c8e3a-4d59-4a6b-8c7d-2e3f4a5b6c7d";
const AT = "2027-09-21T06:00:00.000Z";
const TODAY = "2027-09-21";
const PAUSED = { from: AT, was: null };
const nothing = () => undefined;

const [ESSENTIAL, NATURAL] = PACKAGES.packages;
const [PATCH] = ESSENTIAL?.hair_systems ?? [];
if (ESSENTIAL === undefined || NATURAL === undefined || PATCH === undefined) throw new Error("the fixtures have none");

const patches = (isOn: boolean): Packages => ({
  ...PACKAGES,
  packages: [
    { ...ESSENTIAL, hair_systems: [{ ...PATCH, offered: isOn, retired_date: isOn ? null : TODAY }] },
    { ...NATURAL },
  ],
});
const packagesFrom = (retired_date: string | null): Packages => ({
  ...PACKAGES,
  packages: [{ ...ESSENTIAL, retired_date }, { ...NATURAL }],
});
const partners = (isOn: boolean): Partners => ({
  channels: [
    {
      ...{ id: ID, name: "Northside Gym", code: "NSG7P2QX", friend_visits: 2, valid_days: 180, commission: 150_000 },
      ...{ opens: 41, referred: 6, fitted: 2, earned: 300_000, owed: 150_000, discount_code: null },
      paused_at: isOn ? null : AT,
    },
  ],
  limits: { max_visits: 12, min_days: 30, max_days: 1095, max_commission: 5_000_000 },
});
const ITEM = {
  ...{ consumable_code: "solvent", their_code: "SV-500", unit_price: 1250, gst_percent: 0, pack_size: 12 },
  ...{ minimum_order: 24, lead_time_days: 21 },
};
const suppliers = (now: {
  readonly retired_at: string | null;
  readonly items: Suppliers["suppliers"][0]["items"];
}) => ({
  suppliers: [
    {
      ...{ id: ID, name: "Lumina Hair Co", gstin: null, country: "CN", currency: "USD", contact_name: null },
      ...{ contact_phone: null, contact_email: null, payment_terms_days: 30, warranty_days: 90 },
      ...now,
    },
  ],
  consumables: [{ code: "solvent", name: "Solvent", unit: "ml", sku: "bottle", sku_size: 500 }],
  gst_rates: [0, 5, 18, 40],
});
const TO_COME = {
  ...{ item: "consultation" as const, tier: "standard", amount: 120_000, gst_percent: 18, valid_from: "2027-10-01" },
  ...{ amount_ex_gst: 101_695, in_force: false },
};
const book = (isOn: boolean) => ({
  ...{ prices: isOn ? [TO_COME, ...PRICE_ROWS] : PRICE_ROWS, today: TODAY },
  ...{ max_amount: 100_000_000, max_gst_percent: 28 },
});
const { amount_ex_gst: _exGst, in_force: _inForce, ...PRICE } = TO_COME;
const cities = (isOn: boolean): Cities => ({
  cities: [],
  ...{ zones: ["NCR"], deletable_zones: [], registrations: [], rules: [], rule_names: [] },
  national: { checkin_radius_m: 200, reminder_hour: 18 },
  prices: isOn ? [{ ...TO_COME, item: "service", city: "Mumbai" }] : [],
  today: TODAY,
});

const LINK = "6f1d6a3e-2b7c-4c1e-9d55-0b8f1f3a7c21";
const NEVER = {
  ...{ heard_from: null, heard_from_other: null, heard_from_at: null, sharing_stopped_at: null, became_lead_at: null },
  ...{ first_reply_at: null, qualified_at: null, attended_at: null, fitted_at: null, lost_reason: null },
  ...{ lost_reason_label: null, lost_objection: null, lost_at: null, last_touch_channel: null, last_touch: null },
  number_wrong_at: null,
};
const found = (isOn: boolean): ClientAttribution => ({
  ...NEVER,
  ...{ attributed_channel: null, first_touch: null, touches: 0 },
  tag: isOn
    ? { link_id: LINK, link_name: "Palm Court", channel: "society", by: "asha@maneman.test", at: AT, reached_at: AT }
    : null,
});
const linksToTag = {
  links: [
    { id: LINK, name: "Palm Court", kind: "society", code: "PC2345", city: null, created_at: AT, retired_at: null },
  ],
};

/** Stock with the room, which leaves the list as it closes. */
const stockWith = (isOn: boolean): Stock => ({
  ...withRoom,
  places: withRoom.places.filter(({ id }) => isOn || id !== ROOM),
});
const ROOM_NAME = "Gurgaon stockroom";

/** Gives the page its list, as its own read after an Undo does. */
let readsAgain: (next: unknown) => void = nothing;
/** A page that keeps the list it was last given, as each screen's own load does. */
function Page<List>(props: {
  readonly first: List;
  readonly draw: (now: List, set: (next: List) => void) => ReactElement;
}) {
  const [now, setNow] = useState(props.first);
  readsAgain = setNow as (next: unknown) => void;
  return props.draw(now, setNow);
}
const page = <List>(first: List, draw: (now: List, set: (next: List) => void) => ReactElement) =>
  createElement(Page<List>, { first, draw });

interface Case {
  readonly what: string;
  readonly draws: () => ReactElement;
  readonly opens?: string;
  readonly press: string;
  readonly says: string;
  readonly named: string;
  readonly list: string;
  readonly listed: (isOn: boolean) => unknown;
  /** What else it reads, by path. */
  readonly reads?: Readonly<Record<string, unknown>>;
  readonly off: string;
  /** What the removal answers but for what it took, and that. */
  readonly answers: unknown;
  readonly took: Readonly<Record<string, unknown>>;
  readonly back: string;
  readonly sends: unknown;
  /** Null for no body. */
  readonly backAnswers: unknown;
  /** 200 where none is given. */
  readonly backStatus?: number;
  /** How an Undo that comes too late is refused, where not as changed since. */
  readonly late?: readonly [code: string, status: number];
}

const DAY = { from: "2027-09-22", was: null };
const CITY_PRICE = { ...PRICE, item: "service" as const, before: "2027-01-01" };
const supplierPage = { retired_at: null, items: [ITEM] };
const spec = packagesCopy.hairSystems.spec(PATCH);

const CLOSED = ["2027-10-29", "2027-10-30"].map((date) => ({ date, reason: "Diwali" }));
const closedDays = (isOn: boolean) => ({
  blackouts: isOn ? CLOSED.map((day) => ({ ...day, city: "Mumbai", set_by: "ops", set_at: AT, booked: 0 })) : [],
  ...{ today: TODAY, max_days: 31, cities: ["Mumbai"] },
});
const HOURS = {
  unit_starts: ["09:00", "10:30", "12:00", "13:30", "15:00", "16:30", "18:00", "19:30"],
  day_end: "21:00",
};
const LATER = { ...HOURS, applies_from: "2027-11-30" };
const window = { start: "09:00", end: "12:00" };
const dayTimes = (isOn: boolean) => ({
  in_force: { applies_from: null, ...HOURS, windows: { morning: window, afternoon: window, evening: window } },
  changes: isOn ? [{ ...LATER, set_by: "ops", set_at: AT }] : [],
  earliest: "2027-12-01",
});

const CASES: readonly Case[] = [
  {
    what: "a run of closed days",
    draws: () => createElement(Blackouts),
    ...{ press: settings.blackouts.reopening.label("29 to 30 Oct"), says: SAID.removed },
    named: "29 to 30 Oct, Mumbai",
    ...{ list: "/api/blackouts", listed: closedDays, off: "/api/blackouts/remove", answers: closedDays(false) },
    ...{ took: { undo: { from: "2027-10-29", city: "Mumbai", days: CLOSED } }, back: "/api/blackouts/restore" },
    ...{ sends: { undo: { from: "2027-10-29", city: "Mumbai", days: CLOSED } }, backAnswers: closedDays(true) },
  },
  {
    what: "a change of the day's hours",
    draws: () => createElement(WindowTimes),
    press: settings.windowTimes.withdrawing.label("Tue 30 Nov"),
    ...{ says: settings.windowTimes.withdrawn, named: "Tue 30 Nov", list: "/api/slot-times", listed: dayTimes },
    ...{ off: "/api/slot-times/withdraw", answers: {}, took: { undo: { ...LATER, before: null } } },
    ...{ back: "/api/slot-times", sends: { ...LATER, before: null }, backStatus: 201 },
    backAnswers: { applies_from: "2027-11-30" },
  },
  {
    what: "a stock place",
    draws: () => page(stockWith(true), (now, onChanged) => createElement(PlacesPanel, { stock: now, onChanged })),
    ...{ opens: stockPlaces.open(ROOM_NAME), press: stockPlaces.closing.label(ROOM_NAME) },
    ...{ says: stockPlaces.closed, named: ROOM_NAME, list: "/api/stock", listed: stockWith },
    ...{ off: `/api/stock/places/${ROOM}`, answers: stockWith(false), took: { undo: true } },
    ...{ back: `/api/stock/places/${ROOM}`, sends: { active: true }, backAnswers: stockWith(true) },
    late: ["invalid_request", 400],
  },
  {
    what: "a client's link tag",
    draws: () => createElement(FoundUs, { clientId: ID, name: "Rohit Malhotra" }),
    ...{ opens: foundUs.tagging.again, press: foundUs.tagging.removing.label("Rohit Malhotra") },
    ...{ says: SAID.removed, named: "Rohit Malhotra", list: `/api/clients/${ID}/attribution`, listed: found },
    reads: { [`/api/clients/${ID}/link-tag/links`]: linksToTag },
    ...{ off: `/api/clients/${ID}/link-tag/take-off`, answers: {} },
    ...{ took: { undo: { link_id: LINK, taken_off: true } }, back: `/api/clients/${ID}/link-tag` },
    ...{ sends: { link_id: LINK, taken_off: true }, backAnswers: null },
  },
  {
    what: "a hair patch",
    draws: () =>
      page(patches(true), (now, onChanged) =>
        createElement(HairSystems, {
          chosen: now.packages[0] ?? ESSENTIAL,
          ...{
            today: TODAY,
            refresh: () => Promise.resolve(),
            onChanged,
            labelledBy: "x",
            onAdd: nothing,
            unpriced: null,
          },
        }),
      ),
    opens: packagesCopy.hairSystems.open(spec),
    press: `${packagesCopy.hairSystems.retire} ${PATCH.name}`,
    ...{ says: packagesCopy.hairSystems.retired, named: PATCH.name, list: "/api/packages", listed: patches },
    ...{
      off: `/api/consumables/${PATCH.code}/retire`,
      answers: CONSUMABLES,
      took: { undo: { from: TODAY, was: null } },
    },
    ...{ back: `/api/consumables/${PATCH.code}/restore`, sends: { undo: { from: TODAY, was: null } } },
    backAnswers: CONSUMABLES,
  },
  {
    what: "a package",
    draws: () =>
      page(packagesFrom(null), (now, onChanged) =>
        createElement(PackageFoot, {
          chosen: now.packages[0] ?? ESSENTIAL,
          ...{ packages: now, onChanged, refresh: () => Promise.resolve(), onGone: nothing },
        }),
      ),
    press: `${packagesCopy.foot.retire} ${ESSENTIAL.name}`,
    ...{ says: packagesCopy.status.retiring("Wed 22 Sep"), named: ESSENTIAL.name },
    ...{ list: "/api/packages", listed: (isOn) => packagesFrom(isOn ? null : DAY.from) },
    ...{ off: "/api/packages/essential/retire", answers: packagesFrom(DAY.from), took: { undo: DAY } },
    ...{ back: "/api/packages/essential/restore", sends: { undo: DAY }, backAnswers: packagesFrom(null) },
  },
  {
    what: "a partner",
    draws: () =>
      page(partners(true), (list, onSaved) => {
        const [partner] = list.channels;
        if (partner === undefined) throw new Error("none");
        return createElement(PartnerRecord, { partner, list, site: new URL("https://maneman.test"), onSaved });
      }),
    ...{ press: partnersCopy.pausing.label("Northside Gym"), says: partnersCopy.paused, named: "Northside Gym" },
    ...{ list: "/api/referral-channels", listed: partners, off: `/api/referral-channels/${ID}/pause` },
    ...{ answers: partners(false), took: { undo: PAUSED }, back: `/api/referral-channels/${ID}/pause` },
    ...{ sends: { paused: false, undo: PAUSED }, backAnswers: partners(true) },
  },
  {
    what: "a supplier",
    draws: () =>
      page(suppliers(supplierPage), (now, onSaved) => {
        const [supplier] = now.suppliers;
        if (supplier === undefined) throw new Error("none");
        return createElement(SupplierRecord, { supplier, onSaved: onSaved as (next: Suppliers) => void });
      }),
    press: settings.suppliers.retiring.label("Lumina Hair Co"),
    ...{ says: settings.suppliers.retired, named: "Lumina Hair Co", list: "/api/suppliers" },
    listed: (isOn) => suppliers({ ...supplierPage, retired_at: isOn ? null : AT }),
    ...{ off: `/api/suppliers/${ID}/retire`, answers: suppliers({ ...supplierPage, retired_at: AT }) },
    ...{ took: { undo: PAUSED }, back: `/api/suppliers/${ID}/restore`, sends: { undo: PAUSED } },
    backAnswers: suppliers(supplierPage),
  },
  {
    what: "a supplier's item",
    draws: () =>
      page(suppliers(supplierPage), (now, set) => {
        const [supplier] = now.suppliers;
        if (supplier === undefined) throw new Error("none");
        const onSaved = set as (next: Suppliers) => void;
        return createElement(SupplierItems, { suppliers: now, supplier, onSaved });
      }),
    opens: "Solvent (500 ml)",
    press: settings.suppliers.item.removing.label("Solvent (500 ml)"),
    ...{ says: SAID.removed, named: "Solvent (500 ml)", list: "/api/suppliers" },
    listed: (isOn) => suppliers({ retired_at: null, items: isOn ? [ITEM] : [] }),
    ...{ off: `/api/suppliers/${ID}/items/solvent/remove`, answers: suppliers({ retired_at: null, items: [] }) },
    took: { undo_item: { ...ITEM, priced_for: { sku: "bottle", sku_size: 500, currency: "USD" } } },
    ...{ back: `/api/suppliers/${ID}/items`, backAnswers: suppliers(supplierPage) },
    sends: { ...ITEM, priced_for: { sku: "bottle", sku_size: 500, currency: "USD" } },
  },
  {
    what: "a price to come",
    draws: () =>
      createElement(PriceRow, {
        ...{ label: "Price", item: "consultation", tier: "standard", prices: [TO_COME], today: TODAY },
        ...{ mayChange: true, unpriced: "Not set", onSaved: () => Promise.resolve() },
      }),
    ...{ press: packagesCopy.price.takeBack("Fri 1 Oct"), says: SAID.removed },
    named: "Rs. 1,200 incl. 18% GST from Fri 1 Oct",
    ...{ list: "/api/prices", listed: book, off: "/api/prices/withdraw", answers: { prices: PRICE_ROWS } },
    ...{ took: { undo: { ...PRICE, before: TODAY } }, back: "/api/prices", sends: { ...PRICE, before: TODAY } },
    backAnswers: { prices: PRICE_ROWS, replaced: null },
  },
  {
    what: "a city's price",
    draws: () =>
      page(cities(true), (now, shows) =>
        createElement(CityPrices, { cities: now, reread: () => Promise.resolve(), shows }),
      ),
    press: citiesCopy.prices.withdrawing.label(citiesCopy.prices.items.service, "Mumbai"),
    ...{ says: SAID.removed, named: "Mumbai", list: "/api/cities", listed: cities },
    ...{ off: "/api/cities/Mumbai/prices/withdraw", answers: {}, took: { undo: CITY_PRICE } },
    ...{ back: "/api/cities/Mumbai/prices", sends: CITY_PRICE, backStatus: 201 },
    backAnswers: { price: { ...TO_COME, item: "service", city: "Mumbai" } },
  },
];

let host: HTMLElement;
let root: Root;
let sent: { readonly path: string; readonly body: unknown; readonly key: string | null }[];
let isOn: boolean;
/** What the list answers where that is not as `isOn` says. */
let lists: (() => Response | Promise<Response>) | null;
/** The next writes' answers, in place of the API's own. */
let next: (() => Response | Promise<Response>)[];

const no = (code: string, status: number) =>
  Response.json({ error: { code, request_id: "r", fields: [] } }, { status });
const reply = (body: unknown) => (body === null ? new Response(null, { status: 204 }) : Response.json(body));
const lost = () => Promise.reject(new TypeError("offline"));
const taken = (each: Case) => reply({ ...(each.answers as object), ...each.took });

function api(each: Case, path: string, init: RequestInit): Response | Promise<Response> | undefined {
  if ((init.method ?? "GET") === "GET") {
    const also = each.reads?.[path];
    if (also !== undefined) return reply(also);
    return path === each.list ? (lists?.() ?? reply(each.listed(isOn))) : undefined;
  }
  const body = typeof init.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null;
  sent.push({ path, body, key: new Headers(init.headers).get("Idempotency-Key") });
  const answer = next.shift();
  if (answer !== undefined) return answer();
  if (path === each.back && (each.back !== each.off || body?.paused === false || body?.active === true)) {
    isOn = true;
    return each.backAnswers === null
      ? reply(null)
      : Response.json(each.backAnswers, { status: each.backStatus ?? 200 });
  }
  if (path !== each.off) return undefined;
  isOn = false;
  return taken(each);
}

const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (each) => plain(each.getAttribute("aria-label") ?? each.textContent) === plain(name),
  );
async function press(name: string): Promise<void> {
  const found = button(name);
  if (found === undefined) throw new Error(`no button "${name}"`);
  await act(async () => {
    found.click();
    await answered();
    await answered();
  });
}
const said = () =>
  plain(document.querySelector("[data-messages] :not([data-going]):not([data-going] *)")?.textContent ?? "");

async function draw(each: Case): Promise<void> {
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url, init) => api(each, url, init)),
  );
  await act(async () => {
    root.render(each.draws());
    await answered();
  });
  if (each.opens !== undefined) await press(each.opens);
}

beforeEach(() => {
  openDialogsAsJsdomCan();
  [sent, next, isOn, lists] = [[], [], true, null];
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  vi.unstubAllGlobals();
});

describe.each(CASES)("$what taken off", (each) => {
  it("goes with one press, and Undo sends back what the answer gave", async () => {
    await draw(each);
    await press(each.press);
    expect(sent.map(({ path }) => path)).toEqual([each.off]);
    expect(said()).toContain(plain(each.says));
    await press(SAID.undo);
    expect(sent.slice(1).map(({ path, body }) => ({ path, body }))).toEqual([{ path: each.back, body: each.sends }]);
    expect([isOn, said()]).toEqual([true, ""]);
  });

  it("with an answer that says nothing went is said, with no Undo", async () => {
    await draw(each);
    next = [
      () => {
        isOn = false;
        return olderApi(reply(Object.keys(each.answers as object).length === 0 ? null : each.answers));
      },
    ];
    await press(each.press);
    expect(said()).toContain(plain(each.says));
    expect(button(SAID.undo)).toBeUndefined();
  });

  it("that can't be put back now is said by its name", async () => {
    await draw(each);
    await press(each.press);
    next = [() => no(...(each.late ?? (["not_changeable", 409] as const)))];
    await press(SAID.undo);
    expect(said()).toContain(plain(PUT_BACK.not_changeable));
    expect(said()).toContain(plain(each.named));
    expect(button(SAID.again)).toBeUndefined();
  });

  it("with its answer lost goes again under the key it had", async () => {
    await draw(each);
    next = [
      () => {
        isOn = false;
        return lost();
      },
    ];
    await press(each.press);
    expect(said()).toContain(plain(PUT_BACK.unconfirmed));
    expect(said()).toContain(plain(each.named));
    expect(button(SAID.undo)).toBeUndefined();
    await press(SAID.again);
    expect(sent[1]?.key).toBe(sent[0]?.key);
    expect(sent[0]?.key).not.toBeNull();
    expect(said()).toContain(plain(each.says));
    expect(button(SAID.undo)).toBeDefined();
  });

  it("with its answer lost and put back since stays, its refusal with it, and then truly goes", async () => {
    await draw(each);
    next = [lost, () => taken(each)];
    await press(each.press);
    await press(SAID.again);
    expect(said()).toContain(plain(PUT_BACK.unconfirmed));
    expect(button(SAID.undo)).toBeUndefined();
    await press(SAID.again);
    expect(isOn).toBe(false);
    expect(sent[2]?.key).not.toBe(sent[0]?.key);
    expect(said()).toContain(plain(each.says));
  });

  it("with its answer lost and pressed anew, not by Try again, goes under a new key", async () => {
    await draw(each);
    next = [lost];
    await press(each.press);
    await press(each.press);
    expect(sent[1]?.key).not.toBe(sent[0]?.key);
    expect(said()).toContain(plain(each.says));
  });

  it("and the list not read is said by the answer alone, with its Undo", async () => {
    await draw(each);
    lists = lost;
    await press(each.press);
    expect(said()).toContain(plain(each.says));
    expect(button(SAID.undo)).toBeDefined();
  });
});

const caseOf = (what: string): Case => {
  const found = CASES.find((each) => each.what === what);
  if (found === undefined) throw new Error(`no case ${what}`);
  return found;
};

it("a package a colleague had retired from another day is said by that day", async () => {
  const each = caseOf("a package");
  await draw(each);
  next = [() => reply(packagesFrom("2027-10-01"))];
  lists = () => reply(packagesFrom("2027-10-01"));
  await press(each.press);
  expect(said()).toContain(plain(packagesCopy.status.retiring("Fri 1 Oct")));
  expect(button(SAID.undo)).toBeUndefined();
});

it("a tag a colleague had taken off already is said, though its drawer has gone, with no Undo", async () => {
  const each = caseOf("a client's link tag");
  const refresh = vi.fn<(said: string | null) => void>();
  await draw({ ...each, draws: () => createElement(PageRefresh.Provider, { value: refresh }, each.draws()) });
  isOn = false;
  next = [() => no("not_found", 404)];
  await press(each.press);
  expect(document.querySelector("dialog")).toBeNull();
  expect(plain(refresh.mock.calls[0]?.[0] ?? "")).toBe(plain(`Rohit Malhotra: ${foundUs.errors.not_found}`));
  expect(button(SAID.undo)).toBeUndefined();
  expect(button(foundUs.tagging.open)).toBeDefined();
});

it("a tag's drawer goes with it, and stays where the tag was refused", async () => {
  const each = caseOf("a client's link tag");
  await draw(each);
  next = [() => no("internal_error", 500)];
  await press(each.press);
  expect(document.querySelector("dialog")).not.toBeNull();
  expect(said()).toContain("Rohit Malhotra");
  await press(each.press);
  expect(document.querySelector("dialog")).toBeNull();
  await press(SAID.undo);
  expect(document.querySelector("dialog")).toBeNull();
});

it.each([
  [["active"], stockPlaces.errors.active],
  [["active", "awaited"], stockPlaces.closing.awaited],
  [["active", "in_transit"], stockPlaces.closing.in_transit],
])("a place refused by %j says so by its name, with no second try", async (fields, words) => {
  const each = caseOf("a stock place");
  await draw(each);
  next = [() => Response.json({ error: { code: "invalid_request", request_id: "r", fields } }, { status: 400 })];
  await press(each.press);
  expect(said()).toContain(plain(`${ROOM_NAME}: ${words}`));
  expect(button(SAID.again)).toBeUndefined();
  expect(button(each.press)).toBeDefined();
});

it("a place's record goes as it closes, which Undo does not open again; under a closed one it stays off", async () => {
  const each = caseOf("a stock place");
  await draw(each);
  await press(each.press);
  expect(document.querySelector("dialog")).toBeNull();
  next = [() => no("invalid_request", 400)];
  await press(SAID.undo);
  expect(said()).toContain(plain(`${ROOM_NAME}: ${PUT_BACK.invalid_request}`));
  expect(button(SAID.again)).toBeUndefined();
  act(() => {
    readsAgain(stockWith(true));
  });
  expect(button(stockPlaces.open(ROOM_NAME))).toBeDefined();
  expect(document.querySelector("dialog")).toBeNull();
});

it("a supplier's item leaves with its drawer, which Undo does not open again", async () => {
  await draw(caseOf("a supplier's item"));
  await press(caseOf("a supplier's item").press);
  expect(document.querySelector("dialog")).toBeNull();
  await press(SAID.undo);
  act(() => {
    readsAgain(suppliers(supplierPage));
  });
  expect(button("Solvent (500 ml)")).toBeDefined();
  expect(document.querySelector("dialog")).toBeNull();
});
