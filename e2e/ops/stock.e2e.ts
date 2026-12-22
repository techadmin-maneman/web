// Stock: what each place holds (the warehouse, hubs, stockrooms and technicians' kits), which is low, the movements
// ops record, and the places themselves (docs/decisions/0087-consumables-and-stock.md, 0155-the-stock-place-tree.md).
// Each movement shows what each place holds now beside what it will hold before
// it is sent (docs/decisions/0071-what-ops-see-before-a-setting-changes.md).

import type { Page } from "@playwright/test";
import { DISMISS } from "../../packages/ui/words.ts";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, changedBy, CONSUMABLES, fails, IMRAN, json, keeping, STOCK, type OpsReply } from "./fixtures.ts";
import {
  CLIPPER,
  heldRow,
  NO_DEMAND,
  onHand,
  open,
  openRow,
  posted,
  recording,
  ROOM,
  showBy,
  showView,
  viewTabs,
  withLot,
  withRoom,
  withTool,
} from "./stock-fixtures.ts";
import { expectNoBoxInATable } from "./no-box-in-a-table.ts";
import { expectTableFits } from "./table-fits.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { stock } from "../../apps/ops/src/content/stock.ts";
import { stockPlaces } from "../../apps/ops/src/content/stock-places.ts";
import { expectSending, heldBack } from "./form-drawer.ts";
import { stockTransit } from "../../apps/ops/src/content/stock-transit.ts";
import { stockViews } from "../../apps/ops/src/content/stock-views.ts";
import { EDITING, review } from "../../apps/ops/src/content/common.ts";
import { activity } from "../../apps/ops/src/content/activity.ts";

const WAREHOUSE = "National warehouse";

test("is a section of its own beside the technicians, titled by what it is, on On hand", async ({ page }) => {
  await open(page);
  await expect(page).toHaveTitle("Stock · Mane Man Ops");
  await expect(viewTabs(page).getByRole("link", { name: stock.views.names["on-hand"] })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("shows each item with how it stands, opening to the places that keep it, and each place to its items", async ({
  page,
}) => {
  await open(page);
  await expect(onHand(page).getByRole("columnheader")).toHaveText([stock.consumable, ...Object.values(stock.columns)]);
  await expect(onHand(page).getByRole("rowheader")).toHaveText(["Solvent", "Tape strips", opsCopy.tables.total]);
  const tape = heldRow(page, "Tape strips");
  await expect(tape.getByRole("cell").nth(0)).toContainText("129 strips");
  await expect(tape.getByRole("cell").nth(2)).toHaveText("1 low");
  await openRow(page, "Tape strips");
  await expect(heldRow(page, WAREHOUSE).getByRole("cell").nth(2)).toHaveText(
    `${stock.enough}${stock.reorderAt("50 strips")}`,
  );
  await expect(heldRow(page, WAREHOUSE).getByRole("cell").nth(4)).toHaveText("20 Sep");
  await expect(heldRow(page, "Imran Qureshi").getByRole("cell").nth(0)).toContainText("3 strips");
  await expect(heldRow(page, "Imran Qureshi").getByRole("cell").nth(2)).toContainText(stock.low);
  // A kit whose technician left keeps no level: only what is still in it.
  await expect(heldRow(page, "Sameer Bhatt (left)").getByRole("cell").nth(2)).toHaveText("");

  await showBy(page, "place");
  await expect(heldRow(page, WAREHOUSE).getByRole("cell").nth(2)).toHaveText("1 below zero");
  await openRow(page, WAREHOUSE);
  await expect(heldRow(page, "Solvent").getByRole("cell").nth(0)).toContainText("−20 ml");
  await expect(heldRow(page, "Solvent").getByRole("cell").nth(2)).toContainText(stock.belowZero);
  expect(await axeViolations(page)).toEqual([]);
});

test("sums what a search or a list leaves, and says when nothing matches", async ({ page }) => {
  await open(page);
  const tools = page.getByRole("search", { name: stock.narrow });
  await tools.getByLabel(stock.place).selectOption("Imran Qureshi");
  await expect(heldRow(page, "Tape strips").getByRole("cell").nth(0)).toContainText("3 strips");
  await tools.getByLabel(stock.columns.status).selectOption(stock.low);
  await expect(heldRow(page, "Solvent")).toHaveCount(0);
  await tools.getByRole("searchbox").fill("nothing by this name");
  await expect(onHand(page).getByRole("rowheader")).toHaveCount(0);
});

test("holds an amount in SKUs and its loose unit inside its column on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  const holdings = STOCK.holdings.map((each) => ({ ...each, quantity: 1450 }));
  await open(page, { "GET /api/stock": json({ ...STOCK, holdings }) });
  await openRow(page, "Solvent");
  const cell = heldRow(page, WAREHOUSE).getByRole("cell").first();
  await expect(cell).toContainText("14 bottles + 50 ml");
  expect(await cell.evaluate((each) => each.scrollWidth - each.clientWidth), "spills").toBe(0);
});

test("keeps an amount in two units, and a place not counted yet, on one line of a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const holdings = STOCK.holdings.map((each) => ({ ...each, quantity: 1450 }));
  await open(page, { "GET /api/stock": json({ ...STOCK, holdings }) });
  /** How many lines each of the words found takes, wherever they are drawn. */
  const linesOf = (words: string) =>
    page.locator("main").evaluate((main, found) => {
      const counts: number[] = [];
      const texts = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const text = (texts.currentNode.textContent ?? "").replaceAll("\u00a0", " ");
        for (let at = text.indexOf(found); at !== -1; at = text.indexOf(found, at + 1)) {
          const range = document.createRange();
          range.setStart(texts.currentNode, at);
          range.setEnd(texts.currentNode, at + found.length);
          const tops = [...range.getClientRects()].filter(({ width }) => width > 1).map(({ top }) => Math.round(top));
          if (tops.length > 0) counts.push(new Set(tops).size);
        }
      }
      return counts;
    }, words);
  await onHand(page)
    .getByRole("button", { name: /^Solvent/ })
    .click();
  await expect.poll(async () => (await linesOf("14 bottles + 50 ml")).length).toBeGreaterThan(1);
  expect(new Set(await linesOf("14 bottles + 50 ml"))).toEqual(new Set([1]));

  await page.goto("/stock/places");
  await expect.poll(async () => (await linesOf("Not counted yet")).length).toBeGreaterThan(0);
  expect(new Set(await linesOf("Not counted yet"))).toEqual(new Set([1]));
});

