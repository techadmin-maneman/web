// Operations · Supply plan (docs/decisions/0180-supply-plan.md): the latest draft's transfers and orders, each with the
// figures behind it, one approved at a changed quantity and one rejected with why; and, a view each, the forecast one
// city at a time with how right it was (docs/decisions/0183-forecast-accuracy.md), and the events calendar
// (docs/decisions/0182-the-events-calendar.md).

import type { Page, Route } from "@playwright/test";
import { calendarHolds, WINDOWS } from "../calendars.ts";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, changedBy, fails, json, type Answers, type OpsReply } from "./fixtures.ts";
import { supplyPlan as copy } from "../../apps/ops/src/content/supply-plan.ts";
import { dotted } from "../../packages/web-kit/kept-whole.ts";
import { DATES } from "../../packages/ui/date-words.ts";
import { DISMISS } from "../../packages/ui/words.ts";
import { allBut } from "./fixtures/whoami.ts";
import { chooseDays, daysButton } from "./period.ts";
import { trackHolds } from "../tracks.ts";
import { yesTo } from "./question.ts";
import { spokenOn } from "./spoken.ts";

const LOAN = {
  id: "pl-1",
  kind: "transfer" as const,
  consumable_code: "solvent",
  name: "Solvent",
  unit: "ml",
  sku: "bottle",
  sku_size: 100,
  city: "Gurgaon",
  from: "Delhi stockroom",
  to: "Gurgaon stockroom",
  to_kit: false,
  supplier: null,
  unit_price: null,
  currency: null,
  proposed: 5,
  quantity: null,
  usable: 0,
  need: 10,
  safety: 5,
  state: "proposed" as const,
  reject_reason: null,
  po_number: null,
};

const ORDER = {
  ...LOAN,
  id: "pl-2",
  kind: "order" as const,
  city: null,
  from: null,
  to: null,
  supplier: "Kesh Supplies",
  unit_price: 45000,
  currency: "INR",
  proposed: 24,
};

const PLAN = { lines: [LOAN, ORDER], past_horizon: [], forecast_days: 56 } satisfies OpsReply<"/api/supply-plan">;

const WEDDINGS = {
  id: "ev-1",
  name: "Wedding season",
  city: "Gurgaon",
  starts_on: "2026-11-01",
  ends_on: "2026-11-30",
  uplift_percent: 25,
};
const CALENDAR = { events: [WEDDINGS], cities: ["Gurgaon", "Delhi"] } satisfies OpsReply<"/api/demand-events">;

const FORECAST = {
  run: { run_on: "2026-09-21", period_days: 7, horizon_periods: 2, due_rate: 0.8, fit_rate: 0.5 },
  lines: [0, 1].map((period) => ({
    consumable_code: "solvent",
    name: "Solvent",
    unit: "ml",
    city: "Gurgaon",
    period,
    booked: 10,
    due: 0,
    pipeline: 0,
    baseline: 2,
    expected: 12,
    high: 15,
  })),
} satisfies OpsReply<"/api/stock/forecast">;

const ACCURACY = {
  periods: [
    {
      period_start: "2026-09-14",
      period_days: 7,
      expected: 13,
      actual: 14,
      error_percent: 50,
      bias_percent: -7,
      within_high_percent: 67,
    },
  ],
  items: [
    { consumable_code: "solvent", name: "Solvent", expected: 10, actual: 12, error_percent: 17, bias_percent: -17 },
  ],
} satisfies OpsReply<"/api/stock/forecast-accuracy">;

async function open(page: Page, extra: Answers = {}): Promise<void> {
  await answer(page, {
    "GET /api/supply-plan": json(PLAN),
    "GET /api/demand-events": json(CALENDAR),
    "GET /api/stock/forecast": json(FORECAST),
    "GET /api/stock/forecast-accuracy": json(ACCURACY),
    ...extra,
  });
  await page.goto("/supply-plan");
  await expect(page.getByRole("heading", { level: 1, name: copy.title })).toBeVisible();
}

/** Turns the page to one of its views. */
const turnTo = (page: Page, view: string) =>
  page.getByRole("radiogroup", { name: copy.view }).getByRole("radio", { name: view }).click();

