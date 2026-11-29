// The switch to roles on Staff (docs/decisions/0337-the-switch.md): whoever runs access sees each person's grants
// matched to roles, ticks which to give, sees what a person would lose, and uses roles once ROLES is typed; for a week
// after, Staff says when roles took over and offers to switch back.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, json, type Answers, type OpsReply } from "./fixtures.ts";
import { deleting } from "../../apps/ops/src/content/common.ts";
import { roles as copy } from "../../apps/ops/src/content/roles.ts";
import { ROUTE_NEEDS } from "../../src/policy/console-routes.ts";
import { BUILT_IN_ROLES } from "../../src/policy/roles.ts";

const AT = "2026-11-24T07:03:54.415Z";
const OWNER = "owner@maneman.in";
const ANITA = "anita.rao@maneman.in";

const BOOK: OpsReply<"/api/roles"> = {
  built_in: Object.entries(BUILT_IN_ROLES).map(([key, role]) => ({ key, name: role.name, levels: role.levels })),
  custom: [],
  held: [],
  model: "grants",
  roles_since: null,
};

const grant = (department: "admin" | "finance", level: "view" | "manage") =>
  ({ department, level, geography: "national", place: null }) as const;

const STAFF: OpsReply<"/api/staff"> = {
  enforced: { on: false, set_by: null, set_at: null },
  may_run_access: true,
  people: [OWNER, ANITA].map((email) => ({
    email,
    active: true,
    grants: [email === OWNER ? grant("admin", "manage") : grant("finance", "view")],
    added_by: OWNER,
    added_at: AT,
    changed_by: null,
    changed_at: null,
  })),
  service_tokens: [],
  zones: [{ name: "NCR", cities: ["Gurgaon"] }],
  cities: ["Gurgaon"],
};

const PROPOSAL: OpsReply<"/api/access/proposal"> = {
  people: [
    { email: OWNER, roles: [{ role: "admin", geography: "national", place: null }] },
    { email: ANITA, roles: [{ role: "viewer", geography: "national", place: null }] },
  ],
};

const ADMIN = json({
  signed_in_as: OWNER,
  sign_out: null,
  cities: [],
  every_city: true,
  staff: {
    enforced: false,
    listed: true,
    grants: [grant("admin", "manage")],
    model: "grants",
    roles: [],
    may_call: Object.keys(ROUTE_NEEDS),
  },
});

async function openStaff(page: Page, extra: Answers = {}) {
  await answer(page, {
    "GET /api/whoami": ADMIN,
    "GET /api/staff": json(STAFF),
    "GET /api/roles": json(BOOK),
    "GET /api/access/proposal": json(PROPOSAL),
    ...extra,
  });
  await page.goto("/settings/staff");
}

const sent = (page: Page) =>
  page.waitForRequest((request) => request.url().endsWith("/api/access/roles") && request.method() === "POST");

test("proposes each person's roles, says what one would lose, and uses the roles ticked once ROLES is typed", async ({
  page,
}) => {
  const switched = { model: "roles", roles_since: AT, enforced: true };
  await openStaff(page, { "POST /api/access/roles": json(switched) });
  const panel = page.getByRole("region", { name: copy.switching.title });
  await expect(panel).toBeVisible();
  const viewer = copy.person.held(BUILT_IN_ROLES.viewer.name, "National");
  await expect(panel.getByRole("checkbox", { name: copy.switching.give(viewer) })).toBeChecked();
  await expect(panel.getByText(new RegExp(`${copy.areas.money}: View to None nationally`))).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  await panel.getByRole("checkbox", { name: copy.switching.give(viewer) }).uncheck();
  await panel.getByRole("button", { name: copy.switching.use.label() }).click();
  const confirm = panel.getByRole("button", { name: copy.switching.use.confirm, exact: true });
  await expect(confirm).toBeDisabled();
  await panel.getByRole("textbox", { name: deleting.typeToConfirm(copy.switching.typed) }).fill("roles");
  const request = sent(page);
  await confirm.click();
  expect((await request).postDataJSON()).toEqual({
    use: "roles",
    give: [{ email: OWNER, role: "admin", geography: "national", place: null }],
  });
});

test("says when roles took over and switches back within the week", async ({ page }) => {
  const since = new Date().toISOString();
  await openStaff(page, {
    "GET /api/roles": json({ ...BOOK, model: "roles", roles_since: since }),
    "POST /api/access/roles": json({ model: "grants", roles_since: null, enforced: true }),
  });
  const panel = page.getByRole("region", { name: copy.switching.decided.title });
  await expect(panel).toBeVisible();
  await panel.getByRole("button", { name: copy.switching.decided.back.label() }).click();
  const request = sent(page);
  await panel.getByRole("button", { name: copy.switching.decided.back.confirm, exact: true }).click();
  expect((await request).postDataJSON()).toEqual({ use: "grants" });
});
