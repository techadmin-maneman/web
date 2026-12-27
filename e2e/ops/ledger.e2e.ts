// Money · Payments: Finance had no list of the money at all, only a day's charges, and no way to find a client's
// payment without Customer Care's access. The ledger lists every payment over the days chosen, finds one by client or
// reference, says where Books stands, exports the list, and shows the links still unpaid.

import { readFile } from "node:fs/promises";
import type { Route } from "@playwright/test";
import { calendarHolds, WINDOWS } from "../calendars.ts";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, changedBy, fails, json, type OpsReply } from "./answer.ts";
import { DAY_MONEY, TASKS } from "./fixtures.ts";
import { daysButton } from "./period.ts";
import { expectBadgeInColumn, expectTableFits, expectTotals } from "./table-fits.ts";
import { ratio } from "../row-looks.ts";
import { today } from "../../apps/ops/src/content/today.ts";
import { noShows } from "../../apps/ops/src/content/no-shows.ts";
import { ledger as copy } from "../../apps/ops/src/content/ledger.ts";
import { booksStatus } from "../../apps/ops/src/content/books-status.ts";
import { clients, tasks } from "../../apps/ops/src/content.ts";
import { CLOSE, firstShown, states, tables } from "../../packages/ui/words.ts";
import { DATES } from "../../packages/ui/date-words.ts";

