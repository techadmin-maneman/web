// Operations · Purchasing (docs/decisions/0166-purchase-orders.md): orders listed with their state and total, each
// opened to approve, mark sent, cancel with why, or print; and a new order drafted from a supplier's list.

import type { Page } from "@playwright/test";
import { DISMISS, firstShown } from "../../packages/ui/words.ts";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import {
  answer,
  changedBy,
  fails,
  json,
  TASKS,
  TASKS_READ_ON,
  type Answers,
  type OpsReply,
  LISTED_WHOLE,
} from "./fixtures.ts";
import { expectNoBoxInATable } from "./no-box-in-a-table.ts";
import { purchasing as copy } from "../../apps/ops/src/content/purchasing.ts";
import { booksStatus } from "../../apps/ops/src/content/books-status.ts";
import { settings } from "../../apps/ops/src/content/settings.ts";
import { EDITING, WHOLE_NUMBER } from "../../apps/ops/src/content/common.ts";
import { expectDaysNarrow } from "./period.ts";
import { expectTableFits } from "./table-fits.ts";
import { expectSending, heldBack } from "./form-drawer.ts";
import { pressTwice } from "./twice.ts";

const ORDER = {
  id: "po-1",
  number: 7,
  supplier_id: "sup-1",
  currency: "INR",
  state: "drafted" as const,
  expected_on: "2026-10-15",
  note: null,
  gst: 38_880,
  total: 254_880,
  lines: [
    {
      id: "pl-1",
      consumable_code: "solvent",
      quantity: 48,
      sku_size: 500,
      unit_price: 4500,
      gst_percent: 18,
      received: 0,
      hair_system: false,
    },
  ],
  drafted_by: "ops@maneman.in",
  drafted_at: "2026-09-21T06:30:00.000Z",
  approved_by: null,
  approved_by_name: null,
  second_approved_by: null,
  sent_at: null,
  cancel_reason: null,
  needs_second_approval: true,
  custom_order: null,
  receipts: [],
  delivery_place_id: "central",
};

const BOOK = {
  orders: [ORDER],
  suppliers: [
    {
      id: "sup-1",
      name: "Kesh Supplies",
      currency: "INR",
      payment_terms_days: 30,
      items: [
        {
          consumable_code: "solvent",
          their_code: "KS-SOL-500",
          unit_price: 4500,
          gst_percent: 18,
          pack_size: 12,
          minimum_order: 24,
          lead_time_days: 7,
        },
      ],
    },
  ],
  consumables: [{ code: "solvent", name: "Solvent", unit: "ml", sku: "bottle", sku_size: 500, sku_cost: 4000 }],
  second_approval_above_rupees: 0,
  acts_at: null,
  more: false,
  delivery_places: [
    { id: "central", kind: "warehouse", name: "National warehouse", active: true, delivery_address: null },
  ],
  receipt_checks: [
    { id: "base_size", name: "Base size" },
    { id: "colour", name: "Colour against the ring" },
    { id: "density", name: "Hair density" },
    { id: "lace_knots", name: "Lace and knots" },
    { id: "label", name: "Label" },
  ],
  letterhead: null,
} satisfies OpsReply<"/api/purchase-orders">;

const LETTERHEAD = {
  legal_name: "Mane Man Private Limited",
  registered_office: "Plot 12, Okhla Phase II\nNew Delhi 110020",
  cin: "U74999DL2026PTC123456",
  gstin: "06AABCM1234A1Z5",
  deliver_to: "Warehouse 4, Sector 37\nGurgaon 122001",
};

const FIRST_APPROVED = {
  ...BOOK,
  orders: [{ ...ORDER, approved_by: "ops@maneman.in", approved_by_name: "ops@maneman.in" }],
};

async function open(page: Page, extra: Answers = {}): Promise<void> {
  await answer(page, {
    "GET /api/purchase-orders": json(BOOK),
    "GET /api/supplier-claims": json({ claims: [], more: false, returns: [] }),
    "GET /api/supplier-scorecard": json({ suppliers: [] }),
    ...extra,
  });
  await page.goto("/purchasing");
  await expect(page.getByRole("heading", { level: 1, name: copy.title })).toBeVisible();
}

const posted = (page: Page, path: string) =>
  page.waitForRequest((request) => request.url().endsWith(path) && request.method() === "POST");

test("says beside its title how many orders await approval, an order sent not among them", async ({ page }) => {
  const sent = { ...ORDER, id: "po-2", number: 8, state: "sent" as const };
  await open(page, { "GET /api/purchase-orders": json({ ...BOOK, orders: [ORDER, sent] }) });
  await expect(page.getByRole("main").getByText(copy.toApprove(1), { exact: true })).toBeVisible();
  // With no orders, the list says so and the head says nothing.
  await answer(page, { "GET /api/purchase-orders": json({ ...BOOK, orders: [] }) });
  await page.reload();
  await expect(page.getByRole("main").getByText(copy.none, { exact: true })).toBeVisible();
  await expect(page.getByRole("main").getByText(copy.toApprove(0), { exact: true })).toHaveCount(0);
});

