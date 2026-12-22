// Stock's labels: a hair system's pieces and a lot's boxes labelled and printed, and pieces moved, received and found by
// the labels a scanner types.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { changedBy, fails, IMRAN, json, STOCK, type OpsReply } from "./fixtures.ts";
import { CLIPPER, open, posted, recording, ROOM, showView, withLot, withRoom, withTool } from "./stock-fixtures.ts";
import { expectFingerLines } from "./finger-lines.ts";
import { stock } from "../../apps/ops/src/content/stock.ts";
import { allBut } from "./fixtures/whoami.ts";
import { expectSending, heldBack } from "./form-drawer.ts";
import { stockTransit } from "../../apps/ops/src/content/stock-transit.ts";
import { stockLabels } from "../../apps/ops/src/content/stock-labels.ts";
import { tools as toolsCopy } from "../../apps/ops/src/content/tools.ts";
import { review } from "../../apps/ops/src/content/common.ts";

const HAIR = {
  code: "hs_essential",
  name: "Mane Man Essential · 8 × 10 in · #1B · 20% grey · 100% density",
  unit: "piece",
  tool: false,
  sku: "piece",
  sku_size: 1,
  retired: false,
  hair_system: true,
  reorder_kit: 1,
  reorder_central: null,
  reorder_store: null,
};
const withPieces = { ...STOCK, consumables: [...STOCK.consumables, HAIR] };
const UNITS = {
  consumable_code: HAIR.code,
  place_id: "central",
  units: [
    { code: "MM-ESS-0000003-D", lot_code: "HS-1", expires_on: "2028-03-31", labelled_at: "2026-09-21T06:30:00.000Z" },
    { code: "MM-ESS-0000002-C", lot_code: "HS-1", expires_on: "2028-03-31", labelled_at: "2026-09-21T06:30:00.000Z" },
    { code: "MM-ESS-0000001-B", lot_code: null, expires_on: null, labelled_at: "2026-09-14T06:30:00.000Z" },
  ],
  unlabelled: 0,
  max_labelled: 500,
} satisfies OpsReply<"/api/stock/units">;

/** Stands in for the print dialog: what the sheet held when it printed, after which the dialog closes. */
async function catchPrints(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const printed: string[] = [];
    Object.assign(window, { printed });
    window.print = () => {
      // Each label's kept-whole spaces read as plain ones.
      for (const label of document.querySelectorAll("#label-sheet > div"))
        printed.push(label.textContent.replaceAll("\u00a0", " "));
      window.dispatchEvent(new Event("afterprint"));
    };
  });
  return () => page.evaluate(() => (window as unknown as { printed: string[] }).printed);
}

/** Stock opened, and a delivery of two of the hair system recorded from its head. */
async function deliverTwo(page: Page): Promise<void> {
  await open(page, {
    "GET /api/stock": json(withPieces),
    "POST /api/stock/deliveries": json(withPieces),
    "GET /api/stock/units": json(UNITS),
  });
  const form = await recording(page);
  await form.getByLabel(stock.record.consumable).selectOption({ label: HAIR.name });
  await form.getByLabel(stock.record.quantity).fill("2");
  await form.getByRole("button", { name: stock.record.check }).click();
  await form.getByRole("button", { name: review.send }).click();
}

test("opens a hair system’s labels after its delivery, the latest batch ticked, and prints them", async ({ page }) => {
  await deliverTwo(page);
  const printed = await catchPrints(page);

  await showView(page, stock.views.names.labels);
  const labels = page.getByRole("region", { name: stockLabels.title });
  await expect(labels.getByLabel(stockLabels.item, { exact: true })).toHaveValue(HAIR.code);
  await expect(labels.getByLabel(stockLabels.place)).toHaveValue("central");
  await expect(labels.getByRole("checkbox", { name: stockLabels.batch("Mon 21 Sep, 12 pm", 2) })).toBeChecked();
  await expect(labels.getByRole("checkbox", { name: stockLabels.batch("Mon 14 Sep, 12 pm", 1) })).not.toBeChecked();
  await labels.getByRole("button", { name: stockLabels.print(2) }).click();
  await expect
    .poll(printed)
    .toEqual([
      `MM-ESS-0000003-D${HAIR.name}HS-1 · Exp 31 Mar 2028`,
      `MM-ESS-0000002-C${HAIR.name}HS-1 · Exp 31 Mar 2028`,
    ]);
  // A piece a row, its own label printed again from its row (docs/decisions/0308-the-inventory-screens-to-the-22-november-redesign.md).
  await labels.getByRole("button", { name: stockLabels.printOneLabel("MM-ESS-0000002-C") }).click();
  await expect.poll(printed).toContain(`MM-ESS-0000002-C${HAIR.name}HS-1 · Exp 31 Mar 2028`);
  expect(await axeViolations(page)).toEqual([]);

  // On a phone its two choices take lines of their own, and the title stands where a head of 52 px with no more would have it.
  await page.setViewportSize({ width: 360, height: 740 });
  const title = labels.getByRole("heading", { name: stockLabels.title });
  const [head, words] = await Promise.all([labels.boundingBox(), title.boundingBox()]);
  if (head === null || words === null) throw new Error("the labels are not drawn");
  expect(words.y + words.height / 2 - head.y).toBeCloseTo(26.5, 0);
});

