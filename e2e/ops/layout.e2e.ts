// What axe cannot see in the console: a control that takes the keyboard without drawing that it has (WCAG
// 2.4.7). The skip link that comes first is console.e2e.ts's.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { answer, json, TASKS, TASKS_READ_ON } from "./fixtures.ts";
import { open } from "./settings-fixtures.ts";
import { tasks, shell } from "../../apps/ops/src/content.ts";
import { staffName } from "../../apps/ops/src/lib/who.ts";

/** Whether the element the keyboard is on draws a ring: an outline wider than nothing. Null on nothing. */
const ringDrawn = (page: Page) =>
  page.evaluate(() => {
    const focused = document.activeElement;
    if (focused === null || focused === document.body) return null;
    const style = getComputedStyle(focused);
    return style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) > 0;
  });

test("draws where the keyboard is on the navigation and the Tasks board, in the order they come", async ({ page }) => {
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, { "GET /api/tasks": json(TASKS) });
  await page.goto("/tasks");
  await expect(page.getByRole("heading", { level: 1, name: tasks.title })).toBeVisible();
  let seen = 0;
  for (let press = 0; press < 30; press += 1) {
    await page.keyboard.press("Tab");
    const drawn = await ringDrawn(page);
    if (drawn === null) continue;
    seen += 1;
    const name = await page.evaluate(() => document.activeElement?.textContent.trim().slice(0, 40) ?? "");
    expect(drawn, `"${name}" takes the keyboard without a ring`).toBe(true);
  }
  expect(seen).toBeGreaterThan(20);
});

// A member of staff the log has only by their e-mail is named as the redesign names them, and a long name runs to a
// second line rather than past the row.
test("keeps a long name in Activity's sentence inside its row", async ({ page }) => {
  const email = "gurgaon.operations.head@maneman.in";
  const entry = {
    id: 1,
    at: "2026-10-30T05:00:00.000Z",
    surface: "ops",
    actor: { kind: "staff", id: "owner@maneman.in", name: null },
    action: "staff.set",
    subject: { kind: "staff", id: email, label: null },
    detail: null,
  } as const;
  await answer(page, { "GET /api/activity": json({ entries: [entry], next_cursor: null }) });
  await page.goto("/activity");
  const row = page.getByRole("listitem").filter({ hasText: staffName(email) });
  await expect(row).toBeVisible();
  const rightEdge = (element: Element) => element.getBoundingClientRect().right;
  const [rowEnds, textEnds] = await Promise.all([
    row.evaluate(rightEdge),
    row.getByText(staffName(email), { exact: false }).evaluate(rightEdge),
  ]);
  expect(textEnds).toBeLessThanOrEqual(rowEnds);
});

// Only the section scrolls: a long page, its rules' legends hidden for a screen reader, never scrolls the console's
// frame, so the navigation stays where it is.
test("keeps the navigation in place while a long section scrolls", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  await open(page, "/settings/booking");
  const scrollsPastTheWindow = () => page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight);
  expect(await scrollsPastTheWindow()).toBe(false);
  await page.getByRole("main").evaluate((main) => {
    main.scrollTop = main.scrollHeight;
  });
  await expect(page.getByRole("navigation", { name: shell.title })).toBeInViewport();
});

// The head set the brand's name in a typeface; the brand kit draws it, with the product beside it.
test("draws the brand's wordmark in the navigation's head, read out as the console's name", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "/settings/booking");
  const head = page.getByRole("navigation", { name: shell.title });
  // The mark, then the wordmark drawn beside it; the console's name said, and the product seen.
  await expect(head.locator("svg").nth(1)).toBeVisible();
  const name = head.getByText(shell.title, { exact: true });
  await expect(name).toBeAttached();
  // Once the foot names who is signed in, "Ops" here too: the product is the one beside the drawing.
  await expect(head.getByRole("button", { name: shell.account.named("") })).toBeVisible();
  await expect(name.locator("..").getByText(shell.product, { exact: true })).toBeVisible();
});
