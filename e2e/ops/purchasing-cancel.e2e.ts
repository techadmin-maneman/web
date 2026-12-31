// Operations · Purchasing, an order cancelled (docs/decisions/0166-purchase-orders.md): asked why in a drawer, refused
// there and sent again; and an order that has moved on while its cancelling or receiving was asked for.

import { DISMISS } from "../../packages/ui/words.ts";
import { expect, test } from "../support.ts";
import { changedBy, fails } from "./fixtures.ts";
import { purchasing as copy } from "../../apps/ops/src/content/purchasing.ts";
import { expectSending, heldBack } from "./form-drawer.ts";
import { BOOK, open, ORDER, posted } from "./purchasing-fixtures.ts";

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
  const panel = page.getByRole("dialog", { name: "PO-0007 · Kesh Supplies" });
  const opener = panel.getByRole("button", { name: copy.order.cancel });
  await opener.click();
  const drawer = page.getByRole("dialog", { name: copy.order.askCancel("PO-0007") });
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
  await expect(panel.getByRole("heading", { level: 2 })).toBeFocused();
});

for (const step of ["cancel", "receive"] as const) {
  test(`shows an order that has moved on as it now is, its drawer open and saying why: ${step}`, async ({ page }) => {
    // Longer than the drawer, so why stands far down it.
    await page.setViewportSize({ width: 390, height: 664 });
    const lines = Array.from({ length: 8 }, (_, nth) => ({ ...ORDER.lines[0], id: `pl-${String(nth + 1)}` }));
    const sent = {
      ...ORDER,
      lines,
      state: "sent" as const,
      approved_by: "a@maneman.in",
      second_approved_by: "b@maneman.in",
    };
    const cancelled = { ...sent, state: "cancelled" as const, cancel_reason: "Out of stock" };
    const movedOn = changedBy({ ...BOOK, orders: [sent] }, { ...BOOK, orders: [cancelled] }, fails(409, "order_state"));
    await open(page, {
      "GET /api/purchase-orders": movedOn.read,
      "POST /api/purchase-orders/{id}/cancel": movedOn.write,
      "POST /api/purchase-orders/{id}/receipts": movedOn.write,
    });
    await page.getByRole("button", { name: copy.open("PO-0007") }).click();
    const panel = page.getByRole("dialog", { name: "PO-0007 · Kesh Supplies" });
    await panel.getByRole("button", { name: step === "cancel" ? copy.order.cancel : copy.receive.open }).click();
    const drawer = page.getByRole("dialog");
    await expect(drawer).toHaveCount(1);
    if (step === "cancel") await drawer.getByLabel(copy.order.reason).fill("Not needed");
    await drawer
      .getByRole("button", { name: step === "cancel" ? copy.order.confirmCancel : copy.receive.send })
      .click();
    await expect(panel).toContainText(copy.order.cancelledWhy("Out of stock"));
    await expect(panel.getByRole("alert")).toHaveText(copy.errors.order_state);
    await expect(panel.getByRole("alert")).toBeInViewport({ ratio: 1 });
    await expect(panel.getByRole("heading", { level: 2 })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(drawer).toHaveCount(0);
    // A row at a desk, a card on a phone.
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByRole("row").filter({ hasText: "PO-0007" })).toContainText(copy.states.cancelled);
  });
}
