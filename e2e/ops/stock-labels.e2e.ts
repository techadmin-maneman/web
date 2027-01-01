// Stock's labels: a hair system's pieces and a lot's boxes labelled and printed, and pieces moved, received and found by
// the labels a scanner types.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { changedBy, fails, IMRAN, json, STOCK, type OpsReply } from "./fixtures.ts";
import { move } from "./stock-to-send-fixtures.ts";
import {
  CLIPPER,
  NOTHING_TO_SEND,
  open,
  posted,
  recording,
  ROOM,
  showView,
  withLot,
  withRoom,
  withTool,
} from "./stock-fixtures.ts";
import { stock } from "../../apps/ops/src/content/stock.ts";
import { allBut } from "./fixtures/whoami.ts";
import { expectSending, heldBack } from "./form-drawer.ts";
import { stockTransit } from "../../apps/ops/src/content/stock-transit.ts";
import { stockToSend } from "../../apps/ops/src/content/stock-to-send.ts";
import { stockLabels } from "../../apps/ops/src/content/stock-labels.ts";
import { tools as toolsCopy } from "../../apps/ops/src/content/tools.ts";
import { CLOSE, review } from "../../apps/ops/src/content/common.ts";
import { DISMISS, states, tables, withoutRetry } from "../../packages/ui/words.ts";
import { yesNow } from "./question.ts";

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
const HAIR_UNITS = {
  consumable_code: HAIR.code,
  units: [
    {
      code: "MM-ESS-0000003-D",
      lot_code: "HS-1",
      expires_on: "2028-03-31",
      labelled_at: "2027-09-21T06:30:00.000Z",
      kept: false,
    },
    {
      code: "MM-ESS-0000002-C",
      lot_code: "HS-1",
      expires_on: "2028-03-31",
      labelled_at: "2027-09-21T06:30:00.000Z",
      kept: false,
    },
    {
      code: "MM-ESS-0000001-B",
      lot_code: null,
      expires_on: null,
      labelled_at: "2027-09-14T06:30:00.000Z",
      kept: false,
    },
  ],
  unlabelled: 0,
};
const UNITS = { place_id: "central", items: [HAIR_UNITS], max_labelled: 500 } satisfies OpsReply<"/api/stock/units">;
const NO_UNITS = { ...UNITS, items: [] } satisfies OpsReply<"/api/stock/units">;
const LOT_LABEL = "MM-LT-0000001-B";
/** What the printer is given for the later batch, and for one box of the lot of tape strips (withLot). */
const LATEST = [
  `MM-ESS-0000003-D${HAIR.name}HS-1 · Exp 31 Mar 2028`,
  `MM-ESS-0000002-C${HAIR.name}HS-1 · Exp 31 Mar 2028`,
];
const TAPE = `${LOT_LABEL}Tape stripsTS-0901 · Exp 31 Oct`;
const TAPE_ROW = "Tape strips · TS-0901";

const labelsPanel = (page: Page) => page.getByRole("region", { name: stockLabels.title });
const choice = (labels: Locator, row: string) =>
  labels.getByRole("checkbox", { name: tables.choose(row), exact: true });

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

test("opens a hair system’s labels after its delivery, the latest batch chosen, and prints them", async ({ page }) => {
  await deliverTwo(page);
  const printed = await catchPrints(page);

  const labels = labelsPanel(page);
  await expect(labels.getByLabel(stockLabels.place)).toHaveValue("central");
  await expect(choice(labels, `${HAIR.name} · HS-1 · Labelled Tue 21 Sep, 12:00 pm`)).toBeChecked();
  await expect(choice(labels, `${HAIR.name} · Labelled Tue 14 Sep, 12:00 pm`)).not.toBeChecked();
  expect(await axeViolations(page)).toEqual([]);
  await labels.getByRole("button", { name: stockLabels.print(2) }).click();

  const drawer = page.getByRole("dialog", { name: HAIR.name });
  await expect(drawer.getByTestId("label-preview")).toContainText("MM-ESS-0000003-D");
  await expect(drawer).toContainText(stockLabels.onePerItem(2));
  await expect(drawer.getByRole("spinbutton")).toHaveCount(0);
  await drawer.getByRole("button", { name: stockLabels.print(2) }).click();
  await expect(drawer).toHaveCount(0);
  await expect.poll(printed).toEqual(LATEST);
  // Chosen still, to print again where the printer jammed.
  await expect(labels.getByRole("button", { name: stockLabels.print(2) })).toBeVisible();
});