test("keeps a value in crores inside its column, at a laptop's widths and a tablet's", async ({ page }) => {
  const consumables = CONSUMABLES.consumables.map((each) => ({ ...each, sku_cost: 650_000 }));
  const holdings = STOCK.holdings.map((each) => ({ ...each, quantity: 12_500 }));
  await open(page, {
    "GET /api/stock": json({ ...STOCK, holdings }),
    "GET /api/consumables": json({ ...CONSUMABLES, consumables }),
  });
  await expect(onHand(page).getByRole("row").last()).toContainText(/\d,\d\d,\d\d,\d{3}/);
  await expectTableFits(page, onHand(page).getByRole("table"), { to: 700, inset: true });
});

test("tells two technicians of one name apart in the Place list", async ({ page }) => {
  const namesake = { ...STOCK.places[1], id: "e2e00000-0000-4000-8000-0000000000bb", city: "Delhi" };
  await open(page, { "GET /api/stock": json({ ...STOCK, places: [...STOCK.places, namesake] }) });
  const place = page.getByRole("search", { name: stock.narrow }).getByLabel(stock.place);
  await place.selectOption(stock.inCity("Imran Qureshi", "Gurgaon"));
  await expect(heldRow(page, "Tape strips").getByRole("cell").nth(0)).toContainText("3 strips");
});

