// Operations · Quality (docs/decisions/0187-recalls.md, 0188-failure-rates-and-value-at-risk.md): a lot recalled with
// why, opened to where its stock is and who wears it; and the failure rates and value at risk, a view each, a lot at
// risk moved or written off from its row.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, changedBy, fails, IMRAN, json, STOCK, type OpsReply } from "./fixtures.ts";
import { holding } from "./fixtures/whoami.ts";
import { posted } from "./stock-fixtures.ts";
import { CLOSE, review } from "../../apps/ops/src/content/common.ts";
import { quality as copy } from "../../apps/ops/src/content/quality.ts";
import { stock } from "../../apps/ops/src/content/stock.ts";
import { stockPlaces } from "../../apps/ops/src/content/stock-places.ts";
import { stockViews } from "../../apps/ops/src/content/stock-views.ts";
import { DISMISS, LEAVING, states, tables } from "../../packages/ui/words.ts";
import { codeWhole } from "../../packages/web-kit/kept-whole.ts";
import { expectDaysNarrow } from "./period.ts";
import { yesTo } from "./question.ts";
import { expectRowsAlike, expectTableFits, expectTotals } from "./table-fits.ts";
import { trackHolds } from "../tracks.ts";

const BOOK = {
  recalls: [],
  lots: [{ id: "lot-1", lot_code: "BAD-0921", consumable_code: "hs-1", name: "Essential 8x10" }],
} satisfies OpsReply<"/api/recalls">;

const DETAIL = {
  id: "rc-1",
  number: 1,
  lot_id: "lot-1",
  lot_code: "BAD-0921",
  consumable_code: "hs-1",
  name: "Essential 8x10",
  unit: "piece",
  sku: "piece",
  sku_size: 1,
  reason: "Supplier warned of shedding",
  raised_at: "2026-09-21T06:30:00.000Z",
  closed_at: null,
  held: [{ place_id: "central", place: "Warehouse", quantity: 2 }],
  worn: [
    {
      piece_id: "piece-1",
      piece_code: "MM-ESS-0000001-A",
      person_id: "p-1",
      person: "Rohit Malhotra",
      due_on: "2026-09-21",
    },
  ],
  clients: 1,
} satisfies OpsReply<"/api/recalls/{id}">;

/** The recall as the list has it. */
const { held: _held, worn: _worn, clients: _clients, ...RECALL } = DETAIL;
const RAISED = { ...BOOK, recalls: [RECALL] } satisfies OpsReply<"/api/recalls">;

const GROUP = { name: "Essential 8x10", fitted: 8, failed: 1, rate_percent: 12.5 };
const RATES = {
  since: "2025-09-21",
  fewest_fitted: 10,
  by_code: [GROUP],
  by_lot: [{ ...GROUP, name: "Essential 8x10 · BAD-0921" }],
  by_supplier: [],
  by_technician: [{ ...GROUP, name: "Imran Qureshi" }],
  by_reason: [{ ...GROUP, name: "Edges lifting" }],
} satisfies OpsReply<"/api/quality/failures">;

const RISK = {
  total_value: 310000,
  lots: [
    {
      place_id: "central",
      place: "Warehouse",
      consumable_code: "solvent",
      name: "Solvent",
      unit: "ml",
      lot_id: "lot-9",
      lot_code: "SOON",
      expires_on: "2026-10-01",
      quantity: 62,
      value: 310000,
      suggestion: "move" as const,
      move_to: "Imran Qureshi",
    },
  ],
} satisfies OpsReply<"/api/stock/expiry-risk">;

/** One of the page's three views, by its words on a desk. */
const show = (page: Page, words: string) =>
  page
    .getByRole("radiogroup", { name: copy.show })
    .getByRole("radio", { name: new RegExp(`^${words}`) })
    .click();

const LOT = copy.lotLabel("Essential 8x10", "BAD-0921");
const TITLE = `${copy.number(1)} · ${copy.lotLabel("Essential 8x10", "BAD-0921")}`;