test("keeps a plain row's room over and under a name on two lines, its lot beneath", async ({ page }) => {
  await open(page, { "GET /api/stock": json(withPieces), "GET /api/stock/units": json(UNITS) });
  await showView(page, stock.views.names.labels);
  const names = labelsPanel(page).getByRole("rowheader");
  await expect(names).toHaveCount(2);
  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    const rooms = await names.evaluateAll((cells) =>
      cells.map((cell) => {
        const words = document.createRange();
        words.selectNodeContents(cell);
        const [box, drawn] = [cell.getBoundingClientRect(), words.getBoundingClientRect()];
        return Math.min(drawn.top - box.top, box.bottom - drawn.bottom);
      }),
    );
    for (const room of rooms) expect.soft(room, `at ${String(width)} px`).toBeGreaterThanOrEqual(8);
  }
});

test("prints one piece’s label again, and no other of its batch", async ({ page }) => {
  await open(page, { "GET /api/stock": json(withPieces), "GET /api/stock/units": json(UNITS) });
  const printed = await catchPrints(page);
  await showView(page, stock.views.names.labels);
  const labels = labelsPanel(page);
  const drawer = page.getByRole("dialog", { name: HAIR.name });
  const again = drawer.getByRole("list", { name: stockLabels.again });
  const rows = labels.getByRole("button", { name: /^Print labels: / });

  // A batch of one has its own Print already.
  await rows.nth(1).click();
  await expect(drawer.getByRole("button", { name: stockLabels.print(1) })).toBeVisible();
  await expect(again).toHaveCount(0);
  await drawer.getByRole("button", { name: DISMISS.cancel }).click();

  await rows.nth(0).click();
  await expect(again.getByRole("listitem")).toHaveCount(2);
  expect(await axeViolations(page)).toEqual([]);
  await again.getByRole("button", { name: stockLabels.printPieceOf("MM-ESS-0000002-C") }).click();
  await expect(drawer).toHaveCount(0);
  await expect.poll(printed).toEqual(LATEST.slice(1));
});

test("labels the pieces a place held before labels, an item at a time", async ({ page }) => {
  const waiting = { consumable_code: CLIPPER.code, units: [], unlabelled: 3 };
  const before = { ...UNITS, items: [{ ...HAIR_UNITS, units: [], unlabelled: 4 }, waiting] };
  const labelling = changedBy(before, { ...UNITS, items: [HAIR_UNITS, waiting] });
  const refused = heldBack(fails(500, "internal_error"));
  let tries = 0;
  await open(page, {
    "GET /api/stock": json({ ...withPieces, consumables: [...withPieces.consumables, CLIPPER] }),
    "GET /api/stock/units": labelling.read,
    "POST /api/stock/units": (route) => {
      tries += 1;
      return tries === 1 ? refused.reply(route) : labelling.write(route);
    },
  });
  await showView(page, stock.views.names.labels);
  const labels = labelsPanel(page);
  await expect(labels).toContainText(stockLabels.unlabelledOf(HAIR.name, 4));
  const hair = labels.getByRole("button", { name: stockLabels.labelThemOf(HAIR.name, 4) });
  const clipper = labels.getByRole("button", { name: stockLabels.labelThemOf(CLIPPER.name, 3) });
  await hair.click();
  const sending = labels.getByRole("button", { name: stockLabels.labelling });
  await expect(sending).toHaveAttribute("aria-busy", "true");
  await expect(clipper).toBeDisabled();
  // Pressed again, or the one beside it, while the first is on its way: neither sends anything.
  await sending.click({ force: true });
  await clipper.click({ force: true });
  expect(tries).toBe(1);
  refused.release();
  await expect(page.getByText(withoutRetry(stockLabels.errors.unknown, states.retry))).toBeVisible();

  const sent = posted(page, "/api/stock/units");
  await hair.click();
  expect((await sent).postDataJSON()).toEqual({ consumable_code: HAIR.code, place_id: "central", quantity: 4 });
  await expect(labels.getByRole("rowheader", { name: HAIR.name })).toHaveCount(2);
  await expect(hair).toHaveCount(0);
  await expect(page.getByText(withoutRetry(stockLabels.errors.unknown, states.retry))).toHaveCount(0);
  await expect(clipper).toBeEnabled();
});

