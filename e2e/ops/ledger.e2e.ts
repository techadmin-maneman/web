// Money · Payments: Finance had no list of the money at all, only a day's charges, and no way to find a client's
// payment without Customer Care's access. The ledger lists every payment over the days chosen, finds one by client or
// reference, says where Books stands, exports the list, and shows the links still unpaid.

import { readFile } from "node:fs/promises";
import type { Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, json, type OpsReply } from "./answer.ts";
import { DAY_MONEY, TASKS } from "./fixtures.ts";
import { expectTableFits, expectTotals } from "./table-fits.ts";
import { today } from "../../apps/ops/src/content/today.ts";
import { noShows } from "../../apps/ops/src/content/no-shows.ts";
import { ledger as copy } from "../../apps/ops/src/content/ledger.ts";
import { booksStatus } from "../../apps/ops/src/content/books-status.ts";
import { clients, tasks } from "../../apps/ops/src/content.ts";
import { firstShown, tables } from "../../packages/ui/words.ts";
import { DATES } from "../../packages/ui/date-words.ts";

const LEDGER = {
  from: "2026-08-23",
  to: "2026-09-21",
  payments: [
    {
      id: "6a000000-0000-4000-8000-000000000002",
      reference: "MM-R-2",
      person: { id: "22000000-0000-4000-8000-000000000002", name: "Meera Iyer" },
      kind: "visit",
      method: "card",
      status: "captured",
      amount: 3_200_000,
      refunded_amount: 0,
      created_at: "2026-09-20T05:00:00.000Z",
      captured_at: "2026-09-20T05:00:00.000Z",
      books: "refused" as const,
      books_refused: "Invoice INV-00412 is already paid in full.",
    },
    {
      id: "6a000000-0000-4000-8000-000000000001",
      reference: "MM-R-1",
      person: { id: "22000000-0000-4000-8000-000000000001", name: "Rohit Malhotra" },
      kind: "visit",
      method: "upi",
      status: "partially_refunded",
      amount: 220_000,
      refunded_amount: 20_000,
      created_at: "2026-09-18T05:00:00.000Z",
      captured_at: "2026-09-18T05:00:00.000Z",
      books: "applied" as const,
      books_refused: null,
    },
  ],
  more: false,
  unpaid_links: [
    {
      id: "6b000000-0000-4000-8000-000000000001",
      reference: "MM-L-7",
      person: { id: "22000000-0000-4000-8000-000000000003", name: "Kabir Sethi" },
      amount: 2_500_000,
      created_at: "2026-09-19T05:00:00.000Z",
      sent_at: "2026-09-19T05:00:00.000Z",
      refused_at: null,
      closes_at: null,
    },
  ],
  more_links: false,
} satisfies OpsReply<"/api/payments/ledger">;

// The filters' boxes have no room above them, their labels unseen; the sheet a phone opens from one shows its own.
test("keeps the calendar's labels clear of its boxes on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await answer(page, { "GET /api/payments/ledger": json(LEDGER) });
  await page.goto("/ledger");
  await page.getByRole("button", { name: new RegExp(`^${copy.between}: `) }).click();
  const sheet = page.getByRole("dialog", { name: copy.between });
  await expect(sheet.getByLabel(DATES.from, { exact: true })).toHaveCSS("margin-top", "8px");
});

// The redesign's figures above the ledger: the UPI payments to record say what makes one, and open their task.
test("leads from the payments owed and the UPI to record to their tasks", async ({ page }) => {
  await answer(page, {
    "GET /api/payments/ledger": json(LEDGER),
    "GET /api/payments": json(DAY_MONEY),
    "GET /api/tasks": json(TASKS),
  });
  await page.goto("/ledger");
  const upi = page.getByRole("link", { name: new RegExp(today.tiles.upi) });
  await expect(upi).toHaveAttribute("href", "/tasks?kind=upi_due");
  await expect(upi).toContainText(noShows.money.figures.upiNote);
  await expect(page.getByRole("link", { name: new RegExp(tasks.groups.payment_owed) })).toHaveAttribute(
    "href",
    "/tasks?kind=payment_owed",
  );
});

