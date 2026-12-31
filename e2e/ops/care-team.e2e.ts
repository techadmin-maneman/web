// The Care team's table (docs/decisions/0368-console-columns-by-what-they-hold.md): the spare room shared out, where it
// had stood beside the e-mail address, and no wider than the page on a laptop, where it scrolled.

import type { Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { answer, fails, json, type OpsReply } from "./fixtures.ts";
import { expectTableFits, expectTotals } from "./table-fits.ts";
import { care } from "../../apps/ops/src/content/care.ts";
import { WAITING_FOR } from "../../apps/ops/src/content/common.ts";
import { chooseDays, daysButton } from "./period.ts";
import { tables } from "../../packages/ui/words.ts";

const member = {
  email: "asha.venkataraman@maneman.test",
  on_team: true,
  name: "Asha Venkataraman",
  clients: 1240,
  weekly_off: [0, 3],
  leave: [],
  off_today: false,
  covered_by: null,
  on_shift_since: "2026-09-21T03:30:00.000Z",
  day_off: false,
  open_chats: 12,
  alert_devices: 2,
};

const TEAM = {
  team: [
    member,
    {
      ...member,
      email: "dev@maneman.test",
      name: null,
      clients: 0,
      open_chats: 0,
      on_shift_since: null,
      alert_devices: 0,
    },
  ],
  me: "ops@maneman.test",
} satisfies OpsReply<"/api/care-team">;

test("keeps the Care team to the page at every width, the name and the alerts beneath their neighbours where they have no column", async ({
  page,
}) => {
  await answer(page, { "GET /api/care-team": json(TEAM) });
  await page.goto("/settings/care-team");
  const table = page.getByRole("region", { name: care.team.title, exact: true }).getByRole("table");
  await expectTableFits(page, table);
  const asha = table.getByRole("row").filter({ hasText: member.email });
  await expect(asha.getByText(member.name).filter({ visible: true })).toHaveCount(1);
  await expect(asha.getByText(care.team.alerts.devices(2)).filter({ visible: true })).toHaveCount(1);
});

test("gives the Care team's e-mail addresses no more than half the table at a desk", async ({ page }) => {
  await answer(page, { "GET /api/care-team": json(TEAM) });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/settings/care-team");
  const table = page.getByRole("region", { name: care.team.title, exact: true }).getByRole("table");
  const address = table.getByRole("columnheader", { name: care.team.columns.member });
  const [whole, first] = await Promise.all([table.boundingBox(), address.boundingBox()]);
  expect((first?.width ?? Infinity) / (whole?.width ?? 1)).toBeLessThan(0.5);
});

test("adds up the clients the Care team looks after", async ({ page }) => {
  const [asha, dev] = TEAM.team;
  if (asha === undefined || dev === undefined) throw new Error("the team has two");
  await answer(page, { "GET /api/care-team": json({ ...TEAM, team: [asha, { ...dev, clients: 85 }] }) });
  await page.goto("/settings/care-team");
  const table = page.getByRole("region", { name: care.team.title, exact: true }).getByRole("table");
  await expectTotals(page, table, [tables.total, "1,325"]);
});

test("asks for a member's days of leave beneath their box when sent without them, and says which the API refused", async ({
  page,
}) => {
  const { team } = care;
  let sent = 0;
  await answer(page, {
    "GET /api/care-team": json(TEAM),
    "POST /api/care-team/leave": (route) => {
      sent += 1;
      return fails(400, "invalid_request", ["to"])(route);
    },
  });
  await page.goto("/settings/care-team");
  await page
    .getByRole("button", { name: team.open(member.email) })
    .filter({ visible: true })
    .first()
    .click();
  await page.getByRole("button", { name: team.addLeaveLabel(member.email) }).click();
  const form = page.getByRole("dialog");
  const add = form.getByRole("button", { name: team.add, exact: true });
  await add.click();
  await expect(daysButton(form)).toHaveAccessibleDescription(WAITING_FOR.days);
  expect(sent).toBe(0);
  await chooseDays(form, { from: "2026-09-01", to: "2026-09-02" });
  await add.click();
  await expect(daysButton(form)).toHaveAccessibleDescription(team.errors.to);
  expect(sent).toBe(1);
});

test("keeps the keyboard in a member's drawer once their leave is taken back", async ({ page }) => {
  const { team } = care;
  const leave = { id: "0192f0c4-0000-7000-8000-00000000aa01", from: "2027-10-04", to: "2027-10-05" };
  let takenBack = false;
  const read = (route: Route) => {
    const away = { ...member, leave: takenBack ? [] : [leave] };
    return json({ ...TEAM, team: TEAM.team.map((each) => (each.email === member.email ? away : each)) })(route);
  };
  await answer(page, {
    "GET /api/care-team": read,
    "POST /api/care-team/leave/{id}/delete": (route) => {
      takenBack = true;
      return json({ ok: true, leave: { email: member.email, from: leave.from, to: leave.to, leave_type: null } })(
        route,
      );
    },
  });
  await page.goto("/settings/care-team");
  await page
    .getByRole("button", { name: team.open(member.email) })
    .filter({ visible: true })
    .first()
    .click();
  const drawer = page.getByRole("dialog");
  await drawer.getByRole("button", { name: /4.*5 Oct/ }).click();
  await expect(drawer.getByText(team.noLeave)).toBeVisible();
  // Its button has gone with the leave: the drawer has it, or the drawer's title where the leave is read again only after
  // the drawer is let go; never the page beneath.
  await expect.poll(() => drawer.evaluate((panel) => panel.contains(document.activeElement))).toBe(true);
});

test("moves all of someone's clients in a step of their record, though they have left the team", async ({ page }) => {
  const { team } = care;
  const [asha, dev] = TEAM.team;
  if (asha === undefined || dev === undefined) throw new Error("the team has two");
  const left = { ...dev, on_team: false, clients: 12 };
  let isGone = true;
  const sent: unknown[] = [];
  await answer(page, {
    "GET /api/care-team": json({ ...TEAM, team: [asha, left] }),
    "POST /api/care-team/move-all": (route) => {
      sent.push(route.request().postDataJSON());
      return isGone ? fails(400, "invalid_request", ["to"])(route) : json({ moved: 12 })(route);
    },
  });
  await page.goto("/settings/care-team");
  await page
    .getByRole("button", { name: team.open(left.email) })
    .filter({ visible: true })
    .first()
    .click();
  const opener = page.getByRole("button", { name: team.moveAllLabel(left.email) });
  await expect(page.getByRole("button", { name: team.addLeaveLabel(left.email) })).toHaveCount(0);
  await opener.click();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  const move = page.getByRole("dialog").getByRole("button", { name: team.move, exact: true });
  await move.click();
  await expect(page.getByRole("dialog").getByLabel(team.moveAllTo)).toHaveAccessibleDescription(team.moveAllLeft);
  isGone = false;
  await move.click();
  await expect(move).toHaveCount(0);
  expect(sent).toEqual([
    { from: left.email, to: asha.email },
    { from: left.email, to: asha.email },
  ]);
});