/** The lines decided, folded beneath those that wait, opened. */
async function decided(page: Page) {
  const fold = page.getByRole("region", { name: copy.decided.title });
  await fold.getByRole("heading", { name: copy.decided.title }).click();
  return fold;
}

const posted = (page: Page, path: string) =>
  page.waitForRequest((request) => request.url().endsWith(path) && request.method() === "POST");

for (const width of [390, 1440])
  test(`draws its button, its search and its panel at ${String(width)} where they stand once it is read`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    await open(page, {
      "GET /api/supply-plan": async (route) => {
        await held;
        return json(PLAN)(route);
      },
    });
    const parts = (panel: string) => [
      page.getByRole("button", { name: copy.draft }),
      page.getByRole("searchbox", { name: copy.find, includeHidden: true }),
      page.getByRole("heading", { level: 2, name: panel }),
    ];
    const placed = async (panel: string) => {
      const boxes = await Promise.all(parts(panel).map((part) => part.boundingBox()));
      return boxes.map((box, at) => (at === 2 ? [box?.x, box?.y] : box));
    };
    await expect(page.getByRole("button", { name: copy.draft })).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByRole("heading", { level: 2, name: copy.toApprove })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const waiting = await placed(copy.toApprove);
    expect(waiting).not.toContain(null);
    release();
    await expect(page.getByRole("heading", { level: 2, name: copy.transfers })).toBeVisible();
    expect(await placed(copy.transfers)).toEqual(waiting);
  });

test("says beside its title how many lines await approval, one approved not among them", async ({ page }) => {
  const approved = { ...ORDER, id: "pl-3", state: "approved" as const };
  await open(page, { "GET /api/supply-plan": json({ ...PLAN, lines: [LOAN, ORDER, approved] }) });
  await expect(page.getByRole("main").getByText(copy.linesToApprove(2), { exact: true })).toBeVisible();
  // With none waiting, the panel says so and the head says nothing.
  await answer(page, { "GET /api/supply-plan": json({ ...PLAN, lines: [] }) });
  await page.reload();
  await expect(page.getByRole("main").getByText(copy.none, { exact: true })).toBeVisible();
  await expect(page.getByRole("main").getByText(copy.linesToApprove(0), { exact: true })).toHaveCount(0);
});

test("counts beside each panel's title the lines its search leaves", async ({ page }) => {
  await open(page);
  const headOf = (panel: string) => page.getByRole("region", { name: panel }).locator("[data-panel-head]");
  await expect(headOf(copy.transfers)).toHaveText(`${copy.transfers} 1`);
  await page.getByRole("searchbox", { name: copy.find }).fill(ORDER.supplier);
  await expect(headOf(copy.transfers)).toHaveText(copy.transfers);
  await expect(headOf(copy.orders)).toHaveText(`${copy.orders} 1`);
});

test("lists each transfer and order with its figures, and approves one at a changed quantity", async ({ page }) => {
  const approved = { ...PLAN, lines: [{ ...LOAN, state: "approved" as const, quantity: 4 }, ORDER] };
  const approving = changedBy(PLAN, approved);
  await open(page, {
    "GET /api/supply-plan": approving.read,
    "POST /api/supply-plan/lines/{id}/approve": approving.write,
  });
  const transfers = page.getByRole("region", { name: copy.transfers });
  const row = transfers.getByRole("row").filter({ hasText: "Solvent" });
  await expect(row).toContainText("Delhi stockroom");
  await expect(row.getByRole("cell")).toHaveText(["Delhi stockroom", "10 ml", "5 ml", "0 ml", "5 bottles"]);
  const orders = page.getByRole("region", { name: copy.orders });
  await expect(orders).toContainText("Kesh Supplies");
  await expect(orders.getByRole("row").filter({ hasText: "Solvent" }).getByRole("cell").last()).toHaveText(
    "Rs. 10,800",
  );

  await row.getByRole("button", { name: copy.openLine("Solvent") }).click();
  const line = page.getByRole("dialog", { name: "Solvent" });
  await line.getByLabel(copy.quantity("Solvent", "bottle")).fill("4");
  const request = posted(page, "/api/supply-plan/lines/pl-1/approve");
  await line.getByRole("button", { name: copy.approve }).click();
  await expect(line).toContainText(dotted("4 bottles", copy.line.to("Gurgaon stockroom")));
  // A count changed is No to what was asked.
  await line.getByLabel(copy.quantity("Solvent", "bottle")).fill("3");
  await expect(line.getByRole("group", { name: copy.askApprove("Solvent") })).toHaveCount(0);
  await line.getByLabel(copy.quantity("Solvent", "bottle")).fill("4");
  await line.getByRole("button", { name: copy.approve }).click();
  await yesTo(page, { title: copy.askApprove("Solvent"), yes: copy.approve }).click();
  expect((await request).postDataJSON()).toEqual({ quantity: 4 });
  await expect(transfers).toHaveCount(0);
  await expect(page.locator("#content")).toBeFocused();
  await expect((await decided(page)).getByRole("row").filter({ hasText: "Solvent" })).toContainText(
    copy.states.approved,
  );
  expect(await axeViolations(page)).toEqual([]);
});