test("says why a recall was refused in its drawer, and waits, saying why, with no lot to recall", async ({ page }) => {
  await answer(page, {
    "GET /api/recalls": json(BOOK),
    "POST /api/recalls": fails(403, "not_permitted"),
    "GET /api/quality/failures": json(RATES),
    "GET /api/stock/expiry-risk": json(RISK),
  });
  await page.goto("/quality");
  await page.getByRole("button", { name: copy.raise }).click();
  const raising = page.getByRole("dialog", { name: copy.raise });
  await raising.getByLabel(copy.reason).fill("Supplier warned of shedding");
  await raising.getByRole("button", { name: copy.confirmRaise }).click();
  // Asked at the foot of the same drawer, on No.
  const asking = raising.getByRole("group", { name: copy.askRaise(LOT) });
  await expect(asking.getByRole("button", { name: DISMISS.cancel, exact: true })).toBeFocused();
  await asking.getByRole("button", { name: copy.raiseLot("BAD-0921"), exact: true }).click();
  await expect(raising.getByText(copy.errors.not_permitted, { exact: true })).toBeVisible();
  // No keeps what was typed, and leaves the refusal behind.
  await asking.getByRole("button", { name: DISMISS.cancel, exact: true }).click();
  await expect(asking).toHaveCount(0);
  await expect(raising.getByRole("button", { name: copy.confirmRaise })).toBeFocused();
  await expect(raising.getByLabel(copy.reason)).toHaveValue("Supplier warned of shedding");
  await raising.getByRole("button", { name: copy.confirmRaise }).click();
  await expect(raising.getByRole("alert")).toHaveCount(0);
  // Changing what it was asked of is No, and so is Escape, which leaves the drawer open.
  await raising.getByLabel(copy.reason).fill("Supplier warned of knots");
  await expect(asking).toHaveCount(0);
  await raising.getByRole("button", { name: copy.confirmRaise }).click();
  await page.keyboard.press("Escape");
  await expect(asking).toHaveCount(0);
  await expect(raising).toBeVisible();
  await raising.getByRole("button", { name: DISMISS.cancel, exact: true }).click();
  await page.getByRole("button", { name: LEAVING.yes, exact: true }).click();
  await expect(page.getByRole("button", { name: copy.raise })).toBeFocused();

  await answer(page, { "GET /api/recalls": json({ ...BOOK, lots: [] }) });
  await page.reload();
  // With no lot to recall, Start a recall stays in view, waiting, and says why.
  const raise = page.getByRole("button", { name: copy.raise });
  await expect(raise).toHaveAttribute("aria-disabled", "true");
  await expect(raise).toHaveAccessibleDescription(copy.noLots);
});

test("recalls a lot with why, and shows where it is and who wears it", async ({ page }) => {
  const recalled = changedBy(BOOK, RAISED, json(DETAIL));
  await answer(page, {
    "GET /api/recalls": recalled.read,
    "POST /api/recalls": recalled.write,
    "GET /api/recalls/{id}": json(DETAIL),
    "GET /api/quality/failures": json(RATES),
    "GET /api/stock/expiry-risk": json(RISK),
  });
  await page.goto("/quality");
  await expect(page.getByRole("heading", { level: 1, name: copy.title })).toBeVisible();
  await expect(page.getByRole("region", { name: copy.risk })).toContainText(copy.moveTo("Imran Qureshi"));
  // Started from the page's head, in a drawer (docs/decisions/0308-the-inventory-screens-to-the-22-november-redesign.md).
  await page.getByRole("button", { name: copy.raise }).click();
  const raising = page.getByRole("dialog", { name: copy.raise });
  await raising.getByLabel(copy.reason).fill("Supplier warned of shedding");
  await raising.getByRole("button", { name: copy.confirmRaise }).click();
  await expect(raising).toContainText(copy.raiseMeans);
  const request = page.waitForRequest((sent) => sent.url().endsWith("/api/recalls") && sent.method() === "POST");
  await yesTo(page, { title: copy.askRaise(LOT), yes: copy.raiseLot("BAD-0921") }).click();
  expect((await request).postDataJSON()).toEqual({ lot_id: "lot-1", reason: "Supplier warned of shedding" });
  const detail = page.getByRole("dialog", { name: TITLE });
  // Said over the recall it opens, which would cover the page's own message.
  await expect(detail.getByText(copy.raisedSaid, { exact: true })).toBeVisible();
  await expect(detail).toContainText(stockPlaces.kinds.warehouse);
  await expect(detail).toContainText("Rohit Malhotra");
  await expect(detail).toContainText(copy.reach({ amount: "2 pieces", places: 1 }, 1));
  expect(await axeViolations(page)).toEqual([]);
  // Beneath it, the recalls, whichever view it was started from.
  await detail.getByRole("button", { name: CLOSE }).click();
  await expect(detail).toBeHidden();
  await expect(page.getByRole("region", { name: copy.recalls })).toContainText(copy.number(1));
});

