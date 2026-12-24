// Stock's first tab, "To send" (docs/decisions/0451-what-to-send-or-order.md): what the visits booked need sent or
// ordered, an item at a time; what is on its way received or sent back; and its cards where a table has no room.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { fails, json } from "./fixtures.ts";
import { rolesOf } from "./fixtures/whoami.ts";
import { NOTHING_TO_SEND, posted, viewTabs } from "./stock-fixtures.ts";
import { FIT_CLIENT, LATE_ORDER, LATE_TRANSFER, openToSend, SHORT_STOCK, TO_SEND } from "./stock-to-send-fixtures.ts";
import { expectTableFits } from "./table-fits.ts";
import { ROUTE_NEEDS } from "../../src/policy/console-routes.ts";
import { stock } from "../../apps/ops/src/content/stock.ts";
import { stockToSend as copy } from "../../apps/ops/src/content/stock-to-send.ts";
import { stockTransit } from "../../apps/ops/src/content/stock-transit.ts";
import { personPath } from "../../apps/ops/src/route.ts";
import { states, tables } from "../../packages/ui/words.ts";

const panel = (page: Page) => page.getByRole("region", { name: copy.title });
const rows = (page: Page) => panel(page).getByRole("row");
/** An item's own row, by its name's first words. */
const itemRow = (page: Page, name: string) =>
  rows(page).filter({ has: page.getByRole("rowheader", { name: new RegExp(`^${name}`) }) });
const rowTo = (page: Page, ...holds: string[]) =>
  holds.reduce((found, hasText) => found.filter({ hasText }), rows(page));

/** Someone who may look at Stock and change nothing in it. */
const LOOKS_ONLY = json({
  signed_in_as: "ops@localhost",
  sign_out: null,
  staff: {
    enforced: true,
    listed: true,
    roles: rolesOf([{ department: "operations", level: "view", geography: "national", place: null }]),
    may_call: Object.keys(ROUTE_NEEDS).filter((call) => call.startsWith("GET ")),
  },
  cities: ["Gurgaon"],
  every_city: true,
});

test("is what Stock opens on, its tab counting what still waits, the item with no supplier included", async ({
  page,
}) => {
  await openToSend(page);
  const tab = viewTabs(page).getByRole("link", { name: stock.views.names["to-send"] });
  await expect(tab).toHaveAttribute("aria-current", "page");
  await expect(tab).toHaveText(`${stock.views.names["to-send"]}17`);
  await expect(panel(page)).toContainText(copy.counts({ transfer: 13, order: 3, unlisted: 1, way: 3 }));
  await expect(panel(page)).toContainText(copy.enough(3, 28));
  // The count stays on the tab from Stock's other views.
  await viewTabs(page).getByRole("link", { name: stock.views.names["on-hand"] }).click();
  await expect(tab).toHaveText(`${stock.views.names["to-send"]}17`);
  await expect(page).toHaveURL(/\/stock\/on-hand$/);
});

test("lists an item with one move as a row, and one with several as a row that opens to them", async ({ page }) => {
  await openToSend(page);
  const glue = panel(page).getByRole("button", { name: "Bonding glue" });
  await expect(glue).toHaveAttribute("aria-expanded", "true");
  await expect(itemRow(page, "Bonding glue")).toContainText("6 bottles");
  const karan = rowTo(page, "Karan Vohra");
  await expect(karan).toContainText("2 bottles there, 1 left");
  await expect(karan).toContainText("Has 10 of 90 ml needed");
  await expect(karan).toContainText(copy.today);
  await expect(rowTo(page, "Gurgaon has 230 of 520 ml needed")).toContainText("3 bottles");
  await expect(itemRow(page, "Solvent")).toContainText("Rohit Sinha");
  await expect(panel(page).getByRole("button", { name: "Solvent" })).toHaveCount(0);

  await glue.click();
  await expect(karan).toHaveCount(0);
  await expect(itemRow(page, "Bonding glue").getByRole("cell").nth(0)).toHaveText(copy.places(2));
  await expect(itemRow(page, "Bonding glue").getByRole("cell").nth(1)).toHaveText(copy.places(4));
  await panel(page).getByRole("button", { name: "Tape strips", exact: true }).click();
  await expect(itemRow(page, "Tape strips")).toContainText(copy.onWayOf(1, 2));
  expect(await axeViolations(page)).toEqual([]);
});

test("says what is late, what an order takes, and what no supplier lists", async ({ page }) => {
  await openToSend(page);
  const tape = rowTo(page, "Has 3 of 20 strips needed");
  await expect(tape).toContainText(copy.sentAgo(5));
  await expect(tape).toContainText("Asha Menon");
  const order = itemRow(page, "Mane Man Essential");
  await expect(order).toContainText(copy.late(4));
  await expect(order).toContainText(copy.due("2027-09-17"));
  await expect(order.getByRole("link", { name: copy.openOrder })).toHaveAttribute(
    "href",
    `/purchasing#order-${LATE_ORDER}`,
  );
  await expect(rowTo(page, "Example Hair Works", copy.takes(21))).toHaveCount(1);
  const knot = itemRow(page, "Knot sealer");
  await expect(knot).toContainText(copy.unlisted);
  await expect(knot.getByRole("link", { name: copy.suppliers })).toHaveAttribute("href", "/suppliers");
  await expect(panel(page).getByRole("link", { name: copy.unmatched.no_profile })).toHaveAttribute(
    "href",
    personPath(FIT_CLIENT),
  );
});

