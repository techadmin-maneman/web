// Every screen that draws the shared table (packages/ui/Table.tsx), as rows and as cards, with long names and counts in
// four figures: no word, badge or button of a row lies over another's, or runs past its own cell.

import type { Page } from "@playwright/test";
import {
  CLIENT_TABS,
  SECTIONS,
  SETTINGS_PAGES,
  STOCK_VIEWS,
  SUPPLIER_TABS,
  TECHNICIAN_TABS,
} from "../../apps/ops/src/route.ts";
import { expect, test } from "../support.ts";
import { madeCode, madeId, makeUp } from "./made-up.ts";

const SIZES = [
  [1440, 100],
  [1024, 100],
  [390, 100],
  [390, 130],
  [320, 100],
] as const;

/** The pages that draw no table: a screen that is not named here must have rows. */
const NONE = new Set<string>([
  ...["/today", "/messages", "/activity"],
  ...["call-rules", "closed-days", "job-sheet", "quick-replies", "services", "window-times"].map(
    (tab) => `/settings/${tab}`,
  ),
  ...["timeline", "follow-up", "messages", "referrals", "photos", "history"].map(
    (tab) => `/clients/${madeId(0)}/${tab}`,
  ),
  ...["week", "hours", "leave", "phones"].map((tab) => `/technicians/${madeId(0)}/${tab}`),
]);

const PATHS = [
  ...SECTIONS.map(({ path }) => path),
  ...STOCK_VIEWS.slice(1).map((view) => `/stock/${view}`),
  ...CLIENT_TABS.map((tab) => `/clients/${madeId(0)}/${tab}`),
  ...TECHNICIAN_TABS.map((tab) => `/technicians/${madeId(0)}/${tab}`),
  ...SUPPLIER_TABS.map((tab) => `/suppliers/${madeId(0)}/${tab}`),
  `/calls/weeks/${madeCode(0)}`,
  ...SETTINGS_PAGES.filter((page) => !("rules" in page)).map(({ tab }) => `/settings/${tab}`),
  `/settings/kinds-of-call/${madeCode(0)}/tries`,
].filter((path) => !NONE.has(path));

/** What stands wrong in the page's tables at the size it is drawn. */
const faults = (page: Page) =>
  page.evaluate(() => {
    interface Part {
      readonly of: Element;
      readonly words: string;
      readonly box: DOMRect;
    }
    const found: string[] = [];
    const unseen = (node: Element | null): boolean =>
      node !== null && (getComputedStyle(node).clipPath === "inset(50%)" || unseen(node.parentElement));
    const cut = (node: Element | null, cell: Element): boolean =>
      node !== null &&
      (getComputedStyle(node).overflowX !== "visible" || (node !== cell && cut(node.parentElement, cell)));
    const held = (node: Element) => getComputedStyle(node.closest("td, th") ?? node).position === "sticky";
    for (const table of document.querySelectorAll("main table"))
      for (const row of table.querySelectorAll("tbody tr, tfoot tr")) {
        if (!row.checkVisibility({ visibilityProperty: true })) continue;
        const parts: Part[] = [];
        for (const cell of row.children) {
          const edge = cell.getBoundingClientRect();
          const own: Part[] = [];
          const texts = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
          for (let node = texts.nextNode(); node !== null; node = texts.nextNode()) {
            const of = node.parentElement;
            const words = (node.textContent ?? "").trim();
            if (of === null || words === "" || !of.checkVisibility({ visibilityProperty: true }) || unseen(of))
              continue;
            if (of.closest("dialog, option, svg, table") !== table) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            for (const box of range.getClientRects()) if (box.width > 0) own.push({ of, words, box });
          }
          for (const of of cell.querySelectorAll("button, select, a, input:not([type=checkbox])")) {
            const box = of.getBoundingClientRect();
            const drawn = getComputedStyle(of);
            // A tick box is pressed a finger's width past what is drawn of it, so it is left out. A button drawn as words is its words; one with an edge or a ground, or an icon, is its box.
            const boxed = of.textContent.trim() === "" || parseFloat(drawn.borderLeftWidth) > 0;
            if (boxed && box.width > 1 && of.checkVisibility({ visibilityProperty: true }) && !unseen(of))
              own.push({ of, words: `[${of.getAttribute("aria-label") ?? of.textContent.trim()}]`, box });
          }
          for (const { of, words, box } of own)
            if ((box.right > edge.right + 1 || box.left < edge.left - 1) && !cut(of, cell))
              found.push(
                `"${words.slice(0, 40)}" past its cell by ${Math.max(box.right - edge.right, edge.left - box.left).toFixed(0)} px`,
              );
          parts.push(...own);
        }
        parts.forEach((one, at) => {
          for (const other of parts.slice(at + 1)) {
            if (one.of.contains(other.of) || other.of.contains(one.of)) continue;
            // A table wider than its box scrolls beneath its last column, which stays in view on purpose.
            if (held(one.of) !== held(other.of)) continue;
            const wide = Math.min(one.box.right, other.box.right) - Math.max(one.box.left, other.box.left);
            // A line's box is taller than its letters, so two lines close together share a few px.
            const tall = Math.min(one.box.bottom, other.box.bottom) - Math.max(one.box.top, other.box.top);
            if (wide > 1 && tall > 6) found.push(`"${one.words.slice(0, 40)}" over "${other.words.slice(0, 40)}"`);
          }
        });
      }
    return [...new Set(found)];
  });

for (const path of PATHS)
  test(`keeps every row's words and buttons clear of each other, at ${path}`, async ({ page }) => {
    await page.clock.setFixedTime("2026-12-23T06:00:00.000Z");
    await makeUp(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path);
    await expect(page.locator("main tbody tr").filter({ visible: true }).first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => document.fonts.ready);
    const all: string[] = [];
    for (const [width, text] of SIZES) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate((size) => (document.documentElement.style.fontSize = `${String(size)}%`), text);
      all.push(...(await faults(page)).map((each) => `${String(width)} px, ${String(text)}%: ${each}`));
    }
    expect(all).toEqual([]);
  });