test("opens a recall from its row on a phone at once, reads it there, and says there where it could not", async ({
  page,
}) => {
  const { promise: held, resolve: letGo } = Promise.withResolvers<undefined>();
  let reads = 0;
  await page.setViewportSize({ width: 390, height: 844 });
  await answer(page, {
    "GET /api/recalls": json(RAISED),
    "GET /api/recalls/{id}": async (route) => {
      reads += 1;
      await held;
      await (reads === 1 ? fails(503, "unavailable") : json(DETAIL))(route);
    },
    "GET /api/quality/failures": json(RATES),
    "GET /api/stock/expiry-risk": json(RISK),
  });
  await page.goto("/quality");
  await show(page, copy.recalls);
  const row = page.getByRole("button", { name: copy.view(copy.number(1)) });
  await row.click();
  const opened = page.getByRole("dialog", { name: TITLE });
  await expect(opened).toContainText(DETAIL.reason);
  letGo(undefined);
  await expect(opened.getByRole("alert")).toContainText(states.failed);
  await opened.getByRole("button", { name: states.retry }).click();
  await expect(opened).toContainText("Rohit Malhotra");
  await expect(opened.getByRole("button", { name: copy.bookFreeLabel("Rohit Malhotra") })).toBeVisible();
  await opened.getByRole("button", { name: CLOSE }).click();
  await expect(row).toBeFocused();
});

test("keeps a recall's lot code on one line of its drawer's title", async ({ page }) => {
  const lot = { name: "Essential 8×10", lot_code: "ESS-2611" };
  await page.setViewportSize({ width: 390, height: 844 });
  await answer(page, {
    "GET /api/recalls": json({ ...BOOK, recalls: [{ ...RECALL, ...lot }] }),
    "GET /api/recalls/{id}": json({ ...DETAIL, ...lot }),
    "GET /api/quality/failures": json(RATES),
    "GET /api/stock/expiry-risk": json(RISK),
  });
  await page.goto("/quality");
  await show(page, copy.recalls);
  await page.getByRole("button", { name: copy.view(copy.number(1)) }).click();
  const title = page.getByRole("dialog").getByRole("heading", { name: /2611/ });
  const lines = await title.evaluate((heading) => {
    const range = document.createRange();
    const words = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT).nextNode();
    const at = words?.textContent?.indexOf("ESS-") ?? -1;
    if (words === null || at < 0) return null;
    range.selectNodeContents(words);
    range.setStart(words, at);
    return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
  });
  expect(lines).toBe(1);
});

test("says why a recall could not be closed above its button, and once it is, in the list too", async ({ page }) => {
  let closed_at: string | null = null;
  let presses = 0;
  await answer(page, {
    "GET /api/recalls": (route) => json({ ...BOOK, recalls: [{ ...RECALL, closed_at }] })(route),
    "GET /api/recalls/{id}": (route) => json({ ...DETAIL, closed_at })(route),
    "POST /api/recalls/{id}/close": (route) => {
      presses += 1;
      if (presses === 1) return fails(403, "not_permitted")(route);
      closed_at = "2026-09-22T06:30:00.000Z";
      return json({ ...DETAIL, closed_at })(route);
    },
    "GET /api/quality/failures": json(RATES),
    "GET /api/stock/expiry-risk": json(RISK),
  });
  await page.goto("/quality");
  await show(page, copy.recalls);
  await page.getByRole("button", { name: copy.view(copy.number(1)) }).click();
  const opened = page.getByRole("dialog", { name: TITLE });
  await opened.getByRole("button", { name: copy.close }).click();
  expect(presses).toBe(0);
  const yes = yesTo(page, { title: copy.askClose, yes: copy.close });
  await yes.click();
  await expect(opened.getByText(copy.errors.not_permitted, { exact: true })).toBeVisible();
  await yes.click();
  await expect(page.getByText(copy.closedSaid, { exact: true })).toBeVisible();
  await expect(opened.getByRole("button", { name: copy.close })).toHaveCount(0);
  await expect(opened.getByRole("heading", { level: 2 })).toBeFocused();
  await opened.getByRole("button", { name: CLOSE }).click();
  await expect(page.getByRole("region", { name: copy.recalls }).getByRole("table")).toContainText(copy.closed);
});

