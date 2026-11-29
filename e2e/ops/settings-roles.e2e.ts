// Settings › Team › Roles, and each person's roles on Staff (docs/decisions/0335-roles.md): a built-in role only reads
// and is copied to make one of the business's own; one of their own changes an area at a time and asks before it is
// deleted from those who hold it. On Staff, a person's roles read in one line, and their record gives and takes one
// back, saying what that adds or takes away, and what their roles let them see.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, empty, json, type Answers, type OpsReply } from "./fixtures.ts";
import { roles as copy } from "../../apps/ops/src/content/roles.ts";
import { settings as settingsCopy } from "../../apps/ops/src/content/settings.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { BUILT_IN_ROLES } from "../../src/policy/roles.ts";

const AT = "2026-11-24T07:03:54.415Z";
const FINANCE = BUILT_IN_ROLES.finance.name;

const ROLES: OpsReply<"/api/roles"> = {
  built_in: Object.entries(BUILT_IN_ROLES).map(([key, role]) => ({ key, name: role.name, levels: role.levels })),
  custom: [{ id: "night", name: "Night desk", levels: { dispatch: "act", clients_care: "view" } }],
  held: [
    {
      id: 1,
      email: "owner@maneman.in",
      role: "admin",
      geography: "national",
      place: null,
      given_by: "owner@maneman.in",
      given_at: AT,
    },
    {
      id: 2,
      email: "gurgaon.lead@maneman.in",
      role: "night",
      geography: "city",
      place: "Gurgaon",
      given_by: "owner@maneman.in",
      given_at: AT,
    },
  ],
  model: "grants",
};

const STAFF: OpsReply<"/api/staff"> = {
  enforced: { on: false, set_by: null, set_at: null },
  may_run_access: true,
  people: [
    {
      email: "owner@maneman.in",
      active: true,
      grants: [{ department: "admin", level: "manage", geography: "national", place: null }],
      added_by: "migration 0069",
      added_at: AT,
      changed_by: null,
      changed_at: null,
    },
    {
      email: "gurgaon.lead@maneman.in",
      active: true,
      grants: [{ department: "operations", level: "act", geography: "city", place: "Gurgaon" }],
      added_by: "owner@maneman.in",
      added_at: AT,
      changed_by: null,
      changed_at: null,
    },
  ],
  service_tokens: [],
  zones: [{ name: "NCR", cities: ["Gurgaon", "Delhi"] }],
  cities: ["Gurgaon", "Delhi", "Mumbai"],
};

async function openRoles(page: Page, extra: Answers = {}): Promise<void> {
  await answer(page, { "GET /api/roles": json(ROLES), ...extra });
  await page.goto("/settings/roles");
  await expect(page.getByRole("heading", { level: 2, name: copy.title })).toBeVisible();
}

const sent = (page: Page, method: string, path: string) =>
  page.waitForRequest((request) => request.url().includes(path) && request.method() === method);

test("lists the built-in roles and the business's own, each with who holds it", async ({ page }) => {
  await openRoles(page);
  await expect(page.getByText(copy.notYet)).toBeVisible();
  const admin = page
    .getByRole("row")
    .filter({ has: page.getByRole("button", { name: copy.open(BUILT_IN_ROLES.admin.name) }) });
  await expect(admin).toContainText(copy.builtIn);
  await expect(admin).toContainText(copy.holders(1));
  const night = page.getByRole("row").filter({ has: page.getByRole("button", { name: copy.open("Night desk") }) });
  await expect(night).toContainText(copy.custom);
  expect(await axeViolations(page)).toEqual([]);
});

test("reads a built-in role's levels, and copies it to make one of the business's own", async ({ page }) => {
  await openRoles(page, { "POST /api/roles": json(ROLES, 201) });
  await page.getByRole("button", { name: copy.open(FINANCE) }).click();
  const drawer = page.getByRole("dialog", { name: FINANCE });
  await expect(drawer.getByText(copy.fixed)).toBeVisible();
  await expect(drawer.getByRole("button", { name: new RegExp(`^${EDITING.change}`) })).toHaveCount(0);
  await drawer.getByRole("button", { name: copy.copy }).click();

  const form = page.getByRole("dialog", { name: copy.addTitle });
  await expect(form.getByLabel(copy.name)).toHaveValue(copy.copyName(FINANCE));
  await form.getByLabel(copy.areas.growth, { exact: true }).selectOption("none");
  const request = sent(page, "POST", "/api/roles");
  await form.getByRole("button", { name: copy.save, exact: true }).click();
  const { growth, ...levels } = BUILT_IN_ROLES.finance.levels;
  expect(growth).toBe("view");
  expect((await request).postDataJSON()).toEqual({ name: copy.copyName(FINANCE), levels });
  expect(await axeViolations(page)).toEqual([]);
});