test("narrows the orders to the days they were drafted on, and keeps them to the page on a narrow screen", async ({
  page,
}) => {
  const march = { ...ORDER, id: "po-2", number: 8, drafted_at: "2026-03-04T06:30:00.000Z" };
  await open(page, { "GET /api/purchase-orders": json({ ...BOOK, orders: [ORDER, march] }) });
  const orders = page.getByRole("region", { name: copy.orders, exact: true });
  const row = (number: number) => orders.getByRole("row").filter({ hasText: copy.number(number) });
  await expectDaysNarrow(
    page.getByRole("search", { name: copy.find }),
    { from: "2026-09-01", to: "2026-09-30" },
    { kept: row(7), gone: row(8) },
  );
  await expectTableFits(page, orders.getByRole("table"), { to: 768 });
  await expect(row(7).getByText("Kesh Supplies").filter({ visible: true })).toHaveCount(1);
});

// A custom order's purchase order was drafted with no word of whose it was, and a task could not open it.
test("adds up the orders in each currency less those cancelled, and gives no total of a list cut short", async ({
  page,
}) => {
  const dollars = { ...ORDER, id: "po-2", number: 8, currency: "USD", total: 1_250_000 };
  const cancelled = { ...ORDER, id: "po-3", number: 9, state: "cancelled" as const, cancel_reason: "Not needed" };
  const book = { ...BOOK, orders: [ORDER, dollars, cancelled] };
  await open(page, { "GET /api/purchase-orders": json(book) });
  const orders = page.getByRole("region", { name: copy.orders, exact: true });
  const total = orders.locator("tfoot");
  await expect(total).toContainText(copy.totalOn);
  await expect(total).toContainText(/Rs\.\s2,548\.80 \+ USD\s12,500/);

  await answer(page, { "GET /api/purchase-orders": json({ ...book, more: true }) });
  await page.reload();
  await expect(orders.getByText(firstShown(3), { exact: true })).toBeVisible();
  await expect(orders.getByRole("row").filter({ hasText: copy.number(9) })).toBeVisible();
  await expect(total).toHaveCount(0);
});