test("stays on the recalls where the one to close was closed already", async ({ page }) => {
  await answer(page, {
    "GET /api/recalls": json({ ...BOOK, recalls: [RECALL] }),
    "GET /api/recalls/{id}": json(DETAIL),
    "POST /api/recalls/{id}/close": fails(404, "not_found"),
    "GET /api/quality/failures": json(RATES),
    "GET /api/stock/expiry-risk": json(RISK),
  });
  await page.goto("/quality");
  await show(page, copy.recalls);
  await page.getByRole("button", { name: copy.view(copy.number(1)) }).click();
  const read = page.waitForResponse("**/api/recalls");
  await page.getByRole("dialog", { name: TITLE }).getByRole("button", { name: copy.close }).click();
  await yesTo(page, { title: copy.askClose, yes: copy.close }).click();
  await read;
  await expect(page.getByRole("region", { name: copy.recalls })).toBeVisible();
  await expect(page).toHaveURL(/\/quality\?show=recalls$/);
});

/** What Imran holds of the solvent, one lot of it due to outlast its use. */
const LEFT = { id: "lot-9", lot_code: "SOON", expires_on: "2026-10-01", quantity: 150, free: 150 };
const HOLDING = {
  ...STOCK,
  holdings: STOCK.holdings.map((holding) =>
    holding.consumable_code === "solvent" && holding.place_id === IMRAN ? { ...holding, lots: [LEFT] } : holding,
  ),
} satisfies OpsReply<"/api/stock">;
const AT_IMRAN = {
  total_value: 310000,
  lots: RISK.lots.map((lot) => ({
    ...lot,
    place_id: IMRAN,
    place: "Imran Qureshi",
    suggestion: "write_off" as const,
    move_to: null,
  })),
} satisfies OpsReply<"/api/stock/expiry-risk">;

test("writes off a lot at risk from its row, what is left over filled in, and goes on from the heading", async ({
  page,
}) => {
  const written = changedBy(AT_IMRAN, { total_value: 0, lots: [] }, json(STOCK));
  await answer(page, {
    "GET /api/recalls": json(BOOK),
    "GET /api/quality/failures": json(RATES),
    "GET /api/stock/expiry-risk": written.read,
    "GET /api/stock": json(HOLDING),
    "POST /api/stock/write-offs": written.write,
  });
  await page.goto("/quality");
  const risk = page.getByRole("region", { name: copy.risk });
  await risk.getByRole("button", { name: stockViews.expiring.writeOff("SOON", "Imran Qureshi") }).click();
  const drawer = page.getByRole("dialog", { name: stock.record.title });
  await expect(drawer.getByLabel(stock.record.lostLot)).toHaveValue("lot-9");
  await expect(drawer.getByLabel(stock.record.inUnit(stock.record.loose, "ml"))).toHaveValue("62");
  await drawer.getByLabel(stock.record.lossNote).fill("Will not be used in time");
  await drawer.getByRole("button", { name: stock.record.check }).click();
  const sent = posted(page, "/api/stock/write-offs");
  await drawer.getByRole("button", { name: review.send }).click();
  expect((await sent).postDataJSON()).toMatchObject({ place_id: IMRAN, quantity: 62, lot_id: "lot-9" });
  await expect(page.getByRole("status").filter({ hasText: stock.recorded })).toBeVisible();
  await expect(risk).toContainText(copy.noRisk);
  await expect(risk.getByRole("heading", { name: copy.risk })).toBeFocused();
});

test("opens a lot's drawer at once, and says in it where the stock could not be read", async ({ page }) => {
  let reads = 0;
  await answer(page, {
    "GET /api/recalls": json(BOOK),
    "GET /api/quality/failures": json(RATES),
    "GET /api/stock/expiry-risk": json(AT_IMRAN),
    "GET /api/stock": (route) => {
      reads += 1;
      return (reads === 1 ? fails(503, "unavailable") : json(HOLDING))(route);
    },
  });
  await page.goto("/quality");
  await page.getByRole("button", { name: stockViews.expiring.transfer("SOON", "Imran Qureshi") }).click();
  const drawer = page.getByRole("dialog", { name: stock.record.title });
  await expect(drawer.getByRole("alert")).toContainText(states.failed);
  await drawer.getByRole("button", { name: states.retry }).click();
  await expect(drawer.getByLabel(stock.record.from, { exact: true })).toHaveValue(IMRAN);
});