test("says on a phone too that an item is retired", async ({ page }) => {
  await open(page, {
    "GET /api/stock": json({
      ...STOCK,
      consumables: STOCK.consumables.map((each) => ({ ...each, retired: each.code === "solvent" })),
    }),
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(onHand(page).getByRole("button", { name: /^Solvent/ })).toContainText(stock.retired);
  await expect(onHand(page).getByRole("button", { name: /^Tape strips/ })).not.toContainText(stock.retired);
});

// A kit with none left read Low.
test("says a place with none left of something it keeps is out, not low", async ({ page }) => {
  const empty = STOCK.holdings.map((each) =>
    each.consumable_code === "tape_strips" && each.place_id === IMRAN ? { ...each, quantity: 0 } : each,
  );
  await open(page, { "GET /api/stock": json({ ...STOCK, holdings: empty }) });
  await expect(heldRow(page, "Tape strips").getByRole("cell").nth(2)).toHaveText("1 out");
  await openRow(page, "Tape strips");
  const kit = heldRow(page, "Imran Qureshi").getByRole("cell").nth(2);
  await expect(kit).toContainText(stock.out);
  await expect(kit).not.toContainText(stock.low);
});

// A piece that arrived for a client's custom order read as ordinary stock.
test("says how many of a place's hair systems are reserved for a client's custom order", async ({ page }) => {
  const piece = {
    code: "hs-natural-9x7",
    name: "Natural 9 x 7",
    unit: "piece",
    tool: false,
    sku: "piece",
    sku_size: 1,
    retired: false,
    hair_system: true,
    reorder_kit: null,
    reorder_central: null,
    reorder_store: null,
  };
  const reserved = {
    ...STOCK,
    consumables: [...STOCK.consumables, piece],
    holdings: [
      ...STOCK.holdings,
      {
        consumable_code: piece.code,
        place_id: "central",
        quantity: 3,
        low: false,
        counted_at: null,
        reserved: 2,
        lots: [],
      },
    ],
  };
  await answer(page, { "GET /api/stock/demand": json(NO_DEMAND), "GET /api/stock": json(reserved) });
  await page.goto("/stock");
  await openRow(page, piece.name);
  await expect(heldRow(page, WAREHOUSE)).toContainText(stock.reserved(2));
  // A kit keeps no hair patch, so none is said to be out of them.
  await expect(heldRow(page, "Imran Qureshi")).toHaveCount(0);
});

test("records a delivery into the store, showing what it holds before and after", async ({ page }) => {
  await open(page, { "POST /api/stock/deliveries": json(STOCK) });
  const form = await recording(page);
  await form.getByLabel(stock.record.consumable).selectOption({ label: "Tape strips" });
  await form.getByLabel(stock.record.quantity).fill("100");
  await form.getByLabel(stock.record.note).fill("Supplier’s note 4418");
  await form.getByRole("button", { name: stock.record.check }).click();

  const check = form.getByRole("group", { name: review.title });
  await expect(check).toBeFocused();
  await expect(check).toContainText(`${WAREHOUSE}: 120 strips → 220 strips`);
  const sent = posted(page, "/api/stock/deliveries");
  await check.getByRole("button", { name: review.send }).click();
  expect((await sent).postDataJSON()).toEqual({
    consumable_code: "tape_strips",
    quantity: 100,
    note: "Supplier’s note 4418",
    lot_code: null,
    expires_on: null,
  });
  await expect(form.getByRole("status")).toHaveText(stock.recorded);
});

test("takes a delivery in SKUs, with its supplier lot and its expiry", async ({ page }) => {
  await open(page, { "POST /api/stock/deliveries": json(STOCK) });
  const form = await recording(page);
  await form.getByLabel(stock.record.consumable).selectOption({ label: "Solvent" });
  await form.getByLabel(stock.record.inUnit(stock.record.quantity, "bottles")).fill("5");
  // A delivery is whole bottles.
  await expect(form.getByLabel(stock.record.inUnit(stock.record.loose, "ml"))).toHaveCount(0);
  await form.getByLabel(stock.record.lot).fill("SV-2611");
  await form.getByLabel(stock.record.expires).fill("2027-11-30");
  await form.getByRole("button", { name: stock.record.check }).click();
  const sent = posted(page, "/api/stock/deliveries");
  await form.getByRole("button", { name: review.send }).click();
  expect((await sent).postDataJSON()).toMatchObject({ quantity: 500, lot_code: "SV-2611", expires_on: "2027-11-30" });
});

test("says when the soonest lot a place holds expires, and writes off the lot named", async ({ page }) => {
  await open(page, { "GET /api/stock": json(withLot), "POST /api/stock/write-offs": json(withLot) });
  await expect(heldRow(page, "Tape strips").getByRole("cell").nth(3)).toContainText("31 Oct");

  const form = await recording(page);
  await form.getByLabel(stock.record.kinds.write_off).check();
  await form.getByLabel(stock.record.consumable).selectOption({ label: "Tape strips" });
  await form.getByLabel(stock.record.lostLot).selectOption({ label: "TS-0901 · expires 31 Oct" });
  await form.getByLabel(stock.record.quantity).fill("20");
  await form.getByLabel(stock.record.lossNote).fill("Past its date");
  await form.getByRole("button", { name: stock.record.check }).click();
  const sent = posted(page, "/api/stock/write-offs");
  await form.getByRole("button", { name: review.send }).click();
  expect((await sent).postDataJSON()).toMatchObject({ lot_id: "lot-1", quantity: 20 });
});

test("a transfer shows both places, and says when the store would hold less than nothing", async ({ page }) => {
  await open(page, { "POST /api/stock/transfers": json(STOCK) });
  const form = await recording(page);
  await form.getByLabel(stock.record.kinds.transfer).check();
  await form.getByLabel(stock.record.consumable).selectOption({ label: "Solvent" });
  await form.getByLabel(stock.record.from, { exact: true }).selectOption({ label: WAREHOUSE });
  await form.getByLabel(stock.record.to, { exact: true }).selectOption({ label: "Imran Qureshi" });
  await form.getByLabel(stock.record.inUnit(stock.record.quantity, "bottles")).fill("1");
  await form.getByLabel(stock.record.inUnit(stock.record.loose, "ml")).fill("20");
  await form.getByRole("button", { name: stock.record.check }).click();
  const check = form.getByRole("group", { name: review.title });
  await expect(check).toContainText(stock.confirm.onItsWay("Imran Qureshi"));
  await check.getByRole("button", { name: DISMISS.back }).click();

  // Handed over in person, it arrives at once.
  await form.getByLabel(stock.record.waitForScan).uncheck();
  await form.getByRole("button", { name: stock.record.check }).click();
  await expect(check).toContainText(`${WAREHOUSE}: -20 ml → -140 ml`);
  await expect(check).toContainText("Imran Qureshi: 1 bottle + 50 ml → 2 bottles + 70 ml");
  await expect(check).toContainText(`${WAREHOUSE} would go below zero`);
  const sent = posted(page, "/api/stock/transfers");
  await check.getByRole("button", { name: review.send }).click();
  expect((await sent).postDataJSON()).toEqual({
    consumable_code: "solvent",
    quantity: 120,
    from: "central",
    to: IMRAN,
    wait_for_scan: false,
  });
});

test("will not move stock to the place it is in", async ({ page }) => {
  await open(page);
  const form = await recording(page);
  await form.getByLabel(stock.record.kinds.transfer).check();
  await form.getByLabel(stock.record.from, { exact: true }).selectOption({ label: "Imran Qureshi" });
  await form.getByLabel(stock.record.to, { exact: true }).selectOption({ label: "Imran Qureshi" });
  await form.getByLabel(stock.record.quantity).fill("2");
  await expect(form.getByRole("button", { name: stock.record.check })).toBeDisabled();
});

test("a count shows the figure it finds, and one that agrees says it records only the count", async ({ page }) => {
  await open(page, { "POST /api/stock/counts": json(STOCK) });
  const form = await recording(page);
  await form.getByLabel(stock.record.kinds.count).check();
  await form.getByLabel(stock.record.consumable).selectOption({ label: "Tape strips" });
  await form.getByLabel(stock.record.place).selectOption({ label: "Imran Qureshi" });
  await form.getByLabel(stock.record.counted).fill("3");
  await form.getByRole("button", { name: stock.record.check }).click();
  await expect(form.getByRole("group", { name: review.title })).toContainText(stock.confirm.same);

  await form.getByRole("button", { name: DISMISS.back }).click();
  await form.getByLabel(stock.record.counted).fill("2");
  await form.getByRole("button", { name: stock.record.check }).click();
  await expect(form.getByRole("group", { name: review.title })).toContainText("Imran Qureshi: 3 strips → 2 strips");
  const sent = posted(page, "/api/stock/counts");
  await form.getByRole("button", { name: review.send }).click();
  expect((await sent).postDataJSON()).toEqual({
    consumable_code: "tape_strips",
    place_id: IMRAN,
    counted: 2,
    note: null,
    lot_code: null,
    expires_on: null,
  });
});

test("counts whole bottles and what is loose in an open one, either alone", async ({ page }) => {
  await open(page, { "POST /api/stock/counts": json(STOCK) });
  const form = await recording(page);
  await form.getByLabel(stock.record.kinds.count).check();
  await form.getByLabel(stock.record.consumable).selectOption({ label: "Solvent" });
  await form.getByLabel(stock.record.place).selectOption({ label: "Imran Qureshi" });
  const bottles = form.getByLabel(stock.record.inUnit(stock.record.counted, "bottles"));
  const loose = form.getByLabel(stock.record.inUnit(stock.record.loose, "ml"));
  const check = form.getByRole("button", { name: stock.record.check });
  await expect(check).toBeDisabled();
  await bottles.fill("1");
  await loose.fill("50");
  await check.click();
  await expect(form.getByRole("group", { name: review.title })).toContainText(stock.confirm.same);

  await form.getByRole("button", { name: DISMISS.back }).click();
  await loose.fill("2.5");
  await expect(check).toBeDisabled();
  await bottles.fill("");
  await loose.fill("30");
  await check.click();
  await expect(form.getByRole("group", { name: review.title })).toContainText(
    "Imran Qureshi: 1 bottle + 50 ml → 30 ml",
  );
  const sent = posted(page, "/api/stock/counts");
  await form.getByRole("button", { name: review.send }).click();
  expect((await sent).postDataJSON()).toMatchObject({ consumable_code: "solvent", place_id: IMRAN, counted: 30 });
});

test("a loss needs its words, and a refusal names what was wrong", async ({ page }) => {
  await open(page, { "POST /api/stock/write-offs": fails(400, "invalid_request", ["place_id"]) });
  const form = await recording(page);
  await form.getByLabel(stock.record.kinds.write_off).check();
  await form.getByLabel(stock.record.quantity).fill("2");
  await expect(form.getByRole("button", { name: stock.record.check })).toBeDisabled();

  await form.getByLabel(stock.record.lossNote).fill("Two burst in the heat");
  await form.getByRole("button", { name: stock.record.check }).click();
  await form.getByRole("button", { name: review.send }).click();
  await expect(page.getByText("Unknown place. Here’s the latest.")).toBeVisible();
});

test("lists the latest movements, a job’s use under the technician who recorded it", async ({ page }) => {
  await open(page);
  await showView(page, stock.views.names.movements);
  const movements = page.getByRole("region", { name: stock.movements.title });
  const used = movements.getByRole("row").filter({ hasText: stock.movements.reasons.used });
  await expect(used).toContainText("Tape strips");
  await expect(used).toContainText("−4 strips");
  await expect(used.getByRole("cell").last()).toHaveText("Imran Qureshi");
  const received = movements.getByRole("row").filter({ hasText: stock.movements.reasons.received });
  await expect(received).toContainText("+100");
  await expect(received.getByRole("cell").nth(4)).toContainText("Supplier’s note 4417");
});

// On Movements, taller than the window, the views' row shrank to a line, its tabs out of reach: the page scrolls, so
// what stands in it keeps its height.
test("keeps its views' tabs whole on a view taller than the window", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 480 });
  await open(page);
  const views = viewTabs(page);
  for (const view of [stock.views.names.movements, stock.views.names.places]) {
    await views.getByRole("link", { name: view, exact: true }).click();
    await expect(views.getByRole("link", { name: view, exact: true })).toHaveAttribute("aria-current", "page");
    expect((await views.boundingBox())?.height ?? 0).toBeGreaterThan(30);
  }
  await views.getByRole("link", { name: stock.views.names["on-hand"], exact: true }).click();
  await expect(onHand(page)).toBeVisible();
});

