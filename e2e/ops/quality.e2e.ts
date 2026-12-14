// Operations · Quality (docs/decisions/0187-recalls.md, 0188-failure-rates-and-value-at-risk.md): a lot recalled with
// why, opened to where its stock is and who wears it; and the failure rates and value at risk beside it.

import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, changedBy, fails, json, type OpsReply } from "./fixtures.ts";
import { quality as copy } from "../../apps/ops/src/content/quality.ts";
import { stockPlaces } from "../../apps/ops/src/content/stock-places.ts";
import { states, tables } from "../../packages/ui/words.ts";
import { expectDaysNarrow } from "./period.ts";
import { expectRowsAlike, expectTableFits, expectTotals } from "./table-fits.ts";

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
} satisfies OpsReply<"/api/recalls/{id}">;

/** The recall as the list has it. */
const { held: _held, worn: _worn, ...RECALL } = DETAIL;
const RAISED = { ...BOOK, recalls: [RECALL] } satisfies OpsReply<"/api/recalls">;

const GROUP = { name: "Essential 8x10", fitted: 8, failed: 1, rate_percent: 12.5 };
const RATES = {
  since: "2025-09-21",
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
      lot_code: "SOON",
      expires_on: "2026-10-01",
      quantity: 62,
      value: 310000,
      suggestion: "move" as const,
      move_to: "Imran Qureshi",
    },
  ],
} satisfies OpsReply<"/api/stock/expiry-risk">;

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
  await expect(raising.getByText(copy.errors.not_permitted, { exact: true })).toBeVisible();

  await answer(page, { "GET /api/recalls": json({ ...BOOK, lots: [] }) });
  await page.reload();
  await expect(page.getByRole("region", { name: copy.recalls })).toBeVisible();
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
  const recalls = page.getByRole("region", { name: copy.recalls });
  await expect(recalls).toContainText(copy.none);
  // Started from the page's head, in a drawer (docs/decisions/0308-the-inventory-screens-to-the-22-november-redesign.md).
  await page.getByRole("button", { name: copy.raise }).click();
  const raising = page.getByRole("dialog", { name: copy.raise });
  await raising.getByLabel(copy.reason).fill("Supplier warned of shedding");
  const request = page.waitForRequest((sent) => sent.url().endsWith("/api/recalls") && sent.method() === "POST");
  await raising.getByRole("button", { name: copy.confirmRaise }).click();
  expect((await request).postDataJSON()).toEqual({ lot_id: "lot-1", reason: "Supplier warned of shedding" });
  const detail = page.getByRole("region", {
    name: `${copy.number(1)} · ${copy.lotLabel("Essential 8x10", "BAD-0921")}`,
  });
  await expect(detail).toContainText(stockPlaces.kinds.warehouse);
  await expect(detail).toContainText("Rohit Malhotra");
  await expect(page.getByRole("region", { name: copy.failures })).toContainText(copy.rate(12.5));
  await expect(page.getByRole("region", { name: copy.risk })).toContainText(copy.moveTo("Imran Qureshi"));
  expect(await axeViolations(page)).toEqual([]);
});

// Pressed on a phone, a recall opened nothing: its row asked for the recall, and never said which was open. It opens
// beneath the page's other panels, so it is brought into view at once, and a read that fails is said there.
test("opens a recall from its row on a phone, in view while it is read, and says where it could not be", async ({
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
  await page.getByRole("button", { name: copy.view(copy.number(1)) }).click();
  const title = `${copy.number(1)} · ${copy.lotLabel("Essential 8x10", "BAD-0921")}`;
  const opened = page.getByRole("region", { name: title });
  const heading = opened.getByRole("heading", { name: title });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  letGo(undefined);
  await expect(opened.getByRole("alert")).toContainText(states.failed);
  await opened.getByRole("button", { name: states.retry }).click();
  await expect(opened).toContainText("Rohit Malhotra");

  // Pressed again, back up the page, its row brings it into view again.
  const row = page.getByRole("button", { name: copy.view(copy.number(1)) });
  await row.focus();
  await expect(heading).not.toBeInViewport();
  await row.click();
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
});

// Said under the list, it was off the screen of whoever had pressed Close at the foot of the recall.
test("says why a recall could not be closed beneath its button, and goes on from its heading once it is", async ({
  page,
}) => {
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
  await page.getByRole("button", { name: copy.view(copy.number(1)) }).click();
  const opened = page.getByRole("region", { name: new RegExp(`^${copy.number(1)}`) });
  await opened.getByRole("button", { name: copy.close }).click();
  await expect(opened.getByText(copy.errors.not_permitted, { exact: true })).toBeVisible();
  await opened.getByRole("button", { name: copy.close }).click();
  await expect(page.getByText(copy.closedSaid, { exact: true })).toBeVisible();
  await expect(opened.getByRole("button", { name: copy.close })).toHaveCount(0);
  await expect(opened.getByRole("heading", { name: new RegExp(`^${copy.number(1)}`) })).toBeFocused();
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
  const failures = page.getByRole("region", { name: copy.failures });
  await expect(failures.getByRole("rowheader")).toContainText("Classic");
  expect(await failures.getByRole("rowheader").textContent()).toContain("100%\u00a0density");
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
  const { held: _held, worn: _worn, ...recall } = DETAIL;
  const march = { ...recall, id: "rc-2", number: 2, raised_at: "2026-03-04T06:30:00.000Z" };
  await answer(page, {
    "GET /api/recalls": json({ ...BOOK, recalls: [recall, march] }),
    "GET /api/quality/failures": json(RATES),
    "GET /api/stock/expiry-risk": json(RISK),
  });
  await page.goto("/quality");
  const row = (number: number) => page.getByRole("row").filter({ hasText: copy.number(number) });
  await expectDaysNarrow(
    page.getByRole("search", { name: copy.find }),
    { from: "2026-09-01", to: "2026-09-30" },
    { kept: row(1), gone: row(2) },
  );
});
