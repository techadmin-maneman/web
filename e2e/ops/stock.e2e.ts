// Stock: what each place holds (the warehouse, hubs, stockrooms and technicians' kits), which is low, the movements
// ops record, and the places themselves (docs/decisions/0087-consumables-and-stock.md, 0155-the-stock-place-tree.md).
// Each movement shows what each place holds now beside what it will hold before
// it is sent (docs/decisions/0071-what-ops-see-before-a-setting-changes.md).

import type { Page } from "@playwright/test";
import { DISMISS, SAID } from "../../packages/ui/words.ts";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { CONSUMABLES, fails, IMRAN, json, keeping, STOCK, type OpsReply } from "./fixtures.ts";
import {
  CLIPPER,
  heldRow,
  NOTHING_TO_SEND,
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
import { move } from "./stock-to-send-fixtures.ts";
import { expectNoBoxInATable } from "./no-box-in-a-table.ts";
import { expectTableFits } from "./table-fits.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { stock } from "../../apps/ops/src/content/stock.ts";
import { stockPlaces } from "../../apps/ops/src/content/stock-places.ts";
import { stockToSend } from "../../apps/ops/src/content/stock-to-send.ts";
import { stockViews } from "../../apps/ops/src/content/stock-views.ts";
import { EDITING, review } from "../../apps/ops/src/content/common.ts";
import { activity } from "../../apps/ops/src/content/activity.ts";
import { drawerNamed } from "./form-drawer.ts";

const WAREHOUSE = "National warehouse";

test("is a section of its own beside the technicians, titled by what it is, its views its tabs", async ({ page }) => {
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
  await expect(onHand(page).getByRole("columnheader")).toHaveText([
    stock.consumable,
    ...Object.values(stock.columns),
    stockToSend.columns.action,
  ]);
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
        free: 1,
        lots: [],
      },
    ],
  };
  await open(page, { "GET /api/stock": json(reserved) });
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

  const check = form.locator("[data-question]");
  await expect(form.getByRole("button", { name: DISMISS.back })).toBeFocused();
  await expect(check).toContainText(`${WAREHOUSE}: 120 strips → 220 strips`);
  const sent = posted(page, "/api/stock/deliveries");
  await form.getByRole("button", { name: review.send }).click();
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
  // The check up over an expiry left empty, and words typed in it that name no day: it goes back to them, unsent.
  const expires = form.getByRole("combobox", { name: stock.record.expires });
  let isSent = false;
  page.on("request", (request) => {
    isSent ||= request.url().endsWith("/api/stock/deliveries");
  });
  await form.getByRole("button", { name: stock.record.check }).click();
  await expires.fill("31 Feb");
  await expires.press("Tab");
  await form.getByRole("button", { name: review.send }).click();
  await expect(form.getByRole("button", { name: stock.record.check })).toBeVisible();
  await expect(expires).toBeFocused();
  expect(isSent).toBe(false);
  await expires.fill("2027-11-30");
  await expires.press("Tab");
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
  const check = form.locator("[data-question]");
  await expect(check).toContainText(stock.confirm.onItsWay("Imran Qureshi"));
  await form.getByRole("button", { name: DISMISS.back }).click();

  // Handed over in person, it arrives at once.
  await form.getByLabel(stock.record.waitForScan).uncheck();
  await form.getByRole("button", { name: stock.record.check }).click();
  await expect(check).toContainText(`${WAREHOUSE}: −20 ml → −140 ml`);
  await expect(check).toContainText("Imran Qureshi: 1 bottle + 50 ml → 2 bottles + 70 ml");
  await expect(check).toContainText(`${WAREHOUSE} would go below zero`);
  const sent = posted(page, "/api/stock/transfers");
  await form.getByRole("button", { name: review.send }).click();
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
  await form.getByRole("button", { name: stock.record.check }).click();
  await expect(form.getByLabel(stock.record.to, { exact: true })).toBeFocused();
  await expect(form.getByRole("group", { name: review.title })).toHaveCount(0);
});