test("sorts the movements by a column, and narrows them by a list or a search", async ({ page }) => {
  await open(page);
  await showView(page, stock.views.names.movements);
  const movements = page.getByRole("region", { name: stock.movements.title });
  const rows = movements.getByRole("row");
  await expect(movements.getByRole("columnheader", { name: activity.columns.when })).toHaveAttribute(
    "aria-sort",
    "descending",
  );
  await expect(rows.nth(1)).toContainText(stock.movements.reasons.used);

  await movements.getByRole("button", { name: stock.movements.columns[3], exact: true }).click();
  await expect(movements.getByRole("columnheader", { name: stock.movements.columns[3] })).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
  await expect(rows.nth(1)).toContainText("−4");
  await movements.getByRole("button", { name: stock.movements.columns[3], exact: true }).click();
  await expect(rows.nth(1)).toContainText("+100");

  await movements.getByLabel(opsCopy.clients.payments.refundReason).selectOption("Delivered");
  await expect(rows).toHaveCount(2);
  await expect(movements).toContainText("1 of 2");
  await movements.getByRole("button", { name: opsCopy.tables.clear, exact: true }).click();
  await expect(rows).toHaveCount(3);

  await movements.getByLabel(opsCopy.tables.search).fill("imran");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toContainText(stock.movements.reasons.used);
  await movements.getByLabel(opsCopy.tables.search).fill("nothing like it");
  await expect(movements.getByText(opsCopy.tables.none)).toBeVisible();
});