const LEDGER = {
  from: "2026-08-23",
  to: "2026-09-21",
  payments: [
    {
      id: "6a000000-0000-4000-8000-000000000002",
      reference: "MM-R-2",
      person: { id: "22000000-0000-4000-8000-000000000002", name: "Ishaan Puri" },
      kind: "visit",
      method: "card",
      status: "captured",
      amount: 3_200_000,
      refunded_amount: 0,
      refunds: { given_back: 0, sent: 0, failed: 0, asked: 0 },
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
      refunds: { given_back: 20_000, sent: 20_000, failed: 0, asked: 0 },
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
  await expect(sheet.getByLabel(DATES.from, { exact: true })).toHaveCSS("margin-top", "6px");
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

// A long amount was cut off at a phone's edge, and "Custom order" broke over two lines on a laptop.
test("keeps the figures whole on a phone, an amount to a row and the counts sharing one", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await answer(page, {
    "GET /api/payments/ledger": json(LEDGER),
    "GET /api/payments": json({ ...DAY_MONEY, collected: 123_594_000, refunds_processing: 123_594_000 }),
    "GET /api/tasks": json(TASKS),
  });
  await page.goto("/ledger");
  const figures = noShows.money.figures;
  const tile = (label: string) => page.getByText(label, { exact: true }).locator("..");
  const boxOf = async (label: string) => {
    await expect(tile(label)).toBeVisible();
    const box = await tile(label).boundingBox();
    if (box === null) throw new Error(`No box for ${label}`);
    return box;
  };
  const [collected, owed, upi, processing] = [
    await boxOf(figures.collected(true)),
    await boxOf(tasks.groups.payment_owed),
    await boxOf(today.tiles.upi),
    await boxOf(figures.processing),
  ];
  expect(owed.y).toBeGreaterThanOrEqual(collected.y + collected.height);
  expect(Math.abs(upi.y - owed.y)).toBeLessThan(1);
  expect(processing.y).toBeGreaterThanOrEqual(upi.y + upi.height);
  for (const label of [figures.collected(true), figures.processing]) {
    expect(await tile(label).evaluate((each) => each.scrollWidth - each.clientWidth)).toBe(0);
    expect((await boxOf(label)).x + (await boxOf(label)).width).toBeLessThanOrEqual(390);
  }
});

test("keeps what a payment was for on one line on a laptop", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const [first] = LEDGER.payments;
  const order = { ...first, kind: "custom_order" as const };
  await answer(page, { "GET /api/payments/ledger": json({ ...LEDGER, payments: [order] }) });
  await page.goto("/ledger");
  await expect(page.getByRole("cell", { name: copy.kinds.custom_order, exact: true })).toHaveCSS(
    "white-space",
    "nowrap",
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
  await expect(payments.getByRole("row").nth(1)).not.toContainText("INV-00412");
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
// Once sent, the row's status says it is on its way, and nothing beside it says so again.
for (const { what, rupeesSent, sums, left } of [
  {
    what: "what is left",
    rupeesSent: "2,000",
    sums: { given_back: 220_000, sent: 220_000, failed: 0, asked: 1 },
    left: 0,
  },
  { what: "a part", rupeesSent: "500", sums: { given_back: 70_000, sent: 70_000, failed: 0, asked: 1 }, left: 1 },
] as const) {
  test(`refunds ${what} of a payment from its ledger row, with why, and says so once`, async ({ page }) => {
    const [first, paid] = LEDGER.payments;
    const amount = sums.given_back - 20_000;
    const ledger = changedBy(LEDGER, { ...LEDGER, payments: [first, { ...paid, refunds: sums }] }, json({ amount }));
    const sent: unknown[] = [];
    await answer(page, {
      "GET /api/payments/ledger": ledger.read,
      [`POST /api/payments/${paid?.id ?? ""}/refund`]: (route: Route) => {
        sent.push(route.request().postDataJSON());
        return ledger.write(route);
      },
    });
    await page.goto("/ledger");
    const payments = page.getByRole("region", { name: copy.payments.title, exact: true });
    const row = payments.getByRole("row").filter({ hasText: "Rohit Malhotra" });
    await row.getByRole("button", { name: clients.payments.refundLabel("Rs. 2,000") }).click();
    const drawer = page.getByRole("dialog", { name: clients.payments.refundLabel("Rs. 2,000") });
    await drawer.getByRole("textbox", { name: clients.payments.refundReason }).fill("Paid twice through the app");
    await drawer.getByLabel(clients.payments.refundAmount).fill(rupeesSent.replace(",", ""));
    await drawer.getByRole("button", { name: clients.payments.refundConfirm(`Rs. ${rupeesSent}`) }).click();
    await expect(row).toContainText(`${copy.payments.refundProcessing}Rs. ${rupeesSent}`);
    await expect(row.getByRole("status")).toHaveCount(0);
    await expect(row.getByRole("button", { name: clients.payments.refundLabel("Rs. 1,500") })).toHaveCount(left);
    await expect(payments.getByRole("heading", { name: copy.payments.title })).toBeFocused();
    const part = left === 0 ? {} : { amount };
    const reason = "Paid twice through the app";
    expect(sent).toEqual([{ reason, ...part, key: expect.any(String), seen: paid?.refunds }]);
    await expectTableFits(page, payments.getByRole("table"), { to: 1024 });
  });
}

// A filter by status keeps to it once the list is read again, so the row it no longer fits goes, and its new one finds it.
test("moves a payment refunded under a status filter to the status it then has", async ({ page }) => {
  const [first, paid] = LEDGER.payments;
  const sent = { ...paid, refunds: { given_back: 220_000, sent: 220_000, failed: 0, asked: 1 } };
  const ledger = changedBy(LEDGER, { ...LEDGER, payments: [first, sent] }, json({ amount: 200_000 }));
  await answer(page, {
    "GET /api/payments/ledger": ledger.read,
    [`POST /api/payments/${paid?.id ?? ""}/refund`]: ledger.write,
  });
  await page.goto("/ledger");
  const payments = page.getByRole("region", { name: copy.payments.title, exact: true });
  const status = payments.getByRole("combobox", { name: copy.payments.columns[7] });
  const row = payments.getByRole("row").filter({ hasText: "Rohit Malhotra" });
  await status.selectOption({ label: copy.statuses.partially_refunded });
  await row.getByRole("button", { name: clients.payments.refundLabel("Rs. 2,000") }).click();
  const drawer = page.getByRole("dialog", { name: clients.payments.refundLabel("Rs. 2,000") });
  await drawer.getByRole("textbox", { name: clients.payments.refundReason }).fill("Paid twice through the app");
  await drawer.getByRole("button", { name: clients.payments.refundConfirm("Rs. 2,000") }).click();
  await expect(row).toHaveCount(0);
  await expect(payments.getByText(tables.none)).toBeVisible();
  await expect(payments.getByRole("heading", { name: copy.payments.title })).toBeFocused();

  await status.selectOption({ label: copy.payments.refundProcessing });
  await expect(row).toContainText(`${copy.payments.refundProcessing}Rs. 2,000`);
});

// Another drawer's refund went first: nothing more is sent, and the row shows what is left now.
for (const { code, what, sums, left } of [
  {
    code: "terms_changed",
    what: "another was sent",
    sums: { given_back: 70_000, sent: 70_000, failed: 0, asked: 1 },
    left: 1,
  },
  {
    code: "refund_not_due",
    what: "all of it went back",
    sums: { given_back: 220_000, sent: 220_000, failed: 0, asked: 1 },
    left: 0,
  },
] as const) {
  test(`refuses a refund where ${what} since its drawer opened, and shows the latest`, async ({ page }) => {
    const [first, paid] = LEDGER.payments;
    const moved = { ...LEDGER, payments: [first, { ...paid, refunds: sums }] };
    const ledger = changedBy(LEDGER, moved, fails(409, code));
    await answer(page, {
      "GET /api/payments/ledger": ledger.read,
      [`POST /api/payments/${paid?.id ?? ""}/refund`]: ledger.write,
    });
    await page.goto("/ledger");
    const payments = page.getByRole("region", { name: copy.payments.title, exact: true });
    const row = payments.getByRole("row").filter({ hasText: "Rohit Malhotra" });
    await row.getByRole("button", { name: clients.payments.refundLabel("Rs. 2,000") }).click();
    const drawer = page.getByRole("dialog", { name: clients.payments.refundLabel("Rs. 2,000") });
    await drawer.getByRole("textbox", { name: clients.payments.refundReason }).fill("Paid twice through the app");
    await drawer.getByRole("button", { name: clients.payments.refundConfirm("Rs. 2,000") }).click();
    await expect(page.getByRole("main").getByText(clients.payments.refundErrors[code])).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(row.getByRole("button", { name: clients.payments.refundLabel("Rs. 2,000") })).toHaveCount(0);
    await expect(row.getByRole("button", { name: clients.payments.refundLabel("Rs. 1,500") })).toHaveCount(left);
    // The page is drawn again, so its own heading has the keyboard.
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  });
}

// A payment wholly on its way back read "Paid" with no Refund button, and nothing found it.
test("says a refund is on its way, how much, and finds it by its state", async ({ page }) => {
  const [first, paid] = LEDGER.payments;
  // A try that took no money: what its visit owes back is another payment's.
  const none = {
    ...first,
    ...{ id: "6a000000-0000-4000-8000-000000000003", reference: "MM-R-3", status: "failed", captured_at: null },
    refunds: { given_back: 50_000, sent: 50_000, failed: 0, asked: 0 },
  };
  const whole = { ...first, refunds: { given_back: 3_200_000, sent: 3_200_000, failed: 0, asked: 1 } };
  const part = { ...paid, refunds: { given_back: 70_000, sent: 70_000, failed: 0, asked: 1 } };
  await answer(page, { "GET /api/payments/ledger": json({ ...LEDGER, payments: [none, whole, part] }) });
  await page.goto("/ledger");
  const payments = page.getByRole("region", { name: copy.payments.title, exact: true });
  const rows = payments.locator("tbody tr");
  const processing = copy.payments.refundProcessing;
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).not.toContainText(processing);
  const status = payments.getByRole("cell").filter({ hasText: processing });
  await expect(status).toHaveText([`${processing}Rs. 32,000`, `${processing}Rs. 500`]);

  await payments.getByRole("combobox", { name: copy.payments.columns[7] }).selectOption({ label: processing });
  await expect(rows).toHaveCount(2);

  await rows
    .nth(1)
    .getByRole("button", { name: /MM-R-1/ })
    .click();
  await expect(page.getByRole("dialog", { name: "Rohit Malhotra" })).toContainText(`${processing}Rs. 500`);
  await page.getByRole("dialog").getByRole("button", { name: CLOSE }).click();

  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: copy.export }).click();
  const text = await readFile(await (await saving).path(), "utf8");
  expect(text.split(processing)).toHaveLength(3);
  expect(text).toContain(`${processing} Rs. 32,000`);
  expect(text).toContain(`${processing} Rs. 500`);
});

test("keeps each Books badge whole in a column of its own at every width, its longest words included", async ({
  page,
}) => {
  const [refused, applied] = LEDGER.payments;
  const standing = (last: string, books: "invoice" | "not_applied", name: string) => ({
    ...applied,
    id: `6a000000-0000-4000-8000-0000000000${last}`,
    reference: `MM-R-${last}`,
    person: { id: `22000000-0000-4000-8000-0000000000${last}`, name },
    kind: books === "not_applied" ? "custom_order" : "visit",
    books,
  });
  const rows = [
    refused,
    standing("21", "invoice", "Ishaan Bhatnagar"),
    standing("22", "not_applied", "Venkataraghavan Subramaniam"),
  ];
  await answer(page, { "GET /api/payments/ledger": json({ ...LEDGER, payments: rows }) });
  await page.goto("/ledger");
  const table = page.getByRole("region", { name: copy.payments.title, exact: true }).getByRole("table");
  for (const words of [booksStatus.refused, booksStatus.invoice, booksStatus.not_applied]) {
    await expectBadgeInColumn(page, table, copy.payments.columns[8], words);
  }
  // A fifteen-letter word of a client's name breaks within its column, so the table keeps to its room to a phone's width.
  await expectTableFits(page, table);
});

test("opens a payment read only from its date, with Books' words where it refused it", async ({ page }) => {
  await answer(page, { "GET /api/payments/ledger": json(LEDGER) });
  await page.goto("/ledger");
  const payments = page.getByRole("region", { name: copy.payments.title, exact: true });
  const date = payments
    .getByRole("row")
    .nth(1)
    .getByRole("button", { name: /MM-R-2/ });
  await date.click();
  const drawer = page.getByRole("dialog", { name: "Ishaan Puri" });
  await expect(drawer).toContainText("20 Sep · MM-R-2");
  await expect(drawer.getByRole("link", { name: "Ishaan Puri" })).toHaveAttribute(
    "href",
    /22000000-0000-4000-8000-000000000002/,
  );
  await expect(drawer).toContainText("Rs. 32,000");
  await expect(drawer).toContainText(booksStatus.refused);
  await expect(drawer).toContainText("“Invoice INV-00412 is already paid in full.”");
  await expect(drawer.getByRole("button")).toHaveCount(1);
  expect(await axeViolations(page)).toEqual([]);
  await drawer.getByRole("button", { name: CLOSE }).click();
  await expect(drawer).toBeHidden();
  await expect(date).toBeFocused();
});

test("opens a payment with no client on a phone under its reference", async ({ page }) => {
  const [paid] = LEDGER.payments;
  const nobody = { ...paid, person: null, books: "none" as const, books_refused: null };
  await page.setViewportSize({ width: 390, height: 844 });
  await answer(page, { "GET /api/payments/ledger": json({ ...LEDGER, payments: [nobody] }) });
  await page.goto("/ledger");
  await page.getByRole("button", { name: /MM-R-2/ }).click();
  const drawer = page.getByRole("dialog", { name: "MM-R-2" });
  await expect(drawer.getByRole("link")).toHaveCount(0);
  // No client, nothing refunded, no part of Books': three gaps.
  await expect(drawer.getByText(states.none)).toHaveCount(3);
  expect(await axeViolations(page)).toEqual([]);
});

test("keeps the payments to the page on a narrow screen, what has no column beneath what has", async ({ page }) => {
  await answer(page, { "GET /api/payments/ledger": json(LEDGER) });
  await page.goto("/ledger");
  const payments = page.getByRole("region", { name: copy.payments.title, exact: true });
  await expectTableFits(page, payments.getByRole("table"));
  const row = payments.getByRole("row").filter({ hasText: "Rohit Malhotra" });
  await expect(row.getByText(`${copy.payments.columns[6]}: Rs. 200`)).toBeVisible();
  // Beneath the date; the date's button says it too, to a screen reader alone.
  await expect(row.getByText("MM-R-1", { exact: true }).filter({ visible: true })).toHaveCount(2);
});

for (const [sized, windows] of Object.entries(WINDOWS))
  test(`the ledger's days hold their calendar, ${sized}`, async ({ page }) => {
    await calendarHolds(page, windows, copy.between, async () => {
      await answer(page, { "GET /api/payments/ledger": json(LEDGER) });
      await page.goto("/ledger");
      return daysButton(page.getByRole("main"), copy.between);
    });
  });

for (const colorScheme of ["light", "dark"] as const)
  test(`marks today at the end of the days chosen, in the ${colorScheme} console`, async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-09-21T06:00:00.000Z"));
    await page.emulateMedia({ colorScheme });
    await answer(page, { "GET /api/payments/ledger": json(LEDGER) });
    await page.goto("/ledger");
    await daysButton(page.getByRole("main"), copy.between).click();
    const day = page.getByRole("dialog").locator("[aria-current=date]");
    await expect(day).toHaveAccessibleName(/21 September/);
    const [ring, tile] = await day.evaluate((node) => {
      const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      if (pen === null) throw new Error("no colour can be read");
      const { backgroundColor, boxShadow } = getComputedStyle(node);
      return [/^.*\)/.exec(boxShadow)?.[0] ?? backgroundColor, backgroundColor].map((colour) => {
        pen.fillStyle = colour;
        pen.fillRect(0, 0, 1, 1);
        return [...pen.getImageData(0, 0, 1, 1).data.slice(0, 3)].join(" ");
      }) as [string, string];
    });
    expect(ratio(ring, tile)).toBeGreaterThanOrEqual(3);
  });