test("names the client a custom order's purchase order is for, and opens it from its task", async ({ page }) => {
  const PO = "7b000000-0000-4000-8000-000000000002";
  const toSend = {
    ...TASKS,
    groups: [
      {
        group: "custom_order_to_send",
        count: 1,
        ...LISTED_WHOLE,
        closable: false,
        snoozable: true,
        tasks: [
          {
            id: "7c000000-0000-4000-8000-000000000001",
            person: { id: "22000000-0000-4000-8000-000000000001", name: "Neha Kapoor" },
            facts: {
              group: "custom_order_to_send",
              order: 42,
              purchase_order: 8,
              purchase_order_id: PO,
              approved: false,
            },
            detail: "CU-0042 · PO-0008",
            since: "2027-09-21T06:00:00.000Z",
            due: "2027-09-22T06:00:00.000Z",
            owner: null,
          },
        ],
      },
    ],
  } satisfies OpsReply<"/api/tasks">;
  const CUSTOM = {
    ...ORDER,
    id: PO,
    number: 8,
    lines: [{ ...ORDER.lines[0], id: "pl-2", consumable_code: "hs-1", quantity: 1, sku_size: 1, hair_system: true }],
    custom_order: {
      id: "co-1",
      number: 42,
      person_id: "22000000-0000-4000-8000-000000000001",
      person_name: "Neha Kapoor",
    },
  };
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, {
    "GET /api/tasks": json(toSend),
    "GET /api/purchase-orders": json({ ...BOOK, orders: [ORDER, CUSTOM] }),
    "GET /api/supplier-claims": json({ claims: [], more: false, returns: [] }),
    "GET /api/supplier-scorecard": json({ suppliers: [] }),
  });
  // The board leads the task to its purchase order, opened there.
  await page.goto("/tasks");
  await page.getByRole("link", { name: "Send in Purchasing · Neha Kapoor", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/purchasing#order-${PO}$`));
  await expect(page.getByRole("row").filter({ hasText: "PO-0008" })).toContainText(copy.customFor(42, "Neha Kapoor"));
  const named = page.getByRole("link", { name: copy.customFor(42, "Neha Kapoor") });
  await expect(named).toHaveAttribute("href", "/clients/22000000-0000-4000-8000-000000000001/pieces");
  await expect(page.getByRole("heading", { name: /PO-0008/ })).toBeVisible();
});

test("lists each order, opens one, and approves it, awaiting a second approver", async ({ page }) => {
  const approving = changedBy(BOOK, FIRST_APPROVED);
  await open(page, {
    "GET /api/purchase-orders": approving.read,
    "POST /api/purchase-orders/{id}/approve": approving.write,
  });
  const row = page.getByRole("row").filter({ hasText: "PO-0007" });
  await expect(row).toContainText("Kesh Supplies");
  await expect(row).toContainText(copy.states.drafted);
  await expect(row).toContainText("Rs. 2,548.80");
  const opener = page.getByRole("button", { name: copy.open("PO-0007") });
  await expect(opener).toHaveAttribute("aria-expanded", "false");
  await opener.click();

  const panel = page.getByRole("region", { name: "PO-0007 · Kesh Supplies" });
  // The press says what it opened, and the keyboard goes there.
  await expect(opener).toHaveAttribute("aria-expanded", "true");
  await expect(panel.getByRole("heading", { level: 2 })).toBeFocused();
  const line = panel.getByRole("row").filter({ hasText: "Solvent (500 ml)" });
  await expect(line).toContainText("48 bottles");
  await expect(line).toContainText("Rs. 45");
  await expect(panel).toContainText(copy.order.total("Rs. 2,160", "Rs. 388.80", "Rs. 2,548.80"));
  const approved = posted(page, "/api/purchase-orders/po-1/approve");
  await panel.getByRole("button", { name: copy.order.approve }).click();
  await approved;
  await expect(panel).toContainText(copy.awaitingSecond);
  await expect(panel.getByRole("button", { name: copy.order.secondApprove })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  await opener.click();
  await expect(panel).toHaveCount(0);
  await expect(opener).toHaveAttribute("aria-expanded", "false");
});

test("does not offer the second approval to the manager who gave the first", async ({ page }) => {
  await open(page, {
    "GET /api/purchase-orders": json(FIRST_APPROVED),
    "GET /api/whoami": json({
      signed_in_as: "ops@maneman.in",
      sign_out: null,
      cities: [],
      every_city: true,
      staff: {
        enforced: false,
        listed: true,
        roles: [],
        may_call: ["GET /api/purchase-orders", "POST /api/purchase-orders/{id}/approve"],
      },
    }),
  });
  await page.getByRole("button", { name: copy.open("PO-0007") }).click();
  const panel = page.getByRole("region", { name: "PO-0007 · Kesh Supplies" });
  await expect(panel).toContainText(copy.awaitingSecond);
  await expect(panel.getByRole("button", { name: copy.order.secondApprove })).toHaveCount(0);
});

test("cancels an order, with why", async ({ page }) => {
  const cancelled = { ...BOOK, orders: [{ ...ORDER, state: "cancelled", cancel_reason: "Out of stock" }] };
  const cancelling = changedBy(BOOK, cancelled);
  const first = heldBack(fails(403, "not_permitted"));
  let tries = 0;
  await open(page, {
    "GET /api/purchase-orders": cancelling.read,
    "POST /api/purchase-orders/{id}/cancel": (route) => {
      tries += 1;
      return tries === 1 ? first.reply(route) : cancelling.write(route);
    },
  });
  await page.getByRole("button", { name: copy.open("PO-0007") }).click();
  const panel = page.getByRole("region", { name: "PO-0007 · Kesh Supplies" });
  const opener = panel.getByRole("button", { name: copy.order.cancel });
  await opener.click();
  const drawer = page.getByRole("dialog", { name: copy.order.cancel });
  await drawer.getByRole("button", { name: DISMISS.keep }).click();
  await expect(drawer).toHaveCount(0);
  await expect(opener).toBeFocused();
  await opener.click();
  await drawer.getByLabel(copy.order.reason).fill("Out of stock");
  const sent = posted(page, "/api/purchase-orders/po-1/cancel");
  await drawer.getByRole("button", { name: copy.order.confirmCancel }).click();
  expect((await sent).postDataJSON()).toEqual({ reason: "Out of stock" });
  await expectSending(drawer);
  first.release();
  // Refused, it says why in the drawer, the reason kept to send again.
  await expect(drawer.getByText(copy.errors.not_permitted, { exact: true })).toBeVisible();
  await expect(drawer.getByLabel(copy.order.reason)).toHaveValue("Out of stock");
  await drawer.getByRole("button", { name: copy.order.confirmCancel }).click();
  await expect(panel).toContainText(copy.order.cancelledWhy("Out of stock"));
  for (const gone of [drawer, opener]) await expect(gone).toHaveCount(0);
});

for (const step of ["cancel", "receive"] as const) {
  test(`closes the drawer of an order that has moved on, the page saying so: ${step}`, async ({ page }) => {
    const sent = { ...ORDER, state: "sent" as const, approved_by: "a@maneman.in", second_approved_by: "b@maneman.in" };
    const cancelled = { ...sent, state: "cancelled" as const, cancel_reason: "Out of stock" };
    const movedOn = changedBy(
      { ...BOOK, orders: [sent] },
      { ...BOOK, orders: [cancelled] },
      fails(409, "order_state"),
    );
    await open(page, {
      "GET /api/purchase-orders": movedOn.read,
      "POST /api/purchase-orders/{id}/cancel": movedOn.write,
      "POST /api/purchase-orders/{id}/receipts": movedOn.write,
    });
    await page.getByRole("button", { name: copy.open("PO-0007") }).click();
    const panel = page.getByRole("region", { name: "PO-0007 · Kesh Supplies" });
    await panel.getByRole("button", { name: step === "cancel" ? copy.order.cancel : copy.receive.open }).click();
    const drawer = page.getByRole("dialog");
    if (step === "cancel") await drawer.getByLabel(copy.order.reason).fill("Not needed");
    await drawer
      .getByRole("button", { name: step === "cancel" ? copy.order.confirmCancel : copy.receive.send })
      .click();
    await expect(page.getByText(copy.errors.order_state)).toBeVisible();
    await expect(drawer).toHaveCount(0);
    await expect(page.getByRole("row").filter({ hasText: "PO-0007" })).toContainText(copy.states.cancelled);
  });
}

/** The form that drafts an order, opened from the page's head. */
async function newOrder(page: Page) {
  await page.getByRole("button", { name: copy.draft.title }).click();
  return page.getByRole("dialog", { name: copy.draft.title });
}

test("drafts an order from a supplier’s list, no box in a table, its total shown first", async ({ page }) => {
  await open(page, { "POST /api/purchase-orders": json(BOOK) });
  const draft = await newOrder(page);
  await expectNoBoxInATable(page, copy.draft.title);
  const quantity = draft.getByLabel(copy.draft.quantity("bottle"));
  await expect(quantity).toHaveValue("24");
  // The line's removal is drawn whole, beside its box.
  expect(await draft.evaluate((drawer) => drawer.scrollWidth - drawer.clientWidth)).toBe(0);
  await expect(draft).toContainText(copy.draft.minimum(24, 12, "bottle", "Rs. 45"));
  // A quantity that is not a figure is said so, and left out of the total.
  await quantity.fill("1,000");
  await expect(quantity).toHaveAccessibleDescription(new RegExp(`${WHOLE_NUMBER}$`));
  await expect(draft).toContainText(copy.order.total("", null, "Rs. 0"));
  await expect(draft.getByRole("button", { name: copy.draft.send })).toBeDisabled();
  await quantity.fill("36");
  await expect(draft).toContainText(copy.order.total("Rs. 1,620", "Rs. 291.60", "Rs. 1,911.60"));
  // Its only line removed, the keyboard is on the button that adds one.
  await draft.getByRole("button", { name: copy.draft.removeLine("Solvent") }).click();
  const add = draft.getByRole("button", { name: copy.draft.addLine });
  await expect(add).toBeFocused();
  await add.click();
  await quantity.fill("36");
  await draft.getByLabel(copy.draft.expected).fill("2026-10-20");
  const sent = posted(page, "/api/purchase-orders");
  await draft.getByRole("button", { name: copy.draft.send }).click();
  expect((await sent).postDataJSON()).toEqual({
    supplier_id: "sup-1",
    lines: [{ consumable_code: "solvent", quantity: 36 }],
    expected_on: "2026-10-20",
    note: null,
    delivery_place_id: "central",
  });
  expect(await axeViolations(page)).toEqual([]);
});

test("gives the total alone for a supplier who charges no GST", async ({ page }) => {
  const suppliers = BOOK.suppliers.map((each) => ({
    ...each,
    items: each.items.map((item) => ({ ...item, gst_percent: 0 })),
  }));
  await open(page, { "GET /api/purchase-orders": json({ ...BOOK, suppliers }) });
  const draft = await newOrder(page);
  await expect(draft).toContainText(copy.order.total("", null, "Rs. 1,080"));
  await expect(draft).not.toContainText(settings.suppliers.item.gst);
});

test("questions a price far above what Items say an item costs, and clears the form once drafted", async ({ page }) => {
  const cheap = { ...BOOK, consumables: BOOK.consumables.map((item) => ({ ...item, sku_cost: 450 })) };
  await open(page, { "GET /api/purchase-orders": json(cheap), "POST /api/purchase-orders": json(cheap) });
  const draft = await newOrder(page);
  await expect(draft).toContainText(copy.draft.farAbove("Rs. 45", "bottle", 10, "Rs. 4.50"));
  await draft.getByLabel(copy.draft.quantity("bottle")).fill("36");
  await draft.getByLabel(copy.draft.note).fill("Rush");
  await draft.getByRole("button", { name: copy.draft.send }).click();
  await expect(draft).toBeHidden();
  const again = await newOrder(page);
  await expect(again.getByLabel(copy.draft.quantity("bottle"))).toHaveValue("24");
  await expect(again.getByLabel(copy.draft.note)).toHaveValue("");
});

test("offers no Receive, nor a change of place, on an order delivered where the login does not act", async ({
  page,
}) => {
  const sent = { ...ORDER, state: "sent" as const, approved_by: "a@maneman.in", second_approved_by: "b@maneman.in" };
  await open(page, { "GET /api/purchase-orders": json({ ...BOOK, orders: [sent], acts_at: ["e2e-gurgaon-room"] }) });
  await page.getByRole("button", { name: copy.open("PO-0007") }).click();
  const panel = page.getByRole("region", { name: "PO-0007 · Kesh Supplies" });
  await expect(panel.getByText(copy.draft.deliveredTo)).toBeVisible();
  await expect(panel.getByRole("button", { name: copy.receive.open })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: `${EDITING.change} ${copy.draft.deliveredTo}` })).toHaveCount(0);
});