test("opens a phone's lot at risk on what to do about it", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await answer(page, {
    "GET /api/recalls": json(BOOK),
    "GET /api/quality/failures": json(RATES),
    "GET /api/stock/expiry-risk": json(AT_IMRAN),
    "GET /api/stock": json(HOLDING),
  });
  await page.goto("/quality");
  await page.getByRole("region", { name: copy.risk }).getByRole("button", { name: /SOON/ }).click();
  const drawer = page.getByRole("dialog", { name: stock.record.title });
  await expect(drawer.getByLabel(stock.record.kinds.write_off)).toBeChecked();
});

test("keeps the three views on one line of a phone, with two figures to each count", async ({ page }) => {
  const [soon] = RISK.lots;
  if (soon === undefined) throw new Error("there is no lot to copy");
  const several = Array.from({ length: 24 }, (_, nth) => nth);
  await answer(page, {
    "GET /api/recalls": json({ ...BOOK, recalls: several.map((nth) => ({ ...RECALL, id: `rc-${String(nth)}` })) }),
    "GET /api/quality/failures": json(RATES),
    "GET /api/stock/expiry-risk": json({
      ...RISK,
      lots: several.map((nth) => ({ ...soon, lot_id: `lot-${String(nth)}` })),
    }),
  });
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/quality");
    const views = page.getByRole("radiogroup", { name: copy.show }).getByRole("radio");
    await expect(views).toHaveCount(3);
    const tops = await views.evaluateAll((each) => each.map((view) => Math.round(view.getBoundingClientRect().top)));
    expect(new Set(tops).size, `at ${String(width)} px`).toBe(1);
  }
});

test("shows what was read where one of the three could not be, and reads it again from its own view", async ({
  page,
}) => {
  let reads = 0;
  await answer(page, {
    "GET /api/recalls": json(RAISED),
    "GET /api/quality/failures": (route) => {
      reads += 1;
      return (reads === 1 ? fails(503, "unavailable") : json(RATES))(route);
    },
    "GET /api/stock/expiry-risk": json(RISK),
  });
  await page.goto("/quality");
  await expect(page.getByRole("region", { name: copy.risk })).toContainText("SOON");
  await expect(page.getByText(states.failed)).toBeVisible();
  await show(page, copy.failures);
  await page.getByRole("region", { name: copy.failures }).getByRole("button", { name: states.retry }).click();
  await expect(page.getByText(copy.figures.ofFitted(1, 8))).toBeVisible();
  await expect(page.getByText(states.failed)).toHaveCount(0);
});