test("adds a stockroom under the warehouse, and closes it again", async ({ page }) => {
  const kept = keeping(STOCK);
  await open(page, {
    "GET /api/stock": kept.read,
    "POST /api/stock/places": kept.to(withRoom),
    [`POST /api/stock/places/${ROOM}`]: kept.to(STOCK),
  });
  await showView(page, stock.views.names.places);
  const places = page.getByRole("region", { name: stockPlaces.title });
  await expect(places.getByRole("button", { name: stockPlaces.open(WAREHOUSE) })).toBeVisible();
  await expect(places.getByRole("columnheader", { name: stockPlaces.itemsHeld })).toBeVisible();
  await expect(places.getByRole("row").filter({ hasText: "Imran Qureshi" }).getByRole("cell").nth(2)).toHaveText("2");
  await places.getByRole("button", { name: stockPlaces.add.title }).click();
  const add = page.getByRole("dialog", { name: stockPlaces.add.title });
  await add.getByLabel(stockPlaces.add.name).fill("Gurgaon stockroom");
  await add.getByLabel(stockPlaces.add.city).selectOption("Gurgaon");
  const added = posted(page, "/api/stock/places");
  await add.getByRole("button", { name: stockPlaces.add.add, exact: true }).click();
  expect((await added).postDataJSON()).toEqual({
    kind: "stockroom",
    name: "Gurgaon stockroom",
    parent_id: "central",
    city: "Gurgaon",
  });

  await places.getByRole("button", { name: stockPlaces.open("Gurgaon stockroom") }).click();
  const record = page.getByRole("dialog", { name: "Gurgaon stockroom" });
  await record.getByRole("button", { name: stockPlaces.closing.label("Gurgaon stockroom") }).click();
  await expect(record.getByText(stockPlaces.closing.warning("Gurgaon stockroom"))).toBeVisible();
  const closed = posted(page, `/api/stock/places/${ROOM}`);
  await record.getByRole("button", { name: stockPlaces.closing.confirm, exact: true }).click();
  expect((await closed).postDataJSON()).toEqual({ active: false });
  await expect(places.getByRole("button", { name: stockPlaces.open("Gurgaon stockroom") })).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);
});

const ROOM_ADDRESS = "Unit 4, Sector 44\nGurgaon 122003";
const addressed = {
  ...withRoom,
  places: withRoom.places.map((each) => (each.id === ROOM ? { ...each, delivery_address: ROOM_ADDRESS } : each)),
} satisfies OpsReply<"/api/stock">;

async function roomRecord(page: Page) {
  await showView(page, stock.views.names.places);
  const places = page.getByRole("region", { name: stockPlaces.title });
  await places.getByRole("button", { name: stockPlaces.open("Gurgaon stockroom") }).click();
  return page.getByRole("dialog", { name: "Gurgaon stockroom" });
}