test("prints a batch and a lot chosen together, the lot’s label once a box", async ({ page }) => {
  const second = heldBack(fails(500, "internal_error"));
  let tries = 0;
  await open(page, {
    "GET /api/stock": json({ ...withLot, consumables: withPieces.consumables }),
    "GET /api/stock/units": json(UNITS),
    "POST /api/stock/lots/{id}/label": (route) => {
      tries += 1;
      return tries === 1 ? second.reply(route) : json({ label: LOT_LABEL })(route);
    },
  });
  const printed = await catchPrints(page);
  await showView(page, stock.views.names.labels);
  const labels = labelsPanel(page);
  await choice(labels, TAPE_ROW).check();
  await choice(labels, `${HAIR.name} · HS-1 · Labelled Tue 21 Sep, 12:00 pm`).check();
  await labels
    .getByRole("group", { name: tables.chosen(2) })
    .getByRole("button", { name: /^Print/ })
    .click();

  const drawer = page.getByRole("dialog", { name: stockLabels.title });
  await expect(drawer).toContainText(tables.chosen(2));
  const copies = drawer.getByLabel(stockLabels.copiesOf("Tape strips", "TS-0901"));
  const whole = drawer.getByText(stockLabels.wholeCopies(200), { exact: true });
  for (const wrong of ["0", "201", "1.5"]) {
    await copies.fill(wrong);
    await expect(whole).toBeVisible();
    await drawer.getByRole("button", { name: /^Print/ }).click();
    await expect(copies).toBeFocused();
  }
  await copies.fill("");
  await expect(whole).toHaveCount(0);
  await drawer.getByRole("button", { name: /^Print/ }).click();
  await expect(copies).toBeFocused();
  await expect(copies).toHaveAttribute("aria-invalid", "true");
  expect(tries).toBe(0);
  await copies.fill("3");
  await drawer.getByRole("button", { name: stockLabels.print(5) }).click();
  await expectSending(drawer);
  second.release();
  await expect(drawer.getByText(stockLabels.noLabel, { exact: true })).toBeVisible();
  await drawer.getByRole("button", { name: stockLabels.print(5) }).click();
  await expect(drawer).toHaveCount(0);
  await expect.poll(printed).toEqual([...LATEST, TAPE, TAPE, TAPE]);
});

test("closes a lot’s drawer while its label is still on its way", async ({ page }) => {
  const label = heldBack(json({ label: LOT_LABEL }));
  await open(page, {
    "GET /api/stock": json(withLot),
    "GET /api/stock/units": json(NO_UNITS),
    "POST /api/stock/lots/{id}/label": label.reply,
  });
  await showView(page, stock.views.names.labels);
  const drawer = page.getByRole("dialog", { name: "Tape strips" });
  const asked = page.waitForRequest(/\/lots\/[^/]+\/label$/);
  await labelsPanel(page)
    .getByRole("button", { name: stockLabels.printRow(TAPE_ROW) })
    .click();
  await asked;
  await expect(drawer.getByRole("button", { name: DISMISS.cancel })).toBeEnabled();
  await drawer.getByRole("button", { name: CLOSE }).click();
  await expect(drawer).toHaveCount(0);
  label.release();
});