// 64 near-identical rows, each approved by itself: a place's lines now sit together, approved at once when asked.
test("puts the lines for one place together, and approves them all at the quantities proposed once asked", async ({
  page,
}) => {
  const TAPE = { ...LOAN, id: "pl-3", consumable_code: "tape_strips", name: "Tape strips", proposed: 12 };
  const approving: string[] = [];
  const lines = [LOAN, TAPE, ORDER];
  const plan = changedBy(
    { ...PLAN, lines },
    { ...PLAN, lines: lines.map((line) => ({ ...line, state: "approved" as const })) },
  );
  await open(page, {
    "GET /api/supply-plan": plan.read,
    "POST /api/supply-plan/lines/{id}/approve": (route: Route) => {
      approving.push(new URL(route.request().url()).pathname);
      return plan.write(route);
    },
  });
  const transfers = page.getByRole("region", { name: copy.transfers });
  await expect(
    transfers.getByRole("columnheader", { name: copy.group.title("Gurgaon stockroom", 2, null) }),
  ).toBeVisible();
  await transfers.getByRole("button", { name: copy.group.approveAll(2) }).click();
  const check = page.getByRole("dialog", { name: copy.group.check(2, "Gurgaon stockroom") });
  await expect(check.getByRole("button", { name: DISMISS.cancel })).toBeFocused();
  expect(approving).toEqual([]);
  // Gone back from, the keyboard is on the button that asked.
  const all = transfers.getByRole("button", { name: copy.group.approveAll(2) });
  await check.getByRole("button", { name: DISMISS.cancel }).click();
  await expect(all).toBeFocused();
  await all.click();
  await check.getByRole("button", { name: copy.group.approveAll(2) }).click();
  await expect(spokenOn(page)).toHaveText(copy.group.approved(2));
  expect(approving).toEqual(["/api/supply-plan/lines/pl-1/approve", "/api/supply-plan/lines/pl-3/approve"]);
  await expect(page.locator("#content")).toBeFocused();
});

// A supplier whose lead time runs past the forecast is one the plan orders for blind, so the plan says which.
test("names each item whose lead time runs past the forecast", async ({ page }) => {
  await open(page, {
    "GET /api/supply-plan": json({
      ...PLAN,
      past_horizon: [{ code: "LACE", name: "Lace base", lead_time_days: 70, days_needed: 77 }],
    }),
  });
  await expect(page.getByRole("main")).toContainText(copy.pastHorizon([{ name: "Lace base", days: 77 }], 56));
});

test("says a forecast every period of which is over is out of date", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-10-15T06:00:00.000Z"));
  await open(page);
  await turnTo(page, copy.forecast.title);
  const forecast = page.getByRole("region", { name: copy.forecast.title });
  await expect(forecast).toContainText(copy.forecast.stale("21 Sep"));
});