test("labels the pieces a place held before labels", async ({ page }) => {
  const before = { ...UNITS, units: [], unlabelled: 4 };
  const labelling = changedBy(before, UNITS);
  await open(page, {
    "GET /api/stock": json(withPieces),
    "GET /api/stock/units": labelling.read,
    "POST /api/stock/units": labelling.write,
  });
  await showView(page, stock.views.names.labels);
  const labels = page.getByRole("region", { name: stockLabels.title });
  await labels.getByLabel(stockLabels.item, { exact: true }).selectOption({ label: HAIR.name });
  await expect(labels).toContainText(stockLabels.unlabelled(4));
  const sent = posted(page, "/api/stock/units");
  await labels.getByRole("button", { name: stockLabels.labelThem(4) }).click();
  expect((await sent).postDataJSON()).toEqual({ consumable_code: HAIR.code, place_id: "central", quantity: 4 });
  await expect(labels.getByRole("button", { name: stockLabels.print(2) })).toBeVisible();
});

test("prints a lot’s label for each of its boxes", async ({ page }) => {
  const first = heldBack(fails(403, "not_permitted"));
  let tries = 0;
  await open(page, {
    "GET /api/stock": json(withLot),
    "POST /api/stock/lots/{id}/label": (route) => {
      tries += 1;
      return tries === 1 ? first.reply(route) : json({ label: "MM-LT-0000001-B" })(route);
    },
  });
  const printed = await catchPrints(page);
  await showView(page, stock.views.names.labels);
  const labels = page.getByRole("region", { name: stockLabels.title });
  await labels.getByLabel(stockLabels.item, { exact: true }).selectOption({ label: "Tape strips" });
  await labels.getByRole("button", { name: stockLabels.printLots }).click();
  const drawer = page.getByRole("dialog", { name: stockLabels.printLots });
  const whole = drawer.getByText(stockLabels.wholeCopies(200), { exact: true });
  for (const wrong of ["0", "201", "1.5"]) {
    await drawer.getByLabel(stockLabels.copies).fill(wrong);
    await expect(whole).toBeVisible();
  }
  await drawer.getByLabel(stockLabels.copies).fill("");
  await expect(whole).toHaveCount(0);
  await drawer.getByLabel(stockLabels.copies).fill("3");
  await drawer.getByRole("button", { name: stockLabels.print(3) }).click();
  await expectSending(drawer);
  first.release();
  await expect(drawer.getByText(stockLabels.noLabel, { exact: true })).toBeVisible();
  await drawer.getByRole("button", { name: stockLabels.print(3) }).click();
  await expect(drawer).toHaveCount(0);
  await expect
    .poll(printed)
    .toEqual(Array.from({ length: 3 }, () => "MM-LT-0000001-BTape stripsTS-0901 · Exp 31 Oct 2027"));
});

test("offers no lot labels to someone who may not print them", async ({ page }) => {
  await open(page, {
    "GET /api/stock": json(withLot),
    "GET /api/whoami": allBut((call) => call === "POST /api/stock/lots/{id}/label"),
  });
  await showView(page, stock.views.names.labels);
  const labels = page.getByRole("region", { name: stockLabels.title });
  await labels.getByLabel(stockLabels.item, { exact: true }).selectOption({ label: "Tape strips" });
  await expect(labels.getByLabel(stockLabels.find)).toBeVisible();
  await expect(labels.getByRole("button", { name: stockLabels.printLots })).toHaveCount(0);
});

