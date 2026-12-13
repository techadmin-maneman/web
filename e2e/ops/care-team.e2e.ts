// The Care team's table (docs/decisions/0368-console-columns-by-what-they-hold.md): the spare room shared out, where it
// had stood beside the e-mail address, and no wider than the page on a laptop, where it scrolled.

import { expect, test } from "../support.ts";
import { answer, json, type OpsReply } from "./fixtures.ts";
import { expectTableFits, expectTotals } from "./table-fits.ts";
import { care } from "../../apps/ops/src/content/care.ts";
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