test("rejects a line with why, a step of its drawer, the keyboard then on the lines left", async ({ page }) => {
  const TAPE = { ...ORDER, id: "pl-3", consumable_code: "tape_strips", name: "Tape strips" };
  const rejected = {
    ...PLAN,
    lines: [LOAN, { ...ORDER, state: "rejected" as const, reject_reason: "Bought last week" }, TAPE],
  };
  const plan = changedBy({ ...PLAN, lines: [LOAN, ORDER, TAPE] }, rejected);
  await open(page, { "GET /api/supply-plan": plan.read, "POST /api/supply-plan/lines/{id}/reject": plan.write });
  const orders = page.getByRole("region", { name: copy.orders });
  await orders.getByRole("button", { name: copy.openLine("Solvent") }).click();
  const line = page.getByRole("dialog", { name: "Solvent" });
  const reject = line.getByRole("button", { name: copy.reject });
  await reject.click();
  const asking = page.getByRole("dialog", { name: copy.askReject("Solvent") });
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(asking.getByRole("button", { name: DISMISS.cancel })).toBeFocused();
  await asking.getByRole("button", { name: DISMISS.back, exact: true }).click();
  await expect(reject).toBeFocused();
  await reject.click();
  await asking.getByRole("button", { name: copy.confirmReject }).click();
  await expect(asking.getByLabel(copy.why_label)).toBeFocused();
  await asking.getByLabel(copy.why_label).fill("Bought last week");
  const request = posted(page, "/api/supply-plan/lines/pl-2/reject");
  await asking.getByRole("button", { name: copy.confirmReject }).click();
  expect((await request).postDataJSON()).toEqual({ reason: "Bought last week" });
  await expect(orders.getByRole("heading", { name: copy.orders })).toBeFocused();
  await expect(await decided(page)).toContainText(dotted(copy.states.rejected, "Bought last week"));
});

test("shows a city’s forecast, and adds an event to the calendar", async ({ page }) => {
  const diwali = {
    ...WEDDINGS,
    id: "ev-2",
    name: "Diwali",
    city: null,
    starts_on: "2026-11-08",
    ends_on: "2026-11-12",
  };
  // The forecast's second week: its first is over, so only the second is shown.
  await page.clock.setFixedTime(new Date("2026-09-29T06:00:00.000Z"));
  // A colleague has moved the other event by the time the calendar is read again.
  const moved = { ...WEDDINGS, name: "Wedding season, early" };
  const calendar = changedBy(
    CALENDAR,
    { ...CALENDAR, events: [moved, diwali] },
    json({ ...CALENDAR, events: [WEDDINGS, diwali] }),
  );
  await open(page, { "GET /api/demand-events": calendar.read, "POST /api/demand-events": calendar.write });
  await turnTo(page, copy.forecast.title);
  const forecast = page.getByRole("region", { name: copy.forecast.title });
  await expect(forecast).toContainText(copy.forecast.note(7, "21 Sep"));
  await expect(forecast.getByRole("columnheader", { name: "21 Sep" })).toHaveCount(0);
  await expect(forecast.getByRole("row").filter({ hasText: "Solvent" }).first()).toContainText(
    copy.forecast.high("15"),
  );
  await expect(forecast).toContainText(copy.accuracy.bias(-17));

  await turnTo(page, copy.eventsView);
  const events = page.getByRole("region", { name: copy.events.title });
  await expect(events).toContainText("Wedding season");
  // Added in a drawer from the list's head (docs/decisions/0308-the-inventory-screens-to-the-22-november-redesign.md).
  await events.getByRole("button", { name: copy.events.add }).click();
  const adding = page.getByRole("dialog", { name: copy.events.add });
  await adding.getByLabel(copy.events.name, { exact: true }).fill("Diwali");
  await chooseDays(adding, { from: "2026-11-08", to: "2026-11-12" });
  await adding.getByLabel(copy.events.percent).fill("25");
  const request = posted(page, "/api/demand-events");
  await adding.getByRole("button", { name: copy.events.save }).click();
  expect((await request).postDataJSON()).toEqual({
    name: "Diwali",
    city: null,
    starts_on: "2026-11-08",
    ends_on: "2026-11-12",
    uplift_percent: 25,
  });
  await expect(page.getByRole("status").filter({ hasText: copy.events.added })).toHaveText(copy.events.added);
  await expect(events).toContainText("Diwali");
  await expect(events).toContainText("Wedding season, early");
  expect(await axeViolations(page)).toEqual([]);
});

test("stays on the events where one to take off has gone already", async ({ page }) => {
  await open(page, {
    "GET /api/demand-events": json(CALENDAR),
    "POST /api/demand-events/{id}/remove": fails(404, "not_found"),
  });
  await turnTo(page, copy.eventsView);
  const events = page.getByRole("region", { name: copy.events.title });
  const [first] = CALENDAR.events;
  const read = page.waitForResponse("**/api/demand-events");
  await events.getByRole("button", { name: copy.events.remove(first?.name ?? "") }).click();
  await read;
  await expect(events).toBeVisible();
  await expect(page).toHaveURL(/\/supply-plan\?show=events$/);
});