test("gives a stockroom the address its orders are delivered to, a line at a time", async ({ page }) => {
  const kept = keeping(withRoom);
  await open(page, { "GET /api/stock": kept.read, [`POST /api/stock/places/${ROOM}`]: kept.to(addressed) });
  const record = await roomRecord(page);
  await expect(record).toContainText(stockPlaces.change.notSet);
  await record.getByRole("button", { name: `${EDITING.change} ${stockPlaces.change.deliveryAddress}` }).click();
  await record.getByRole("textbox", { name: stockPlaces.change.deliveryAddress }).fill(ROOM_ADDRESS);
  const sent = posted(page, `/api/stock/places/${ROOM}`);
  await record.getByRole("button", { name: EDITING.save, exact: true }).click();
  expect((await sent).postDataJSON()).toEqual({ delivery_address: ROOM_ADDRESS });
  await expect(record).toContainText("Unit 4, Sector 44");
});

test("keeps a stockroom's address while an order is still to arrive there", async ({ page }) => {
  await open(page, {
    "GET /api/stock": json(addressed),
    [`POST /api/stock/places/${ROOM}`]: fails(400, "invalid_request", ["delivery_address"]),
  });
  const record = await roomRecord(page);
  await record.getByRole("button", { name: `${EDITING.change} ${stockPlaces.change.deliveryAddress}` }).click();
  await record.getByRole("textbox", { name: stockPlaces.change.deliveryAddress }).fill("");
  await record.getByRole("button", { name: EDITING.save, exact: true }).click();
  await expect(record).toContainText(stockPlaces.change.awaited);
});

test("keeps a stockroom open while an order is still to arrive there", async ({ page }) => {
  await open(page, {
    "GET /api/stock": json(addressed),
    [`POST /api/stock/places/${ROOM}`]: fails(400, "invalid_request", ["active", "awaited"]),
  });
  const record = await roomRecord(page);
  await record.getByRole("button", { name: stockPlaces.closing.label("Gurgaon stockroom") }).click();
  await record.getByRole("button", { name: stockPlaces.closing.confirm, exact: true }).click();
  await expect(record).toContainText(stockPlaces.closing.awaited);
  expect(await axeViolations(page)).toEqual([]);
});

test("keeps a stockroom open while it still holds stock, and says to empty it", async ({ page }) => {
  await open(page, {
    "GET /api/stock": json(addressed),
    [`POST /api/stock/places/${ROOM}`]: fails(400, "invalid_request", ["active"]),
  });
  const record = await roomRecord(page);
  await record.getByRole("button", { name: stockPlaces.closing.label("Gurgaon stockroom") }).click();
  await record.getByRole("button", { name: stockPlaces.closing.confirm, exact: true }).click();
  await expect(record).toContainText(stockPlaces.errors.active);
  await expect(record).not.toContainText(stockPlaces.closing.awaited);
});

const SENT = {
  consumable_code: "solvent",
  from: "central",
  to: ROOM,
  sent_at: "2027-09-20T06:00:00.000Z",
  sent_by: "ops@maneman.in",
};

const ON_THE_WAY = {
  ...withRoom,
  in_transit: [
    { ...SENT, id: "tr-1", quantity: 200 },
    { ...SENT, id: "tr-2", quantity: 50 },
  ],
} satisfies OpsReply<"/api/stock">;

test("keeps what is on its way to the page on a narrow screen, where from beneath where to", async ({ page }) => {
  await open(page, { "GET /api/stock": json(ON_THE_WAY) });
  const panel = page.getByRole("region", { name: stockTransit.title });
  await expectTableFits(page, panel.getByRole("table"));
  const row = panel.getByRole("row").filter({ hasText: "50 ml" });
  await expect(row.getByText(`${stockTransit.columns[2]}: National warehouse`)).toBeVisible();
  await expect(row.getByText(`${stockTransit.columns[4]}: Mon 20 Sep`)).toBeVisible();
  const first = panel.getByRole("row").nth(1);
  await expect(first).not.toContainText("50 ml");
  const sort = panel.getByLabel(opsCopy.tables.sortBy);
  await sort.selectOption({ label: opsCopy.tables.sortedAs(stockTransit.columns[1], true) });
  await expect(first).toContainText("50 ml");
});

