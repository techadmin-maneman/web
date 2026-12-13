// Lists narrowed to a period (docs/decisions/0392-rows-deleted-together-totals-and-periods.md): the requests, transfers
// and a client's visits over the rows the page holds; the stock movements, remedies and decided no-shows asked of the
// API for the days chosen, as only the latest are sent otherwise. Campaign links, purchase orders, claims, returns and
// recalls are tested beside their own fixtures.

import type { Locator, Page, Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import {
  answer,
  CLIENT,
  DECIDED,
  DELETION_REQUESTS,
  fails,
  GRIEVANCES,
  IMRAN,
  json,
  NUMBER_CHANGES,
  RECORD,
  STOCK,
  TASKS_READ_ON,
} from "./fixtures.ts";
import { openClient } from "./clients-fixtures.ts";
import { open as openCharges } from "./no-shows-fixtures.ts";
import { between, expectDaysNarrow } from "./period.ts";
import { open as openStock, showView } from "./stock-fixtures.ts";
import { care } from "../../apps/ops/src/content/care.ts";
import { clients, deletions, grievances, noShows, numberChanges } from "../../apps/ops/src/content.ts";
import { stock } from "../../apps/ops/src/content/stock.ts";
import { stockTransit } from "../../apps/ops/src/content/stock-transit.ts";
import { firstShown, states, tables } from "../../packages/ui/words.ts";

const bar = (page: Page, name: string): Locator => page.getByRole("search", { name });
const row = (within: Page | Locator, text: string): Locator =>
  within.locator("tbody").getByRole("row").filter({ hasText: text });
const daysOf = (route: Route) => Object.fromEntries(new URL(route.request().url()).searchParams);

test("narrows the concerns to the days they were raised on", async ({ page }) => {
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, { "GET /api/grievances": json(GRIEVANCES) });
  await page.goto("/grievances");
  await expectDaysNarrow(
    bar(page, grievances.queue.narrow),
    { from: "2027-09-14", to: "2027-09-14" },
    { kept: row(page, "Rohit Malhotra"), gone: row(page, "Vikram Sethi") },
  );
});

test("narrows the deletion requests to the days they were asked on", async ({ page }) => {
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, { "GET /api/deletion-requests": json(DELETION_REQUESTS) });
  await page.goto("/deletion-requests");
  await expectDaysNarrow(
    bar(page, deletions.queue.narrow),
    { from: "2027-08-10", to: "2027-08-18" },
    { kept: row(page, "Ashish Gill"), gone: row(page, "Karan Bose") },
  );
});

test("narrows the number changes to the days they were asked on", async ({ page }) => {
  const earlier = {
    ...NUMBER_CHANGES.changes[0],
    id: "a3000000-0000-4000-8000-000000000002",
    name: "Karan Bose",
    requested_at: "2027-09-12T06:00:00.000Z",
  };
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, {
    "GET /api/number-changes": json({
      changes: [...NUMBER_CHANGES.changes, earlier],
    }),
  });
  await page.goto("/number-changes");
  await expectDaysNarrow(
    bar(page, numberChanges.queue.narrow),
    { from: "2027-09-21", to: "2027-09-21" },
    { kept: row(page, CLIENT.name), gone: row(page, "Karan Bose") },
  );
});