test("a count shows the figure it finds, and one that agrees says it records only the count", async ({ page }) => {
  await open(page, { "POST /api/stock/counts": json(STOCK) });
  const form = await recording(page);
  await form.getByLabel(stock.record.kinds.count).check();
  await form.getByLabel(stock.record.consumable).selectOption({ label: "Tape strips" });
  await form.getByLabel(stock.record.place).selectOption({ label: "Imran Qureshi" });
  await form.getByLabel(stock.record.counted).fill("3");
  await form.getByRole("button", { name: stock.record.check }).click();
  await expect(form.locator("[data-question]")).toContainText(stock.confirm.same);

  await form.getByRole("button", { name: DISMISS.back }).click();
  await form.getByLabel(stock.record.counted).fill("2");
  await form.getByRole("button", { name: stock.record.check }).click();
  await expect(form.locator("[data-question]")).toContainText("Imran Qureshi: 3 strips → 2 strips");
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
  await check.click();
  await expect(bottles).toBeFocused();
  await bottles.fill("1");
  await loose.fill("50");
  await check.click();
  await expect(form.locator("[data-question]")).toContainText(stock.confirm.same);

  await form.getByRole("button", { name: DISMISS.back }).click();
  await loose.fill("2.5");
  await check.click();
  await expect(loose).toBeFocused();
  await expect(form.getByRole("group", { name: review.title })).toHaveCount(0);
  await bottles.fill("");
  await loose.fill("30");
  await check.click();
  await expect(form.locator("[data-question]")).toContainText("Imran Qureshi: 1 bottle + 50 ml → 30 ml");
  const sent = posted(page, "/api/stock/counts");
  await form.getByRole("button", { name: review.send }).click();
  expect((await sent).postDataJSON()).toMatchObject({ consumable_code: "solvent", place_id: IMRAN, counted: 30 });
});

test("a loss needs its words, and a refusal names what was wrong", async ({ page }) => {
  await open(page, { "POST /api/stock/write-offs": fails(400, "invalid_request", ["place_id"]) });
  const form = await recording(page);
  await form.getByLabel(stock.record.kinds.write_off).check();
  await form.getByLabel(stock.record.quantity).fill("2");
  await form.getByRole("button", { name: stock.record.check }).click();
  await expect(form.getByLabel(stock.record.lossNote)).toBeFocused();
  await expect(form.getByLabel(stock.record.lossNote)).toHaveAttribute("aria-invalid", "true");

  await form.getByLabel(stock.record.lossNote).fill("Two burst in the heat");
  await form.getByRole("button", { name: stock.record.check }).click();
  await form.getByRole("button", { name: review.send }).click();
  // The place had changed since the page opened, so the page is read again with no form open, and says why itself.
  await expect(form).toHaveCount(0);
  await expect(page.getByText(stock.errors.place_id)).toBeVisible();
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

  await movements.getByRole("searchbox", { name: opsCopy.tables.search }).fill("imran");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toContainText(stock.movements.reasons.used);
  await movements.getByRole("searchbox", { name: opsCopy.tables.search }).fill("nothing like it");
  await expect(movements.getByText(opsCopy.tables.none)).toBeVisible();
});