test("receives a transfer short, saying what was lost on the way", async ({ page }) => {
  const kept = keeping(ON_THE_WAY);
  const receiving = heldBack(kept.to(withRoom));
  await open(page, {
    "GET /api/stock": kept.read,
    "POST /api/stock/transfers/{id}/receive": receiving.reply,
    "POST /api/stock/transfers/{id}/send-back": kept.to(withRoom),
  });
  const panel = page.getByRole("region", { name: stockTransit.title });
  await expect(panel.getByRole("row").filter({ hasText: "2 bottles" })).toHaveCount(1);
  await expect(panel.getByRole("row").filter({ hasText: "50 ml" })).toHaveCount(1);
  await panel
    .getByRole("button", { name: stockTransit.receiveLabel("Solvent", "Gurgaon stockroom") })
    .first()
    .click();
  const drawer = page.getByRole("dialog", { name: stockTransit.receiveLabel("Solvent", "Gurgaon stockroom") });
  await expect(drawer).toContainText(stockTransit.sentFrom("National warehouse"));
  const arrived = drawer.getByLabel(stock.record.inUnit(stockTransit.arrived, "bottles"));
  await expect(arrived).toHaveValue("2");
  await arrived.fill("1");
  await expect(drawer).toContainText(stockTransit.short("1 bottle"));
  expect(await axeViolations(page)).toEqual([]);
  const received = posted(page, "/api/stock/transfers/tr-1/receive");
  await drawer.getByRole("button", { name: stockTransit.confirm }).click();
  expect((await received).postDataJSON()).toEqual({ received: 100 });
  await expectSending(drawer);
  receiving.release();
  await expect(drawer).toHaveCount(0);
  // The panel goes with the last transfer, and the words stay.
  await expect(panel).toHaveCount(0);
  await expect(page.getByText(stockTransit.received, { exact: true })).toBeVisible();
  await expect(page.locator("#content")).toBeFocused();
});

test("says each transfer is received while others are still on their way, and nothing of one sent back", async ({
  page,
}) => {
  const three = { ...ON_THE_WAY, in_transit: [...ON_THE_WAY.in_transit, { ...SENT, id: "tr-3", quantity: 75 }] };
  const left = (from: number) => ({ ...three, in_transit: three.in_transit.slice(from) });
  const kept = keeping(three);
  await open(page, {
    "GET /api/stock": kept.read,
    "POST /api/stock/transfers/{id}/receive": kept.to(left(2)),
    "POST /api/stock/transfers/{id}/send-back": kept.to(left(1)),
  });
  const panel = page.getByRole("region", { name: stockTransit.title });
  const said = page.getByText(stockTransit.received, { exact: true });
  await panel
    .getByRole("button", { name: stockTransit.sendBackLabel("Solvent", "National warehouse") })
    .first()
    .click();
  const receive = stockTransit.receiveLabel("Solvent", "Gurgaon stockroom");
  await expect(panel.getByRole("button", { name: receive })).toHaveCount(2);
  await expect(said).toHaveCount(0);
  const title = panel.getByRole("heading", { name: stockTransit.title });
  await expect(title).toBeFocused();

  await panel.getByRole("button", { name: receive }).first().click();
  await page.getByRole("dialog", { name: receive }).getByRole("button", { name: stockTransit.confirm }).click();
  await expect(said).toBeVisible();
  await expect(panel.getByRole("button", { name: receive })).toHaveCount(1);
  await expect(title).toBeFocused();
});

test("says in its drawer why a transfer was not received, and closes it once received elsewhere", async ({ page }) => {
  const elsewhere = changedBy(ON_THE_WAY, withRoom, fails(409, "transfer_settled"));
  let tries = 0;
  await open(page, {
    "GET /api/stock": elsewhere.read,
    "POST /api/stock/transfers/{id}/receive": (route) => {
      tries += 1;
      return tries === 1 ? fails(403, "not_permitted")(route) : elsewhere.write(route);
    },
  });
  const panel = page.getByRole("region", { name: stockTransit.title });
  const receive = stockTransit.receiveLabel("Solvent", "Gurgaon stockroom");
  await panel.getByRole("button", { name: receive }).first().click();
  const drawer = page.getByRole("dialog", { name: receive });
  await drawer.getByLabel(stockTransit.note).fill("Box dented.");
  await drawer.getByRole("button", { name: stockTransit.confirm }).click();
  await expect(drawer.getByText(stockTransit.errors.not_permitted, { exact: true })).toBeVisible();
  await expect(drawer.getByLabel(stockTransit.note)).toHaveValue("Box dented.");

  await drawer.getByRole("button", { name: stockTransit.confirm }).click();
  await expect(page.getByText(stockTransit.errors.transfer_settled)).toBeVisible();
  for (const gone of [drawer, panel]) await expect(gone).toHaveCount(0);
});

// Tools are listed one by one in Inventory › Tools (docs/decisions/0378-tools-and-kits.md).
test("counts no technicians’ tool in what is held or recorded, and lists one on its way", async ({ page }) => {
  await open(page, { "GET /api/stock": json(withTool) });
  const held = [...STOCK.consumables.map((each) => each.name), opsCopy.tables.total];
  await expect(onHand(page).getByRole("rowheader")).toHaveText(held, { useInnerText: true });
  const onItsWay = page.getByRole("region", { name: stockTransit.title }).getByRole("row", { name: CLIPPER.name });
  await expect(onItsWay).toContainText("1 piece");
  await expect(onItsWay).toContainText("Imran Qureshi");

  const form = await recording(page);
  await expect(form.getByLabel(stock.record.consumable).getByRole("option", { name: "Solvent" })).toHaveCount(1);
  await expect(form.getByLabel(stock.record.consumable).getByRole("option", { name: CLIPPER.name })).toHaveCount(0);
});