test("opens a recall in one city to its own places and clients, saying so, with nothing to start or close", async ({
  page,
}) => {
  let detail: OpsReply<"/api/recalls/{id}"> = {
    ...DETAIL,
    held: [{ place_id: IMRAN, place: "Imran Qureshi", quantity: 1 }],
  };
  await answer(page, {
    "GET /api/whoami": holding("supply_chain", "Gurgaon"),
    "GET /api/recalls": json({ ...RAISED, lots: [] }),
    "GET /api/recalls/{id}": (route) => json(detail)(route),
    "GET /api/quality/failures": json(RATES),
    "GET /api/stock/expiry-risk": json(RISK),
  });
  await page.goto("/quality");
  await show(page, copy.recalls);
  const list = page.getByRole("region", { name: copy.recalls });
  await list.getByRole("button", { name: copy.view(copy.number(1)) }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toContainText(copy.inYourCities(copy.reach({ amount: "1 piece", places: 1 }, 1)));
  await expect(drawer.getByRole("button", { name: copy.close })).toHaveCount(0);
  await expect(page.getByRole("button", { name: copy.raise })).toHaveCount(0);
  // The line's last word never stands alone on a phone's second line.
  expect(copy.reach({ amount: "3 pieces", places: 2 }, 2)).toMatch(/wear\u00a0it$/);

  // Held and worn in other cities alone: the page says only what it was told of theirs, and no reason.
  detail = { ...detail, reason: null, held: [], worn: [], clients: 0 };
  await answer(page, { "GET /api/recalls": json({ ...RAISED, recalls: [{ ...RECALL, reason: null }], lots: [] }) });
  await page.reload();
  await expect(drawer).toHaveCount(0);
  await list.getByRole("button", { name: copy.view(copy.number(1)) }).click();
  await expect(drawer).toContainText(copy.noneHeldHere);
  await expect(drawer).toContainText(copy.noneWornHere);
  await expect(drawer).not.toContainText(copy.noneHeld);
  await expect(drawer).not.toContainText(DETAIL.reason);
  // The drawer opens on how far the recall reaches, with no empty line where the reason stood.
  await expect(drawer.locator("p").first()).toHaveText(
    copy.inYourCities(copy.reach({ amount: "0 pieces", places: 0 }, 0)),
  );
});

// The answer names a client only to a login with Clients & care where they are.
for (const width of [390, 1440]) {
  test(`counts who wears a recall, naming and booking nobody for a login that may not see them, at ${String(width)}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const [first] = DETAIL.worn;
    const unnamed = ["MM-ESS-0000001-A", "MM-ESS-0000002-B"].map((piece_code, index) => ({
      ...first,
      piece_id: `piece-${String(index)}`,
      piece_code,
      person_id: null,
      person: null,
    }));
    await answer(page, {
      "GET /api/recalls": json(RAISED),
      "GET /api/recalls/{id}": json({ ...DETAIL, worn: unnamed, clients: 1 }),
      "GET /api/quality/failures": json(RATES),
      "GET /api/stock/expiry-risk": json(RISK),
    });
    await page.goto("/quality?show=recalls");
    const list = page.getByRole("region", { name: copy.recalls });
    await list.getByRole("button", { name: copy.view(copy.number(1)) }).click();
    const drawer = page.getByRole("dialog");
    await expect(drawer).toContainText(copy.reach({ amount: "2 pieces", places: 1 }, 1));
    // In the desk's table a code is drawn with no place to break.
    const codes = unnamed.map(({ piece_code }) => (width === 1440 ? codeWhole(piece_code) : piece_code));
    for (const code of codes) await expect(drawer.getByText(code)).toHaveCount(1);
    const [client, piece] = copy.wornColumns;
    await expect(drawer.getByRole("columnheader", { name: client })).toHaveCount(0);
    if (width === 1440) {
      await expect(drawer.getByRole("columnheader", { name: piece })).toHaveCount(1);
      // With nobody to book for, no empty column stands at the end.
      const wornTable = drawer.getByRole("table").filter({ hasText: codes[0] ?? "" });
      await expect(wornTable.locator("thead th")).toHaveText([piece, copy.wornColumns[2]]);
      await expect(drawer.getByRole("rowheader", { name: codes[0] ?? "" })).toHaveCount(1);
    }
    await expect(drawer.getByRole("button", { name: /^Book/ })).toHaveCount(0);
  });
}

test("groups failure rates by supplier only over every place", async ({ page }) => {
  let reader = holding("supply_chain");
  await answer(page, {
    "GET /api/whoami": (route) => reader(route),
    "GET /api/recalls": json(BOOK),
    "GET /api/quality/failures": json(RATES),
    "GET /api/stock/expiry-risk": json(RISK),
  });
  const ways = page.getByRole("combobox", { name: copy.failuresBy }).locator("option");
  await page.goto("/quality?show=failures");
  await expect(ways).toHaveText(Object.values(copy.ways));
  reader = holding("supply_chain", "Gurgaon");
  await page.reload();
  await expect(ways).toHaveText([copy.ways.code, copy.ways.lot, copy.ways.technician, copy.ways.reason]);
});

test("marks a group failing more than all fitted, and none too small to say", async ({ page }) => {
  const by_code = [
    { name: "Lace front 7x9", fitted: 40, failed: 6, rate_percent: 15 },
    { name: "Essential 8x10", fitted: 55, failed: 3, rate_percent: 5.5 },
    { name: "Skin base 8x10", fitted: 5, failed: 1, rate_percent: 20 },
  ];
  let fewest_fitted = 10;
  await answer(page, {
    "GET /api/recalls": json(BOOK),
    "GET /api/quality/failures": (route) => json({ ...RATES, by_code, fewest_fitted })(route),
    "GET /api/stock/expiry-risk": json(RISK),
  });
  await page.goto("/quality?show=failures");
  const table = page.getByRole("region", { name: copy.failures }).getByRole("table");
  await expectTotals(page, table, [copy.allFitted, "100", "10", copy.rate(10)]);
  // A badge draws its rate in a box of its own; a plain rate is the cell's words alone.
  const marked = table.locator("tbody tr").filter({ has: page.locator("td:last-child > *") });
  await expect(marked).toHaveCount(1);
  await expect(marked).toContainText("Lace front 7x9");
  // How few is too few is Settings' own figure.
  fewest_fitted = 5;
  await page.reload();
  await expect(marked).toHaveCount(2);
  await expect(marked.filter({ hasText: "Skin base 8x10" })).toHaveCount(1);
});

// "100%" stood at a line's end on a small phone, "density" alone beneath it.
test("keeps each value of a hair patch's name whole in the failure rates", async ({ page }) => {
  const patch = { ...GROUP, name: "Classic · 7 × 9 in · #1B · 0% grey · 100% density" };
  await answer(page, {
    "GET /api/recalls": json(BOOK),
    "GET /api/quality/failures": json({ ...RATES, by_code: [patch] }),
    "GET /api/stock/expiry-risk": json(RISK),
  });
  await page.goto("/quality");
  await show(page, copy.failures);
  const failures = page.getByRole("region", { name: copy.failures });
  await expect(failures.locator("tbody").getByRole("rowheader")).toContainText("Classic");
  expect(await failures.locator("tbody").getByRole("rowheader").textContent()).toContain("100%\u00a0density");
});

test("keeps the expiring lots to the page, every row as tall, each lot beneath its item on a small laptop", async ({
  page,
}) => {
  const [soon] = RISK.lots;
  if (soon === undefined) throw new Error("there is no lot to copy");
  const tape = { ...soon, name: "Tape strips", lot_code: "TPS-0926", suggestion: "write_off" as const, move_to: null };
  await answer(page, {
    "GET /api/recalls": json(BOOK),
    "GET /api/quality/failures": json(RATES),
    "GET /api/stock/expiry-risk": json({ ...RISK, lots: [soon, tape] }),
  });
  await page.goto("/quality");
  const table = page.getByRole("region", { name: copy.risk }).getByRole("table");
  await expectRowsAlike(page, table, { to: 1024 });
  await expectTableFits(page, table, { to: 1024 });
  await expect(table.getByText("SOON").filter({ visible: true })).toHaveCount(1);
});

test("adds up what the expiring lots are worth, those that match alone", async ({ page }) => {
  const [soon] = RISK.lots;
  if (soon === undefined) throw new Error("there is no lot to copy");
  const tape = { ...soon, name: "Tape strips", lot_code: "TPS-0926", quantity: 9, value: 90_000 };
  await answer(page, {
    "GET /api/recalls": json(BOOK),
    "GET /api/quality/failures": json(RATES),
    "GET /api/stock/expiry-risk": json({ total_value: 400_000, lots: [soon, tape] }),
  });
  await page.goto("/quality");
  const risk = page.getByRole("region", { name: copy.risk });
  await expectTotals(page, risk.getByRole("table"), [tables.total, "Rs. 4,000"]);
  await risk.getByRole("searchbox").fill("tape");
  await expectTotals(page, risk.getByRole("table"), [tables.total, "Rs. 900"]);
});

test("narrows the recalls to the days they were started on", async ({ page }) => {
  const { held: _held, worn: _worn, clients: _clients, ...recall } = DETAIL;
  const march = { ...recall, id: "rc-2", number: 2, raised_at: "2026-03-04T06:30:00.000Z" };
  await answer(page, {
    "GET /api/recalls": json({ ...BOOK, recalls: [recall, march] }),
    "GET /api/quality/failures": json(RATES),
    "GET /api/stock/expiry-risk": json(RISK),
  });
  await page.goto("/quality");
  await show(page, copy.recalls);
  const row = (number: number) => page.getByRole("row").filter({ hasText: copy.number(number) });
  await expectDaysNarrow(
    page.getByRole("search", { name: copy.find }),
    { from: "2026-09-01", to: "2026-09-30" },
    { kept: row(1), gone: row(2) },
  );
});

test("holds its three views' words and counts at every width and text size", async ({ page }) => {
  await answer(page, {
    "GET /api/recalls": json(RAISED),
    "GET /api/quality/failures": json(RATES),
    "GET /api/stock/expiry-risk": json(RISK),
  });
  await page.goto("/quality");
  const track = page.getByRole("radiogroup", { name: copy.show });
  await expect(track.getByText("1", { exact: true })).toHaveCount(2);
  await trackHolds(track, "Quality");
});
