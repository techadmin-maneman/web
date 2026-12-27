// An erasure's leftovers in Zoho on the Tasks board (docs/decisions/0066-erasure-all-or-nothing.md): the CRM record's
// history and its recycle bin, which Care finish by hand and close once done.

import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { type OpsReply, LISTED_WHOLE } from "./fixtures.ts";
import { closing, keptBoard, kindsListed, NO_ALERTS, open } from "./tasks-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";

/** Two tries at calling the first, the later by the ID its provider gave. */
const CALLS = ["provider 7c000000-0000-4000-8000-000000000001.1", "provider 8d000000-0000-4000-8000-000000000001"];

/** Two erasures Care finish by hand: one called, whose lead is named, and one that never reached Zoho. */
export const ERASURE_BOARD: OpsReply<"/api/tasks"> = {
  overdue: 0,
  truncated: false,
  low_stock_places: 0,
  stock_to_send: 0,
  snoozed: [],
  lapsed: 0,
  staff: [],
  groups: [
    {
      group: "erasure_follow_up",
      count: 2,
      ...LISTED_WHOLE,
      closable: true,
      snoozable: false,
      tasks: [
        {
          id: "99000000-0000-4000-8000-000000000001",
          person: { id: "11000000-0000-4000-8000-000000000001", name: "Erased" },
          facts: {
            group: "erasure_follow_up",
            lead: "610500000001",
            person: "11000000-0000-4000-8000-000000000001",
            calls: CALLS,
          },
          detail: "610500000001",
          since: "2027-09-21T06:00:00.000Z",
          due: "2027-09-21T14:00:00.000Z",
          owner: null,
        },
        {
          id: "99000000-0000-4000-8000-000000000002",
          person: { id: "11000000-0000-4000-8000-000000000002", name: "Erased" },
          facts: { group: "erasure_follow_up", lead: null, person: "11000000-0000-4000-8000-000000000002", calls: [] },
          detail: null,
          since: "2027-09-21T07:00:00.000Z",
          due: "2027-09-21T15:00:00.000Z",
          owner: null,
        },
      ],
    },
  ],
};

// Erasure blanks the CRM fields but leaves their history and the recycle bin.
test("lists an erasure's leftovers in Zoho, naming the lead, and closes one once done", async ({ page }) => {
  const closed: unknown[] = [];
  const kept = keptBoard(ERASURE_BOARD);
  await open(page, ERASURE_BOARD, NO_ALERTS, {
    "GET /api/tasks": kept.read,
    "POST /api/tasks/{group}/{id}/close": async (route) => {
      closed.push({ url: new URL(route.request().url()).pathname, body: route.request().postDataJSON() as unknown });
      await kept.gone()(route);
    },
  });
  await expect.poll(() => kindsListed(page)).toEqual([opsCopy.tasks.groups.erasure_follow_up]);
  const lead = opsCopy.tasks.subs.erasure_follow_up("610500000001", "11000000-0000-4000-8000-000000000001", CALLS);
  await expect(page.getByText(lead)).toBeVisible();
  await expect(
    page.getByText(opsCopy.tasks.subs.erasure_follow_up(null, "11000000-0000-4000-8000-000000000002", [])),
  ).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  await page.getByRole("button", { name: lead }).click();
  // The board names the erased person as their record does, which the drawer takes as its title.
  const erased = ERASURE_BOARD.groups[0]?.tasks[0]?.person?.name ?? "";
  const drawer = page.getByRole("dialog", { name: erased });
  await drawer.getByRole("button", { name: opsCopy.tasks.close.erasureFollowUp.open }).click();
  // Nothing is asked of ops: the person is erased, and no words are kept about them.
  await expect(closing(page)).toBeVisible();
  await expect(closing(page).getByRole("textbox")).toHaveCount(0);
  await closing(page).getByRole("button", { name: opsCopy.tasks.close.confirm }).click();
  await expect
    .poll(() => closed)
    .toEqual([
      {
        url: "/api/tasks/erasure_follow_up/99000000-0000-4000-8000-000000000001/close",
        body: { reason: opsCopy.tasks.close.erasureFollowUp.open },
      },
    ]);
});

// A request about a client's own data runs on a time the law sets (docs/decisions/0307-the-people-rulings.md).
test("offers no Snooze on an erasure's leftovers, whose group the board says cannot be snoozed", async ({ page }) => {
  await open(page, ERASURE_BOARD, NO_ALERTS);
  const lead = opsCopy.tasks.subs.erasure_follow_up("610500000001", "11000000-0000-4000-8000-000000000001", CALLS);
  await page.getByRole("button", { name: lead }).click();
  const drawer = page.getByRole("dialog", { name: ERASURE_BOARD.groups[0]?.tasks[0]?.person?.name ?? "" });
  await expect(drawer.getByRole("button", { name: opsCopy.tasks.close.erasureFollowUp.open })).toBeVisible();
  await expect(drawer.getByRole("button", { name: opsCopy.tasks.snooze.button })).toHaveCount(0);
});