test("adds a stockroom under the warehouse, closes it, and Undo opens it again", async ({ page }) => {
  const kept = keeping(STOCK);
  await open(page, {
    "GET /api/stock": kept.read,
    "POST /api/stock/places": kept.to(withRoom),
    [`POST /api/stock/places/${ROOM}`]: (route) => {
      const { active } = route.request().postDataJSON() as { active: boolean };
      return (active ? kept.to(withRoom) : kept.to(STOCK, json({ ...STOCK, undo: true })))(route);
    },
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
  const closed = posted(page, `/api/stock/places/${ROOM}`);
  await record.getByRole("button", { name: stockPlaces.closing.label("Gurgaon stockroom") }).click();
  expect((await closed).postDataJSON()).toEqual({ active: false });
  await expect(places.getByRole("button", { name: stockPlaces.open("Gurgaon stockroom") })).toHaveCount(0);
  await expect(record).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);

  const opened = posted(page, `/api/stock/places/${ROOM}`);
  await page.getByRole("button", { name: SAID.undo, exact: true }).click();
  expect((await opened).postDataJSON()).toEqual({ active: true });
  await expect(places.getByRole("button", { name: stockPlaces.open("Gurgaon stockroom") })).toBeVisible();
  await expect(record).toHaveCount(0);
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
  return drawerNamed(page, "Gurgaon stockroom");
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
  await expect(page.getByRole("alert")).toHaveText(`Gurgaon stockroom: ${stockPlaces.closing.awaited}`);
  await expect(record.getByRole("button", { name: stockPlaces.closing.label("Gurgaon stockroom") })).toBeEnabled();
  expect(await axeViolations(page)).toEqual([]);
});

test("keeps a stockroom open while a transfer is still to arrive there", async ({ page }) => {
  await open(page, {
    "GET /api/stock": json(addressed),
    [`POST /api/stock/places/${ROOM}`]: fails(400, "invalid_request", ["active", "in_transit"]),
  });
  const record = await roomRecord(page);
  await record.getByRole("button", { name: stockPlaces.closing.label("Gurgaon stockroom") }).click();
  await expect(page.getByRole("alert")).toHaveText(`Gurgaon stockroom: ${stockPlaces.closing.in_transit}`);
});

test("keeps a stockroom open while it still holds stock, and says to empty it", async ({ page }) => {
  await open(page, {
    "GET /api/stock": json(addressed),
    [`POST /api/stock/places/${ROOM}`]: fails(400, "invalid_request", ["active"]),
  });
  const record = await roomRecord(page);
  await record.getByRole("button", { name: stockPlaces.closing.label("Gurgaon stockroom") }).click();
  await expect(page.getByRole("alert")).toHaveText(`Gurgaon stockroom: ${stockPlaces.errors.active}`);
});

// Tools are listed one by one in Inventory › Tools (docs/decisions/0378-tools-and-kits.md).
test("counts no technicians’ tool in what is held or recorded, and names one on its way", async ({ page }) => {
  const sent = {
    ...move("clipper", "central", 1, null, { from: { id: "central", name: WAREHOUSE } }),
    to: { id: IMRAN, name: "Imran Qureshi" },
    sent: { transfer_id: "tr-5", at: "2027-09-20T06:00:00.000Z", by: "ops@maneman.in" },
  };
  await open(page, {
    "GET /api/stock": json(withTool),
    "GET /api/stock/to-send": json({ ...NOTHING_TO_SEND, moves: [sent] }),
  });
  const held = [...STOCK.consumables.map((each) => each.name), opsCopy.tables.total];
  await expect(onHand(page).getByRole("rowheader")).toHaveText(held, { useInnerText: true });
  const form = await recording(page);
  await expect(form.getByLabel(stock.record.consumable).getByRole("option", { name: "Solvent" })).toHaveCount(1);
  await expect(form.getByLabel(stock.record.consumable).getByRole("option", { name: CLIPPER.name })).toHaveCount(0);

  await page.goto("/stock");
  const onItsWay = page.getByRole("region", { name: stockToSend.title }).getByRole("row", { name: CLIPPER.name });
  await expect(onItsWay).toContainText("1 piece");
  await expect(onItsWay).toContainText("Imran Qureshi");
});

test("lists the lots that expire soon", async ({ page }) => {
  const soon = { id: "lot-2", lot_code: "SV-0930", expires_on: "2027-09-30", quantity: 150, free: 150 };
  const expiring = {
    ...STOCK,
    holdings: STOCK.holdings.map((holding) =>
      holding.consumable_code === "solvent" && holding.place_id === IMRAN ? { ...holding, lots: [soon] } : holding,
    ),
  };
  await open(page, { "GET /api/stock": json(expiring) });
  await showView(page, stock.views.names.expiring);
  const panel = page.getByRole("region", { name: stockViews.expiring.title });
  await expect(panel.getByRole("row").filter({ hasText: "SV-0930" })).toContainText("Imran Qureshi");
  expect(await axeViolations(page)).toEqual([]);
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