test("lists the lots that expire soon", async ({ page }) => {
  const soon = { id: "lot-2", lot_code: "SV-0930", expires_on: "2027-09-30", quantity: 150 };
  const expiring = {
    ...STOCK,
    holdings: STOCK.holdings.map((holding) =>
      holding.consumable_code === "solvent" && holding.place_id === IMRAN ? { ...holding, lots: [soon] } : holding,
    ),
  };
  await answer(page, { "GET /api/stock/demand": json(NO_DEMAND), "GET /api/stock": json(expiring) });
  await page.goto("/stock");
  await showView(page, stock.views.names.expiring);
  const panel = page.getByRole("region", { name: stockViews.expiring.title });
  await expect(panel.getByRole("row").filter({ hasText: "SV-0930" })).toContainText("Imran Qureshi");
  expect(await axeViolations(page)).toEqual([]);
});

test("shows what the next four weeks will use beside what each city holds, and the fits at risk", async ({ page }) => {
  const ahead = {
    days: 28,
    demand: [{ consumable_code: "solvent", city: "Gurgaon", expected: 156, held: 150 }],
    at_risk: [
      { appointment_id: "ap-9", window_start: "2027-09-24T05:30:00.000Z", city: "Gurgaon", consumable_code: null },
    ],
    kits_short: [],
  } satisfies OpsReply<"/api/stock/demand">;
  await open(page, { "GET /api/stock/demand": json(ahead) });
  const panel = page.getByRole("region", { name: stockViews.demand.title(28) });
  await expect(panel.getByRole("row").filter({ hasText: "Solvent" })).toContainText(
    stockViews.demand.short("1 bottle"),
  );
  await expect(panel).toContainText(stockViews.demand.fit("Fri 24 Sep", "Gurgaon", stockViews.demand.noProfile));
});

// The weeks ahead (docs/decisions/0308-the-inventory-screens-to-the-22-november-redesign.md): a kit short for its
// technician's visits already allotted is named with what to send it, beside the city's own shortfall over the weeks.
test("names a kit short for its technician's allotted visits beside the city's shortfall, and Enough where neither is", async ({
  page,
}) => {
  const ahead = {
    days: 28,
    demand: [
      { consumable_code: "solvent", city: "Gurgaon", expected: 156, held: 150 },
      { consumable_code: "tape_strips", city: "Gurgaon", expected: 20, held: 120 },
    ],
    at_risk: [],
    kits_short: [
      {
        technician_id: IMRAN,
        technician: "Imran Qureshi",
        city: "Gurgaon",
        consumable_code: "solvent",
        expected: 40,
        held: 25,
      },
    ],
  } satisfies OpsReply<"/api/stock/demand">;
  await open(page, { "GET /api/stock/demand": json(ahead) });
  const panel = page.getByRole("region", { name: stockViews.demand.title(28) });
  const solvent = panel.getByRole("row").filter({ hasText: "Solvent" });
  await expect(solvent).toContainText(stockViews.demand.send("1 bottle", "Imran"));
  await expect(solvent).toContainText(stockViews.demand.short("1 bottle"));
  await expect(solvent).not.toContainText(stockViews.demand.enough);
  await expect(panel.getByRole("row").filter({ hasText: "Tape strips" })).toContainText(stockViews.demand.enough);
});

test("meets WCAG 2.2 AA, no box in a table, with a movement being checked as well", async ({ page }) => {
  await open(page);
  expect(await axeViolations(page)).toEqual([]);

  const form = await recording(page);
  await expectNoBoxInATable(page, stock.record.title);
  await form.getByLabel(stock.record.quantity).fill("5");
  await form.getByRole("button", { name: stock.record.check }).click();
  await expect(form.getByRole("group", { name: review.title })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

test("keeps the movements to the page on a narrow laptop, who made one beneath why", async ({ page }) => {
  await open(page);
  await showView(page, stock.views.names.movements);
  const table = page.getByRole("region", { name: stock.movements.title }).getByRole("table");
  await expectTableFits(page, table, { to: 700 });
  const used = table.getByRole("row").filter({ hasText: stock.movements.reasons.used }).first();
  await expect(used.getByRole("cell").nth(4)).toContainText(/\n\S/, { useInnerText: true });
});

test("keeps a hair patch's long name inside its column on a laptop and a tablet", async ({ page }) => {
  const [first, ...rest] = STOCK.consumables;
  const consumables = [{ ...first, name: "Classic · 7 × 9 in · #1B · 10% grey · 100% density" }, ...rest];
  await open(page, { "GET /api/stock": json({ ...STOCK, consumables }) });
  await expectTableFits(page, onHand(page).getByRole("table"));
  await page.setViewportSize({ width: 1440, height: 900 });
  await showBy(page, "place");
  await expectTableFits(page, onHand(page).getByRole("table"));
});

test("keeps what a place holds to the page on a narrow tablet, its last count beneath an item's name", async ({
  page,
}) => {
  await open(page);
  await openRow(page, "Tape strips");
  await expectTableFits(page, onHand(page).getByRole("table"));
  await expect(heldRow(page, WAREHOUSE).getByText(stock.phone.counted("20 Sep"))).toBeVisible();
});
