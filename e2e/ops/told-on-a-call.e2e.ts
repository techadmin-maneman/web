// Whoever was told on a call of a visit they do not have, on their page (apps/ops/src/clients/OpenTasks.tsx): what they were
// told is read whole at a laptop's width, to its day and time. Every name is made up.

import { expect, test } from "../support.ts";
import { openClient, openTasks } from "./clients-fixtures.ts";
import { CLIENT, json, type OpsReply } from "./fixtures.ts";
import { EVERY_KIND } from "./fixtures/every-task.ts";
import { signedInLocally } from "./fixtures/whoami.ts";
import { NO_ALERTS } from "./tasks-fixtures.ts";
import { tasks } from "../../apps/ops/src/content.ts";

type Board = OpsReply<"/api/tasks">;
const [STILL, TO] = ["2027-09-23T05:30:00.000Z", "2027-09-24T03:30:00.000Z"];
const VISIT = "98000000-0000-4000-8000-000000000090";

/** The two kinds alone, their lines at their longest but for `noCalls`. */
const told = (noCalls: boolean): Board => ({
  ...EVERY_KIND,
  groups: EVERY_KIND.groups
    .filter(({ group }) => group === "told_booked" || group === "told_moved")
    .map((group) => ({
      ...group,
      tasks: group.tasks.map((task) => {
        if (task.facts.group === "told_booked") return { ...task, facts: { ...task.facts, to: TO, no_calls: noCalls } };
        if (task.facts.group !== "told_moved") return task;
        const facts = { ...task.facts, to: TO, still: STILL, visit_id: VISIT, no_calls: noCalls };
        return { ...task, facts, visit: { id: VISIT, starts_at: STILL } };
      }),
    })),
});

for (const width of [1280, 1440])
  for (const noCalls of [false, true])
    test(`reads whole on their page at ${String(width)}${noCalls ? ", asked not to be called" : ""}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await openClient(page, `/clients/${CLIENT.id}/visits`, {
        "GET /api/whoami": signedInLocally(["Gurgaon"]),
        "GET /api/tasks": json(told(noCalls)),
        "GET /api/alerts": json(NO_ALERTS),
      });
      for (const group of ["told_booked", "told_moved"] as const) {
        const words = openTasks(page)
          .getByText(tasks.groups[group], { exact: true })
          .locator("xpath=following-sibling::*[1]");
        await expect(words).toContainText("24 Sep");
        const cut = await words.evaluate((line) => line.scrollWidth - line.clientWidth);
        expect(cut, `${group} is cut short`).toBeLessThanOrEqual(0);
      }
    });
