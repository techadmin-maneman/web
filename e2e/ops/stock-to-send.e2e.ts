// Stock's first tab, "To send" (docs/decisions/0451-what-to-send-or-order.md): what the visits booked need sent or
// ordered, an item at a time; what is on its way received or sent back; and its cards where a table has no room.

import type { Locator, Page, Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { fails, json } from "./fixtures.ts";
import { rolesOf } from "./fixtures/whoami.ts";
import { expectSending, heldBack } from "./form-drawer.ts";
import { NOTHING_TO_SEND, posted, viewTabs } from "./stock-fixtures.ts";
import {
  FIT_CLIENT,
  LATE_ORDER,
  LATE_TRANSFER,
  ONE_CITY,
  openToSend,
  SHORT_STOCK,
  TO_SEND,
  TODAYS_TRANSFER,
} from "./stock-to-send-fixtures.ts";
import { expectTableFits } from "./table-fits.ts";
import { ROUTE_NEEDS } from "../../src/policy/console-routes.ts";
import { stock } from "../../apps/ops/src/content/stock.ts";
import { stockToSend as copy } from "../../apps/ops/src/content/stock-to-send.ts";
import { DISMISS } from "../../packages/ui/words.ts";
import { stockTransit } from "../../apps/ops/src/content/stock-transit.ts";
import { personPath } from "../../apps/ops/src/route.ts";
import { states, tables } from "../../packages/ui/words.ts";
import { noThenYes, yesNow } from "./question.ts";

const panel = (page: Page) => page.getByRole("region", { name: copy.title });
const rows = (page: Page) => panel(page).getByRole("row");
/** An item's own row, by its name's first words. */
const itemRow = (page: Page, name: string) =>
  rows(page).filter({ has: page.getByRole("rowheader", { name: new RegExp(`^${name}`) }) });
const rowTo = (page: Page, ...holds: string[]) =>
  holds.reduce((found, hasText) => found.filter({ hasText }), rows(page));

const WAREHOUSE = "National warehouse";

/** Someone who may make some calls alone. */
const mayCall = (may: (call: string) => boolean) =>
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
/** Whether nothing stands over a part's middle: a bar that sticks to the top, say. */
const isUncovered = (part: Element): boolean => {
  const { left, top, width, height } = part.getBoundingClientRect();
  const over = document.elementFromPoint(left + Math.min(width / 2, 60), top + height / 2);
  return over !== null && (part.contains(over) || over.contains(part));
};
/** Someone who may look at Stock and change nothing in it. */
const LOOKS_ONLY = mayCall((call) => call.startsWith("GET "));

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
  const glue = panel(page).getByRole("button", { name: "Bonding glue", exact: true });
  await expect(glue).toHaveAttribute("aria-expanded", "true");
  await expect(itemRow(page, "Bonding glue")).toContainText("6 bottles");
  const karan = rowTo(page, "Karan Vohra");
  await expect(karan).toContainText("2 bottles there, 1 left");
  await expect(karan).toContainText("Has 10 of 90 ml needed");
  await expect(karan).toContainText(copy.today);
  await expect(rowTo(page, "Gurgaon has 230 of 520 ml needed")).toContainText("3 bottles");
  await expect(itemRow(page, "Solvent")).toContainText("Rohit Sinha");
  await expect(panel(page).getByRole("button", { name: "Solvent", exact: true })).toHaveCount(0);

  await glue.click();
  await expect(karan).toHaveCount(0);
  await expect(itemRow(page, "Bonding glue").getByRole("cell").nth(1)).toHaveText(copy.places(2));
  await expect(itemRow(page, "Bonding glue").getByRole("cell").nth(2)).toHaveText(copy.places(4));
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
  // The page's clock is in 2027, so its day is said without the year.
  await expect(order).toContainText(copy.due("2027-09-17").replace(/\s2027/, ""));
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

/** The list with the late transfer settled, read later than the write's answer, as a slow line gives it. */
const settledLater = (settled: () => boolean) => {
  const without = { ...TO_SEND, moves: TO_SEND.moves.filter(({ sent }) => sent?.transfer_id !== LATE_TRANSFER) };
  return async (route: Route) => {
    if (!settled()) return json(TO_SEND)(route);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return json(without)(route);
  };
};
const WITHOUT_LATE = {
  ...SHORT_STOCK,
  in_transit: SHORT_STOCK.in_transit.filter(({ id }) => id !== LATE_TRANSFER),
};

for (const act of ["receive", "send-back"] as const) {
  test(`${act}: the row goes with the answer, once, and the keyboard goes on to the title`, async ({ page }) => {
    let sent = 0;
    await openToSend(page, {
      "GET /api/stock/to-send": settledLater(() => sent > 0),
      [`POST /api/stock/transfers/${LATE_TRANSFER}/${act}`]: (route: Route) => {
        sent += 1;
        return json(WITHOUT_LATE)(route);
      },
    });
    const late = rowTo(page, "Has 3 of 20 strips needed");
    if (act === "receive") {
      const what = stockTransit.receiveLabel("Tape strips", "Rohit Sinha");
      await late.getByRole("button", { name: what }).click();
      const drawer = page.getByRole("dialog", { name: what });
      const asked = posted(page, `/${LATE_TRANSFER}/receive`);
      await drawer.getByRole("button", { name: stockTransit.confirm }).click();
      expect((await asked).postDataJSON()).toEqual({ received: 20 });
      await expect(page.getByRole("status").filter({ hasText: stockTransit.received })).toBeVisible();
    } else {
      await late.getByRole("button", { name: stockTransit.sendBackLabel("Tape strips", WAREHOUSE) }).click();
      await yesNow(page).click();
      await expect(page.getByRole("status").filter({ hasText: stockTransit.sentBack })).toBeVisible();
    }
    // Well before the list is read again.
    await expect(late).toHaveCount(0, { timeout: 1000 });
    await expect(panel(page).getByRole("heading", { name: copy.title })).toBeFocused();
    await expect(panel(page)).toContainText(copy.counts({ transfer: 13, order: 3, unlisted: 1, way: 2 }));
    expect(sent).toBe(1);
  });
}

/** The buttons with a fill of their own that is the colour they stand on, by name. */
const lostInTheirGround = (box: Locator) =>
  box.getByRole("button").evaluateAll((buttons) => {
    const NONE = "rgba(0, 0, 0, 0)";
    const fill = (part: Element) => getComputedStyle(part).backgroundColor;
    const under = (part: Element | null): string => {
      if (part === null) return NONE;
      return fill(part) === NONE ? under(part.parentElement) : fill(part);
    };
    return buttons
      .filter((button) => fill(button) !== NONE && fill(button) === under(button.parentElement))
      .map((button) => button.getAttribute("aria-label") ?? button.textContent);
  });

for (const width of [1440, 390]) {
  test(`stands every button out from the row or card it is on, at ${String(width)} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openToSend(page);
    await expect(panel(page).getByRole("button", { name: /^Transfer Bonding glue to Karan/ })).toBeVisible();
    const shampoo = panel(page).getByRole("button", { name: /^Shampoo sachet/ });
    if ((await shampoo.getAttribute("aria-expanded")) === "false") await shampoo.click();
    await expect(
      panel(page).getByRole("button", { name: stockTransit.sendBackLabel("Shampoo sachet", WAREHOUSE) }),
    ).toBeVisible();
    await page.mouse.move(5, 5);
    expect(await lostInTheirGround(panel(page))).toEqual([]);
  });
}

test("offers a transfer to those who record at its ends alone, and Suppliers to those who may open it", async ({
  page,
}) => {
  const receive = panel(page).getByRole("button", { name: stockTransit.receiveLabel("Tape strips", "Rohit Sinha") });
  const back = panel(page).getByRole("button", { name: stockTransit.sendBackLabel("Tape strips", WAREHOUSE) });
  const suppliers = panel(page).getByRole("link", { name: copy.suppliers });
  const inTheirPlaces = (call: string) => call !== "GET /api/suppliers";
  for (const [places, received, sentBack] of [
    [["gurgaon"], 0, 0],
    [["rohit"], 1, 0],
    [["central"], 0, 1],
  ] as const) {
    await openToSend(page, {
      "GET /api/whoami": mayCall(inTheirPlaces),
      "GET /api/stock": json({ ...SHORT_STOCK, recordable_places: [...places] }),
    });
    await expect(itemRow(page, "Knot sealer")).toBeVisible();
    await expect(receive).toHaveCount(received);
    await expect(back).toHaveCount(sentBack);
    await expect(suppliers).toHaveCount(0);
  }
});

test("says an order not sent yet is a draft or approved, never due or late", async ({ page }) => {
  const ordered = TO_SEND.moves.find(({ order }) => order !== null);
  const order = ordered?.order ?? null;
  if (ordered === undefined || order === null) throw new Error("the fake has no order");
  const standing = (code: string, state: typeof order.state) => ({
    ...ordered,
    id: code,
    consumable_code: code,
    order: { ...order, state },
  });
  await openToSend(page, {
    "GET /api/stock/to-send": json({
      ...TO_SEND,
      moves: [standing("primer", "drafted"), standing("knot", "approved")],
    }),
  });
  const draft = itemRow(page, "Skin primer");
  await expect(draft).toContainText(`${copy.draft}Asha Menon`);
  await expect(itemRow(page, "Knot sealer")).toContainText(copy.approved);
  await expect(panel(page)).not.toContainText(/late|Due/);
});

test("says why a transfer could not be sent back", async ({ page }) => {
  await openToSend(page, {
    [`POST /api/stock/transfers/${LATE_TRANSFER}/send-back`]: fails(409, "transfer_settled"),
  });
  await panel(page)
    .getByRole("button", { name: stockTransit.sendBackLabel("Tape strips", WAREHOUSE) })
    .click();
  await yesNow(page).click();
  await expect(page.getByText(stockTransit.errors.transfer_settled).first()).toBeVisible();
});

test("asks before it sends a transfer back, once, and No sends nothing", async ({ page }) => {
  await openToSend(page, { [`POST /api/stock/transfers/${LATE_TRANSFER}/send-back`]: json(WITHOUT_LATE) });
  const words = stockTransit.sendBackLabel("Tape strips", WAREHOUSE);
  const back = panel(page).getByRole("button", { name: words });
  await back.click();
  const question = page.getByRole("dialog", { name: `${words}?` });
  await question.getByRole("button", { name: DISMISS.cancel }).click();
  await expect(question).toHaveCount(0);
  await expect(back).toBeFocused();
  const sent = await noThenYes(page, back, `${words}?`);
  await expect(page.getByRole("status").filter({ hasText: stockTransit.sentBack })).toBeVisible();
  expect(sent.map((request) => new URL(request.url()).pathname)).toEqual([
    `/api/stock/transfers/${LATE_TRANSFER}/send-back`,
  ]);
});

for (const width of [390, 1440]) {
  test(`says in view why one could not be sent back from a lower row, at ${String(width)} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await openToSend(page, { [`POST /api/stock/transfers/${TODAYS_TRANSFER}/send-back`]: (route) => route.abort() });
    const item = panel(page).getByRole("button", { name: /^Shampoo sachet/ });
    if ((await item.getAttribute("aria-expanded")) === "false") await item.click();
    const why = page.getByRole("alert");
    // A second press that fails alike says it again.
    for (let press = 0; press < 2; press += 1) {
      const back = panel(page).getByRole("button", { name: stockTransit.sendBackLabel("Shampoo sachet", WAREHOUSE) });
      await back.evaluate((button) => {
        button.scrollIntoView({ block: "end" });
      });
      await back.click();
      await yesNow(page).click();
      await expect(why).toContainText(stockTransit.errors.unconfirmed);
      await expect(why).toBeInViewport({ ratio: 1 });
      expect(await why.evaluate(isUncovered)).toBe(true);
      await page.getByRole("button", { name: DISMISS.cancel }).click();
    }
  });

  test(`tells one city's staff an order elsewhere is on order or to order, and no more, at ${String(width)} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await openToSend(page, {
      "GET /api/stock": json({ ...SHORT_STOCK, recordable_places: ["gurgaon", "karan"] }),
      "GET /api/stock/to-send": json(ONE_CITY),
      "GET /api/whoami": mayCall((call) => !/purchase-orders|suppliers/.test(call)),
    });
    await expect(panel(page)).toContainText(copy.counts({ transfer: 2, order: 2, unlisted: 1, way: 1 }));
    const folded = panel(page).locator('button[aria-expanded="false"]');
    for (let left = await folded.count(); left > 0; left -= 1) await folded.first().click();
    for (const words of [copy.keptBack.on_order, copy.keptBack.to_order, copy.unlisted])
      await expect(panel(page).getByText(words, { exact: true }).first()).toBeVisible();
    // No amount, nor how long a supplier takes; and what is there is said of their own stockroom alone.
    await expect(panel(page)).not.toContainText(/\b0 (sachets|packs|bottles)|takes/);
    await expect(panel(page).getByText(/ there, /)).toHaveCount(1);
    await expect(panel(page).getByRole("link")).toHaveCount(0);
    await expect(panel(page).getByRole("button", { name: /^(Transfer|Order|Receive) / })).toHaveCount(1);
    expect(await axeViolations(page)).toEqual([]);
  });
}

test("says a folded item has one on its way, late, where the column for it has given way", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openToSend(page);
  await panel(page)
    .getByRole("button", { name: /^Tape strips/ })
    .click();
  const said = itemRow(page, "Tape strips").getByText(copy.onWayOf(1, 2), { exact: true });
  await expect(said.filter({ visible: true })).toHaveCount(1);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(said.filter({ visible: true })).toHaveCount(1);
});

test("receives a transfer short, saying what was lost on the way, and why it was refused", async ({ page }) => {
  let tries = 0;
  const receiving = heldBack(json(WITHOUT_LATE));
  // A tape SKU of ten strips: what was sent whole is counted in as SKUs.
  const rolls = SHORT_STOCK.consumables.map((each) =>
    each.code === "tape" ? { ...each, sku: "roll", sku_size: 10 } : each,
  );
  await openToSend(page, {
    "GET /api/stock": json({ ...SHORT_STOCK, consumables: rolls }),
    [`POST /api/stock/transfers/${LATE_TRANSFER}/receive`]: (route) => {
      tries += 1;
      return tries === 1 ? fails(403, "not_permitted")(route) : receiving.reply(route);
    },
  });
  const what = stockTransit.receiveLabel("Tape strips", "Rohit Sinha");
  await panel(page).getByRole("button", { name: what }).click();
  const drawer = page.getByRole("dialog", { name: what });
  await expect(drawer).toContainText(stockTransit.sentFrom(WAREHOUSE));
  const arrived = drawer.getByLabel(stock.record.inUnit(stockTransit.arrived, "rolls"));
  await expect(arrived).toHaveValue("2");
  await arrived.fill("1");
  await expect(drawer).toContainText(stockTransit.short("1 roll"));
  await drawer.getByLabel(stockTransit.note).fill("Box dented.");
  expect(await axeViolations(page)).toEqual([]);
  await drawer.getByRole("button", { name: stockTransit.confirm }).click();
  // Asked first, by what is lost: No sends nothing.
  await expect(drawer.getByRole("heading", { name: stockTransit.lost("1 roll") })).toBeVisible();
  await drawer.getByRole("button", { name: DISMISS.cancel }).click();
  expect(tries).toBe(0);
  await drawer.getByRole("button", { name: stockTransit.confirm }).click();
  await yesNow(page).click();
  await expect(drawer.getByText(stockTransit.errors.not_permitted, { exact: true })).toBeVisible();
  await expect(drawer.getByLabel(stockTransit.note)).toHaveValue("Box dented.");

  const received = posted(page, `/${LATE_TRANSFER}/receive`);
  await yesNow(page).click();
  expect((await received).postDataJSON()).toEqual({ received: 10, note: "Box dented." });
  await expectSending(drawer);
  receiving.release();
  await expect(drawer).toHaveCount(0);
});

test("receives a transfer sent since the page's stock was read", async ({ page }) => {
  await openToSend(page, {
    "GET /api/stock": json(WITHOUT_LATE),
    [`POST /api/stock/transfers/${LATE_TRANSFER}/receive`]: json(WITHOUT_LATE),
  });
  const what = stockTransit.receiveLabel("Tape strips", "Rohit Sinha");
  await panel(page).getByRole("button", { name: what }).click();
  const drawer = page.getByRole("dialog", { name: what });
  await expect(drawer).toContainText(stockTransit.sentFrom(WAREHOUSE));
  const received = posted(page, `/${LATE_TRANSFER}/receive`);
  await drawer.getByRole("button", { name: stockTransit.confirm }).click();
  expect((await received).postDataJSON()).toEqual({ received: 20 });
  await expect(drawer).toHaveCount(0);
});

test("shows the list with no buttons to one who may only look", async ({ page }) => {
  await openToSend(page, { "GET /api/whoami": LOOKS_ONLY });
  await expect(itemRow(page, "Solvent")).toBeVisible();
  await expect(panel(page).getByRole("columnheader")).toHaveText(Object.values(copy.columns).slice(0, -1));
  await expect(panel(page).getByRole("link", { name: copy.openOrder })).toHaveCount(0);
  await expect(panel(page).getByRole("button", { name: stockTransit.receive })).toHaveCount(0);
});

test("stands the same to one who may only look: the fit's line in its place, what was sent on one line", async ({
  page,
}) => {
  const fit = panel(page).getByRole("listitem").filter({ hasText: copy.unmatched.no_profile });
  const sent = panel(page).getByText("Sent 5 days ago", { exact: true }).filter({ visible: true });
  const measured = async (extra: Parameters<typeof openToSend>[1]) => {
    await openToSend(page, extra);
    await expect(itemRow(page, "Solvent")).toBeVisible();
    const [line, way] = [await fit.boundingBox(), await sent.boundingBox()];
    return { top: line?.y, height: line?.height, sent: way?.height };
  };
  const linked = await measured({});
  await expect(fit.getByRole("link")).toHaveCount(1);
  expect(await measured({ "GET /api/whoami": LOOKS_ONLY })).toEqual(linked);
  await expect(fit.getByRole("link")).toHaveCount(0);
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

test("says when there is nothing to send, and still names the fits no hair patch is known for", async ({ page }) => {
  await openToSend(page, {
    "GET /api/stock/to-send": json({ ...NOTHING_TO_SEND, unmatched: TO_SEND.unmatched }),
  });
  await expect(panel(page)).toContainText(copy.none(28));
  await expect(panel(page).getByRole("link", { name: copy.unmatched.no_profile })).toBeVisible();
});

test("offers a list that did not load again, the tab's count with it", async ({ page }) => {
  let down = true;
  await openToSend(page, {
    "GET /api/stock/to-send": (route) => (down ? fails(503, "unavailable") : json(TO_SEND))(route),
  });
  const again = panel(page).getByRole("button", { name: states.retry });
  await expect(again).toBeVisible();
  await expect(viewTabs(page).getByRole("link", { name: stock.views.names["to-send"] })).toHaveText(
    stock.views.names["to-send"],
  );
  down = false;
  await again.click();
  await expect(itemRow(page, "Solvent")).toBeVisible();
  await expect(viewTabs(page).getByRole("link", { name: stock.views.names["to-send"] })).toContainText("17");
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
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.setViewportSize({ width, height: 900 });
    await openToSend(page);
    await expect(panel(page).getByRole("table")).toHaveCount(0);
    const cards = panel(page).getByRole("list", { name: "Bonding glue" }).getByRole("listitem");
    await expect(cards).toHaveCount(4);
    await expect(cards.first()).toContainText(copy.asked("transfer", "1 bottle"));
    // The open item's tinted row and its first card stand as far apart as the card does from the panel's side, once the
    // cards have come down from under it.
    const room = () =>
      cards.first().evaluate((card) => {
        const list = card.closest("ul");
        const held = list?.closest("li");
        const row = held?.previousElementSibling;
        if (!list || !held || !row) throw new Error("no row over the cards");
        const own = card.getBoundingClientRect();
        return [
          own.top - row.getBoundingClientRect().bottom,
          own.left - list.getBoundingClientRect().left,
          getComputedStyle(held).animationDuration,
        ];
      });
    await expect.poll(room).toEqual([16, 16, "0.24s"]);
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

test("sets every item's name at one edge, whether it opens or not, with and without boxes to choose", async ({
  page,
}) => {
  const edge = (name: string) =>
    panel(page)
      .getByText(name, { exact: true })
      .first()
      .evaluate((found) => {
        const words = document.createRange();
        words.selectNodeContents(found);
        return Math.round(words.getBoundingClientRect().left);
      });
  await openToSend(page);
  expect(await edge("Solvent")).toBe(await edge("Bonding glue"));
  await openToSend(page, { "GET /api/whoami": LOOKS_ONLY });
  await expect(panel(page).getByRole("checkbox")).toHaveCount(0);
  expect(await edge("Solvent")).toBe(await edge("Bonding glue"));
});
