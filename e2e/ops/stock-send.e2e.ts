// Sending and ordering from Stock's "To send" (docs/decisions/0451-what-to-send-or-order.md): the drawer filled in, one
// at a time or several together; and one refused, as somebody else sent it or its place ran out meanwhile.

import type { Page, Request, Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { fails, json, type Answers, type OpsReply } from "./fixtures.ts";
import { BOOK } from "./purchasing-fixtures.ts";
import { expectSending, heldBack } from "./form-drawer.ts";
import { move as aMove, openToSend, orderFrom, SALON, short, SHORT_STOCK, TO_SEND } from "./stock-to-send-fixtures.ts";
import { purchasing } from "../../apps/ops/src/content/purchasing.ts";
import { stockToSend as copy } from "../../apps/ops/src/content/stock-to-send.ts";
import { stock } from "../../apps/ops/src/content/stock.ts";
import { stockLabels } from "../../apps/ops/src/content/stock-labels.ts";
import { DISMISS, tables } from "../../packages/ui/words.ts";
import { yesNow } from "./question.ts";

type Reply = OpsReply<"/api/stock/to-send">;
type Move = Reply["moves"][number];

const SACHETS = { unit: "sachet", sku: "sachet", sku_size: 1 };
const READ_AGAIN = "2027-09-21T06:40:00.000Z";
const WAREHOUSE = { id: "central", name: "National warehouse" };
const TRANSFER = "POST /api/stock/transfers";
const ORDER = "POST /api/purchase-orders";

/** Words with a day in them as the page says them, its clock being in the list's own year: 2027 is left unsaid. */
const inItsYear = (words: string): string => words.replace(/\s2027/, "");

const panel = (page: Page) => page.getByRole("region", { name: copy.title });
const drawer = (page: Page) => page.getByRole("dialog");
const press = (page: Page, words: string) => drawer(page).getByRole("button", { name: words, exact: true }).click();
/** Presses what sends, and says Yes to what it asks. */
const send = async (page: Page, words: string) => {
  await press(page, words);
  await yesNow(page).click();
};
const act = (page: Page, label: string) => panel(page).getByRole("button", { name: label }).click();
const tick = (page: Page, name: string) =>
  panel(page)
    .getByRole("checkbox", { name: tables.choose(name), exact: true })
    .click();

/** The bodies sent to a path, in order. */
function bodies(page: Page, path: string): unknown[] {
  const sent: unknown[] = [];
  page.on("request", (request: Request) => {
    if (request.method() === "POST" && request.url().endsWith(path)) sent.push(request.postDataJSON());
  });
  return sent;
}

/** Stock opened on a list that reads as `after` gives it once anything was written, or tried. */
async function openThen(page: Page, after: (moves: readonly Move[]) => readonly Move[], extra: Answers = {}) {
  let tried = false;
  const trying = (reply: Answers[keyof Answers]) => (route: Parameters<NonNullable<typeof reply>>[0]) => {
    tried = true;
    return reply?.(route) ?? Promise.resolve();
  };
  const { [TRANSFER]: transfer = json(SHORT_STOCK), [ORDER]: order = json(BOOK), ...rest } = extra;
  await openToSend(page, {
    ...rest,
    "GET /api/stock/to-send": (route) =>
      json(tried ? { ...TO_SEND, read_at: READ_AGAIN, moves: [...after(TO_SEND.moves)] } : TO_SEND)(route),
    [TRANSFER]: trying(transfer),
    [ORDER]: trying(order),
  });
}

const isKarans = (move: Move) => move.consumable_code === "glue" && move.to?.id === "karan";
const sentBy = (move: Move, by: string): Move => ({
  ...move,
  there: null,
  sent: { transfer_id: "e2e00000-0000-4000-8000-0000000000d9", at: "2027-09-21T06:35:00.000Z", by },
});
const TO_KARAN = copy.transferLabel("Bonding glue", "Karan Vohra");

test("sends a transfer as it is filled in, once however it is pressed, and its row then says so", async ({ page }) => {
  const sent = bodies(page, "/api/stock/transfers");
  await openThen(page, (moves) =>
    moves.map((move) => (isKarans(move) ? sentBy(move, "neha.kapoor@example.com") : move)),
  );
  await act(page, TO_KARAN);
  const open = drawer(page);
  await expect(open).toContainText(copy.drawer.titles.transfer);
  await expect(open.getByRole("heading", { level: 3 })).toHaveText(
    copy.drawer.ends("Gurgaon stockroom", "Karan Vohra") + copy.today,
  );
  await expect(open).toContainText("Karan Vohra has 10 of 90 ml needed");
  await expect(open.getByRole("textbox")).toHaveValue("1");
  expect(await axeViolations(page)).toEqual([]);
  await open.getByRole("button", { name: copy.drawer.send.transfer, exact: true }).dblclick();
  expect(sent).toEqual([]);
  await yesNow(page).dblclick();
  await expect(open).toHaveCount(0);
  await expect(page.getByText(copy.drawer.done({ transfer: 1, order: 0 }))).toBeVisible();
  // A kit's parcel is on its way until its technician scans it in.
  const body = { consumable_code: "glue", quantity: 100, from: "gurgaon", to: "karan", wait_for_scan: true };
  expect(sent).toEqual([{ ...body, listed_at: TO_SEND.read_at, sent_with: 0 }]);
  const row = panel(page).getByRole("row").filter({ hasText: "Karan Vohra" });
  await expect(row).toContainText(copy.sentToday);
  await expect(row).toContainText("Neha Kapoor");
  await expect(panel(page).getByRole("button", { name: TO_KARAN })).toHaveCount(0);
  await expect(panel(page).getByRole("heading", { name: copy.title })).toBeFocused();
});

test("asks by the amount before it sends, and No or a box changed sends nothing", async ({ page }) => {
  const sent = bodies(page, "/api/stock/transfers");
  await openThen(page, (moves) => moves);
  await act(page, TO_KARAN);
  const question = drawer(page).getByRole("heading", { name: `${copy.asked("transfer", "1 bottle")}?` });
  await press(page, copy.drawer.send.transfer);
  await expect(question).toBeVisible();
  await press(page, DISMISS.cancel);
  await expect(question).toHaveCount(0);
  await expect(drawer(page).getByRole("textbox")).toHaveValue("1");
  await press(page, copy.drawer.send.transfer);
  await drawer(page).getByRole("textbox").fill("2");
  await expect(question).toHaveCount(0);
  expect(sent).toEqual([]);
});

test("stays open while it sends, with nothing in it to press", async ({ page }) => {
  const sending = heldBack(json(SHORT_STOCK));
  await openThen(page, (moves) => moves, { "POST /api/stock/transfers": sending.reply });
  await act(page, TO_KARAN);
  await send(page, copy.drawer.send.transfer);
  await expectSending(drawer(page));
  sending.release();
  await expect(drawer(page)).toHaveCount(0);
});

test("sends another amount from another place", async ({ page }) => {
  const sent = bodies(page, "/api/stock/transfers");
  await openThen(page, (moves) => moves);
  await act(page, TO_KARAN);
  const from = drawer(page).getByRole("combobox", { name: copy.columns.from });
  await expect(from.getByRole("option")).toHaveText([
    copy.drawer.source("National warehouse", "18 bottles"),
    copy.drawer.source("Gurgaon stockroom", "2 bottles"),
  ]);
  await from.selectOption("central");
  await drawer(page).getByRole("textbox").fill("");
  await press(page, copy.drawer.send.transfer);
  await expect(drawer(page).getByRole("textbox")).toBeFocused();
  expect(sent).toEqual([]);
  await drawer(page).getByRole("textbox").fill("3");
  await send(page, copy.drawer.send.transfer);
  await expect(drawer(page)).toHaveCount(0);
  expect(sent).toMatchObject([{ quantity: 300, from: "central", to: "karan" }]);
});

const patchUnit = (code: string, expires_on: string, kept = false) => ({
  code,
  lot_code: "HS-1",
  expires_on,
  labelled_at: "2027-09-01T06:00:00.000Z",
  kept,
});
const PIECES: OpsReply<"/api/stock/units"> = {
  place_id: "central",
  items: [
    {
      consumable_code: "active",
      units: [
        patchUnit("MM-ACT-0000004-D", "2029-01-31"),
        patchUnit("MM-ACT-0000003-C", "2028-01-31"),
        patchUnit("MM-ACT-0000002-B", "2027-12-31"),
        patchUnit("MM-ACT-0000001-A", "2027-10-31", true),
      ],
      unlabelled: 0,
    },
  ],
  max_labelled: 500,
};
const PATCH_UNITS = json(PIECES);
const openPatch = async (page: Page, replies = {}) => {
  await openThen(page, (moves) => moves, { "GET /api/stock/units": PATCH_UNITS, ...replies });
  await panel(page)
    .getByRole("button", { name: /^Transfer Mane Man Active · 7/ })
    .click();
};
const chosen = (page: Page) => drawer(page).getByRole("listitem");
const howMany = (page: Page) => drawer(page).getByRole("textbox", { name: /pieces$/ });
const scan = async (page: Page, label: string) => {
  await drawer(page).getByRole("textbox", { name: stockLabels.scan.label, exact: true }).fill(label);
  await press(page, stockLabels.scan.add);
};

test("sends a hair patch's pieces by their labels, those soonest to expire and none kept", async ({ page }) => {
  const sent = bodies(page, "/api/stock/transfers");
  await openPatch(page);
  await expect(chosen(page)).toHaveText([/^MM-ACT-0000002-B/, /^MM-ACT-0000003-C/]);
  await send(page, copy.drawer.send.transfer);
  await expect(drawer(page)).toHaveCount(0);
  expect(sent).toMatchObject([{ quantity: 2, to: "delhi", units: ["MM-ACT-0000002-B", "MM-ACT-0000003-C"] }]);
  expect(sent[0]).not.toHaveProperty("wait_for_scan");
});

test("takes a piece off and adds another, the number and the labels always the same", async ({ page }) => {
  const sent = bodies(page, "/api/stock/transfers");
  await openPatch(page);
  await expect(howMany(page)).toHaveValue("2");
  await press(page, stockLabels.removeLabel("MM-ACT-0000002-B"));
  await expect(chosen(page)).toHaveText([/^MM-ACT-0000003-C/]);
  await expect(howMany(page)).toHaveValue("1");
  await press(page, stockLabels.removeLabel("MM-ACT-0000003-C"));
  await expect(chosen(page)).toHaveCount(0);
  await press(page, copy.drawer.send.transfer);
  await expect(howMany(page)).toBeFocused();
  expect(sent).toEqual([]);
  await howMany(page).fill("3");
  await expect(chosen(page)).toHaveCount(3);
  await press(page, stockLabels.removeLabel("MM-ACT-0000002-B"));
  await press(page, stockLabels.removeLabel("MM-ACT-0000003-C"));
  await scan(page, "MM-ACT-0000002-B");
  await expect(chosen(page)).toHaveText([/^MM-ACT-0000004-D/, /^MM-ACT-0000002-B/]);
  await expect(howMany(page)).toHaveValue("2");
  await send(page, copy.drawer.send.transfer);
  await expect(drawer(page)).toHaveCount(0);
  expect(sent).toMatchObject([{ quantity: 2, units: ["MM-ACT-0000004-D", "MM-ACT-0000002-B"] }]);
});

test("keeps the pieces chosen, with why, where one is not there", async ({ page }) => {
  await openPatch(page, { "POST /api/stock/transfers": fails(400, "invalid_request", ["units"]) });
  await scan(page, "MM-ACT-0000009-J");
  await send(page, copy.drawer.send.transfer);
  await expect(drawer(page)).toContainText(stock.errors.units);
  await expect(chosen(page)).toHaveCount(3);
  await expect(howMany(page)).toHaveValue("3");
});

/** The warehouse's pieces, those `gone` left out once anything was sent, or tried. */
function piecesThen(gone: () => readonly string[]): OpsReply<"/api/stock/units"> {
  const [active] = PIECES.items;
  const units = active?.units.filter(({ code }) => !gone().includes(code)) ?? [];
  return { ...PIECES, items: [{ consumable_code: "active", units, unlabelled: 0 }] };
}

test("says a piece picked has gone meanwhile, and sends the next in its place", async ({ page }) => {
  const sent = bodies(page, "/api/stock/transfers");
  const taken = ["MM-ACT-0000002-B"];
  const has = () => (sent.length > 0 ? taken : []);
  await openPatch(page, {
    "GET /api/stock/units": (route: Route) => json(piecesThen(has))(route),
    [TRANSFER]: (route: Route) =>
      (sent.length === 1 ? fails(400, "invalid_request", ["units"]) : json(SHORT_STOCK))(route),
  });
  await send(page, copy.drawer.send.transfer);
  await expect(drawer(page).getByRole("alert")).toHaveText(copy.pieceGone(taken, ["MM-ACT-0000004-D"]));
  await expect(chosen(page)).toHaveText([/^MM-ACT-0000003-C/, /^MM-ACT-0000004-D/]);
  await expect(howMany(page)).toHaveValue("2");
  await send(page, copy.drawer.send.transfer);
  await expect(drawer(page)).toHaveCount(0);
  expect(sent[1]).toMatchObject({ quantity: 2, units: ["MM-ACT-0000003-C", "MM-ACT-0000004-D"] });
});

test("never offers the second of two lines the piece the first has sent", async ({ page }) => {
  const sent = bodies(page, "/api/stock/transfers");
  const gone = () => (sent.length > 0 ? ["MM-ACT-0000002-B"] : []);
  const [patch] = TO_SEND.moves.filter((move) => move.consumable_code === "active");
  if (patch === undefined) throw new Error("the fake has no hair patch to send");
  const one = { ...patch, id: "one", amount: 1 };
  const two = { ...patch, id: "two", amount: 1, to: { id: "gurgaon", name: "Gurgaon stockroom" } };
  let first = true;
  await openToSend(page, {
    "GET /api/stock/units": (route: Route) => json(piecesThen(gone))(route),
    "GET /api/stock/to-send": (route) => {
      const again = sent.length > 0;
      const reply = { ...TO_SEND, read_at: again ? READ_AGAIN : TO_SEND.read_at, moves: again ? [two] : [one, two] };
      return json(reply)(route);
    },
    [TRANSFER]: (route) => {
      const refuses = first && (route.request().postDataJSON() as { to: string }).to === "gurgaon";
      if (refuses) first = false;
      return (refuses ? fails(409, "already_sent") : json(SHORT_STOCK))(route);
    },
  });
  await tick(page, "Mane Man Active · 7 × 5 in · #1B · 0% grey · 120% density");
  await act(page, copy.chosen({ transfer: 2, order: 0 }));
  await send(page, copy.drawer.send.transfer);
  await expect(drawer(page).getByRole("alert")).toHaveText(copy.already_sent);
  await expect(chosen(page)).toHaveText([/^MM-ACT-0000003-C/]);
  await send(page, copy.drawer.send.transfer);
  await expect(drawer(page)).toHaveCount(0);
  expect(sent).toMatchObject([
    { to: "delhi", units: ["MM-ACT-0000002-B"] },
    { to: "gurgaon", units: ["MM-ACT-0000003-C"] },
    { to: "gurgaon", units: ["MM-ACT-0000003-C"] },
  ]);
});

test("orders what no place has, saying when the supplier takes too long", async ({ page }) => {
  const sent = bodies(page, "/api/purchase-orders");
  await openThen(page, (moves) => moves.filter((move) => move.consumable_code !== "active8"));
  await panel(page)
    .getByRole("button", { name: /^Order Mane Man Active · 8/ })
    .click();
  const open = drawer(page);
  await expect(open).toContainText(copy.drawer.titles.order);
  await expect(open).toContainText(copy.drawer.forPlace("Gurgaon stockroom"));
  await expect(open).toContainText(inItsYear(copy.drawer.tooLate(21, "2027-10-07")));
  await send(page, copy.drawer.send.order);
  await expect(page.getByText(copy.drawer.done({ transfer: 0, order: 1 }))).toBeVisible();
  expect(sent).toEqual([
    {
      supplier_id: "hair",
      lines: [{ consumable_code: "active8", quantity: 1 }],
      expected_on: null,
      note: null,
      delivery_place_id: "gurgaon",
      listed_at: TO_SEND.read_at,
      sent_with: 0,
    },
  ]);
});

test("sends several at once by parcel: one whose place ran out stays, now from the next, and the rest go", async ({
  page,
}) => {
  const transfers = bodies(page, "/api/stock/transfers");
  const orders = bodies(page, "/api/purchase-orders");
  const chosen = (move: Move) => ["solvent", "conditioner"].includes(move.consumable_code);
  let first = true;
  await openThen(
    page,
    (moves) =>
      moves
        .filter((move) => !chosen(move))
        .map((move) => (isKarans(move) ? { ...move, id: "next", from: WAREHOUSE, there: 1800 } : move)),
    {
      [TRANSFER]: (route) => {
        const glue =
          first && (route.request().postDataJSON() as { consumable_code: string }).consumable_code === "glue";
        if (glue) first = false;
        return glue ? fails(400, "invalid_request", ["quantity.held"])(route) : json(SHORT_STOCK)(route);
      },
    },
  );
  await tick(page, copy.drawer.ends("Bonding glue", "Karan Vohra"));
  await expect(
    panel(page).getByRole("checkbox", { name: tables.choose("Bonding glue"), exact: true }),
  ).toHaveJSProperty("indeterminate", true);
  await tick(page, copy.drawer.ends("Solvent", "Rohit Sinha"));
  await tick(page, copy.drawer.ends("Conditioner sachet", "Gurgaon stockroom"));
  await act(page, copy.chosen({ transfer: 2, order: 1 }));
  await expect(drawer(page)).toContainText(copy.drawer.titles.both);
  await expect(drawer(page).getByRole("group", { name: /./ }).getByRole("heading", { level: 3 })).toHaveCount(3);
  await expect(drawer(page).getByRole("combobox")).toHaveCount(0);
  await send(page, copy.drawer.send.both);
  await expect(drawer(page).getByRole("alert")).toHaveText(copy.ranOut("Gurgaon stockroom", "National warehouse"));
  await expect(page.getByText(copy.drawer.done({ transfer: 1, order: 1 }))).toBeAttached();
  await expect(drawer(page).getByRole("heading", { level: 3 })).toHaveCount(1);
  await expect(drawer(page).getByRole("combobox", { name: copy.columns.from })).toHaveValue("central");
  await send(page, copy.drawer.send.transfer);
  await expect(drawer(page)).toHaveCount(0);
  expect(transfers).toHaveLength(3);
  expect(transfers[2]).toMatchObject({ consumable_code: "glue", from: "central", listed_at: READ_AGAIN });
  expect(orders).toHaveLength(1);
});

/** How far each refusal stands from the words before it and from its own item's name beneath, in px. */
const refusalGaps = (page: Page) =>
  drawer(page)
    .getByRole("alert")
    .evaluateAll((alerts) =>
      alerts.map((alert) => {
        const boxOf = (node: Node) => {
          const range = document.createRange();
          range.selectNodeContents(node);
          return range.getBoundingClientRect();
        };
        const said = [...(alert.closest('[role="group"]')?.querySelectorAll("div, span, p, h3") ?? [])]
          .flatMap((each) => [...each.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE))
          .filter((node) => !alert.contains(node) && node.textContent?.trim() !== "")
          .map(boxOf);
        const { top, bottom } = boxOf(alert);
        return {
          above: top - Math.max(...said.filter((box) => box.bottom <= top + 1).map((box) => box.bottom)),
          below: Math.min(...said.filter((box) => box.top >= bottom - 1).map((box) => box.top)) - bottom,
        };
      }),
    );

/** One item two cities are short of, and another, all from one supplier to the warehouse. */
const FOR_TWO_CITIES = ["Gurgaon", "Delhi"]
  .map((city) => orderOf("conditioner", city, 100, short(4, 24, city)))
  .concat(orderOf("shampoo", "Delhi", 50, short(2, 14, "Delhi")));

function orderOf(code: string, id: string, amount: number, need: Move["need"]): Move {
  return { ...aMove(code, "central", amount, "2027-09-22", orderFrom(SALON, 7, need)), id: `${code}/${id}` };
}

test("orders an item two cities are short of as one line, and without a line taken off", async ({ page }) => {
  const orders = bodies(page, "/api/purchase-orders");
  const moves = FOR_TWO_CITIES;
  const line = (consumable_code: string, quantity: number) => ({ consumable_code, quantity });
  await openToSend(page, {
    "GET /api/stock/to-send": json({ ...TO_SEND, moves }),
    [ORDER]: (route) =>
      (orders.length === 1 ? fails(400, "invalid_request", ["lines.1.unit_price"]) : json(BOOK))(route),
  });
  await panel(page).getByRole("checkbox", { name: tables.chooseAll }).click();
  await act(page, copy.chosen({ transfer: 0, order: 3 }));
  await expect(drawer(page).getByRole("heading", { level: 3 })).toHaveCount(1);
  // The two of one item say which city each is for, in words and to a screen reader; the one alone does not.
  for (const { need } of moves.slice(0, 2)) {
    const city = need?.city ?? "";
    await expect(drawer(page)).toContainText(copy.has(need ?? { has: 0, uses: 0 }, city, SACHETS));
    await expect(
      drawer(page).getByRole("textbox", { name: copy.drawer.howMany(`Conditioner sachet, ${city}`, "sachets") }),
    ).toHaveCount(1);
    await expect(
      drawer(page).getByRole("button", { name: stockLabels.removeLabel(`Conditioner sachet, ${city}`) }),
    ).toHaveCount(1);
  }
  await expect(drawer(page)).not.toContainText(copy.has({ has: 2, uses: 14 }, "Delhi", SACHETS));
  await send(page, copy.drawer.send.order);
  // Only the item refused says why, though it is the third line of the drawer.
  await expect(drawer(page).getByRole("alert")).toHaveText(copy.unpriced);
  // It reads as its own item's, not the one before it.
  const [gaps] = await refusalGaps(page);
  expect(gaps?.above).toBeGreaterThanOrEqual(2 * (gaps?.below ?? Infinity));
  expect(orders).toMatchObject([{ lines: [line("conditioner", 200), line("shampoo", 50)] }]);
  await press(page, stockLabels.removeLabel("Shampoo sachet"));
  await expect(drawer(page).getByRole("alert")).toHaveCount(0);
  await expect(drawer(page).getByRole("textbox")).toHaveCount(2);
  await send(page, copy.drawer.send.order);
  await expect(drawer(page)).toHaveCount(0);
  expect(orders[1]).toMatchObject({ lines: [line("conditioner", 200)] });
});

test("takes a line off by its bin while there are two or more, the last of an order taking the order", async ({
  page,
}) => {
  await openThen(page, (moves) => moves);
  await tick(page, copy.drawer.ends("Solvent", "Rohit Sinha"));
  await tick(page, copy.drawer.ends("Conditioner sachet", "Gurgaon stockroom"));
  await act(page, copy.chosen({ transfer: 1, order: 1 }));
  await expect(drawer(page)).toContainText(copy.drawer.titles.both);
  await press(page, stockLabels.removeLabel("Conditioner sachet"));
  await expect(drawer(page).getByRole("heading", { level: 3 })).toHaveCount(1);
  await expect(drawer(page).getByRole("button", { name: copy.drawer.send.transfer, exact: true })).toBeEnabled();
  await expect(drawer(page).getByRole("button", { name: /^Remove/ })).toHaveCount(0);
  // The keyboard stays in the drawer.
  await expect.poll(() => drawer(page).evaluate((open) => open.contains(document.activeElement))).toBe(true);
  // A line taken off is not lost to a press beside the drawer.
  await page.mouse.click(4, 400);
  await expect(drawer(page).getByRole("heading", { level: 3 })).toHaveCount(1);
});

for (const width of [390, 1440]) {
  test(`brings a refusal into view, wherever it is said, at ${String(width)} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 500 });
    let reached = true;
    const many = TO_SEND.moves.filter(
      ({ consumable_code, there }) => there !== null && !["active", "signature"].includes(consumable_code),
    );
    await openToSend(page, {
      "GET /api/stock/to-send": json({ ...TO_SEND, moves: many }),
      [TRANSFER]: (route) => (reached ? fails(400, "invalid_request", ["consumable_code"])(route) : route.abort()),
    });
    if (width === 390) {
      // On a phone one is sent at a time.
      await act(page, TO_KARAN);
    } else {
      await panel(page).getByRole("checkbox", { name: tables.chooseAll }).click();
      await act(page, copy.chosen({ transfer: many.length, order: 0 }));
    }
    const refusals = drawer(page).getByRole("alert");
    await send(page, copy.drawer.send.transfer);
    await expect(refusals.first()).toBeInViewport({ ratio: 1 });
    reached = false;
    await send(page, copy.drawer.send.transfer);
    await expect(refusals).toHaveText(stock.errors.unconfirmed);
    await expect(refusals).toBeInViewport({ ratio: 1 });
  });
}

test("says who sent it first and when, and has nothing left to send", async ({ page }) => {
  await openThen(
    page,
    (moves) => moves.map((move) => (isKarans(move) ? sentBy(move, "asha.menon@example.com") : move)),
    {
      [TRANSFER]: fails(409, "already_sent"),
    },
  );
  await act(page, TO_KARAN);
  await send(page, copy.drawer.send.transfer);
  await expect(drawer(page).getByRole("alert")).toHaveText(
    inItsYear(copy.sentBefore("transfer", "Asha Menon", "2027-09-21", "12:05 pm")),
  );
  await expect(drawer(page).getByRole("textbox")).toHaveCount(0);
  await expect(drawer(page).getByRole("button", { name: copy.drawer.send.transfer, exact: true })).toHaveCount(0);
  await press(page, DISMISS.cancel);
  await expect(panel(page).getByRole("row").filter({ hasText: "Karan Vohra" })).toContainText("Asha Menon");
});

test("keeps all it holds when the API is out of reach, or refuses an order's place", async ({ page }) => {
  await openThen(page, (moves) => moves, {
    [TRANSFER]: (route) => route.abort(),
    [ORDER]: fails(400, "invalid_request", ["delivery_place_id"]),
  });
  await act(page, TO_KARAN);
  await send(page, copy.drawer.send.transfer);
  await expect(drawer(page).getByRole("alert")).toHaveText(stock.errors.unconfirmed);
  await expect(drawer(page).getByRole("textbox")).toHaveValue("1");
  await press(page, DISMISS.cancel);
  await act(page, copy.orderLabel("Conditioner sachet", "Example Salon Supplies"));
  await send(page, copy.drawer.send.order);
  await expect(drawer(page).getByRole("alert")).toHaveText(purchasing.draft.noAddress("Gurgaon stockroom"));
});

test("asks where to send what its city has nowhere for", async ({ page }) => {
  const sent = bodies(page, "/api/stock/transfers");
  const homeless = TO_SEND.moves.filter(isKarans).map((move) => ({ ...move, to: null }));
  await openToSend(page, {
    "GET /api/stock/to-send": json({ ...TO_SEND, moves: homeless }),
    [TRANSFER]: json(SHORT_STOCK),
  });
  await act(page, copy.transferLabel("Bonding glue", copy.nobody));
  const send = drawer(page).getByRole("button", { name: copy.drawer.send.transfer, exact: true });
  await send.click();
  await expect(drawer(page).getByRole("combobox", { name: copy.columns.to })).toBeFocused();
  expect(sent).toEqual([]);
  // Named by where it leaves alone, until where it goes is chosen.
  const parcel = drawer(page).getByRole("heading", { level: 3 }).locator("span").first();
  await expect(parcel).toHaveText("Gurgaon stockroom");
  await drawer(page).getByRole("combobox", { name: copy.columns.to }).selectOption("vivek");
  await expect(parcel).toHaveText(copy.drawer.ends("Gurgaon stockroom", "Vivek Arora"));
  await send.click();
  await yesNow(page).click();
  await expect(drawer(page)).toHaveCount(0);
  expect(sent).toMatchObject([{ to: "vivek", wait_for_scan: true }]);
});

test("opens the same drawer from a card on a phone, all of it inside the screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openThen(page, (moves) => moves);
  await expect(panel(page).getByRole("checkbox")).toHaveCount(0);
  await act(page, TO_KARAN);
  await expect(drawer(page).getByRole("textbox")).toHaveValue("1");
  const past = await drawer(page).evaluate((open) =>
    [...open.querySelectorAll("h3, span, input, select, button")]
      .filter((part) => part.getBoundingClientRect().right > innerWidth)
      .map((part) => part.outerHTML),
  );
  expect(past).toEqual([]);
  expect(await axeViolations(page)).toEqual([]);
});