test("shows a lot’s label before it prints, asking for it again where it could not be made", async ({ page }) => {
  let tries = 0;
  await open(page, {
    "GET /api/stock": json(withLot),
    "GET /api/stock/units": json(NO_UNITS),
    "POST /api/stock/lots/{id}/label": (route) => {
      tries += 1;
      return tries === 1 ? fails(500, "internal_error")(route) : json({ label: LOT_LABEL })(route);
    },
  });
  await showView(page, stock.views.names.labels);
  const labels = labelsPanel(page);
  const drawer = page.getByRole("dialog", { name: "Tape strips" });
  const preview = drawer.getByTestId("label-preview");
  await labels.getByRole("button", { name: stockLabels.printRow(TAPE_ROW) }).click();
  await expect(drawer.getByText(stockLabels.noLabel, { exact: true })).toBeVisible();
  const blank = await preview.boundingBox();
  await drawer.getByRole("button", { name: DISMISS.cancel }).click();
  await labels.getByRole("button", { name: stockLabels.printRow(TAPE_ROW) }).click();
  await expect(preview).toContainText(LOT_LABEL);
  const filled = await preview.boundingBox();
  // Nothing under it moves as its label comes.
  expect(filled?.height).toBe(blank?.height);
});

test("offers no lot labels to someone who may not print them", async ({ page }) => {
  await open(page, {
    "GET /api/stock": json({ ...withLot, consumables: withPieces.consumables }),
    "GET /api/stock/units": json(UNITS),
    "GET /api/whoami": allBut((call) => call === "POST /api/stock/lots/{id}/label"),
  });
  await showView(page, stock.views.names.labels);
  const labels = labelsPanel(page);
  await expect(labels.getByRole("rowheader", { name: "Tape strips" })).toBeVisible();
  await expect(labels.getByRole("button", { name: stockLabels.printRow(TAPE_ROW) })).toHaveCount(0);
  await expect(choice(labels, TAPE_ROW)).toHaveCount(0);
  await expect(labels.getByRole("button", { name: /^Print labels/ })).toHaveCount(2);
});

test("prints each tool’s own label, opened from its row on a phone", async ({ page }) => {
  const piece = { lot_code: null, expires_on: null, labelled_at: "2027-09-21T06:30:00.000Z", kept: false };
  const units = [
    { ...piece, code: "T-0002" },
    { ...piece, code: "T-0001" },
  ];
  const tools = { ...UNITS, items: [{ consumable_code: CLIPPER.code, units, unlabelled: 0 }] };
  await open(page, { "GET /api/stock": json(withTool), "GET /api/stock/units": json(tools) });
  const printed = await catchPrints(page);
  await showView(page, stock.views.names.labels);
  await page.setViewportSize({ width: 390, height: 844 });
  const list = labelsPanel(page).getByRole("list", { name: stockLabels.title });
  await expect(list.getByRole("checkbox")).toHaveCount(0);
  await list.getByRole("button", { name: CLIPPER.name }).click();
  await page
    .getByRole("dialog", { name: CLIPPER.name })
    .getByRole("button", { name: stockLabels.print(2) })
    .click();
  await expect.poll(printed).toEqual([`T-0002${CLIPPER.name}`, `T-0001${CLIPPER.name}`]);
});

