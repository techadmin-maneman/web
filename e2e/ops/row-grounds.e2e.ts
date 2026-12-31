// A row stands on one ground in every state it can be in, to its last cell, in light and in dark: shut, open or chosen,
// each at rest, under the pointer and held down; in a table whose last column holds buttons, one without, a phone's list,
// a list that opens to cards, the lines beneath an open row, those ticked or refused among them, a fold, the chats, and
// what a search found. Each ground is told from the one before it, and every word on it is read at 4.5:1 as drawn
// (WCAG 1.4.3). Every name is made up.

import type { Page } from "@playwright/test";
import { care } from "../../apps/ops/src/content/care.ts";
import { clientCity } from "../../apps/ops/src/content/client-city.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { marketing } from "../../apps/ops/src/content/marketing.ts";
import { yesNow } from "./question.ts";
import { stockTransit } from "../../apps/ops/src/content/stock-transit.ts";
import { DISMISS, tables } from "../../packages/ui/words.ts";
import { ratio, three } from "../row-looks.ts";
import { expect, test } from "../support.ts";
import { answer, fails, json } from "./answer.ts";
import { openClient, READ_RECORD } from "./clients-fixtures.ts";
import { CLIENT, NEW_RECORD } from "./fixtures.ts";
import { ARJUN, chats, threadOf, type Conversation } from "./fixtures/chats.ts";
import { KITS } from "./fixtures/kits.ts";
import { openLibrary } from "./fixtures/library.ts";
import { NOW, READ } from "./fixtures/marketing.ts";
import { allBut } from "./fixtures/whoami.ts";
import { LATE_TRANSFER, openToSend } from "./stock-to-send-fixtures.ts";

const kits = async (page: Page, mayChange: boolean) => {
  await answer(page, {
    "GET /api/kit-templates": json(KITS),
    ...(!mayChange && {
      "GET /api/whoami": allBut((call) => call.includes("kit") && !call.startsWith("GET ")),
    }),
  });
  await page.goto("/kit-templates");
  return page.getByRole("button", { name: /^Starter kit/ }).first();
};

const OPENS = [
  ["a table with buttons in its last column", 1440, (page: Page) => kits(page, true)],
  ["a table with none", 1440, (page: Page) => kits(page, false)],
  ["a phone's list", 390, (page: Page) => kits(page, true)],
  [
    "a list that opens to cards",
    390,
    async (page: Page) => {
      await openToSend(page);
      return page.getByRole("main").getByRole("button", { name: /^Razor blades/ });
    },
  ],
] as const;