test("prints each tool’s own label", async ({ page }) => {
  const piece = { lot_code: null, expires_on: null, labelled_at: "2026-09-21T06:30:00.000Z" };
  const tools = {
    ...UNITS,
    consumable_code: CLIPPER.code,
    units: [
      { ...piece, code: "T-0002" },
      { ...piece, code: "T-0001" },
    ],
  } satisfies OpsReply<"/api/stock/units">;
  await open(page, { "GET /api/stock": json(withTool), "GET /api/stock/units": json(tools) });
  const printed = await catchPrints(page);
  await showView(page, stock.views.names.labels);
  const labels = page.getByRole("region", { name: stockLabels.title });
  await labels.getByLabel(stockLabels.item, { exact: true }).selectOption({ label: CLIPPER.name });
  await expect(labels.getByRole("rowheader")).toHaveText(["T-0002", "T-0001"]);
  await labels.getByRole("button", { name: stockLabels.print(2) }).click();
  await expect.poll(printed).toEqual([`T-0002${CLIPPER.name}`, `T-0001${CLIPPER.name}`]);
});

test("prints the labels alone on the page", async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => undefined;
  });
  await open(page, {
    "GET /api/stock": json(withLot),
    "POST /api/stock/lots/{id}/label": json({ label: "MM-LT-0000001-B" }),
  });
  await showView(page, stock.views.names.labels);
  const labels = page.getByRole("region", { name: stockLabels.title });
  await labels.getByLabel(stockLabels.item, { exact: true }).selectOption({ label: "Tape strips" });
  await labels.getByRole("button", { name: stockLabels.printLots }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: stockLabels.print(1) })
    .click();
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("#label-sheet")).toBeVisible();
  await expect(page.locator("main")).toBeHidden();
});

test("names a hair system’s pieces by their labels, as a scanner types them, and counts them", async ({ page }) => {
  await open(page, { "GET /api/stock": json(withPieces), "POST /api/stock/transfers": json(withPieces) });
  const form = await recording(page);
  await form.getByRole("radio", { name: stock.record.kinds.transfer }).check();
  await form.getByLabel(stock.record.consumable).selectOption({ label: HAIR.name });
  const scan = form.getByLabel(stockLabels.scan.label, { exact: true });
  for (const typed of ["mm-ess-0000001-b", "MM-ESS-0000002-C", "MM-ESS-0000002-C"]) {
    await scan.fill(typed);
    await scan.press("Enter");
  }
  await expect(form).toContainText(stockLabels.scanned(2));
  await expect(form.getByLabel(/^How many/)).toHaveCount(0);
  await form.getByRole("button", { name: stockLabels.removeLabel("MM-ESS-0000001-B") }).click();
  await expect(form).toContainText(stockLabels.scanned(1));
  await form.getByRole("button", { name: stock.record.check }).click();
  const sent = posted(page, "/api/stock/transfers");
  await form.getByRole("button", { name: review.send }).click();
  expect((await sent).postDataJSON()).toEqual({
    consumable_code: HAIR.code,
    quantity: 1,
    from: "central",
    to: IMRAN,
    units: ["MM-ESS-0000002-C"],
    wait_for_scan: true,
  });
});

test("receives a hair system’s transfer by the pieces scanned, the rest missing", async ({ page }) => {
  const onTheWay = {
    ...withRoom,
    consumables: [...withRoom.consumables, HAIR],
    in_transit: [
      {
        id: "tr-9",
        consumable_code: HAIR.code,
        quantity: 2,
        from: "central",
        to: ROOM,
        sent_at: "2027-09-20T06:00:00.000Z",
        sent_by: "ops@maneman.in",
      },
    ],
  } satisfies OpsReply<"/api/stock">;
  await open(page, {
    "GET /api/stock": json(onTheWay),
    "POST /api/stock/transfers/{id}/receive": json(withRoom),
  });
  const panel = page.getByRole("region", { name: stockTransit.title });
  await panel.getByRole("button", { name: stockTransit.receiveLabel(HAIR.name, "Gurgaon stockroom") }).click();
  const drawer = page.getByRole("dialog", { name: stockTransit.receiveLabel(HAIR.name, "Gurgaon stockroom") });
  const scan = drawer.getByLabel(stockLabels.scan.label, { exact: true });
  await scan.fill("MM-ESS-0000001-B");
  await scan.press("Enter");
  await expect(drawer.getByLabel(stock.record.inUnit(stockTransit.arrived, "pieces"))).toHaveValue("1");
  await expect(drawer).toContainText(stockTransit.short("1 piece"));
  const received = posted(page, "/api/stock/transfers/tr-9/receive");
  await drawer.getByRole("button", { name: stockTransit.confirm }).click();
  expect((await received).postDataJSON()).toEqual({ received: 1, units: ["MM-ESS-0000001-B"] });
});

