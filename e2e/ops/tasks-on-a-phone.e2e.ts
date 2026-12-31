// A task of every kind on a phone, its words at their longest: an erased client's IDs break onto the next line, and
// nothing runs under what stands at the row's end (packages/ui/ListRow.tsx). Every name and number is made up.

import { holds, named } from "../holds.ts";
import { expect, test } from "../support.ts";
import { openClient, openTasks } from "./clients-fixtures.ts";
import { CLIENT, json } from "./fixtures.ts";
import { EVERY_KIND } from "./fixtures/every-task.ts";
import { signedInLocally } from "./fixtures/whoami.ts";
import { list, NO_ALERTS, open } from "./tasks-fixtures.ts";
import { needsAHand, tasks } from "../../apps/ops/src/content.ts";

const UNTIL = "2027-09-24T03:30:00.000Z";
const SIGNED_IN = { "GET /api/whoami": signedInLocally(["Gurgaon"]) };
const KINDS = EVERY_KIND.groups.length;

/** The same tasks, each snoozed. */
const ASLEEP: typeof EVERY_KIND = {
  ...EVERY_KIND,
  groups: [],
  snoozed: EVERY_KIND.groups.flatMap(({ group, tasks: [task] }) =>
    task === undefined ? [] : [{ group, task, until: UNTIL, snoozed_by: "kavya.rao@maneman.test" }],
  ),
};

for (const size of [
  { width: 390, zoom: 1 },
  { width: 360, zoom: 1 },
])
  test.describe(named(size), () => {
    test.use({ viewport: { width: size.width, height: 844 } });

    test("holds a task of every kind in its row", async ({ page }) => {
      await open(page, EVERY_KIND, NO_ALERTS, SIGNED_IN);
      await page.getByRole("button", { name: tasks.more(KINDS - 50), exact: true }).click();
      await expect(list(page).getByRole("listitem")).toHaveCount(KINDS);
      await holds(page, size, "Tasks", "main");
    });

    test("holds a snoozed task of every kind in its row", async ({ page }) => {
      await open(page, ASLEEP, NO_ALERTS, SIGNED_IN);
      await page.getByRole("tab", { name: needsAHand.views.snoozed(KINDS) }).click();
      await expect(page.getByRole("region", { name: tasks.snooze.title }).getByRole("listitem")).toHaveCount(KINDS);
      await holds(page, size, "Snoozed", "main");
    });

    test("holds a task of every kind on their client's page", async ({ page }) => {
      await openClient(page, `/clients/${CLIENT.id}/visits`, {
        ...SIGNED_IN,
        "GET /api/tasks": json(EVERY_KIND),
        "GET /api/alerts": json(NO_ALERTS),
      });
      await expect(openTasks(page).getByText(tasks.groups.erasure_follow_up, { exact: true })).toBeVisible();
      await holds(page, size, "their page", "main");
    });
  });

/** A move to call about: the kind with most to do beside its main button, five in all. */
const MOVE: typeof EVERY_KIND = {
  ...EVERY_KIND,
  staff: ["ops@localhost"],
  groups: EVERY_KIND.groups
    .filter(({ group }) => group === "untold_move")
    .map((group) => ({
      ...group,
      tasks: group.tasks.map((task) => ({
        ...task,
        person: task.person === null ? null : { ...task.person, mobile: "+919000004471" },
      })),
    })) as typeof EVERY_KIND.groups,
};

for (const width of [390, 320])
  test(`keeps every step of a task inside the foot of its drawer, at ${String(width)} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await open(page, MOVE, NO_ALERTS, SIGNED_IN);
    await list(page).getByRole("button").first().click();
    const foot = page.getByRole("dialog").locator("[data-panel-foot]");
    const steps = foot.locator("a, button");
    await expect(steps).toHaveCount(6);
    const past = await foot.evaluate((edge) => {
      const box = edge.getBoundingClientRect();
      const { paddingLeft, paddingRight } = getComputedStyle(edge);
      return [...edge.querySelectorAll("a, button")]
        .filter((step) => {
          const { left, right } = step.getBoundingClientRect();
          return left < box.left + parseFloat(paddingLeft) - 1 || right > box.right - parseFloat(paddingRight) + 1;
        })
        .map((step) => step.textContent);
    });
    expect(past).toEqual([]);
  });