for (const colorScheme of ["light", "dark"] as const) {
  for (const [where, width, go] of OPENS) {
    test(`a row that opens is one ground in every state, in ${where}, ${colorScheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      const opener = await go(page);
      await expect(opener).toHaveAttribute("aria-expanded", "false");
      const [rest, over, held] = await three(page, opener, "shut");
      await opener.click();
      await expect(opener).toHaveAttribute("aria-expanded", "true");
      const [open, openOver, openHeld] = await three(page, opener, "open");
      expect(held).toBe(openHeld);
      // Each is told from the one the pointer comes to it from.
      const steps = [
        [rest, over],
        [rest, open],
        [over, held],
        [open, openOver],
        [openOver, openHeld],
      ] as const;
      for (const [from, to] of steps) expect.soft(ratio(from, to), `${from} to ${to}`).toBeGreaterThan(1.07);
    });
  }

  for (const [where, width, lines] of [
    ["a table", 1440, "tbody tr:has([aria-expanded=true]) ~ tr > th"],
    ["a phone's list", 390, "li:has([aria-expanded=true]) + li li > *"],
  ] as const) {
    test(`the lines beneath an open row are each one ground, in ${where}, ${colorScheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      const opener = await kits(page, true);
      const [shut] = await three(page, opener, "shut");
      await opener.click();
      const line = page.getByRole("main").locator(lines).first();
      const [rest] = await three(page, line, "a line beneath");
      expect(rest, "the card's own ground, as a shut row's").toBe(shut);
    });
  }

  test(`an open row and its lines keep one ground ticked, and with a press refused, ${colorScheme}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await openToSend(page, {
      [`POST /api/stock/transfers/${LATE_TRANSFER}/send-back`]: fails(503, "unavailable"),
    });
    const main = page.getByRole("main");
    const opener = page.getByRole("button", { name: /^Tape strips/ });
    await expect(opener, "the item needed first opens by itself").toHaveAttribute("aria-expanded", "true");
    const lines = main.locator("tbody").filter({ has: opener }).locator("tr:not(:has([aria-expanded])) > th");
    await expect(lines).toHaveCount(2);
    const plain = [await three(page, opener, "open"), await three(page, lines.last(), "a line")];
    const box = main.getByRole("checkbox", { name: tables.choose("Tape strips"), exact: true });
    await box.click();
    await expect(box).toBeChecked();
    await main.getByRole("button", { name: stockTransit.sendBackLabel("Tape strips", "National warehouse") }).click();
    const question = page.getByRole("dialog");
    await yesNow(page).click();
    await expect(question.getByRole("alert")).toBeVisible();
    await question.getByRole("button", { name: DISMISS.cancel }).click();
    await expect(question).toHaveCount(0);
    expect(await three(page, opener, "ticked")).toEqual(plain[0]);
    expect(await three(page, lines.last(), "a line ticked")).toEqual(plain[1]);
    expect(await three(page, lines.first(), "the line refused")).toEqual(plain[1]);
  });

  test(`an ad beneath its campaign is one ground in every state, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.clock.setFixedTime(NOW);
    await answer(page, { "GET /api/growth/marketing": json(READ) });
    await page.goto("/marketing");
    const panel = page.getByRole("region", { name: marketing.brought.title, exact: true });
    await panel.locator("tbody > tr:first-child [aria-expanded=false]").first().click();
    await panel.locator("tbody > tr:not(:first-child) [aria-expanded=false]").first().click();
    const ad = panel.locator("tbody > tr:not(:first-child):has([aria-expanded=true]) + tr > th");
    await expect(ad.getByRole("button"), "an ad opens to nothing").toHaveCount(0);
    await three(page, ad, "an ad beneath its campaign");
  });

  // A panel has no line around it: heads on the page's ground would leave one that starts with its table no top.
  test(`a table's heads stand on their panel's ground, not the page's, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await openLibrary(page);
    const heads = page.getByRole("main").locator("[data-panel]").first().locator("thead th");
    await expect(heads.first()).toBeVisible();
    const [panel, ground, ...those] = await heads.evaluateAll((all) => {
      const on = (at: Element | null | undefined) => (at ? getComputedStyle(at).backgroundColor : "none");
      return [on(all[0]?.closest("[data-panel]")), on(document.body), ...all.map(on)];
    });
    expect(panel).not.toBe(ground);
    expect(new Set(those)).toEqual(new Set([panel]));
  });

  test(`a fold is one ground in every state, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.clock.setFixedTime(NOW);
    await answer(page, { "GET /api/growth/marketing": json(READ) });
    await page.goto("/marketing");
    const fold = page.getByRole("main").locator("details").first();
    const opener = fold.locator("summary");
    const [rest, over, held] = await three(page, opener, "shut");
    await opener.click();
    await expect(fold).toHaveAttribute("open");
    const [open, openOver, openHeld] = await three(page, opener, "open");
    expect(held).toBe(openHeld);
    const steps = [
      [rest, over],
      [rest, open],
      [over, held],
      [open, openOver],
      [openOver, openHeld],
    ] as const;
    for (const [from, to] of steps) expect.soft(ratio(from, to), `${from} to ${to}`).toBeGreaterThan(1.07);
  });

  test(`the chat open is told from one under the pointer and from the rest, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.clock.setFixedTime("2026-09-21T05:40:00.000Z");
    const late: Conversation = {
      ...ARJUN,
      id: "22222222-2222-4222-8222-222222222222",
      person: { id: "22222222-2222-4222-8222-222222222222", name: "Rohan Bhatia" },
      waiting_since: "2026-09-21T03:00:00.000Z",
      reply_by: "2026-09-21T04:00:00.000Z",
    };
    await answer(page, {
      "GET /api/conversations": json(chats([late, ARJUN])),
      "GET /api/care-team": json({ team: [], me: "asha@maneman.test" }),
      "GET /api/conversations/{id}": json(threadOf(late)),
    });
    await page.goto("/messages");
    const rows = page.getByRole("list", { name: care.chats }).getByRole("button");
    await expect(rows.first()).toHaveAttribute("aria-current", "true");
    const [chosen, chosenOver, chosenHeld] = await three(page, rows.first(), "chosen");
    expect([chosenOver, chosenHeld]).toEqual([chosen, chosen]);
    const [rest, over, held] = await three(page, rows.nth(1), "another");
    expect(held).toBe(chosen);
    // The dark's grounds stand closer to the eye than the light's of the same ratio.
    const least = colorScheme === "dark" ? 1.2 : 1.07;
    expect.soft(ratio(rest, over), "rest and under the pointer").toBeGreaterThan(least);
    expect.soft(ratio(over, chosen), "under the pointer and chosen").toBeGreaterThan(least);
  });

  test(`what a search found reads marked and held down, its quiet words too, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await openClient(page, `/clients/${CLIENT.id}/timeline`, {
      [READ_RECORD]: json(NEW_RECORD),
      "GET /api/cities/to-find": json({
        served: ["Delhi"],
        waitlist: [{ name: "Jaipur", state: "Rajasthan", ours: false }],
      }),
    });
    await page.getByRole("button", { name: `${EDITING.change} ${clientCity.label}` }).click();
    const drawer = page.getByRole("dialog", { name: clientCity.label });
    await drawer.getByPlaceholder(clientCity.find).fill("ja");
    const found = drawer.getByRole("option", { name: /^Jaipur/ });
    await expect(found).toHaveAttribute("aria-selected", "true");
    await expect(found).toContainText("Rajasthan");
    const [marked, over, held] = await three(page, found, "found");
    expect(over).toBe(marked);
    expect(ratio(marked, held)).toBeGreaterThan(1.07);
  });
}
