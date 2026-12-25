// Stock › Expiring (docs/decisions/0159-stock-views-and-expiry.md): each lot near its date moved or written off from its
// own row, the form opened on what is left of it where it is. Every lot, name and number here is made up.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { changedBy, fails, IMRAN, json, STOCK, type Answers, type OpsReply } from "./fixtures.ts";
import { allBut } from "./fixtures/whoami.ts";
import { heldBack } from "./form-drawer.ts";
import { open, posted, showView } from "./stock-fixtures.ts";
import { CLOSE, review } from "../../apps/ops/src/content/common.ts";
import { stock } from "../../apps/ops/src/content/stock.ts";
import { stockViews } from "../../apps/ops/src/content/stock-views.ts";

const words = stockViews.expiring;

const AT_IMRAN = { id: "lot-2", lot_code: "SV-0930", expires_on: "2027-09-30", quantity: 150, free: 150 };
const AT_WAREHOUSE = { id: "lot-3", lot_code: "TS-0910", expires_on: "2027-09-10", quantity: 40, free: 40 };

const EXPIRING = {
  ...STOCK,
  holdings: STOCK.holdings.map((holding) => {
    if (holding.consumable_code === "solvent" && holding.place_id === IMRAN) return { ...holding, lots: [AT_IMRAN] };
    if (holding.consumable_code === "tape_strips" && holding.place_id === "central")
      return { ...holding, lots: [AT_WAREHOUSE] };
    return holding;
  }),
} satisfies OpsReply<"/api/stock">;

async function openExpiring(page: Page, extra: Answers = {}) {
  await open(page, { "GET /api/stock": json(EXPIRING), ...extra });
  await showView(page, stock.views.names.expiring);
  return page.getByRole("region", { name: words.title });
}

const drawerOf = (page: Page) => page.getByRole("dialog", { name: stock.record.title });
const bottles = stock.record.inUnit(stock.record.quantity, "bottles");
const loose = stock.record.inUnit(stock.record.loose, "ml");

test("writes off a lot from its row, all that is left of it filled in", async ({ page }) => {
  const lots = changedBy(EXPIRING, STOCK);
  const panel = await openExpiring(page, { "GET /api/stock": lots.read, "POST /api/stock/write-offs": lots.write });
  await expect(panel.getByRole("row").filter({ hasText: "TS-0910" })).toContainText(words.expired);
  await panel.getByRole("button", { name: words.writeOff("SV-0930", "Imran Qureshi") }).click();
  const drawer = drawerOf(page);
  await expect(drawer.getByLabel(stock.record.lostLot)).toHaveValue("lot-2");
  await expect(drawer.getByLabel(bottles)).toHaveValue("1");
  await expect(drawer.getByLabel(loose)).toHaveValue("50");
  expect(await axeViolations(page)).toEqual([]);
  await drawer.getByLabel(stock.record.lossNote).fill("Cap left open");
  await drawer.getByRole("button", { name: stock.record.check }).click();
  const sent = posted(page, "/api/stock/write-offs");
  await drawer.getByRole("button", { name: review.send }).click();
  expect((await sent).postDataJSON()).toEqual({
    consumable_code: "solvent",
    place_id: IMRAN,
    quantity: 150,
    note: "Cap left open",
    lot_id: "lot-2",
  });
  await expect(drawer).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: stock.recorded })).toBeVisible();
  await expect(panel.getByText(words.none(STOCK.expiry_warning_days))).toBeVisible();
  await expect(panel.getByRole("heading", { name: words.title })).toBeFocused();
});

test("sends a lot from its row, that lot and no other, from the place it is at", async ({ page }) => {
  const panel = await openExpiring(page, { "POST /api/stock/transfers": json(STOCK) });
  await panel.getByRole("button", { name: words.transfer("SV-0930", "Imran Qureshi") }).click();
  const drawer = drawerOf(page);
  await expect(drawer.getByLabel(stock.record.consumable)).toHaveValue("solvent");
  await expect(drawer.getByLabel(stock.record.from, { exact: true })).toHaveValue(IMRAN);
  await expect(drawer.getByLabel(stock.record.to, { exact: true })).toHaveValue("central");
  await expect(drawer.getByLabel(stock.record.lostLot)).toHaveValue("lot-2");
  await drawer.getByLabel(bottles).fill("1");
  await drawer.getByLabel(loose).fill("50");
  await drawer.getByRole("button", { name: stock.record.check }).click();
  const check = drawer.locator("[data-question]");
  await expect(check.getByText(stock.confirm.lot("SV-0930", "1 bottle + 50 ml", "0 bottles"))).toBeVisible();
  const sent = posted(page, "/api/stock/transfers");
  await drawer.getByRole("button", { name: review.send }).click();
  const move = { consumable_code: "solvent", quantity: 150, from: IMRAN, to: "central", lot_id: "lot-2" };
  expect((await sent).postDataJSON()).toEqual(move);
});