test("finds the piece a label names, where it is and its history", async ({ page }) => {
  const found = {
    code: "MM-ESS-0000001-B",
    consumable_code: HAIR.code,
    lot_code: "HS-1",
    expires_on: "2028-03-31",
    state: "held",
    tool_status: null,
    place_id: IMRAN,
    history: [
      { at: "2026-09-14T06:30:00.000Z", state: "held", place_id: "central", by: "ops@maneman.in" },
      { at: "2026-09-21T06:30:00.000Z", state: "held", place_id: IMRAN, by: "ops@maneman.in" },
    ],
  } satisfies OpsReply<"/api/stock/units/{code}">;
  await open(page, { "GET /api/stock": json(withPieces), "GET /api/stock/units/{code}": json(found) });
  await showView(page, stock.views.names.labels);
  const labels = page.getByRole("region", { name: stockLabels.title });
  const find = labels.getByLabel(stockLabels.find);
  await find.fill("MM-ESS-0000001-B");
  await find.press("Enter");
  const status = labels.getByRole("status");
  await expect(status).toContainText(`MM-ESS-0000001-B · ${HAIR.name} · HS-1 · Expires 31 Mar 2028`);
  await expect(status).toContainText(stockLabels.where("Held", "Imran Qureshi"));
  await expect(labels.getByRole("list", { name: stockLabels.history }).getByRole("listitem")).toHaveCount(2);
  expect(await axeViolations(page)).toEqual([]);
});

/** A tool as it stands, its states up to then, and each as its history says it. */
const TOOLS_FOUND = [
  ["not_received", ["in_transit", "missing"], [toolsCopy.statuses.on_its_way, toolsCopy.statuses.not_received]],
  ["missing", ["held", "not_found"], [stockLabels.states.held, toolsCopy.history.not_found]],
  ["in_repair", ["checked", "in_repair"], [toolsCopy.history.checked, toolsCopy.history.in_repair]],
  ["in_use", ["in_transit", "repaired"], [toolsCopy.statuses.on_its_way, toolsCopy.history.repaired]],
  ["lost", ["held", "missing"], [stockLabels.states.held, toolsCopy.statuses.lost]],
  ["retired", ["held", "written_off"], [stockLabels.states.held, toolsCopy.statuses.retired]],
] as const;

for (const [status, states, said] of TOOLS_FOUND) {
  test(`finds a tool ${status} by its label, in the words of its own record`, async ({ page }) => {
    const found = {
      code: "T-0001",
      consumable_code: CLIPPER.code,
      lot_code: null,
      expires_on: null,
      state: status === "retired" ? "written_off" : "held",
      tool_status: status,
      place_id: null,
      history: states.map((state) => ({ at: "2026-09-14T06:30:00.000Z", state, place_id: IMRAN, by: IMRAN })),
    } satisfies OpsReply<"/api/stock/units/{code}">;
    await open(page, { "GET /api/stock": json(withTool), "GET /api/stock/units/{code}": json(found) });
    await showView(page, stock.views.names.labels);
    const labels = page.getByRole("region", { name: stockLabels.title });
    await labels.getByLabel(stockLabels.find).fill("T-0001");
    await labels.getByLabel(stockLabels.find).press("Enter");
    await expect(labels.getByRole("status").getByText(toolsCopy.statuses[status], { exact: true })).toBeVisible();
    await expect(labels.getByRole("listitem")).toContainText(
      said.map((state) => stockLabels.where(state, "Imran Qureshi")),
    );
  });
}

test("says so when no camera opens, leaving the label to be typed", async ({ page }) => {
  await open(page, { "GET /api/stock": json(withPieces) });
  await page.evaluate(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia: () => Promise.reject(new Error("No camera")) },
    });
  });
  await showView(page, stock.views.names.labels);
  const labels = page.getByRole("region", { name: stockLabels.title });
  await labels.getByRole("button", { name: stockLabels.scan.camera }).click();
  await expect(labels.getByRole("alert")).toHaveText(stockLabels.scan.refused);
  await expect(labels.getByLabel(stockLabels.find)).toBeEditable();
});

test.describe("under a finger", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 1440, height: 900 } });

  test("ticks a batch of labels by a press anywhere on its line, each line a finger's height", async ({ page }) => {
    await deliverTwo(page);

    await showView(page, stock.views.names.labels);
    const labels = page.getByRole("region", { name: stockLabels.title });
    // Its views are tabs on a desk; the lines are measured on a phone.
    await page.setViewportSize({ width: 390, height: 844 });
    await expectFingerLines(labels.getByRole("group", { name: stockLabels.batchesLegend }));
  });
});