/** The widths, of a phone's, at which words stand broken over two lines. */
async function brokenAt(page: Page, within: Locator, words: string): Promise<number[]> {
  const broken: number[] = [];
  for (let width = 320; width <= 430; width += 4) {
    await page.setViewportSize({ width, height: 844 });
    const lines = await within.evaluate((node, looked) => {
      const texts = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      while (texts.nextNode() !== null) {
        const at = texts.currentNode.textContent?.indexOf(looked) ?? -1;
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(texts.currentNode, at);
        range.setEnd(texts.currentNode, at + looked.length);
        return new Set([...range.getClientRects()].map((line) => Math.round(line.top))).size;
      }
      return 0;
    }, words);
    expect(lines, `${words} drawn at ${String(width)} px`).toBeGreaterThan(0);
    if (lines > 1) broken.push(width);
  }
  return broken;
}

test("keeps a lot whole in a phone’s lines, never broken at its hyphen", async ({ page }) => {
  const batch = "HS-2611";
  const code = "MM-ESS-0000004-E";
  const units = [
    { code, lot_code: batch, expires_on: "2028-03-31", labelled_at: "2027-09-21T06:30:00.000Z", kept: false },
  ];
  const patch = "Mane Man Essential · 8 × 10 in · #1B";
  const tape = "Front lace tape strips, extra hold";
  const longer = { ...HAIR, code: "hs_essential_grey" };
  const found = {
    code,
    consumable_code: longer.code,
    lot_code: batch,
    expires_on: "2028-03-31",
    state: "held",
    tool_status: null,
    place_id: "central",
    history: [],
  } satisfies OpsReply<"/api/stock/units/{code}">;
  const names: Readonly<Record<string, string>> = { [HAIR.code]: patch, tape_strips: tape };
  const named = withPieces.consumables.map((each) => ({ ...each, name: names[each.code] ?? each.name }));
  await open(page, {
    "GET /api/stock": json({ ...withLot, consumables: [...named, longer] }),
    "GET /api/stock/units": json({ ...UNITS, items: [{ ...HAIR_UNITS, units }] }),
    "GET /api/stock/units/{code}": json(found),
    "POST /api/stock/lots/{id}/label": json({ label: LOT_LABEL }),
  });
  await showView(page, stock.views.names.labels);
  await page.setViewportSize({ width: 360, height: 844 });
  const labels = labelsPanel(page);
  const list = labels.getByRole("list", { name: stockLabels.title });
  await list.getByRole("button", { name: patch }).click();
  const pieces = page.getByRole("dialog", { name: patch });
  const title = await pieces.getByRole("heading", { name: patch }).textContent();
  expect.soft(title, "a dot starts no line").not.toContain(" ·");
  const line = pieces.getByText(`${batch} · ${stockLabels.onePerItem(1)}`);
  expect.soft(await brokenAt(page, line, batch), "a batch's line").toEqual([]);
  await pieces.getByRole("button", { name: DISMISS.cancel }).click();

  await list.getByRole("button", { name: tape }).click();
  const lot = page.getByRole("dialog", { name: tape });
  const copies = lot.locator("label", { hasText: stockLabels.copiesOf(tape, "TS-0901") });
  expect.soft(await brokenAt(page, copies, "TS-0901"), "a lot's copies").toEqual([]);
  await lot.getByRole("button", { name: DISMISS.cancel }).click();

  const find = labels.getByLabel(stockLabels.find);
  await find.fill(code);
  await find.press("Enter");
  const status = labels.getByRole("status").filter({ hasText: code });
  await expect(status).toBeVisible();
  expect.soft(await brokenAt(page, status, batch), "the piece found").toEqual([]);
});

test("says so where a place has nothing to label", async ({ page }) => {
  await open(page, { "GET /api/stock/units": json(NO_UNITS), "GET /api/stock": json(withRoom) });
  await showView(page, stock.views.names.labels);
  const labels = labelsPanel(page);
  await labels.getByLabel(stockLabels.place).selectOption(ROOM);
  await expect(labels).toContainText(stockLabels.none);
  await expect(labels.getByRole("table")).toHaveCount(0);
});

