// The buttons of the hair patch step (apps/tech/src/steps/PieceScan.tsx), under the scanner and with no label to read:
// what goes on with the step on one line, and what ends it alone beneath.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { JOB_ID, ROHITS_PIECE } from "./fixtures.ts";
import { fakeTech } from "./fake-tech.ts";
import { holding, startedThrough } from "./steps-fixtures.ts";
import * as techCopy from "../../apps/tech/src/content.ts";
import hindi from "../../apps/tech/src/lang/app-hi.json" with { type: "json" };
import catalog from "../../design/tech-redesign/strings-hi.json" with { type: "json" };

const { typeCode, noLabel, scanInstead, cannotFit } = techCopy.steps.piece;
const HINDI: Readonly<Record<string, string>> = { ...catalog.strings, ...hindi.strings };
const SIZES = [390, 360].flatMap((width) => [1, 1.3].map((text) => ({ width, text })));

const boxOf = (button: Locator) =>
  button.evaluate((each) => {
    const { left, right, top, bottom } = each.getBoundingClientRect();
    return { left, right, top, bottom, cut: each.scrollWidth > each.clientWidth };
  });

/** Those that go on stand on one line, or at larger text one beneath another, and the one that ends the step beneath
 *  them; 12 px between any two, and each whole. */
async function standApart(page: Page, goesOn: readonly Locator[], ends: Locator): Promise<void> {
  for (const { width, text } of SIZES) {
    const size = `${String(width)} px, text at ${String(text * 100)}%`;
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate((by) => {
      document.documentElement.style.fontSize = `${String(by * 100)}%`;
    }, text);
    const line = await Promise.all(goesOn.map(boxOf));
    const last = await boxOf(ends);
    if (text === 1) expect(new Set(line.map(({ top }) => Math.round(top))).size, `one line at ${size}`).toBe(1);
    for (const [index, box] of line.slice(1).entries()) {
      const before = line[index] ?? box;
      expect(Math.max(box.left - before.right, box.top - before.bottom), `apart at ${size}`).toBeGreaterThanOrEqual(
        11.5,
      );
    }
    expect(last.top - Math.max(...line.map(({ bottom }) => bottom)), `beneath at ${size}`).toBeGreaterThanOrEqual(11.5);
    for (const box of [...line, last]) {
      expect(box.bottom - box.top, `a gloved tap high at ${size}`).toBeGreaterThanOrEqual(48);
      expect(box.right, `inside the phone at ${size}`).toBeLessThanOrEqual(width);
      expect(box.cut, `whole at ${size}`).toBe(false);
    }
  }
}

for (const language of ["en", "hi"] as const)
  test(`keeps the hair patch step's buttons apart and whole on a phone, in ${language}`, async ({ page }) => {
    const fake = await fakeTech(page);
    fake.type = "replacement";
    fake.pieces = [{ ...ROHITS_PIECE, fitted_at: "2020-07-02" }];
    fake.kitHairSystems = holding("standard", "MM-STD-5120-A");
    startedThrough(fake, "before_photos");
    await page.addInitScript((chosen) => {
      window.localStorage.setItem("mm-tech-language", chosen);
    }, language);
    await page.goto(`/jobs/${JOB_ID}/piece`);
    const said = (words: string) => {
      const name = language === "hi" ? (HINDI[words] ?? words) : words;
      return page.getByRole("button", { name, exact: true });
    };
    await expect(said(typeCode)).toBeVisible();
    await standApart(page, [said(typeCode), said(noLabel)], said(cannotFit.action));
    for (const { width, height, text } of [
      { width: 360, height: 844, text: 130 },
      { width: 390, height: 664, text: 100 },
    ]) {
      await page.setViewportSize({ width, height });
      await page.reload();
      await page.evaluate((by) => {
        document.documentElement.style.fontSize = `${String(by)}%`;
      }, text);
      await said(typeCode).click();
      const box = page.getByRole("textbox");
      await expect(box).toBeFocused();
      // Nothing, the foot least of all, lies over its lower edge, and the step goes on beneath it.
      const inSight = box.evaluate((each) => {
        const { left, bottom } = each.getBoundingClientRect();
        const beneath = document.elementFromPoint(left + 20, bottom + 12);
        return document.elementFromPoint(left + 20, bottom - 2) === each && beneath?.contains(each) === true;
      });
      expect(await inSight, `in sight at ${String(width)} by ${String(height)}`).toBe(true);
      const typed = await boxOf(box);
      expect(typed.top - (await boxOf(said(cannotFit.action))).bottom).toBeGreaterThanOrEqual(12);
    }
    await page.reload();
    await said(noLabel).click();
    await expect(said(scanInstead)).toBeVisible();
    await standApart(page, [said(scanInstead)], said(cannotFit.action));
  });