test("receives what arrived of a sent order, and lists the receipt with its landed cost", async ({ page }) => {
  const sent = {
    ...BOOK,
    orders: [{ ...ORDER, state: "sent" as const, approved_by: "a@maneman.in", second_approved_by: "b@maneman.in" }],
  };
  const receivedLine = {
    po_line_id: "pl-1",
    received: 24,
    damaged: 2,
    qc_failed: 0,
    lot_code: "SV-7",
    expires_on: null,
    landed_unit_paise: 5500,
  };
  const received = {
    ...BOOK,
    orders: [
      {
        ...ORDER,
        state: "part_received" as const,
        receipts: [
          {
            id: "rc-1",
            received_by: "ops@maneman.in",
            received_at: "2026-09-21T06:30:00.000Z",
            supplier_invoice: "INV-88",
            lines: [receivedLine],
            books: "refused" as const,
            books_refused: "Bill number INV-88 already exists for this vendor.",
          },
        ],
      },
    ],
  };
  const receiving = changedBy(sent, received);
  await open(page, {
    "GET /api/purchase-orders": receiving.read,
    "POST /api/purchase-orders/{id}/receipts": receiving.write,
  });
  await page.getByRole("button", { name: copy.open("PO-0007") }).click();
  const panel = page.getByRole("region", { name: "PO-0007 · Kesh Supplies" });
  await panel.getByRole("button", { name: copy.receive.open }).click();
  const form = page.getByRole("dialog", { name: copy.receive.open }).getByRole("group", { name: copy.receive.title });
  await form.getByLabel(copy.receive.received("bottle")).fill("24");
  await form.getByLabel(copy.receive.damaged).fill("2");
  await form.getByLabel(copy.receive.lot).fill("SV-7");
  await form.getByLabel(copy.receive.invoice).fill("INV-88");
  await form.getByLabel(copy.receive.freight).fill("240");
  const posted_ = posted(page, "/api/purchase-orders/po-1/receipts");
  await form.getByRole("button", { name: copy.receive.send }).click();
  expect((await posted_).postDataJSON()).toEqual({
    lines: [{ po_line_id: "pl-1", received: 24, damaged: 2, qc_failed: 0, lot_code: "SV-7", expires_on: null }],
    supplier_invoice: "INV-88",
    rate_micro_rupees: null,
    freight_paise: 24_000,
    duty_paise: 0,
    clearing_paise: 0,
    note: null,
  });
  await expect(panel).toContainText(
    copy.receipts.item({ name: "Solvent (500 ml)", received: 24, damaged: 2, failed: 0, landed: "Rs. 55" }),
  );
  await expect(panel).toContainText(booksStatus.refused);
  await expect(panel).toContainText("“Bill number INV-88 already exists for this vendor.”");
  expect(await axeViolations(page)).toEqual([]);

  // Out of a table, Books' words run the width of the receipt's line, not half a line with the rest left empty.
  await page.setViewportSize({ width: 390, height: 844 });
  const said = panel.getByText("“Bill number INV-88 already exists for this vendor.”", { exact: true });
  const [own, line] = await said.evaluate((words) => [
    words.getBoundingClientRect().width,
    words.parentElement?.getBoundingClientRect().width ?? 0,
  ]);
  expect(own).toBeCloseTo(line, 0);
});

