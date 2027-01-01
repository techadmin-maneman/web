// The button of a Low or Out row on Stock's On hand (docs/decisions/0451-what-to-send-or-order.md, point 11): the drawer
// filled in with what the visits ask for, or what lifts the place above its level; an order where no place has any.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { fails, json } from "./fixtures.ts";
import { rolesOf } from "./fixtures/whoami.ts";
import { heldRow, onHand, openRow, posted } from "./stock-fixtures.ts";
import { LOW_STOCK, openLow, REFILLS } from "./stock-on-hand-fixtures.ts";
import { expectTableFits } from "./table-fits.ts";
import { ROUTE_NEEDS } from "../../src/policy/console-routes.ts";
import { yesNow } from "./question.ts";
import { stock } from "../../apps/ops/src/content/stock.ts";
import { stockToSend as copy } from "../../apps/ops/src/content/stock-to-send.ts";
import { states } from "../../packages/ui/words.ts";

const drawer = (page: Page) => page.getByRole("dialog");
const send = (page: Page) => drawer(page).getByRole("button", { name: copy.drawer.send.transfer, exact: true });
const button = (page: Page, name: string) => onHand(page).getByRole("button", { name, exact: true });
const TO_DELHI = copy.transferLabel("Solvent", "Delhi stockroom");
const READ_AGAIN = "2027-09-21T06:40:00.000Z";

const signedIn = (may: (call: string) => boolean) =>
  json({
    signed_in_as: "ops@localhost",
    sign_out: null,
    staff: {
      enforced: true,
      listed: true,
      roles: rolesOf([{ department: "operations", level: "view", geography: "national", place: null }]),
      may_call: Object.keys(ROUTE_NEEDS).filter(may),
    },
    cities: ["Gurgaon"],
    every_city: true,
  });

test("has a button on each place low or out, the most pressing item first", async ({ page }) => {
  await openLow(page);
  await expect(onHand(page).getByRole("rowheader").nth(0)).toContainText("Tape strips");
  await expect(onHand(page).getByRole("rowheader").nth(1)).toContainText("Bonding glue");
  await expect(onHand(page).getByRole("rowheader").nth(2)).toContainText("Solvent");
  await openRow(page, "Bonding glue");
  for (const kit of ["Deepak Nair", "Imran Sheikh", "Karan Vohra", "Nitin Bose", "Vivek Arora"])
    await expect(button(page, copy.transferLabel("Bonding glue", kit))).toBeVisible();
  for (const enough of ["National warehouse", "Gurgaon stockroom", "Rohit Sinha"])
    await expect(heldRow(page, enough).getByRole("button")).toHaveCount(0);
  await openRow(page, "Bonding glue");
  await openRow(page, "Tape strips");
  // Below zero: a count puts that right.
  await expect(heldRow(page, "Vivek Arora")).toContainText(stock.belowZero);
  await expect(heldRow(page, "Vivek Arora").getByRole("button")).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);
});

test("sends what lifts a place above its level, once, and the button goes with it", async ({ page }) => {
  let sent = 0;
  const on = { ...LOW_STOCK, in_transit: [] };
  await openLow(page, {
    "GET /api/stock": json(on),
    "GET /api/stock/to-send": (route) =>
      json(
        sent === 0
          ? REFILLS
          : {
              ...REFILLS,
              read_at: READ_AGAIN,
              refills: REFILLS.refills.filter(({ place_id }) => place_id !== "delhi"),
            },
      )(route),
    "POST /api/stock/transfers": (route) => {
      sent += 1;
      return json(on)(route);
    },
  });
  await openRow(page, "Solvent");
  await button(page, TO_DELHI).click();
  await expect(drawer(page).getByRole("heading", { level: 3 })).toHaveText("National warehouse to Delhi stockroom");
  await expect(drawer(page)).toContainText("Delhi stockroom has 500 ml");
  await expect(drawer(page).getByRole("textbox")).toHaveValue("2");
  expect(await axeViolations(page)).toEqual([]);
  const asked = posted(page, "/api/stock/transfers");
  await send(page).dblclick();
  await yesNow(page).dblclick();
  expect((await asked).postDataJSON()).toEqual({
    consumable_code: "solvent",
    quantity: 1000,
    from: "central",
    to: "delhi",
    listed_at: REFILLS.read_at,
    sent_with: 0,
  });
  await expect(drawer(page)).toHaveCount(0);
  await expect(page.getByText(copy.drawer.done({ transfer: 1, order: 0 }))).toBeVisible();
  await expect(button(page, TO_DELHI)).toHaveCount(0);
  await expect(onHand(page).getByRole("heading", { name: stock.onHand })).toBeFocused();
  expect(sent).toBe(1);
});

test("opens what the visits booked ask for that place, its need and its day", async ({ page }) => {
  await openLow(page);
  await openRow(page, "Solvent");
  await button(page, copy.transferLabel("Solvent", "Rohit Sinha")).click();
  await expect(drawer(page).getByRole("heading", { level: 3 })).toContainText("Delhi stockroom to Rohit Sinha");
  await expect(drawer(page)).toContainText("Rohit Sinha has 60 of 120 ml needed");
  await expect(drawer(page)).toContainText(copy.tomorrow);
});

