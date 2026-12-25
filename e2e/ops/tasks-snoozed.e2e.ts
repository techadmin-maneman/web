// The tasks snoozed, on a tab of their own (docs/decisions/0411-snoozed-tasks-in-view.md): when each comes back, who
// snoozed it, and Unsnooze, which puts it back on the list. Every name and number here is made up.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { changedBy, empty, fails, json, TASKS, type Answer, type OpsReply } from "./fixtures.ts";
import { detail, open, row } from "./tasks-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";

const copy = opsCopy.tasks.snooze;
const { views } = opsCopy.needsAHand;
type Board = OpsReply<"/api/tasks">;

const [group] = TASKS.groups;
const [asleep, ...rest] = group?.tasks ?? [];
if (group === undefined || asleep === undefined) throw new Error("the board has no task about a client");
const WHO = asleep.person.name;
/** 10:00 am tomorrow, as the board is read. */
const UNTIL = "2027-09-23T04:30:00.000Z";
const AWAKE: Board = TASKS;
const SNOOZED: Board = {
  ...TASKS,
  groups: [{ ...group, count: rest.length, tasks: rest }, ...TASKS.groups.slice(1)].filter((each) => each.count > 0),
  snoozed: [{ group: group.group, task: asleep, until: UNTIL, snoozed_by: "kavya.rao@maneman.test" }],
};

const tab = (page: Page, count: number) => page.getByRole("button", { name: views.snoozed(count) });
const panel = (page: Page) => page.getByRole("region", { name: copy.title });

/** The board with the task snoozed, until Unsnooze is answered. */
async function openSnoozed(page: Page, refused?: Answer) {
  const { read, write } = changedBy(SNOOZED, AWAKE, empty());
  await open(page, SNOOZED, undefined, {
    "GET /api/tasks": read,
    "POST /api/tasks/{group}/{id}/unsnooze": refused ?? write,
  });
  await tab(page, 1).click();
  await expect(panel(page)).toBeVisible();
}

test("lists the snoozed tasks with when each comes back and who snoozed it, and puts one back", async ({ page }) => {
  await openSnoozed(page);
  const line = panel(page).getByRole("row").filter({ hasText: WHO });
  await expect(line).toContainText(opsCopy.tasks.groups[group.group]);
  await expect(line).toContainText(`${copy.tomorrow}, 10:00 am`);
  await expect(line).toContainText("Kavya");
  expect(await axeViolations(page)).toEqual([]);

  await line.getByRole("button", { name: copy.unsnooze }).click();
  await expect(page.getByText(copy.woken)).toBeVisible();
  await expect(panel(page)).toContainText(copy.none);
  await expect(panel(page).getByRole("heading")).toBeFocused();
  await expect(tab(page, 0)).toBeVisible();
  await page.getByRole("button", { name: new RegExp(`^${opsCopy.tasks.title} ·`) }).click();
  await expect(row(page, WHO)).toBeVisible();
});

test("opens a snoozed task in a drawer on a phone, with Unsnooze at its foot", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSnoozed(page);
  await panel(page).getByRole("button", { name: WHO }).click();
  const drawer = page.getByRole("dialog", { name: WHO });
  await expect(drawer).toContainText(`${copy.tomorrow}, 10:00 am`);
  expect(await axeViolations(page)).toEqual([]);
  await drawer.getByRole("button", { name: copy.unsnooze }).click();
  await expect(drawer).toHaveCount(0);
  await expect(panel(page)).toContainText(copy.none);
});

test("says so where the task is gone, and stays on the tab with the latest", async ({ page }) => {
  const { read, write } = changedBy(SNOOZED, { ...SNOOZED, snoozed: [] }, fails(404, "not_found"));
  await open(page, SNOOZED, undefined, { "GET /api/tasks": read, "POST /api/tasks/{group}/{id}/unsnooze": write });
  await tab(page, 1).click();
  await panel(page).getByRole("button", { name: copy.unsnooze }).click();
  await expect(page.getByRole("main")).toContainText(copy.errors.not_found);
  await expect(tab(page, 0)).toBeVisible();
  await expect(panel(page)).toContainText(copy.none);
});

test("says a refusal across the table, beneath the row it is about, the button where it was", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await openSnoozed(page, fails(403, "not_permitted"));
  const button = panel(page).getByRole("button", { name: copy.unsnooze });
  const before = await button.boundingBox();
  await button.click();
  const refusal = panel(page).getByRole("alert");
  await expect(refusal).toContainText(copy.errors.not_permitted);
  expect((await refusal.boundingBox())?.height ?? 999).toBeLessThan(40);
  expect(await button.boundingBox()).toEqual(before);
  await expect(button).toBeFocused();
});

test("counts a task on the tab once it is snoozed from its drawer", async ({ page }) => {
  const { read, write } = changedBy(AWAKE, SNOOZED, json({ until: UNTIL }));
  await open(page, AWAKE, undefined, { "GET /api/tasks": read, "POST /api/tasks/{group}/{id}/snooze": write });
  await expect(tab(page, 0)).toBeVisible();
  const drawer = await detail(page, WHO);
  await drawer.getByRole("button", { name: copy.button, exact: true }).click();
  await expect(tab(page, 1)).toBeVisible();
  await expect(row(page, WHO)).toHaveCount(0);
});