test("lists the days' payments, finds one by client, exports them, and shows the links unpaid", async ({ page }) => {
  await answer(page, { "GET /api/payments/ledger": json(LEDGER) });
  await page.goto("/ledger");
  await expect(page.getByRole("heading", { level: 1, name: copy.title })).toBeVisible();

  const payments = page.getByRole("region", { name: copy.payments.title, exact: true });
  const rows = payments.locator("tbody tr");
  await expect(rows).toHaveCount(2);
  await expect(payments.getByRole("row").nth(1)).toContainText(booksStatus.refused);
  await expect(payments.getByRole("row").nth(1)).toContainText("“Invoice INV-00412 is already paid in full.”");
  await expect(payments.getByRole("row").nth(2)).toContainText(copy.statuses.partially_refunded ?? "");
  await expect(payments.getByRole("row").nth(2)).toContainText(booksStatus.applied);

  await payments.getByRole("searchbox", { name: copy.find }).fill("rohit");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Rohit Malhotra");

  const links = page.getByRole("region", { name: copy.links.title });
  await expect(links).toContainText("Kabir Sethi");
  await expect(links).toContainText(copy.links.states.sent);
  expect(await axeViolations(page)).toEqual([]);

  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: copy.export }).click();
  const file = await saving;
  expect(file.suggestedFilename()).toBe(copy.fileName(LEDGER.from, LEDGER.to));
  const text = await readFile(await file.path(), "utf8");
  expect(text.split("\n")).toHaveLength(3);
});

test("adds up what was paid, less a payment that failed, and what the links would bring in", async ({ page }) => {
  const [meera, rohit] = LEDGER.payments;
  const [kabir] = LEDGER.unpaid_links;
  if (meera === undefined || rohit === undefined || kabir === undefined) throw new Error("the ledger has rows");
  const ledger = {
    ...LEDGER,
    payments: [
      meera,
      rohit,
      {
        ...meera,
        id: "6a000000-0000-4000-8000-000000000003",
        status: "failed",
        amount: 900_000,
        captured_at: null,
        books: "none",
        books_refused: null,
      },
    ],
    unpaid_links: [kabir, { ...kabir, id: "6b000000-0000-4000-8000-000000000002", amount: 251_000 }],
  } satisfies OpsReply<"/api/payments/ledger">;
  let cut = false;
  await answer(page, {
    "GET /api/payments/ledger": (route: Route) => json({ ...ledger, more: cut, more_links: cut })(route),
  });
  await page.goto("/ledger");
  const payments = page.getByRole("region", { name: copy.payments.title, exact: true });
  const links = page.getByRole("region", { name: copy.links.title });
  await expectTotals(page, payments.getByRole("table"), [copy.payments.total, "Rs. 34,200", "Rs. 200"]);
  await expectTotals(page, links.getByRole("table"), [tables.total, "Rs. 27,510"]);
  await payments.getByRole("searchbox", { name: copy.find }).fill("rohit");
  await expectTotals(page, payments.getByRole("table"), [copy.payments.total, "Rs. 2,200", "Rs. 200"]);

  // Only the latest of either are sent past a limit: a total of those would leave out the rest.
  cut = true;
  await page.reload();
  await expect(payments.getByText(copy.payments.more(ledger.payments.length), { exact: true })).toBeVisible();
  await expect(links.getByText(firstShown(ledger.unpaid_links.length), { exact: true })).toBeVisible();
  await expectTotals(page, payments.getByRole("table"), []);
  await expectTotals(page, links.getByRole("table"), []);
});

// Finance own refunds but reach a client's page only with Customer Care's access: the refund is on the ledger's row.
test("refunds what is left of a payment from its ledger row, with why", async ({ page }) => {
  const paid = LEDGER.payments[1];
  const sent: unknown[] = [];
  await answer(page, {
    "GET /api/payments/ledger": json(LEDGER),
    [`POST /api/payments/${paid?.id ?? ""}/refund`]: (route: Route) => {
      sent.push(route.request().postDataJSON());
      return json({ amount: 200_000 })(route);
    },
  });
  await page.goto("/ledger");
  const payments = page.getByRole("region", { name: copy.payments.title, exact: true });
  const row = payments.getByRole("row").filter({ hasText: "Rohit Malhotra" });
  await row.getByRole("button", { name: clients.payments.refundLabel("Rs. 2,000") }).click();
  const drawer = page.getByRole("dialog", { name: clients.payments.refundLabel("Rs. 2,000") });
  await drawer.getByRole("textbox", { name: clients.payments.refundReason }).fill("Paid twice through the app");
  await drawer.getByRole("button", { name: clients.payments.refundConfirm("Rs. 2,000") }).click();
  await expect(row.getByRole("status")).toHaveText(clients.payments.refundAsked("Rs. 2,000"));
  expect(sent).toEqual([{ reason: "Paid twice through the app" }]);
});