test("moves the lot chosen in the drawer, from a place that holds one, and names it in the review", async ({
  page,
}) => {
  await openExpiring(page, { "POST /api/stock/transfers": fails(400, "invalid_request", ["quantity.lot"]) });
  await page.getByRole("button", { name: stock.record.title }).click();
  const drawer = drawerOf(page);
  await drawer.getByLabel(stock.record.kinds.transfer).check();
  await drawer.getByLabel(stock.record.consumable).selectOption({ label: "Tape strips" });
  const from = drawer.getByLabel(stock.record.from, { exact: true });
  const lot = drawer.getByLabel(stock.record.lostLot);
  await from.selectOption({ label: "Imran Qureshi" });
  await expect(lot).toHaveCount(0);
  await from.selectOption({ label: "National warehouse" });
  await expect(lot).toHaveValue("");
  await drawer.getByLabel(stock.record.to, { exact: true }).selectOption({ label: "Imran Qureshi" });
  await lot.selectOption("lot-3");
  await drawer.getByLabel(stock.record.inUnit(stock.record.quantity, "strips")).fill("10");
  await drawer.getByRole("button", { name: stock.record.check }).click();
  const check = drawer.locator("[data-question]");
  await expect(check.getByText(stock.confirm.lot("TS-0910", "40 strips", "30 strips"))).toBeVisible();
  const sent = posted(page, "/api/stock/transfers");
  await drawer.getByRole("button", { name: review.send }).click();
  expect((await sent).postDataJSON()).toMatchObject({ from: "central", quantity: 10, lot_id: "lot-3" });
  // Refused, it keeps the lot, and says why beneath the amount.
  await expect(drawer.getByLabel(stock.record.inUnit(stock.record.quantity, "strips"))).toHaveAccessibleDescription(
    stock.errors.lot,
  );
  await expect(lot).toHaveValue("lot-3");
});

test("lets go of the lot while the place written off at is another", async ({ page }) => {
  const panel = await openExpiring(page);
  await panel.getByRole("button", { name: words.writeOff("TS-0910", "National warehouse") }).click();
  const drawer = drawerOf(page);
  const lot = drawer.getByLabel(stock.record.lostLot);
  const place = drawer.getByLabel(stock.record.place);
  await expect(lot).toHaveValue("lot-3");
  await place.selectOption({ label: "Imran Qureshi" });
  await expect(lot).toHaveCount(0);
  await place.selectOption({ label: "National warehouse" });
  await expect(lot).toHaveValue("lot-3");
  // Another choice made by hand is the one kept: none here, so a transfer names no lot.
  await lot.selectOption({ label: stock.record.soonest });
  await drawer.getByLabel(stock.record.kinds.transfer).check();
  await drawer.getByLabel(stock.record.inUnit(stock.record.quantity, "strips")).fill("41");
  await expect(drawer.getByRole("button", { name: stock.record.check })).toBeEnabled();
});

test("stops more than is left of the lot, by its name, before it is sent", async ({ page }) => {
  const panel = await openExpiring(page);
  await panel.getByRole("button", { name: words.transfer("SV-0930", "Imran Qureshi") }).click();
  const drawer = drawerOf(page);
  const over = drawer.getByText(stock.record.overLot("SV-0930", "1 bottle + 50 ml"));
  await drawer.getByLabel(bottles).fill("2");
  await expect(over).toBeVisible();
  const check = drawer.getByRole("button", { name: stock.record.check });
  const review_ = drawer.getByRole("group", { name: review.title });
  await check.click();
  await expect(drawer.getByLabel(bottles)).toBeFocused();
  await expect(review_).toHaveCount(0);
  await drawer.getByLabel(bottles).fill("1");
  await expect(over).toHaveCount(0);
  await check.click();
  await expect(review_).toBeVisible();
});

