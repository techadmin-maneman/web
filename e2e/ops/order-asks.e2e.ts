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
    const opener = page
      .getByRole("region", { name: "PO-0007 · Kesh Supplies" })
      .getByRole("button", { name: step.opens, exact: true });
    const asking = page.getByRole("dialog", { name: step.title });
    await opener.click();
    await expect(asking).toContainText("Kesh Supplies");
    await expect(asking).toContainText(copy.order.total("Rs. 2,160", "Rs. 388.80", "Rs. 2,548.80"));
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
    await expect(asking.getByRole("alert")).toHaveText(copy.errors.unknown);
    expect(sent).toBe(1);
    // Asked again, the last refusal is gone.
    await asking.getByRole("button", { name: DISMISS.cancel, exact: true }).click();
    await opener.click();
    await expect(asking.getByRole("alert")).toHaveCount(0);
  });
}