// A receipt's quality check was one number: the supplier was told how many failed, never what was wrong.
/** A sent order of three hair systems, as ops check `checks`. */
function hairOrder(checks: readonly string[]) {
  const hairLine = {
    id: "pl-2",
    consumable_code: "hs_essential",
    quantity: 3,
    sku_size: 1,
    unit_price: 2_000_000,
    gst_percent: 5,
    received: 0,
    hair_system: true,
  };
  return {
    ...BOOK,
    consumables: [
      ...BOOK.consumables,
      { code: "hs_essential", name: "Essential 8x10", unit: "piece", sku: "piece", sku_size: 1, sku_cost: 0 },
    ],
    receipt_checks: BOOK.receipt_checks.filter((check) => checks.includes(check.id)),
    orders: [{ ...ORDER, state: "sent" as const, approved_by: "a@maneman.in", lines: [hairLine] }],
  };
}

/** The order's receive form open, with two accepted and one failed. */
async function receivingHair(page: Page, checks: readonly string[], extra: Answers = {}) {
  const sent = hairOrder(checks);
  await open(page, {
    "GET /api/purchase-orders": json(sent),
    "POST /api/purchase-orders/{id}/receipts": json(sent),
    ...extra,
  });
  await page.getByRole("button", { name: copy.open("PO-0007") }).click();
  const panel = page.getByRole("region", { name: "PO-0007 · Kesh Supplies" });
  await panel.getByRole("button", { name: copy.receive.open }).click();
  const form = page.getByRole("dialog", { name: copy.receive.open }).getByRole("group", { name: copy.receive.title });
  await form.getByLabel(copy.receive.received("piece")).fill("2");
  await form.getByLabel(copy.receive.failed).fill("1");
  return form;
}

