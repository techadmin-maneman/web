// The question before an order is approved or marked sent: the first press sends nothing, and a refusal is said in it.

import type { Route } from "@playwright/test";
import { DISMISS } from "../../packages/ui/words.ts";
import { purchasing as copy } from "../../apps/ops/src/content/purchasing.ts";
import { expect, test } from "../support.ts";
import { fails, json } from "./answer.ts";
import { BOOK, open, ORDER } from "./purchasing-fixtures.ts";

const APPROVED = { ...BOOK, orders: [{ ...ORDER, state: "approved" as const, approved_by: "a@maneman.in" }] };

for (const step of [
  {
    does: "approving",
    to: "approve",
    book: BOOK,
    opens: copy.order.approve,
    title: copy.order.askApprove("PO-0007"),
    act: copy.order.approveTotal("Rs. 2,548.80"),
  },
  {
    does: "marking sent",
    to: "send",
    book: APPROVED,
    opens: copy.order.send,
    title: copy.order.askSend("PO-0007"),
    act: copy.order.sendNumber("PO-0007"),
  },
] as const) {
  test(`asks before ${step.does}: nothing goes on the first press or Cancel, and a refusal is said there`, async ({
    page,
  }) => {
    let sent = 0;
    await open(page, {
      "GET /api/purchase-orders": json(step.book),
      [`POST /api/purchase-orders/{id}/${step.to}`]: (route: Route) => {
        sent += 1;
        return fails(503, "unavailable")(route);
      },
    });
    await page.getByRole("button", { name: copy.open("PO-0007") }).click();
    const drawer = page.getByRole("dialog", { name: "PO-0007 · Kesh Supplies" });
    const opener = drawer.getByRole("button", { name: step.opens, exact: true });
    // Its answers in the drawer's foot, described by what it says of the order.
    const asking = page.getByRole("group", { name: step.title, exact: true });
    await opener.click();
    await expect(asking).toHaveAccessibleDescription(/Kesh Supplies/);
    await expect(asking).toHaveAccessibleDescription(/Total Rs\.\s2,548\.80/);
    await asking.getByRole("button", { name: DISMISS.cancel, exact: true }).click();
    await expect(asking).toHaveCount(0);
    await expect(opener).toBeFocused();
    await opener.press("Enter");
    await page.keyboard.press("Escape");
    await expect(asking).toHaveCount(0);
    await expect(opener).toBeFocused();
    expect(sent).toBe(0);

    await opener.click();
    await asking.getByRole("button", { name: step.act, exact: true }).click();
    await expect(drawer.getByRole("alert")).toHaveText(copy.errors.unknown);
    expect(sent).toBe(1);
    // Asked again, the last refusal is gone.
    await asking.getByRole("button", { name: DISMISS.cancel, exact: true }).click();
    await opener.click();
    await expect(drawer.getByRole("alert")).toHaveCount(0);
  });
}

test("keeps the question's buttons at the right where the sum puts them on two lines", async ({ page }) => {
  await page.setViewportSize({ width: 300, height: 664 });
  const large = { ...BOOK, orders: [{ ...ORDER, gst: 1914223500, total: 12548798550 }] };
  await open(page, { "GET /api/purchase-orders": json(large) });
  await page.getByRole("button", { name: copy.open("PO-0007") }).click();
  await page.getByRole("button", { name: copy.order.approve, exact: true }).click();
  const asking = page.getByRole("group", { name: copy.order.askApprove("PO-0007"), exact: true });
  const right = async (name: string) => {
    const box = await asking.getByRole("button", { name, exact: true }).last().boundingBox();
    return box === null ? null : { x: box.x + box.width, y: box.y };
  };
  const cancel = await right(DISMISS.cancel);
  const act = await right(copy.order.approveTotal("Rs. 12,54,87,985.50"));
  expect(act?.y).toBeGreaterThan(cancel?.y ?? Infinity);
  expect(act?.x).toBeCloseTo(cancel?.x ?? 0, 0);
  expect(act?.x).toBeGreaterThan(270);
});