test("changes one of the business's own an area at a time, and asks before deleting it from those who hold it", async ({
  page,
}) => {
  await openRoles(page, { "PATCH /api/roles/{id}": json(ROLES), "DELETE /api/roles/{id}": empty(204) });
  await page.getByRole("button", { name: copy.open("Night desk") }).click();
  const drawer = page.getByRole("dialog", { name: "Night desk" });
  const money = copy.areas.money;
  await drawer.getByRole("button", { name: `${EDITING.change} ${money}` }).click();
  await drawer.getByRole("combobox", { name: money }).selectOption("view");
  const change = sent(page, "PATCH", "/api/roles/night");
  await drawer.getByRole("button", { name: EDITING.save }).click();
  expect((await change).postDataJSON()).toEqual({
    name: "Night desk",
    levels: { dispatch: "act", clients_care: "view", money: "view" },
  });

  await drawer.getByRole("button", { name: copy.deleting.label("Night desk") }).click();
  await expect(drawer.getByText(copy.heldWarning("Night desk", "gurgaon.lead@maneman.in"))).toBeVisible();
  const removal = sent(page, "DELETE", "/api/roles/night");
  await drawer.getByRole("button", { name: copy.deleting.confirm, exact: true }).click();
  expect((await removal).url()).toContain("confirm=true");
  await expect(page.getByRole("button", { name: copy.open("Night desk") })).toHaveCount(0);
});

async function openStaff(page: Page, extra: Answers = {}) {
  await answer(page, { "GET /api/staff": json(STAFF), "GET /api/roles": json(ROLES), ...extra });
  await page.goto("/settings/staff");
  await expect(page.getByRole("heading", { level: 2, name: settingsCopy.staff.title })).toBeVisible();
}

const staffRecord = async (page: Page, email: string) => {
  await page.getByRole("button", { name: settingsCopy.staff.open(email) }).click();
  return page.getByRole("dialog", { name: email });
};

test("reads each person's roles in one line, and what their roles let them see", async ({ page }) => {
  await openStaff(page);
  const lead = page
    .getByRole("row")
    .filter({ has: page.getByRole("button", { name: settingsCopy.staff.open("gurgaon.lead@maneman.in") }) });
  await expect(lead).toContainText(copy.person.held("Night desk", "Gurgaon"));

  const record = await staffRecord(page, "gurgaon.lead@maneman.in");
  await expect(record.getByRole("heading", { name: copy.person.title })).toBeVisible();
  const sight = record.getByRole("region", { name: copy.sight.title });
  await expect(sight).toContainText("Gurgaon");
  await expect(sight).toContainText(copy.sight.entries.dispatch);
  await expect(sight).toContainText(copy.sight.noMoney);
  expect(await axeViolations(page)).toEqual([]);
});

test("gives a role at the kind of place it is held, saying what it adds", async ({ page }) => {
  await openStaff(page, { "POST /api/staff/roles": json(ROLES) });
  const record = await staffRecord(page, "gurgaon.lead@maneman.in");
  await record.getByRole("button", { name: copy.person.give }).click();
  const form = record.getByRole("group", { name: copy.person.give });
  await form.getByLabel(copy.person.role).selectOption({ label: BUILT_IN_ROLES.city_manager.name });
  const place = form.getByLabel(settingsCopy.staff.form.place);
  await expect(place.locator("option", { hasText: settingsCopy.staff.national })).toHaveCount(0);
  await place.selectOption("city:Gurgaon");
  await expect(form.getByText(copy.sight.adds("Gurgaon", ""), { exact: false })).toContainText(
    copy.sight.entries.money,
  );
  const request = sent(page, "POST", "/api/staff/roles");
  await form.getByRole("button", { name: copy.person.give, exact: true }).click();
  expect((await request).postDataJSON()).toEqual({
    email: "gurgaon.lead@maneman.in",
    role: "city_manager",
    geography: "city",
    place: "Gurgaon",
  });
});

test("takes a role back, saying what it takes away", async ({ page }) => {
  await openStaff(page, { "POST /api/staff/roles/take": json({ ...ROLES, held: ROLES.held.slice(0, 1) }) });
  const record = await staffRecord(page, "gurgaon.lead@maneman.in");
  const named = copy.person.held("Night desk", "Gurgaon");
  await record.getByRole("button", { name: copy.person.take.label(named) }).click();
  await expect(record.getByText(copy.sight.takes("Gurgaon", ""), { exact: false })).toContainText(
    copy.sight.entries.dispatch,
  );
  const request = sent(page, "POST", "/api/staff/roles/take");
  await record.getByRole("button", { name: copy.person.take.confirm, exact: true }).click();
  expect((await request).postDataJSON()).toEqual({ id: 2 });
  await expect(record.getByText(copy.person.none)).toBeVisible();
});