test("receives a transfer from its row, and sends one back", async ({ page }) => {
  const received = { ...SHORT_STOCK, in_transit: SHORT_STOCK.in_transit.filter(({ id }) => id !== LATE_TRANSFER) };
  await openToSend(page, {
    [`POST /api/stock/transfers/${LATE_TRANSFER}/receive`]: json(received),
    "POST /api/stock/transfers/{id}/send-back": json(SHORT_STOCK),
  });
  const what = stockTransit.receiveLabel("Tape strips", "Rohit Sinha");
  await panel(page).getByRole("button", { name: what }).click();
  const drawer = page.getByRole("dialog", { name: what });
  const sent = posted(page, `/api/stock/transfers/${LATE_TRANSFER}/receive`);
  await drawer.getByRole("button", { name: stockTransit.confirm }).click();
  expect((await sent).postDataJSON()).toEqual({ received: 20 });
  await expect(drawer).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: stockTransit.received })).toBeVisible();
});

test("says why a transfer could not be sent back", async ({ page }) => {
  await openToSend(page, {
    [`POST /api/stock/transfers/${LATE_TRANSFER}/send-back`]: fails(409, "transfer_settled"),
  });
  await panel(page)
    .getByRole("button", { name: stockTransit.sendBackLabel("Tape strips", "National warehouse") })
    .click();
  await expect(page.getByText(stockTransit.errors.transfer_settled).first()).toBeVisible();
});

test("shows the list with no buttons to one who may only look", async ({ page }) => {
  await openToSend(page, { "GET /api/whoami": LOOKS_ONLY });
  await expect(itemRow(page, "Solvent")).toBeVisible();
  await expect(panel(page).getByRole("columnheader")).toHaveText(Object.values(copy.columns).slice(0, -1));
  await expect(panel(page).getByRole("link", { name: copy.openOrder })).toHaveCount(0);
  await expect(panel(page).getByRole("button", { name: stockTransit.receive })).toHaveCount(0);
});

test("narrows to a city, to what is on its way, or to the words typed", async ({ page }) => {
  await openToSend(page);
  const bar = panel(page);
  await bar.getByRole("combobox", { name: copy.city }).selectOption("Noida");
  await expect(itemRow(page, "Razor blades")).toBeVisible();
  await expect(itemRow(page, "Solvent")).toHaveCount(0);
  await bar.getByRole("combobox", { name: copy.city }).selectOption("");
  await bar.getByRole("combobox", { name: copy.columns.action }).selectOption(copy.kinds.way);
  await expect(bar.getByRole("rowheader")).toHaveText([/^Tape strips/, /^Mane Man Essential/, /^Shampoo sachet/]);
  await bar.getByRole("combobox", { name: copy.columns.action }).selectOption("");
  await bar.getByRole("searchbox").fill("nobody by this name");
  await expect(bar).toContainText(tables.none);
});

test("says when there is nothing to send, and offers a list that did not load again", async ({ page }) => {
  let down = true;
  await openToSend(page, {
    "GET /api/stock/to-send": (route) =>
      down ? fails(503, "unavailable")(route) : json({ ...NOTHING_TO_SEND, unmatched: TO_SEND.unmatched })(route),
  });
  const again = panel(page).getByRole("button", { name: states.retry });
  await expect(again).toBeVisible();
  await expect(viewTabs(page).getByRole("link", { name: stock.views.names["to-send"] })).toHaveText(
    stock.views.names["to-send"],
  );
  down = false;
  await again.click();
  await expect(panel(page)).toContainText(copy.none(28));
  await expect(panel(page).getByRole("link", { name: copy.unmatched.no_profile })).toBeVisible();
});

test("holds the page still as the tab's count arrives", async ({ page }) => {
  const { promise: held, resolve: arrive } = Promise.withResolvers<undefined>();
  await openToSend(page, { "GET /api/stock/to-send": (route) => held.then(() => json(TO_SEND)(route)) });
  await expect(panel(page)).toBeVisible();
  const before = await panel(page).boundingBox();
  arrive(undefined);
  await expect(viewTabs(page).getByRole("link", { name: stock.views.names["to-send"] })).toContainText("17");
  expect((await panel(page).boundingBox())?.y).toBe(before?.y);
});

test("keeps every cell's words inside it from a desktop's width up", async ({ page }) => {
  await openToSend(page);
  await expectTableFits(page, panel(page).getByRole("table"), { to: 1280 });
});

for (const width of [390, 601, 640, 700, 760, 820, 1024]) {
  test(`is cards at ${String(width)} px, each move's words and buttons inside its card`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openToSend(page);
    await expect(panel(page).getByRole("table")).toHaveCount(0);
    const cards = panel(page).getByRole("list", { name: "Bonding glue" }).getByRole("listitem");
    await expect(cards).toHaveCount(4);
    await expect(cards.first()).toContainText(copy.asked("transfer", "1 bottle"));
    // Those not needed by tomorrow are folded, their day and amount on their own row.
    const blades = panel(page).getByRole("button", { name: /^Razor blades/ });
    await expect(blades).toHaveAttribute("aria-expanded", "false");
    await expect(blades).toContainText("1 pack");
    // Each opened leaves the folded ones, so the first of them is always the next.
    const folded = panel(page).locator('button[aria-expanded="false"]');
    for (let left = await folded.count(); left > 0; left -= 1) await folded.first().click();
    await expect(folded).toHaveCount(0);
    const past = await panel(page).evaluate((drawn) =>
      [...drawn.querySelectorAll("li, dd, p, button, a")].flatMap((part) => {
        const words = document.createRange();
        words.selectNodeContents(part);
        const own = part.getBoundingClientRect();
        return words.getBoundingClientRect().right > own.right + 1 ? [part.textContent] : [];
      }),
    );
    expect(past).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    if (width === 390) expect(await axeViolations(page)).toEqual([]);
  });
}