test("draws In the books beneath the status on a narrow laptop as its column does, Books' words with it", async ({
  page,
}) => {
  await answer(page, { "GET /api/payments/ledger": json(LEDGER) });
  await page.goto("/ledger");
  const payments = page.getByRole("region", { name: copy.payments.title, exact: true });
  const refused = payments.getByRole("row").nth(1).getByText(booksStatus.refused, { exact: true });
  const tone = await refused.filter({ visible: true }).evaluate((badge) => getComputedStyle(badge).backgroundColor);
  await page.setViewportSize({ width: 1024, height: 768 });
  const row = payments.getByRole("row").nth(1);
  await expect(row.getByText(`${copy.payments.columns[8] ?? ""}:`).filter({ visible: true })).toBeVisible();
  await expect(refused.filter({ visible: true })).toHaveCSS("background-color", tone);
  await expect(row.getByText("“Invoice INV-00412 is already paid in full.”").filter({ visible: true })).toBeVisible();
  await expectTableFits(page, payments.getByRole("table"));
});

test("keeps each Books badge beneath the status inside its cell on a narrow laptop, its longest words included", async ({
  page,
}) => {
  const [refused, applied] = LEDGER.payments;
  const waiting = (id: string, books: "invoice" | "not_applied", name: string) => ({
    ...applied,
    id,
    reference: `MM-R-${id.slice(-2)}`,
    person: { id: `22000000-0000-4000-8000-0000000000${id.slice(-2)}`, name },
    kind: books === "not_applied" ? "custom_order" : "visit",
    books,
  });
  const rows = [
    refused,
    waiting("6a000000-0000-4000-8000-000000000021", "invoice", "Ishaan Bhatnagar"),
    waiting("6a000000-0000-4000-8000-000000000022", "not_applied", "Venkataraghavan Subramaniam"),
  ];
  await answer(page, { "GET /api/payments/ledger": json({ ...LEDGER, payments: rows }) });
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/ledger");
  const payments = page.getByRole("region", { name: copy.payments.title, exact: true });
  // On a narrow laptop, beneath the status: on one line, as drawn, and inside its cell.
  for (const width of [1024, 1180, 1280]) {
    await page.setViewportSize({ width, height: 768 });
    for (const words of [booksStatus.invoice, booksStatus.not_applied]) {
      const badge = payments.getByText(words, { exact: true }).filter({ visible: true });
      await expect(badge).toBeVisible();
      const { past, lines } = await badge.evaluate((drawn) => {
        const cell = drawn.closest("td");
        const box = drawn.getBoundingClientRect();
        return {
          past: cell === null ? Infinity : box.right - cell.getBoundingClientRect().right,
          lines: box.height > parseFloat(getComputedStyle(drawn).minHeight) + 1 ? 2 : 1,
        };
      });
      expect(past, `px "${words}" runs past its cell at ${String(width)}`).toBeLessThanOrEqual(0);
      expect(lines, `lines "${words}" takes at ${String(width)}`).toBe(1);
    }
  }
  // A fifteen-letter word of a client's name breaks within its column, so the table keeps to its room to a phone's width.
  await expectTableFits(page, payments.getByRole("table"));
});

test("wraps a long refusal of Books' beneath its badge rather than squeeze a client's name", async ({ page }) => {
  const [refused, ...rest] = LEDGER.payments;
  const long = {
    ...refused,
    person: { id: "22000000-0000-4000-8000-000000000009", name: "Meenakshi Subramaniam" },
    books_refused: "The amount applied to invoice INV-00412 exceeds its balance due, so the payment cannot be applied.",
  };
  await answer(page, { "GET /api/payments/ledger": json({ ...LEDGER, payments: [long, ...rest] }) });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/ledger");
  const payments = page.getByRole("region", { name: copy.payments.title, exact: true });
  const name = payments.getByRole("row").nth(1).getByRole("cell", { name: "Meenakshi Subramaniam", exact: true });
  const lines = await name.evaluate((cell) => {
    const words = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT).nextNode();
    const range = document.createRange();
    if (words !== null) range.selectNodeContents(words);
    return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
  });
  expect(lines, "lines the client's name takes").toBe(1);
  await expectTableFits(page, payments.getByRole("table"));
});

test("keeps the payments to the page on a narrow screen, what has no column beneath what has", async ({ page }) => {
  await answer(page, { "GET /api/payments/ledger": json(LEDGER) });
  await page.goto("/ledger");
  const payments = page.getByRole("region", { name: copy.payments.title, exact: true });
  await expectTableFits(page, payments.getByRole("table"));
  const row = payments.getByRole("row").filter({ hasText: "Rohit Malhotra" });
  await expect(row.getByText(`${copy.payments.columns[6] ?? ""}: Rs. 200`)).toBeVisible();
  await expect(row.getByText("MM-R-1").filter({ visible: true })).toHaveCount(1);
});