test("offers only what the person may do, and nothing where they may not record", async ({ page }) => {
  const panel = await openExpiring(page, {
    "GET /api/stock": json({ ...EXPIRING, recordable_places: [IMRAN] }),
  });
  // One place to record at leaves nowhere to transfer to.
  await expect(panel.getByRole("button", { name: words.writeOff("SV-0930", "Imran Qureshi") })).toBeVisible();
  await expect(panel.getByRole("button", { name: words.transfer("SV-0930", "Imran Qureshi") })).toHaveCount(0);
  await expect(panel.getByRole("row").filter({ hasText: "TS-0910" }).getByRole("button")).toHaveCount(0);
});

test("offers no action to someone who may record neither", async ({ page }) => {
  const panel = await openExpiring(page, {
    "GET /api/whoami": allBut((call) => call === "POST /api/stock/write-offs" || call === "POST /api/stock/transfers"),
  });
  await expect(panel.getByRole("row").filter({ hasText: "SV-0930" })).toBeVisible();
  await expect(panel.getByRole("row").getByRole("button", { name: /SV-0930|TS-0910/ })).toHaveCount(0);
});

test("holds every box while a write-off is sent, and keeps them where it is refused", async ({ page }) => {
  const held = heldBack(fails(503, "unavailable"));
  const panel = await openExpiring(page, { "POST /api/stock/write-offs": held.reply });
  await panel.getByRole("button", { name: words.writeOff("SV-0930", "Imran Qureshi") }).click();
  const drawer = drawerOf(page);
  await drawer.getByLabel(stock.record.lossNote).fill("Cap left open");
  await drawer.getByRole("button", { name: stock.record.check }).click();
  await drawer.getByRole("button", { name: review.send }).click();
  await expect(drawer.getByRole("button", { name: review.sending })).toHaveAttribute("aria-busy", "true");
  for (const box of await drawer.locator("input, select, textarea").all()) await expect(box).toBeDisabled();
  await expect(drawer.getByRole("button", { name: CLOSE })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(drawer).toBeVisible();
  held.release();
  await expect(drawer.getByText(stock.errors.unknown, { exact: true })).toBeVisible();
  await expect(drawer.getByLabel(stock.record.lossNote)).toHaveValue("Cap left open");
  await expect(drawer.getByLabel(stock.record.lostLot)).toHaveValue("lot-2");
});

test("opens on a phone what is likeliest done: an expired lot's write-off, a good one's transfer", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, { "GET /api/stock": json(EXPIRING) });
  await page.goto("/stock/expiring");
  const panel = page.getByRole("region", { name: words.title });
  await panel.getByRole("button", { name: /TS-0910/ }).click();
  const drawer = drawerOf(page);
  await expect(drawer.getByLabel(stock.record.kinds.write_off)).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await panel.getByRole("button", { name: /SV-0930/ }).click();
  await expect(drawer.getByLabel(stock.record.kinds.transfer)).toBeChecked();
});

test("keeps a phone row's lot where the other of the two is chosen, either way", async ({ page }) => {
  const panel = await openExpiring(page, {
    "POST /api/stock/transfers": json(EXPIRING),
    "POST /api/stock/write-offs": json(EXPIRING),
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const drawer = drawerOf(page);
  const send = async (path: string) => {
    await drawer.getByRole("button", { name: stock.record.check }).click();
    const sent = posted(page, path);
    await drawer.getByRole("button", { name: review.send }).click();
    const body: unknown = (await sent).postDataJSON();
    await expect(drawer).toBeHidden();
    return body;
  };
  await panel.getByRole("button", { name: /TS-0910/ }).click();
  await drawer.getByLabel(stock.record.kinds.transfer).check();
  await drawer.getByLabel(stock.record.inUnit(stock.record.quantity, "strips")).fill("30");
  expect(await send("/api/stock/transfers")).toMatchObject({ from: "central", quantity: 30, lot_id: "lot-3" });

  await panel.getByRole("button", { name: /SV-0930/ }).click();
  await drawer.getByLabel(stock.record.kinds.write_off).check();
  await expect(drawer.getByLabel(stock.record.lostLot)).toHaveValue("lot-2");
  await drawer.getByLabel(stock.record.lossNote).fill("Cap left open");
  expect(await send("/api/stock/write-offs")).toMatchObject({ place_id: IMRAN, quantity: 150, lot_id: "lot-2" });
});