test("prints the labels alone on the page", async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => undefined;
  });
  await open(page, {
    "GET /api/stock": json(withLot),
    "GET /api/stock/units": json(NO_UNITS),
    "POST /api/stock/lots/{id}/label": json({ label: LOT_LABEL }),
  });
  await showView(page, stock.views.names.labels);
  await labelsPanel(page)
    .getByRole("button", { name: stockLabels.printRow(TAPE_ROW) })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Print/ })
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
  const sent = {
    ...move(HAIR.code, "gurgaon", 2, null, { from: { id: "central", name: "National warehouse" } }),
    to: { id: ROOM, name: "Gurgaon stockroom" },
    sent: { transfer_id: "tr-9", at: "2027-09-20T06:00:00.000Z", by: "ops@maneman.in" },
  };
  await open(page, {
    "GET /api/stock": json(onTheWay),
    "GET /api/stock/to-send": json({ ...NOTHING_TO_SEND, moves: [sent] }),
    "POST /api/stock/transfers/{id}/receive": json(withRoom),
  });
  await page.goto("/stock");
  const panel = page.getByRole("region", { name: stockToSend.title });
  await panel.getByRole("button", { name: stockTransit.receiveLabel(HAIR.name, "Gurgaon stockroom") }).click();
  const drawer = page.getByRole("dialog", { name: stockTransit.receiveLabel(HAIR.name, "Gurgaon stockroom") });
  const scan = drawer.getByLabel(stockLabels.scan.label, { exact: true });
  await scan.fill("MM-ESS-0000001-B");
  await scan.press("Enter");
  await expect(drawer.getByLabel(stock.record.inUnit(stockTransit.arrived, "pieces"))).toHaveValue("1");
  await expect(drawer).toContainText(stockTransit.short("1 piece"));
  const received = posted(page, "/api/stock/transfers/tr-9/receive");
  await drawer.getByRole("button", { name: stockTransit.confirm }).click();
  await yesNow(page).click();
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
  await open(page, {
    "GET /api/stock": json(withPieces),
    "GET /api/stock/units": json(NO_UNITS),
    "GET /api/stock/units/{code}": json(found),
  });
  await showView(page, stock.views.names.labels);
  const labels = page.getByRole("region", { name: stockLabels.title });
  const find = labels.getByLabel(stockLabels.find);
  await find.fill("MM-ESS-0000001-B");
  await find.press("Enter");
  // The panel's own rows may still be loading, which is a status too.
  const status = labels.getByRole("status").filter({ hasText: found.code });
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
    await open(page, {
      "GET /api/stock": json(withTool),
      "GET /api/stock/units": json(NO_UNITS),
      "GET /api/stock/units/{code}": json(found),
    });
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

for (const [width, height] of [
  [1440, 900],
  [1440, 700],
  [390, 844],
] as const) {
  test(`shows a refused camera's words, Try again and the box to type in together, ${String(width)} by ${String(height)}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "mediaDevices", {
        value: { getUserMedia: () => Promise.reject(new Error("No camera")) },
      });
    });
    await open(page, { "GET /api/stock": json(withPieces) });
    await page.goto("/stock/labels");
    const labels = page.getByRole("region", { name: stockLabels.title });
    await labels.getByRole("button", { name: stockLabels.scan.camera }).click();
    const parts = [
      labels.getByLabel(stockLabels.find),
      labels.getByRole("alert"),
      labels.getByRole("button", { name: stockLabels.scan.retry }),
    ];
    for (const part of parts) {
      // At its top and its foot nothing else stands over it, as the page's head and a phone's tab bar would.
      const clear = () =>
        part.evaluate((each) => {
          const { left, top, bottom } = each.getBoundingClientRect();
          return [top + 2, bottom - 2].every((y) => {
            const at = document.elementFromPoint(left + 12, y);
            return each.contains(at);
          });
        });
      await expect.poll(clear).toBe(true);
    }
  });
}
