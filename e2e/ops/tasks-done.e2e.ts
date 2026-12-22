// The tasks that left the board, on a tab of their own (docs/decisions/0434-task-exits.md): how each left, who cleared
// it and when, narrowed by days, kind, how and who, a row opening it read only. Every name and number here is made up.

import type { Page, Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { json, type OpsReply } from "./fixtures.ts";
import { open } from "./tasks-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { states, tables } from "../../packages/ui/words.ts";

const copy = opsCopy.tasks.done;
const { views } = opsCopy.needsAHand;
type Done = OpsReply<"/api/tasks/done">;
type DoneTask = Done["tasks"][number];

const ASHA = "asha.rao@maneman.test";
const left = (id: string, change: Partial<DoneTask>): DoneTask => ({
  id,
  group: "lead_to_contact",
  person: { id: `p-${id}`, name: "Priya Sharma", mobile: "+919810000001" },
  erased: false,
  detail: null,
  how: "call_logged",
  reason: null,
  by: { kind: "staff", email: ASHA },
  opened_at: "2027-09-21T04:30:00.000Z",
  closed_at: "2027-09-22T04:10:00.000Z",
  due: "2027-09-21T05:30:00.000Z",
  ...change,
});

const DONE: Done = {
  tasks: [
    left("1", { facts: { group: "lead_to_contact", mobile: "+919810000001" } }),
    left("2", {
      group: "payment_owed",
      person: { id: "p-2", name: "Rohan Bhalla", mobile: "+919810000002" },
      how: "payment_recorded",
      by: { kind: "client" },
    }),
    left("3", {
      group: "recall_call",
      person: { id: "p-3", name: "Dev Malhotra", mobile: "+919810000003" },
      how: null,
      by: null,
      due: null,
    }),
    // A span from before spans kept their client: the API names nobody.
    left("4", { group: "address_to_confirm", person: null, how: null, by: null, due: null }),
  ],
  truncated: false,
  groups: ["lead_to_contact", "payment_owed", "recall_call", "address_to_confirm"],
  staff: [ASHA],
};

const panel = (page: Page) => page.getByRole("region", { name: copy.title });

/** Tasks opened on Done, each read of it kept: its query, as sent. */
async function openDone(page: Page): Promise<string[]> {
  const asked: string[] = [];
  await open(page, undefined, undefined, {
    "GET /api/tasks/done": (route: Route) => {
      asked.push(new URL(route.request().url()).search);
      return json(DONE)(route);
    },
  });
  await page.getByRole("button", { name: views.done, exact: true }).click();
  await expect(panel(page)).toBeVisible();
  return asked;
}

test("lists the tasks that left, how and who, and keeps the tab in the address", async ({ page }) => {
  const asked = await openDone(page);
  expect(asked).toEqual(["?from=2027-09-16&to=2027-09-22"]);
  const priya = panel(page).getByRole("row").filter({ hasText: "Priya Sharma" });
  await expect(priya).toContainText(copy.hows.call_logged);
  await expect(priya).toContainText("Asha Rao");
  await expect(panel(page).getByRole("row").filter({ hasText: "Rohan Bhalla" })).toContainText(
    copy.hows.payment_recorded,
  );
  const nobody = panel(page).getByRole("row").filter({ hasText: opsCopy.tasks.groups.address_to_confirm });
  await expect(nobody.getByRole("cell")).toHaveText([`—${states.none}`, `—${states.none}`, `—${states.none}`, /./]);
  expect(await axeViolations(page)).toEqual([]);
  expect(new URL(page.url()).searchParams.get("tab")).toBe("done");
  await page.reload();
  await expect(panel(page)).toBeVisible();
});

test("narrows by how, and Clear goes back to the last seven days", async ({ page }) => {
  const asked = await openDone(page);
  await page.getByRole("combobox", { name: copy.how, exact: true }).selectOption("call_logged");
  await expect.poll(() => asked.at(-1)).toBe("?from=2027-09-16&to=2027-09-22&how=call_logged");
  await page.getByRole("button", { name: tables.clear, exact: true }).click();
  await expect.poll(() => asked.at(-1)).toBe("?from=2027-09-16&to=2027-09-22");
});

test("opens a row read only in a drawer on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDone(page);
  await panel(page)
    .getByRole("button", { name: /Rohan Bhalla/ })
    .click();
  const drawer = page.getByRole("dialog", { name: "Rohan Bhalla" });
  await expect(drawer).toContainText(copy.hows.payment_recorded);
  await expect(drawer).toContainText(copy.left);
  await expect(drawer.getByRole("button")).toHaveCount(1);
  expect(await axeViolations(page)).toEqual([]);
});