test("takes an event off, the keyboard on the events left", async ({ page }) => {
  const diwali = { ...WEDDINGS, id: "ev-2", name: "Diwali" };
  const calendar = changedBy({ ...CALENDAR, events: [WEDDINGS, diwali] }, { ...CALENDAR, events: [diwali] });
  await open(page, { "GET /api/demand-events": calendar.read, "POST /api/demand-events/{id}/remove": calendar.write });
  await turnTo(page, copy.eventsView);
  const events = page.getByRole("region", { name: copy.events.title });
  await events.getByRole("button", { name: copy.events.remove(WEDDINGS.name) }).click();
  await expect(events.getByRole("row").filter({ hasText: WEDDINGS.name })).toHaveCount(0);
  await expect(events.getByRole("row").filter({ hasText: "Diwali" })).toBeVisible();
  await expect(events.getByRole("heading", { name: copy.events.title })).toBeFocused();
});

test("says what an order costs as its quantity is typed, and what was refused in its drawer", async ({ page }) => {
  await open(page, {
    "POST /api/supply-plan/lines/{id}/approve": json(
      { error: { code: "invalid_request", fields: ["supplier_id"], request_id: "r-1" } },
      400,
    ),
  });
  const orders = page.getByRole("region", { name: copy.orders });
  await orders.getByRole("button", { name: copy.openLine("Solvent") }).click();
  const line = page.getByRole("dialog", { name: "Solvent" });
  await expect(line).toContainText(copy.line.from("Kesh Supplies"));
  // What an order holds leaves out the cities' own stock, so its drawer names no shortfall.
  await expect(line).not.toContainText(copy.line.short);
  const quantity = line.getByLabel(copy.quantity("Solvent", "bottle"));
  await quantity.fill("10");
  await expect(line).toContainText(copy.line.costs("Rs. 4,500", "Rs. 450", "bottle"));
  await quantity.fill("");
  await expect(line).toContainText(copy.line.costs(null, "Rs. 450", "bottle"));
  await line.getByRole("button", { name: copy.approve }).click();
  await expect(quantity).toBeFocused();
  await expect(quantity).toHaveAttribute("aria-invalid", "true");
  await quantity.fill("10");
  await line.getByRole("button", { name: copy.approve }).click();
  await yesTo(page, { title: copy.askApprove("Solvent"), yes: copy.approve }).click();
  await expect(line.getByRole("alert")).toHaveText(copy.errors.supplier_id);
});

test("opens an item’s forecast to what makes it, and moves no column", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-09-22T06:00:00.000Z"));
  await open(page);
  await turnTo(page, copy.forecast.title);
  const forecast = page.getByRole("region", { name: copy.forecast.title });
  const heads = forecast.getByRole("table").first().getByRole("columnheader");
  const places = () => heads.evaluateAll((all) => all.map((each) => Math.round(each.getBoundingClientRect().left)));
  await expect(heads).toHaveCount(3);
  const before = await places();
  await forecast.getByRole("button", { name: "Solvent" }).click();
  for (const layer of Object.values(copy.forecast.layers)) {
    await expect(forecast.getByRole("rowheader", { name: layer })).toBeVisible();
  }
  expect(await places()).toEqual(before);
});

test("on a phone, lists each line by where it goes and each item’s next period, nothing wider than the page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date("2026-09-22T06:00:00.000Z"));
  const approved = { ...ORDER, id: "pl-3", state: "approved" as const, po_number: 32 };
  await open(page, { "GET /api/supply-plan": json({ ...PLAN, lines: [LOAN, ORDER, approved] }) });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  await expect(page.getByRole("list", { name: "Gurgaon stockroom" }).getByRole("listitem")).toContainText(
    copy.row({ from: "Delhi stockroom", need: "10 ml", holds: "0 ml", cost: null }),
  );
  await expect(await decided(page)).toContainText(copy.order(32));
  expect(await fits()).toBe(true);
  await turnTo(page, copy.forecast.title);
  const forecast = page.getByRole("region", { name: copy.forecast.title });
  await forecast.getByRole("button", { name: "Solvent" }).click();
  await expect(forecast.getByRole("list", { name: "Solvent" }).getByRole("listitem")).toHaveCount(2);
  expect(await fits()).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
});

