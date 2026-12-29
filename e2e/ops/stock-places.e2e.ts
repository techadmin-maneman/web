// Stock › Places (docs/decisions/0155-the-stock-place-tree.md): what each place holds, how what it keeps stands and when
// it was last counted; the closed ones folded beneath; and the keyboard back on a place's row as its drawer closes.
// Every place and number here is made up.

import type { Page } from "@playwright/test";
import { CLOSE } from "../../packages/ui/words.ts";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { changedBy, json, STOCK, type Answers, type OpsReply } from "./fixtures.ts";
import { expectTableFits } from "./table-fits.ts";
import { open, ROOM, showView, withRoom } from "./stock-fixtures.ts";
import { stock } from "../../apps/ops/src/content/stock.ts";
import { stockPlaces } from "../../apps/ops/src/content/stock-places.ts";

const NAME = "Gurgaon stockroom";
const roomClosed = {
  ...withRoom,
  places: withRoom.places.map((each) => (each.id === ROOM ? { ...each, active: false } : each)),
} satisfies OpsReply<"/api/stock">;

async function openPlaces(page: Page, extra: Answers = {}) {
  await open(page, extra);
  await showView(page, stock.views.names.places);
  return page.getByRole("region", { name: stockPlaces.title });
}

const rowOf = (page: Page, name: string) =>
  page.getByRole("row").filter({ has: page.getByRole("button", { name: stockPlaces.open(name) }) });
const fold = (page: Page) => page.locator("summary").filter({ hasText: stockPlaces.closed });

test("says how each place stands, what it holds and when it was last counted", async ({ page }) => {
  await openPlaces(page, { "GET /api/stock": json(withRoom) });
  const warehouse = rowOf(page, "National warehouse").getByRole("cell");
  await expect(warehouse.nth(2)).toHaveText("1");
  await expect(warehouse.nth(3)).toContainText(stock.standing([{ word: stock.belowZero, count: 1 }]));
  await expect(warehouse.last()).toHaveText("20 Sep");
  const imran = rowOf(page, "Imran Qureshi").getByRole("cell");
  await expect(imran.nth(2)).toHaveText("2");
  await expect(imran.nth(3)).toContainText(stock.standing([{ word: stock.low, count: 1 }]));
  await expect(imran.last()).toHaveText(stock.neverCounted);
  expect(await axeViolations(page)).toEqual([]);
});

test("keeps each place's words inside their columns on a narrow laptop", async ({ page }) => {
  const places = await openPlaces(page, { "GET /api/stock": json(withRoom) });
  await expectTableFits(page, places.getByRole("table").first(), { to: 1024, inset: true });
  // A name set in by how deep its place sits stays in its column, and the keyboard's ring with it.
  const past = await page
    .locator('th[scope="row"] button')
    .evaluateAll((all) =>
      all.map((name) => name.getBoundingClientRect().right - (name.closest("th")?.getBoundingClientRect().right ?? 0)),
    );
  expect(past.length).toBeGreaterThan(1);
  expect(Math.max(...past)).toBeLessThanOrEqual(0);
});

test("folds the closed places beneath those in use, how many in the fold's head", async ({ page }) => {
  const places = await openPlaces(page, { "GET /api/stock": json(roomClosed) });
  await expect(places.getByRole("button", { name: stockPlaces.open(NAME) })).toHaveCount(0);
  // The stockroom, and the kit of a technician who has left.
  await expect(fold(page)).toContainText("2");
  await expect(rowOf(page, NAME)).toBeHidden();
  await fold(page).click();
  await expect(rowOf(page, NAME)).toBeVisible();
  await expect(rowOf(page, "Sameer Bhatt")).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

test("gives the keyboard back to a place's row as its drawer closes, or to the fold it went into", async ({ page }) => {
  const closing = changedBy(withRoom, roomClosed);
  const places = await openPlaces(page, {
    "GET /api/stock": closing.read,
    [`POST /api/stock/places/${ROOM}`]: closing.write,
  });
  const opener = places.getByRole("button", { name: stockPlaces.open(NAME) });
  const drawer = page.getByRole("dialog", { name: NAME });
  await opener.click();
  await drawer.getByRole("button", { name: CLOSE, exact: true }).click();
  await expect(drawer).toBeHidden();
  await expect(opener).toBeFocused();

  await opener.click();
  await drawer.getByRole("button", { name: stockPlaces.closing.label(NAME) }).click();
  await drawer.getByRole("button", { name: stockPlaces.closing.confirm, exact: true }).click();
  await expect(drawer.getByRole("button", { name: stockPlaces.change.open })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(fold(page)).toBeFocused();
});

test("lists the places on a phone as rows, each opening its record", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, { "GET /api/stock": json(STOCK) });
  await page.goto("/stock/places");
  const places = page.getByRole("region", { name: stockPlaces.title });
  const imran = places.getByRole("button", { name: /Imran Qureshi/ });
  await expect(imran).toContainText(stock.items(2));
  await expect(imran).toContainText(stock.phone.notCounted);
  await expect(imran).toContainText(stock.standing([{ word: stock.low, count: 1 }]));
  await imran.click();
  await expect(page.getByRole("dialog", { name: "Imran Qureshi" })).toBeVisible();
});

// A stockroom's line, set in two steps under its hub, ran on into how it stands: "Counted2 low".
test("keeps a phone row's line clear of how the place stands, however deep it is set in", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const name = "Faridabad stockroom";
  const [room] = withRoom.places.filter((each) => each.id === ROOM);
  const [held] = withRoom.holdings;
  const places = [
    ...STOCK.places,
    { ...room, id: "hub-north", kind: "hub" as const, name: "North hub", city: null },
    { ...room, name, city: "Faridabad", parent_id: "hub-north" },
  ];
  const counted = { ...held, place_id: ROOM, counted_at: "2027-09-01T06:00:00.000Z" };
  await open(page, { "GET /api/stock": json({ ...withRoom, places, holdings: [...withRoom.holdings, counted] }) });
  await page.goto("/stock/places");
  const list = page.getByRole("region", { name: stockPlaces.title }).getByRole("list").first();
  await expect(list.getByRole("button", { name: new RegExp(name) })).toBeVisible();
  const touching = await list.getByRole("button").evaluateAll((rows) =>
    rows.flatMap((row) => {
      const lines: { words: string; at: DOMRect }[] = [];
      const texts = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(texts.currentNode);
        for (const at of range.getClientRects()) lines.push({ words: texts.currentNode.textContent ?? "", at });
      }
      return lines
        .filter(({ at }) => at.width > 1)
        .flatMap(({ words, at }, nth, all) =>
          all
            .slice(nth + 1)
            .filter((other) => other.words !== words && other.at.top < at.bottom && other.at.bottom > at.top)
            .filter((other) => other.at.left < at.right + 8 && other.at.right + 8 > at.left)
            .map((other) => `${words} | ${other.words}`),
        );
    }),
  );
  expect(touching, "words that run into each other").toEqual([]);
});
