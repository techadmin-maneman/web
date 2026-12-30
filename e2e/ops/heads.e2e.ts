// The head of every page of the console (packages/ui/PageHeader.tsx): one main button at most, a name for every other
// act, all on the title's line at the narrowest desk; and on the narrowest phone, at twice the text, no word of a page's
// title broken and nothing of its head past the screen's side.

import type { Page } from "@playwright/test";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { SECTIONS, SETTINGS_PAGES } from "../../apps/ops/src/route.ts";
import { expect, test } from "../support.ts";
import { madeId, makeUp } from "./made-up.ts";

/** Records, whose name may be longer than any line: their acts go beneath it, and a word of it breaks. */
const RECORDS = ["/clients", "/technicians", "/suppliers"].map((path) => `${path}/${madeId(0)}`);

const PATHS = [...SECTIONS.map(({ path }) => path), ...SETTINGS_PAGES.map(({ tab }) => `/settings/${tab}`), ...RECORDS];

/** The board's own days and views stand in its head, which takes two lines short of a laptop. */
const ONE_LINE = PATHS.filter((path) => path !== "/dispatch" && !RECORDS.includes(path));

/** What is wrong with the page's head at a desk. */
const atADesk = (page: Page) =>
  page.evaluate(() => {
    const title = document.querySelector("h1");
    const acts = [...(title?.parentElement?.parentElement?.parentElement?.querySelectorAll("button, a") ?? [])];
    const nameOf = (act: Element) => act.getAttribute("aria-label") ?? act.textContent.trim();
    const main = acts.filter((act) => act.className.includes("primary")).map(nameOf);
    const foot = title?.getBoundingClientRect().bottom ?? 0;
    return [
      ...(main.length > 1 ? [`${String(main.length)} main buttons: ${main.join(", ")}`] : []),
      ...acts.filter((act) => nameOf(act) === "").map(() => "an act with no name"),
      ...acts
        .filter((act) => act.getBoundingClientRect().top >= foot)
        .map((act) => `"${nameOf(act)}" beneath the title`),
    ];
  });

/** What is wrong with it on a phone at twice the text: letters of one word on two lines, or anything past the side. */
const onAPhone = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = [];
    const main = document.querySelector("main");
    const title = document.querySelector("h1");
    const side = (main?.getBoundingClientRect().left ?? 0) + (main?.clientWidth ?? 0);
    for (const part of title?.parentElement?.parentElement?.parentElement?.querySelectorAll("*") ?? [])
      if (part.getBoundingClientRect().right > side + 1) found.push(`"${part.textContent.trim()}" past the side`);
    const words = document.createTreeWalker(title ?? document.body, NodeFilter.SHOW_TEXT);
    for (let node = words.nextNode(); node !== null; node = words.nextNode())
      for (const word of (node.textContent ?? "").matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        if (new Set([...range.getClientRects()].map(({ top }) => Math.round(top / 8))).size > 1)
          found.push(`"${word[0]}" broken`);
      }
    return found;
  });

for (const path of PATHS)
  test(`${path} has one main button at most, and its title whole`, async ({ page }) => {
    await page.clock.setFixedTime("2026-12-23T06:00:00.000Z");
    await page.setViewportSize({ width: 1024, height: 900 });
    await makeUp(page);
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => document.fonts.ready);
    const beneath = (fault: string) => fault.endsWith("beneath the title");
    expect(
      (await atADesk(page)).filter((fault) => ONE_LINE.includes(path) || !beneath(fault)),
      "at 1024 px",
    ).toEqual([]);
    await page.setViewportSize({ width: 320, height: 844 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    const broken = (fault: string) => fault.endsWith("broken");
    expect(
      (await onAPhone(page)).filter((fault) => !RECORDS.includes(path) || !broken(fault)),
      "at 320 px, twice the text",
    ).toEqual([]);
  });

/** Pages whose one button has just the room for its words on a line, and the phone it has it on. */
const ONE_LINE_BUTTONS = [
  { path: "/suppliers", width: 390 },
  { path: "/items", width: 412 },
  { path: "/settings/partners", width: 390 },
  { path: "/settings/flows", width: 360 },
];

for (const { path, width } of ONE_LINE_BUTTONS)
  test(`${path} keeps its button's words on one line at ${String(width)} px, as near the search as the account`, async ({
    page,
  }) => {
    await page.clock.setFixedTime("2026-12-23T06:00:00.000Z");
    await page.setViewportSize({ width, height: 844 });
    await makeUp(page);
    await page.goto(path);
    const head = page.getByRole("heading", { level: 1 }).locator("xpath=../../..");
    const search = page.getByRole("main").getByRole("button", { name: opsCopy.shell.search });
    await expect(search).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const button = head.locator("button").filter({ hasText: /\w/, visible: true }).first();
    await expect(button).toBeVisible();
    const act = await button.boundingBox();
    const beside = await search.boundingBox();
    if (act === null || beside === null) throw new Error("the head is not drawn");
    expect(act.height).toBe(48);
    expect(beside.x - (act.x + act.width)).toBeCloseTo(8, 0);
  });