test("on a phone, lists the events and how right the forecast was as rows, each figure after its name", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date("2026-09-22T06:00:00.000Z"));
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  await open(page);
  await turnTo(page, copy.forecast.title);
  const [, expected = "", used = "", offBy = "", bias = "", within = ""] = copy.accuracy.periodColumns;
  const said = (list: string, figures: readonly (readonly [string, string])[]) =>
    Promise.all(
      figures.map(([column, figure]) =>
        expect(page.getByRole("list", { name: list }).getByRole("listitem")).toContainText(
          copy.accuracy.said(column, figure),
        ),
      ),
    );
  for (const title of [copy.accuracy.byPeriod, copy.accuracy.byItem]) {
    await expect(page.getByText(title, { exact: true })).toBeVisible();
  }
  await said(copy.accuracy.byPeriod, [
    [expected, "13"],
    [used, "14"],
    [offBy, copy.accuracy.percent(50)],
    [bias, copy.accuracy.bias(-7)],
    [within, copy.accuracy.percent(67)],
  ]);
  await said(copy.accuracy.byItem, [
    [expected, "10"],
    [used, "12"],
    [offBy, copy.accuracy.percent(17)],
    [bias, copy.accuracy.bias(-17)],
  ]);
  expect(await fits()).toBe(true);

  await turnTo(page, copy.eventsView);
  const events = page.getByRole("region", { name: copy.events.title });
  const event = events.getByRole("listitem");
  await expect(events.getByRole("table")).toHaveCount(0);
  for (const words of [WEDDINGS.name, WEDDINGS.city, copy.events.change(25)]) await expect(event).toContainText(words);
  await expect(event.getByRole("button", { name: copy.events.remove(WEDDINGS.name) })).toBeVisible();
  expect(await fits()).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
});

test("on a phone, lists the events with no room kept for a button to someone who may take none off", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, { "GET /api/whoami": allBut((call) => call === "POST /api/demand-events/{id}/remove") });
  await turnTo(page, copy.eventsView);
  const event = page.getByRole("region", { name: copy.events.title }).getByRole("listitem");
  await expect(event).toContainText(WEDDINGS.name);
  await expect(event.getByRole("button")).toHaveCount(0);
  await expect(event.locator("span:empty")).toHaveCount(0);
});

test("on a phone, says in the question what refused a group, and keeps it open", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const TAPE = { ...LOAN, id: "pl-3", consumable_code: "tape_strips", name: "Tape strips" };
  await open(page, {
    "GET /api/supply-plan": json({ ...PLAN, lines: [LOAN, TAPE] }),
    "POST /api/supply-plan/lines/{id}/approve": json(
      { error: { code: "invalid_request", fields: ["supplier_id"], request_id: "r-1" } },
      400,
    ),
  });
  const transfers = page.getByRole("region", { name: copy.transfers });
  await transfers.getByRole("button", { name: copy.group.approveAll(2) }).click();
  const asked = page.getByRole("dialog", { name: copy.group.check(2, "Gurgaon stockroom") });
  const approve = asked.getByRole("button", { name: copy.group.approveAll(2) });
  await approve.click();
  await expect(asked.getByRole("alert")).toHaveText(copy.errors.supplier_id);
  await expect(approve).toBeInViewport();
});

test("holds its three views' words and counts at every width and text size", async ({ page }) => {
  await open(page);
  const track = page.getByRole("radiogroup", { name: copy.view });
  await expect(track.getByText(/^\d+$/)).toHaveCount(2);
  await trackHolds(track, "the supply plan");
});

for (const [sized, windows] of Object.entries(WINDOWS))
  test(`a demand event's days hold their calendar, ${sized}`, async ({ page }) => {
    await calendarHolds(page, windows, DATES.dates, async () => {
      await open(page);
      await turnTo(page, copy.eventsView);
      await page.getByRole("button", { name: copy.events.add }).click();
      return daysButton(page.getByRole("dialog", { name: copy.events.add }));
    });
  });
