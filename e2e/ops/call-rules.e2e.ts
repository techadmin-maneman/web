// Settings · Calls · Call rules (docs/decisions/0472-the-main-line-answered.md): the two numbers and what is said while Care are
// away, each read, changed where it reads, refused, and set by somebody else first.

import type { Page } from "@playwright/test";
import { callRules as copy } from "../../apps/ops/src/content/call-rules.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { settings } from "../../apps/ops/src/content/settings.ts";
import { DISMISS, SAID, states } from "../../packages/ui/words.ts";
import { CALL_RULES } from "../../src/policy/call-rules.ts";
import { axeViolations } from "../a11y.ts";
import { growsWith, holds, LARGER_TEXT, named } from "../holds.ts";
import { expect, test } from "../support.ts";
import { keptRules, LONGEST, openCallRules, OURS } from "./fixtures/call-rules.ts";

const { care_number: CARES, line_number: ASSISTANTS, away_en: ENGLISH, away_hi: HINDI } = copy.names;
const rules = (page: Page) => page.getByRole("region", { name: copy.title, exact: true });
const change = (page: Page, name: string) =>
  rules(page).getByRole("button", { name: `${EDITING.change} ${name}`, exact: true });
/** What the panel says, a line each, but for its title and the button beside each value. */
const said = async (page: Page) =>
  (await rules(page).innerText())
    .split("\n")
    .map((words) => words.replaceAll("\u00a0", " ").trim())
    .filter((words) => !["", copy.title, EDITING.change].includes(words));

async function give(page: Page, name: string, typed: string) {
  await change(page, name).click();
  await page.getByRole("textbox", { name, exact: true }).fill(typed);
  await page.getByRole("button", { name: EDITING.save, exact: true }).click();
}

test("reads each rule as it is set, and Care’s hours as they are set on their own page", async ({ page }) => {
  await openCallRules(page);
  await expect(rules(page)).toBeVisible();
  expect(await said(page)).toEqual([
    ...[CARES, "+91 98100 00081", ASSISTANTS, "+91 98100 00082", copy.hours, "9:00 am to 9:00 pm"],
    ...[ENGLISH, CALL_RULES.away_en, HINDI, CALL_RULES.away_hi],
  ]);
  for (const words of Object.values(copy.without)) await expect(page.getByText(words)).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);
  await rules(page).getByRole("link").click();
  await expect(page).toHaveURL(/\/settings\/care-hours$/);
});

test("is found by the name of each rule among the settings, and leads here", async ({ page }) => {
  await openCallRules(page);
  const found = page.getByRole("region", { name: settings.matches });
  for (const name of Object.values(copy.names)) {
    await page.getByRole("searchbox", { name: settings.find }).fill(name);
    await expect(found.getByRole("link", { name })).toHaveAttribute("href", "/settings/call-rules");
  }
  expect(await axeViolations(page)).toEqual([]);
});

test("gives Care’s hours no more room on a phone than a number", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openCallRules(page);
  const heightOf = (label: string) =>
    rules(page)
      .getByText(label, { exact: true })
      .evaluate((name) => name.closest("[data-roomed]")?.getBoundingClientRect().height ?? 0);
  await expect(rules(page)).toBeVisible();
  expect(Math.abs((await heightOf(copy.hours)) - (await heightOf(CARES)))).toBeLessThanOrEqual(4);
});

test("says what does not work without each number, until it is given", async ({ page }) => {
  await openCallRules(page, keptRules({ care_number: null, line_number: null }));
  await expect(page.getByText(copy.without.care_number)).toBeVisible();
  await expect(page.getByText(copy.without.line_number)).toBeVisible();
  await expect(rules(page).getByText(copy.notSet, { exact: true })).toHaveCount(2);
  expect(await axeViolations(page)).toEqual([]);
  await give(page, CARES, "98100 00084");
  await expect(rules(page).getByText("+91 98100 00084")).toBeVisible();
  await expect(page.getByText(copy.without.care_number)).toHaveCount(0);
  await expect(page.getByText(copy.without.line_number)).toBeVisible();
});

test("puts back a number that was empty, and says again what does not work", async ({ page }) => {
  await openCallRules(page, keptRules({ care_number: null }));
  await give(page, CARES, "98100 00084");
  await expect(page.getByText(copy.without.care_number)).toHaveCount(0);
  await page.getByRole("button", { name: SAID.undo, exact: true }).click();
  await expect(page.getByText(copy.without.care_number)).toBeVisible();
  await expect(rules(page).getByText(copy.notSet, { exact: true })).toBeVisible();
});

test("keeps what was typed where a number is one of ours, and takes another", async ({ page }) => {
  await openCallRules(page);
  await give(page, CARES, OURS);
  await expect(page.getByText(copy.ours.care_number)).toBeVisible();
  const box = page.getByRole("textbox", { name: CARES, exact: true });
  await expect(box).toHaveValue(OURS);
  expect(await axeViolations(page)).toEqual([]);
  await box.fill("98100 00084");
  await page.keyboard.press("Enter");
  await expect(rules(page).getByText("+91 98100 00084")).toBeVisible();
  await expect(box).toHaveCount(0);
});

test("shows what somebody else set first, and leaves it where the change is given up", async ({ page }) => {
  const kept = await openCallRules(page);
  await expect(rules(page)).toBeVisible();
  kept.setBySomeoneElse("away_en", "Care will be back at nine, and will call you then.");
  await give(page, ENGLISH, "Care will call you back.");
  await expect(page.getByText(copy.errors.superseded)).toBeVisible();
  await expect(rules(page).getByText("Care will be back at nine, and will call you then.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: ENGLISH, exact: true })).toHaveValue("Care will call you back.");
  await page.getByRole("button", { name: DISMISS.cancel, exact: true }).click();
  await expect(rules(page).getByText("Care will be back at nine, and will call you then.")).toBeVisible();
});

test("has nothing to change for whoever may only look", async ({ page }) => {
  await openCallRules(page, keptRules({}, false));
  await expect(rules(page).getByText("+91 98100 00081")).toBeVisible();
  await expect(rules(page).getByRole("button")).toHaveCount(0);
});

test("is asked for again where it did not load", async ({ page }) => {
  let answers = false;
  const kept = keptRules();
  await openCallRules(page, kept, {
    "GET /api/call-rules": (route) => (answers ? kept.read(route) : route.abort()),
  });
  await expect(page.getByText(states.failed)).toBeVisible();
  answers = true;
  await page.getByRole("button", { name: states.retry }).click();
  await expect(rules(page)).toBeVisible();
});

for (const size of [
  { width: 320, zoom: 1 },
  { width: 390, zoom: 1.3 },
  { width: 1024, zoom: 1 },
  { width: 1280, zoom: 1 },
]) {
  test(`holds its longest words, both notices and a change at ${named(size)}`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: 760 });
    await openCallRules(page, keptRules({ care_number: null, line_number: null, ...LONGEST }));
    await expect(rules(page)).toBeVisible();
    await holds(page, size, "the rules", "main, dialog");
    await give(page, CARES, OURS);
    await expect(page.getByText(copy.ours.care_number)).toBeVisible();
    await holds(page, size, "a number refused", "main, dialog");
  });
}

test("holds its words at larger text", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await openCallRules(page, keptRules({ care_number: null, line_number: null }));
  await expect(rules(page)).toBeVisible();
  for (const size of LARGER_TEXT)
    await growsWith(page, size, `the rules at ${String(size.width)} px, ${String(size.text)}`);
});
