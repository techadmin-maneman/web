// Words that stay whole on a small phone, where a row has little room: what became of each step in Pending uploads, and how
// a later visit is paid, on Today (apps/tech/src/waiting/waiting.module.css, today/LaterToday.tsx).

import type { Locator } from "@playwright/test";
import { expect, test } from "../support.ts";
import { fakeTech } from "./fake-tech.ts";
import { card, JOB_ID, jobsToday, NOTHING_DONE, todayInIndia } from "./fixtures.ts";
import { queuedOnPhone } from "./on-phone.ts";
import * as techCopy from "../../apps/tech/src/content.ts";
import hindi from "../../apps/tech/src/lang/app-hi.json" with { type: "json" };
import catalog from "../../design/tech-redesign/strings-hi.json" with { type: "json" };

const HINDI: Readonly<Record<string, string>> = { ...catalog.strings, ...hindi.strings };

/** How many lines each word stands on, of the text these hold. */
const linesOfWords = (texts: Locator) =>
  texts.evaluateAll((all) =>
    all.flatMap((each) => {
      const walker = document.createTreeWalker(each, NodeFilter.SHOW_TEXT);
      const found: [string, number][] = [];
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        for (const word of (node.textContent ?? "").matchAll(/[^\s\u00a0]+/g)) {
          const range = document.createRange();
          range.setStart(node, word.index);
          range.setEnd(node, word.index + word[0].length);
          const tops = new Set([...range.getClientRects()].map(({ top }) => Math.round(top)));
          found.push([word[0], tops.size]);
        }
      }
      return found;
    }),
  );

for (const language of ["en", "hi"] as const)
  test(`says where a photo set stands on one line in Pending uploads, in ${language}`, async ({ page }) => {
    await fakeTech(page);
    // A name that leaves it no room to spare.
    const theirs = card(todayInIndia(), NOTHING_DONE);
    const client = theirs.client === null ? null : { ...theirs.client, name: "Venkatanarasimharajuvaripeta Rao" };
    await page.route(`**/api/tech/jobs/${JOB_ID}`, (route) => route.fulfill({ json: { ...theirs, client } }));
    await page.addInitScript((chosen) => {
      window.localStorage.setItem("mm-tech-language", chosen);
    }, language);
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await queuedOnPhone(page, [
      {
        id: "01000000-0000-7000-8000-000000000041",
        kind: "before_photos",
        route: "before-photos",
        body: {},
        refused: { note: "photo_invalid_file", fields: [] },
      },
    ]);
    await page.goto("/waiting");
    const failed = techCopy.queue.states.failed;
    const state = page.getByText(language === "hi" ? (HINDI[failed] ?? failed) : failed, { exact: true });
    for (const [width, zoom] of [390, 360, 320].flatMap((each) => [1, 1.3].map((larger) => [each, larger] as const))) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate((larger) => {
        document.documentElement.style.setProperty("zoom", String(larger));
      }, zoom);
      await expect(state).toBeVisible();
      const { height, line, past } = await state.evaluate((each) => {
        const box = each.getBoundingClientRect();
        const row = each.parentElement ?? each;
        return {
          height: box.height,
          line: parseFloat(getComputedStyle(each).lineHeight),
          past: box.right - Math.min(row.getBoundingClientRect().right, window.innerWidth),
        };
      });
      const at = `at ${String(width)} px, text at ${String(zoom * 100)}%`;
      expect(height, at).toBeLessThan(line * zoom * 1.5);
      expect(past, `past its row, ${at}`).toBeLessThanOrEqual(1);
    }
  });

test("breaks no word of a later visit's row on Today", async ({ page }) => {
  await fakeTech(page);
  const today = todayInIndia();
  const jobs = jobsToday(today).map((job) => ({ ...job, badge: "prepaid" as const }));
  await page.route(
    (url) => url.pathname === "/api/tech/jobs" && url.searchParams.get("date") === today,
    (route) => route.fulfill({ json: { date: today, jobs, settled: true, sent_back: [] } }),
  );
  await page.goto("/");
  const later = page.getByRole("region", { name: techCopy.today.later });
  await expect(later).toContainText(techCopy.badgesLower.prepaid);
  for (const width of [390, 360, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const words = await linesOfWords(later.getByRole("listitem"));
    expect(words.length).toBeGreaterThan(0);
    expect(
      words.filter(([, lines]) => lines > 1),
      `at ${String(width)} px`,
    ).toEqual([]);
  }
});