test("asks what a hair system's failed pieces failed, of the checks ops make, and sends it", async ({ page }) => {
  const form = await receivingHair(page, ["colour", "density"]);
  const failed = form.getByRole("group", { name: copy.receive.failedPoints });
  await expect(failed.getByRole("checkbox")).toHaveCount(2);
  const send = form.getByRole("button", { name: copy.receive.send });
  await expect(send).toBeDisabled();

  await failed.getByRole("checkbox", { name: "Hair density" }).check();
  const posted_ = posted(page, "/api/purchase-orders/po-1/receipts");
  await send.click();
  expect((await posted_).postDataJSON()).toMatchObject({
    lines: [{ po_line_id: "pl-2", received: 2, qc_failed: 1, qc_failed_points: ["density"] }],
  });
});

for (const [box, words] of [
  ["qc_failed_points", copy.errors.qc_failed_points],
  ["received", copy.receive.errors.lines],
] as const) {
  test(`brings into view where a receipt was refused, far above its button: ${box}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 500 });
    const form = await receivingHair(page, ["colour"], {
      "POST /api/purchase-orders/{id}/receipts": fails(400, "invalid_request", [`lines.0.${box}`]),
    });
    await form.getByRole("group", { name: copy.receive.failedPoints }).getByRole("checkbox").check();
    const refused = form.getByRole("paragraph").filter({ hasText: words });
    await form.getByRole("button", { name: copy.receive.send }).click();
    await expect(refused).toBeInViewport();
    await form.getByRole("button", { name: copy.receive.send }).click();
    await expect(refused).toBeInViewport();
  });
}

/** What a receipt is refused for where its failed pieces do not name what they failed as ops now check them. */
const UNNAMED = fails(400, "invalid_request", ["lines.0.qc_failed_points"]);

// The page was read with every check off and one was switched on: the receipt was refused with nothing to tick.
test("reads the checks again when a receipt lacks what its pieces failed, what was typed kept", async ({ page }) => {
  const form = await receivingHair(page, [], { "POST /api/purchase-orders/{id}/receipts": UNNAMED });
  await form.getByLabel(copy.receive.lot).fill("HS-9");
  await form.getByLabel(copy.receive.invoice).fill("INV-88");
  await answer(page, {
    "GET /api/purchase-orders": json(hairOrder(["colour"])),
    "POST /api/purchase-orders/{id}/receipts": UNNAMED,
  });
  const send = form.getByRole("button", { name: copy.receive.send });
  await send.click();

  const failed = form.getByRole("group", { name: copy.receive.failedPoints });
  await expect(failed.getByRole("checkbox")).toHaveCount(1);
  await expect(failed.getByRole("paragraph").filter({ hasText: copy.errors.qc_failed_points })).toBeInViewport();
  await expect(send).toBeDisabled();
  await expect(form.getByLabel(copy.receive.lot)).toHaveValue("HS-9");
  await expect(form.getByLabel(copy.receive.invoice)).toHaveValue("INV-88");

  await failed.getByRole("checkbox").check();
  await expect(failed.getByText(copy.errors.qc_failed_points)).toHaveCount(0);
  const posted_ = posted(page, "/api/purchase-orders/po-1/receipts");
  await send.click();
  expect((await posted_).postDataJSON()).toMatchObject({
    lines: [{ received: 2, qc_failed: 1, qc_failed_points: ["colour"], lot_code: "HS-9" }],
    supplier_invoice: "INV-88",
  });
});

test("records a receipt once, however fast its button is pressed twice, nothing in it changed meanwhile", async ({
  page,
}) => {
  let sent = 0;
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const form = await receivingHair(page, [], {
    "POST /api/purchase-orders/{id}/receipts": async (route) => {
      sent += 1;
      await held;
      await json(hairOrder([]))(route);
    },
  });
  await pressTwice(form.getByRole("button", { name: copy.receive.send }));
  await expect(form.getByRole("button", { name: copy.receive.sending })).toBeVisible();
  await expectSending(page.getByRole("dialog", { name: copy.receive.open }));
  release();
  await expect(page.getByText(copy.receive.done)).toBeVisible();
  expect(sent).toBe(1);
});

test("says the checks have changed where one ticked was switched off since, the rest kept", async ({ page }) => {
  const form = await receivingHair(page, ["colour", "density"]);
  const failed = form.getByRole("group", { name: copy.receive.failedPoints });
  for (const box of await failed.getByRole("checkbox").all()) await box.check();
  await answer(page, {
    "GET /api/purchase-orders": json(hairOrder(["density"])),
    "POST /api/purchase-orders/{id}/receipts": UNNAMED,
  });
  const send = form.getByRole("button", { name: copy.receive.send });
  await send.click();
  await expect(form.getByText(copy.receive.errors.checks_changed)).toBeInViewport();
  await expect(failed.getByText(copy.errors.qc_failed_points)).toHaveCount(0);
  await expect(failed.getByRole("checkbox")).toHaveCount(1);
  await expect(failed.getByRole("checkbox")).toBeChecked();
  const posted_ = posted(page, "/api/purchase-orders/po-1/receipts");
  await send.click();
  expect((await posted_).postDataJSON()).toMatchObject({ lines: [{ qc_failed_points: ["density"] }] });
});

test("says the checks have changed where every one was switched off since, and asks for none", async ({ page }) => {
  const form = await receivingHair(page, ["colour"]);
  await form.getByRole("group", { name: copy.receive.failedPoints }).getByRole("checkbox").check();
  await answer(page, {
    "GET /api/purchase-orders": json(hairOrder([])),
    "POST /api/purchase-orders/{id}/receipts": UNNAMED,
  });
  const send = form.getByRole("button", { name: copy.receive.send });
  await send.click();
  await expect(form.getByText(copy.receive.errors.checks_changed)).toBeInViewport();
  await expect(form.getByRole("group", { name: copy.receive.failedPoints })).toHaveCount(0);
  const posted_ = posted(page, "/api/purchase-orders/po-1/receipts");
  await send.click();
  const [line] = ((await posted_).postDataJSON() as { lines: Record<string, unknown>[] }).lines;
  expect(line).not.toHaveProperty("qc_failed_points");
});

test("says why the checks could not be read again", async ({ page }) => {
  const form = await receivingHair(page, [], { "POST /api/purchase-orders/{id}/receipts": UNNAMED });
  await answer(page, {
    "GET /api/purchase-orders": fails(503, "unavailable"),
    "POST /api/purchase-orders/{id}/receipts": UNNAMED,
  });
  await form.getByRole("button", { name: copy.receive.send }).click();
  await expect(form.getByText(copy.errors.unknown)).toBeInViewport();
  await expect(form.getByLabel(copy.receive.failed)).toHaveValue("1");
});

test("says a receipt of nothing, or of more than was ordered, in its own words", async ({ page }) => {
  const form = await receivingHair(page, [], {
    "POST /api/purchase-orders/{id}/receipts": fails(400, "invalid_request", ["lines"]),
  });
  await form.getByRole("button", { name: copy.receive.send }).click();
  await expect(form.getByText(copy.receive.errors.lines)).toBeInViewport();
});

test("says an invoice is received already, in its own words", async ({ page }) => {
  const form = await receivingHair(page, [], {
    "POST /api/purchase-orders/{id}/receipts": fails(400, "invalid_request", ["supplier_invoice"]),
  });
  await form.getByLabel(copy.receive.invoice).fill("INV-88");
  await form.getByRole("button", { name: copy.receive.send }).click();
  const said = form.getByRole("paragraph").filter({ hasText: copy.receive.errors.supplier_invoice });
  await expect(said).toBeInViewport();
  await expect(form.getByLabel(copy.receive.invoice)).toHaveValue("INV-88");
});

test("a tick takes away what its line was refused for, and leaves the invoice's words", async ({ page }) => {
  const form = await receivingHair(page, ["colour", "density"], {
    "POST /api/purchase-orders/{id}/receipts": fails(400, "invalid_request", [
      "supplier_invoice",
      "lines.0.qc_failed_points",
    ]),
  });
  const failed = form.getByRole("group", { name: copy.receive.failedPoints });
  await failed.getByRole("checkbox", { name: "Hair density" }).check();
  await form.getByRole("button", { name: copy.receive.send }).click();
  const invoice = form.getByRole("paragraph").filter({ hasText: copy.receive.errors.supplier_invoice });
  const points = failed.getByRole("paragraph").filter({ hasText: copy.errors.qc_failed_points });
  await expect(invoice).toBeVisible();
  await expect(points).toBeVisible();
  await failed.getByRole("checkbox").first().check();
  await expect(points).toHaveCount(0);
  await expect(invoice).toBeVisible();
});

// With every check switched off, the form asked for a point there was none to tick, and held the receipt for good.
test("asks nothing of a hair system's failed pieces while ops check none of the points", async ({ page }) => {
  const form = await receivingHair(page, []);
  await expect(form.getByRole("group", { name: copy.receive.failedPoints })).toHaveCount(0);
  const send = form.getByRole("button", { name: copy.receive.send });
  await expect(send).toBeEnabled();
  const posted_ = posted(page, "/api/purchase-orders/po-1/receipts");
  await send.click();
  const [line] = ((await posted_).postDataJSON() as { lines: Record<string, unknown>[] }).lines;
  expect(line).toMatchObject({ po_line_id: "pl-2", qc_failed: 1 });
  expect(line).not.toHaveProperty("qc_failed_points");
});

// The printed order gave no company, no GSTIN, no delivery address, none of the supplier's own codes, and no unit.
test("a manager sets the letterhead, and a printed order carries it with what the supplier needs", async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => undefined;
  });
  const set = {
    ...BOOK,
    letterhead: LETTERHEAD,
    orders: [{ ...ORDER, approved_by: "ops@maneman.in", approved_by_name: "Ops desk" }],
  };
  const setting = changedBy(BOOK, set);
  await open(page, { "GET /api/purchase-orders": setting.read, "POST /api/purchase-orders/letterhead": setting.write });
  // Unset, a line above the orders, and Set it opens its form in a drawer (docs/decisions/0308-the-inventory-screens-to-the-22-november-redesign.md).
  await expect(page.getByText(copy.letterhead.missing)).toBeVisible();
  await page.getByRole("button", { name: copy.letterhead.set }).click();
  const letterhead = page.getByRole("dialog", { name: copy.letterhead.title });
  await letterhead.getByLabel(copy.letterhead.legalName).fill(LETTERHEAD.legal_name);
  await letterhead.getByLabel(copy.letterhead.registeredOffice).fill(LETTERHEAD.registered_office);
  await letterhead.getByLabel(copy.letterhead.cin).fill("u74999dl2026ptc123456");
  await letterhead.getByLabel(copy.letterhead.gstin).fill("06aabcm1234a1z5");
  await letterhead.getByLabel(copy.letterhead.deliverTo).fill(LETTERHEAD.deliver_to);
  const sent = posted(page, "/api/purchase-orders/letterhead");
  await letterhead.getByRole("button", { name: copy.letterhead.save }).click();
  expect((await sent).postDataJSON()).toEqual(LETTERHEAD);
  // Set, it is the page's Letterhead, its lines changed where they read.
  await expect(letterhead).toBeHidden();
  await expect(page.getByRole("button", { name: copy.letterhead.title })).toBeVisible();

  await page.getByRole("button", { name: copy.open("PO-0007") }).click();
  await page
    .getByRole("region", { name: "PO-0007 · Kesh Supplies" })
    .getByRole("button", { name: copy.order.print })
    .click();
  const sheet = page.locator("#order-sheet");
  await expect(sheet).toContainText(
    `${copy.sheet.from}: ${LETTERHEAD.legal_name} · CIN U74999DL2026PTC123456 · GSTIN 06AABCM1234A1Z5`,
  );
  await expect(sheet).toContainText(`${copy.sheet.registeredOffice}: Plot 12, Okhla Phase II`);
  await expect(sheet).toContainText("Warehouse 4, Sector 37");
  await expect(sheet).toContainText("KS-SOL-500");
  await expect(sheet).toContainText("Solvent (500 ml)");
  await expect(sheet).toContainText("48 bottles (4 packs of 12)");
  await expect(sheet.getByRole("columnheader", { name: copy.sheet.gst, includeHidden: true })).toHaveCount(1);
  await expect(sheet).toContainText(copy.sheet.gstRate(18));
  await expect(sheet).toContainText(copy.order.total("Rs. 2,160", "Rs. 388.80", "Rs. 2,548.80"));
  await expect(sheet).toContainText("Payment: 30 days");
  await expect(sheet).toContainText("Approved by Ops desk");
  await expect(sheet).toContainText("Date: 21 Sep");
  await page.emulateMedia({ media: "print" });
  await expect(sheet).toBeVisible();
  await expect(page.locator("main")).toBeHidden();
});

test("changes a line of the letterhead where it reads, the rest sent as they stand", async ({ page }) => {
  const set = { ...BOOK, letterhead: LETTERHEAD };
  await open(page, { "GET /api/purchase-orders": json(set), "POST /api/purchase-orders/letterhead": json(set) });
  await page.getByRole("button", { name: copy.letterhead.title }).click();
  const letterhead = page.getByRole("dialog", { name: copy.letterhead.title });
  await letterhead.getByRole("button", { name: `${EDITING.change} ${copy.letterhead.gstin}` }).click();
  const gstin = letterhead.getByRole("textbox", { name: copy.letterhead.gstin });
  await gstin.fill("07aabcm1234a1z5");
  const sent = posted(page, "/api/purchase-orders/letterhead");
  await gstin.press("Enter");
  expect((await sent).postDataJSON()).toEqual({ ...LETTERHEAD, gstin: "07AABCM1234A1Z5" });
});
