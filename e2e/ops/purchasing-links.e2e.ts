// Operations · Purchasing, an order a link names that the list leaves out (docs/decisions/0166-purchase-orders.md): read by
// itself into its drawer, which says while it waits that it is loading, did not load or is not there.

import { states } from "../../packages/ui/words.ts";
import { expect, test } from "../support.ts";
import { answer, changedBy, fails, json } from "./fixtures.ts";
import { purchasing as copy } from "../../apps/ops/src/content/purchasing.ts";
import { heldBack } from "./form-drawer.ts";
import { BOOK, closeShort, ORDER } from "./purchasing-fixtures.ts";

test("opens an order its link names past the list's end, and closes it short", async ({ page }) => {
  const old = { ...ORDER, id: "po-0", number: 3, state: "part_received" as const };
  const closing = changedBy(
    { ...BOOK, orders: [old] },
    { ...BOOK, orders: [{ ...old, state: "closed" as const }] },
    json({ ...BOOK, more: true }),
  );
  let tries = 0;
  await answer(page, {
    "GET /api/purchase-orders": (route) => {
      const asked = new URL(route.request().url()).searchParams.get("id");
      return asked === "po-0" ? closing.read(route) : json({ ...BOOK, more: true })(route);
    },
    "GET /api/supplier-claims": json({ claims: [], more: false, returns: [] }),
    "GET /api/supplier-scorecard": json({ suppliers: [] }),
    "POST /api/purchase-orders/{id}/close": (route) => {
      tries += 1;
      return tries === 1 ? fails(403, "not_permitted")(route) : closing.write(route);
    },
  });
  // Drawn some frames after the answer, as on a slow computer: the keyboard waits for the button to go.
  await page.addInitScript(() => {
    const post = Reflect.get(MessagePort.prototype, "postMessage") as (this: MessagePort, message: unknown) => void;
    MessagePort.prototype.postMessage = function late(this: MessagePort, message: unknown) {
      setTimeout(() => {
        post.call(this, message);
      }, 60);
    };
  });
  await page.goto("/purchasing#order-po-0");
  const panel = page.getByRole("dialog", { name: "PO-0003 · Kesh Supplies" });
  // Its title changes as the order comes, and is read out.
  await expect(panel.getByRole("heading", { level: 2 })).toBeFocused();
  const close = panel.getByRole("button", { name: copy.receive.close });
  const yes = await closeShort(page, close);
  await expect(page.getByRole("dialog").getByText(copy.errors.not_permitted)).toBeVisible();
  await yes.click();
  await expect(page.getByText(copy.receive.closed, { exact: true })).toBeVisible();
  await expect(panel).toContainText(copy.states.closed);
  await expect(close).toHaveCount(0);
  await expect(panel.getByRole("heading", { level: 2 })).toBeFocused();
});

test("says in view that an order its link names is loading, then that it did not load, and opens it once tried again", async ({
  page,
}) => {
  const old = { ...ORDER, id: "po-0", number: 3, state: "closed" as const };
  // Enough orders to fill the screen, so the one asked for stands past its foot.
  const listed = Array.from({ length: 30 }, (_, at) => ({ ...ORDER, id: `po-${String(at + 10)}`, number: at + 10 }));
  const first = heldBack((route) => route.abort("internetdisconnected"));
  let tries = 0;
  await answer(page, {
    "GET /api/purchase-orders": (route) => {
      if (new URL(route.request().url()).searchParams.get("id") === null) {
        return json({ ...BOOK, orders: listed, more: true })(route);
      }
      tries += 1;
      return tries === 1 ? first.reply(route) : json({ ...BOOK, orders: [old] })(route);
    },
    "GET /api/supplier-claims": json({ claims: [], more: false, returns: [] }),
    "GET /api/supplier-scorecard": json({ suppliers: [] }),
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/purchasing#order-po-0");
  const waiting = page.getByRole("dialog", { name: copy.sheet.title, exact: true });
  await expect(waiting).toBeFocused();
  await expect(waiting.getByRole("heading", { level: 2 })).toBeInViewport();
  await expect(waiting.getByText(states.loading, { exact: true })).toHaveCount(1);
  first.release();
  await expect(waiting.getByText(states.failed, { exact: true })).toBeInViewport();
  await waiting.getByRole("button", { name: states.retry, exact: true }).click();
  const panel = page.getByRole("dialog", { name: "PO-0003 · Kesh Supplies" });
  await expect(panel.getByRole("heading", { level: 2 })).toBeFocused();
  await expect(panel.getByRole("heading", { level: 2 })).toBeInViewport();
  await expect(waiting).toHaveCount(0);
});

for (const more of [true, false]) {
  test(`says in view that an order its link names is not there, the list ${more ? "cut short" : "whole"}`, async ({
    page,
  }) => {
    await answer(page, {
      "GET /api/purchase-orders": (route) => {
        const asked = new URL(route.request().url()).searchParams.get("id");
        return json(asked === null ? { ...BOOK, more } : { ...BOOK, orders: [] })(route);
      },
      "GET /api/supplier-claims": json({ claims: [], more: false, returns: [] }),
      "GET /api/supplier-scorecard": json({ suppliers: [] }),
    });
    await page.goto("/purchasing#order-po-0");
    const panel = page.getByRole("dialog", { name: copy.sheet.title, exact: true });
    await expect(panel.getByRole("alert")).toHaveText(copy.sheet.missing);
    await expect(panel.getByRole("alert")).toBeInViewport();
    await expect(panel).toBeFocused();
    await expect(panel.getByRole("button", { name: states.retry, exact: true })).toHaveCount(0);
  });
}