test("orders what no place has, both together where one has some, and goes to Suppliers where none lists it", async ({
  page,
}) => {
  await openLow(page);
  await openRow(page, "Conditioner sachet");
  await button(page, copy.orderLabel("Conditioner sachet", "Example Salon Supplies")).click();
  await expect(page.getByRole("dialog", { name: copy.drawer.titles.order })).toContainText("For National warehouse");
  await page.keyboard.press("Escape");
  await openRow(page, "Knot sealer");
  await expect(heldRow(page, "National warehouse").getByRole("link", { name: copy.suppliers })).toHaveAttribute(
    "href",
    "/suppliers",
  );
  await openRow(page, "Tape strips");
  await button(page, copy.transferLabel("Tape strips", "Rohit Sinha")).click();
  await expect(
    page.getByRole("dialog", { name: copy.drawer.titles.both }).getByRole("heading", { level: 3 }),
  ).toHaveCount(2);
});

test("fills in the next place where the first ran out", async ({ page }) => {
  let tried = false;
  const next = REFILLS.refills.map((each) =>
    each.place_id === "delhi"
      ? { ...each, moves: each.moves.map((move) => ({ ...move, from: { id: "gurgaon", name: "Gurgaon stockroom" } })) }
      : each,
  );
  await openLow(page, {
    "GET /api/stock/to-send": (route) =>
      json(tried ? { ...REFILLS, read_at: READ_AGAIN, refills: next } : REFILLS)(route),
    "POST /api/stock/transfers": (route) => {
      tried = true;
      return fails(400, "invalid_request", ["quantity.held"])(route);
    },
  });
  await openRow(page, "Solvent");
  await button(page, TO_DELHI).click();
  await send(page).click();
  await yesNow(page).click();
  await expect(drawer(page).getByRole("alert")).toHaveText(copy.ranOut("National warehouse", "Gurgaon stockroom"));
  await expect(drawer(page).getByRole("combobox", { name: copy.columns.from })).toHaveValue("gurgaon");
});

test("has no button, nor a column for one, for those who may only look", async ({ page }) => {
  await openLow(page, { "GET /api/whoami": signedIn((call) => call.startsWith("GET ")) });
  await openRow(page, "Solvent");
  await expect(heldRow(page, "Delhi stockroom")).toContainText(stock.low);
  await expect(onHand(page).getByRole("columnheader", { name: copy.columns.action })).toHaveCount(0);
  await expect(button(page, TO_DELHI)).toHaveCount(0);
});

test("says where what to send did not load, the stock still listed, and offers it again", async ({ page }) => {
  let down = true;
  await openLow(page, {
    "GET /api/stock/to-send": (route) => (down ? fails(503, "unavailable") : json(REFILLS))(route),
  });
  await openRow(page, "Solvent");
  await expect(heldRow(page, "Delhi stockroom")).toContainText(stock.low);
  // The table stands: what failed is named, not the page.
  await expect(onHand(page).getByText(copy.failed)).toBeVisible();
  await expect(onHand(page).getByText(states.failed)).toHaveCount(0);
  down = false;
  await onHand(page).getByRole("button", { name: states.retry }).click();
  await expect(button(page, TO_DELHI)).toBeVisible();
});

test("holds the rows still as the buttons arrive", async ({ page }) => {
  const { promise: held, resolve: arrive } = Promise.withResolvers<undefined>();
  await openLow(page, { "GET /api/stock/to-send": (route) => held.then(() => json(REFILLS)(route)) });
  for (const name of ["Solvent", "Conditioner sachet"]) await openRow(page, name);
  const heights = () =>
    onHand(page)
      .getByRole("row")
      .evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height));
  const before = await heights();
  arrive(undefined);
  await expect(button(page, TO_DELHI)).toBeVisible();
  expect(await heights()).toEqual(before);
});

for (const touch of [false, true]) {
  test.describe(touch ? "by touch" : "by mouse", () => {
    test.use({ hasTouch: touch });
    test("keeps every cell's words and buttons inside it at every width with a table", async ({ page }) => {
      const consumables = LOW_STOCK.consumables.map((item) =>
        item.code === "solvent"
          ? { ...item, name: "Mane Man Signature · 10 × 10 in · #1B10 · 100% grey · 120% density" }
          : item,
      );
      await openLow(page, { "GET /api/stock": json({ ...LOW_STOCK, consumables }) });
      for (const name of [/^Mane Man Signature · 10/, /^Tape strips/, /^Knot sealer/])
        await onHand(page).getByRole("button", { name }).click();
      await expect(onHand(page).getByRole("link", { name: copy.suppliers })).toBeVisible();
      await expectTableFits(page, onHand(page).getByRole("table"));
    });
  });
}

test("says what the stock comes to once the value's own column has given way", async ({ page }) => {
  await page.setViewportSize({ width: 601, height: 900 });
  await openLow(page);
  await expect(onHand(page).getByRole("columnheader", { name: stock.columns.value })).toBeHidden();
  await expect(onHand(page).locator("tfoot").getByText(`${stock.columns.value}: Rs.`)).toBeVisible();
});

test("opens the drawer from the row itself on a phone, and from no other", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLow(page);
  await onHand(page)
    .getByRole("button", { name: /^Solvent/ })
    .click();
  await expect(onHand(page).getByRole("button", { name: /^Gurgaon stockroom/ })).toHaveCount(0);
  await onHand(page)
    .getByRole("button", { name: /^Delhi stockroom/ })
    .click();
  await expect(drawer(page)).toContainText("Delhi stockroom has 500 ml");
  await expect(drawer(page).getByRole("textbox")).toHaveValue("2");
  expect(await axeViolations(page)).toEqual([]);
});

test("goes to Suppliers from the row itself on a phone, where none lists the item", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLow(page);
  await onHand(page)
    .getByRole("button", { name: /^Knot sealer/ })
    .click();
  await expect(onHand(page).getByRole("link", { name: /^National warehouse/ })).toHaveAttribute("href", "/suppliers");
});