test("narrows a client's visits to a period", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/visits`);
  const visits = page.getByRole("region", { name: clients.tabs[0].label, exact: true });
  expect(RECORD.visits.past[0]?.date).toBe("2027-08-22");
  await expectDaysNarrow(
    bar(page, clients.visits.narrow),
    { from: "2027-08-01", to: "2027-08-31" },
    { kept: row(visits, "22 Aug"), gone: row(visits, "25 Sep") },
  );
});

test("narrows what is on its way to the days it was sent on", async ({ page }) => {
  const sent = (id: string, quantity: number, sent_at: string) => ({
    id,
    consumable_code: "solvent",
    quantity,
    from: "central",
    to: IMRAN,
    sent_at,
    sent_by: "ops@maneman.in",
  });
  const in_transit = [sent("tr-1", 70, "2027-09-20T06:00:00.000Z"), sent("tr-2", 50, "2027-09-12T06:00:00.000Z")];
  await openStock(page, { "GET /api/stock": json({ ...STOCK, in_transit }) });
  const panel = page.getByRole("region", { name: stockTransit.title });
  await expectDaysNarrow(
    bar(page, stockTransit.narrow),
    { from: "2027-09-19", to: "2027-09-21" },
    { kept: row(panel, "70 ml"), gone: row(panel, "50 ml") },
  );
});

test("asks the API for the movements of the days chosen, and reads the latest again once none is", async ({ page }) => {
  const asked: unknown[] = [];
  const [used] = STOCK.movements;
  const july = { ...used, at: "2027-07-04T05:10:00.000Z", reason: "written_off", note: null };
  await openStock(page, {
    "GET /api/stock/movements": (route) => {
      asked.push(daysOf(route));
      return json({
        movements: [july],
        more: true,
        other_places: [],
      })(route);
    },
  });
  await showView(page, stock.views.names.movements);
  const latest = page.getByRole("region", { name: stock.movements.title });
  await expect(row(latest, "20 Sep")).toBeVisible();

  await between(bar(page, stock.movements.narrow), { from: "2027-07-01", to: "2027-07-31" });
  const ofPeriod = page.getByRole("region", { name: stock.movements.ofPeriod, exact: true });
  await expect(row(ofPeriod, stock.movements.reasons.written_off)).toBeVisible();
  await expect(row(ofPeriod, "20 Sep")).toHaveCount(0);
  // More than the API sends at once are not passed over in silence.
  await expect(ofPeriod).toContainText(firstShown(1));
  expect(asked.at(-1)).toEqual({ from: "2027-07-01", to: "2027-07-31" });

  const sent = asked.length;
  await between(bar(page, stock.movements.narrow), { from: "", to: "" });
  await expect(row(latest, "20 Sep")).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText(stock.movements.reasons.written_off);
  // One end cleared leaves the other asked for; both, and the page holds the latest already.
  expect(asked.length - sent).toBeLessThanOrEqual(1);
});

test("says a period's movements did not load, and asks again", async ({ page }) => {
  let up = false;
  await openStock(page, {
    "GET /api/stock/movements": (route) =>
      up ? json({ movements: [], more: false, other_places: [] })(route) : fails(500, "internal_error")(route),
  });
  await showView(page, stock.views.names.movements);
  await between(bar(page, stock.movements.narrow), { from: "2027-07-01" });
  const ofPeriod = page.getByRole("region", { name: stock.movements.ofPeriod, exact: true });
  await expect(ofPeriod).toContainText(states.failed);
  up = true;
  await ofPeriod.getByRole("button", { name: states.retry }).click();
  await expect(ofPeriod).toContainText(tables.none);
});

test("asks the API for the remedies of the days chosen", async ({ page }) => {
  const remedy = (id: number, name: string, given_at: string) => ({
    id: `a4000000-0000-4000-8000-00000000000${String(id)}`,
    person: { id: `11000000-0000-4000-8000-00000000000${String(id)}`, name },
    visits: 1,
    reason: "technician_late" as const,
    note: null,
    given_by: "asha@maneman.test",
    given_at,
    state: "given" as const,
  });
  const latest = [remedy(1, "Rohit Malhotra", "2027-09-20T06:00:00.000Z")];
  const spring = [remedy(2, "Vikram Sethi", "2027-03-04T06:00:00.000Z")];
  await answer(page, {
    "GET /api/remedies": (route) => {
      const { from, to } = daysOf(route);
      if (from === "2027-05-01") return json({ remedies: [], more: false })(route);
      return json({ remedies: from === "2027-03-01" && to === "2027-03-31" ? spring : latest, more: false })(route);
    },
  });
  await page.goto("/settings/remedies");
  await expect(row(page, "Rohit Malhotra")).toBeVisible();
  await between(bar(page, care.remedy.narrow), { from: "2027-03-01", to: "2027-03-31" });
  await expect(row(page, "Vikram Sethi")).toBeVisible();
  await expect(row(page, "Rohit Malhotra")).toHaveCount(0);
  // Days with none keep the table's heads, over words that say so.
  await between(bar(page, care.remedy.narrow), { from: "2027-05-01", to: "2027-05-31" });
  await expect(page.getByText(tables.none, { exact: true })).toBeVisible();
  await expect(page.getByRole("columnheader").first()).toBeVisible();
});

test("asks the API for the no-shows decided on the days chosen, each with its day", async ({ page }) => {
  const [charged] = DECIDED.cases;
  const august = {
    ...charged,
    id: "66000000-0000-4000-8000-000000000009",
    person: { id: "11000000-0000-4000-8000-000000000009", name: "Dev Anand" },
    decided_at: "2027-08-10T05:00:00.000Z",
  };
  await openCharges(page);
  await answer(page, {
    "GET /api/no-shows/decided": (route) => {
      const { from } = daysOf(route);
      if (from === undefined) return json(DECIDED)(route);
      return json({ cases: from === "2027-08-01" ? [august] : [], more: false })(route);
    },
  });
  const today = page.getByRole("region", { name: noShows.decided.title, exact: true });
  await expect(row(today, "Karan Bose")).toBeVisible();
  await between(bar(page, noShows.decided.narrow), { from: "2027-08-01", to: "2027-08-31" });
  const ofPeriod = page.getByRole("region", { name: noShows.decided.ofPeriod, exact: true });
  await expect(row(ofPeriod, "Dev Anand")).toContainText("10 Aug");
  await expect(row(ofPeriod, "Karan Bose")).toHaveCount(0);
  await between(bar(page, noShows.decided.narrow), { from: "2027-05-01", to: "2027-05-31" });
  await expect(ofPeriod.getByText(tables.none, { exact: true })).toBeVisible();
  await expect(ofPeriod.getByRole("columnheader").first()).toBeVisible();
});
