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
      await page.getByRole("button", { name: needsAHand.views.snoozed(KINDS) }).click();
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
