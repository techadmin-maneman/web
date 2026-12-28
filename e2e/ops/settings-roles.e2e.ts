// Settings › Team › Roles, and each person's roles on Staff (docs/decisions/0335-roles.md): a built-in role only reads
// and is copied to make one of the business's own; one of their own changes an area at a time and asks before it is
// deleted from those who hold it. On Staff, a person's roles read in one line, and their record gives and takes one
// back, saying what that adds or takes away, and what their roles let them see.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, changedBy, empty, fails, json, type Answers, type OpsReply } from "./fixtures.ts";
import { wordsStart } from "./words-start.ts";
import { roles as copy } from "../../apps/ops/src/content/roles.ts";
import { settings as settingsCopy } from "../../apps/ops/src/content/settings.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { askedIn, DISMISS } from "../../packages/ui/words.ts";
import { BUILT_IN_ROLES } from "../../src/policy/roles.ts";
import { ROUTE_NEEDS } from "../../src/policy/console-routes.ts";
import { rolesOf } from "./fixtures/whoami.ts";
import { drawerNamed } from "./form-drawer.ts";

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
};

const STAFF: OpsReply<"/api/staff"> = {
  enforced: { on: false, set_by: null, set_at: null },
  may_run_access: true,
  people: [
    {
      email: "owner@maneman.in",
      active: true,
      mobile: null,
      added_by: "migration 0069",
      added_at: AT,
      changed_by: null,
      changed_at: null,
    },
    {
      email: "gurgaon.lead@maneman.in",
      active: true,
      mobile: null,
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

const NATIONAL_ADMIN = rolesOf([{ department: "admin", level: "manage", geography: "national", place: null }]);

/** Signed in with these roles; while the list is not enforced, every call goes ahead, as the API answers. */
const signedIn = (
  roles: OpsReply<"/api/whoami">["staff"]["roles"],
  enforced = false,
  mayCall: readonly string[] = Object.keys(ROUTE_NEEDS),
) =>
  json({
    signed_in_as: "owner@maneman.in",
    sign_out: null,
    cities: [],
    every_city: true,
    staff: { enforced, listed: true, roles, may_call: mayCall },
  });

async function openRoles(page: Page, extra: Answers = {}): Promise<void> {
  await answer(page, { "GET /api/whoami": signedIn(NATIONAL_ADMIN), "GET /api/roles": json(ROLES), ...extra });
  await page.goto("/settings/roles");
  await expect(page.getByRole("heading", { level: 2, name: copy.title })).toBeVisible();
}

const sent = (page: Page, method: string, path: string) =>
  page.waitForRequest((request) => request.url().includes(path) && request.method() === method);

test("lists the built-in roles and the business's own, each with who holds it", async ({ page }) => {
  await openRoles(page);
  const admin = page
    .getByRole("row")
    .filter({ has: page.getByRole("button", { name: copy.open(BUILT_IN_ROLES.admin.name) }) });
  await expect(admin).toContainText(copy.builtIn);
  await expect(admin.getByRole("cell").last()).toHaveText(copy.holders("owner@maneman.in", 0));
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

/** The question in the drawer, its title and the words beneath it. */
async function expectAsked(drawer: Locator, words: string) {
  for (const said of askedIn(words)) await expect(drawer.locator("[data-question]")).toContainText(said ?? "");
}

test("changes one of the business's own an area at a time, and asks before deleting it from those who hold it", async ({
  page,
}) => {
  // Read again once it is deleted, the book has one a colleague added meanwhile.
  const later = { ...ROLES, custom: [{ id: "day", name: "Day desk", levels: {} }], held: ROLES.held.slice(0, 1) };
  const deleting = changedBy(ROLES, later, empty(204));
  await openRoles(page, {
    "GET /api/roles": deleting.read,
    "PATCH /api/roles/{id}": json(ROLES),
    "DELETE /api/roles/{id}": deleting.write,
  });
  await page.getByRole("button", { name: copy.open("Night desk") }).click();
  const drawer = await drawerNamed(page, "Night desk");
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
  await expectAsked(drawer, copy.heldWarning("Night desk", "gurgaon.lead@maneman.in"));
  const removal = sent(page, "DELETE", "/api/roles/night");
  await drawer.getByRole("button", { name: copy.deleting.confirm, exact: true }).click();
  expect((await removal).url()).toContain("confirm=true");
  await expect(page.getByRole("button", { name: copy.open("Night desk") })).toHaveCount(0);
  await expect(page.getByRole("button", { name: copy.open("Day desk") })).toBeVisible();
});

async function openStaff(page: Page, extra: Answers = {}) {
  await answer(page, {
    "GET /api/whoami": signedIn(NATIONAL_ADMIN),
    "GET /api/staff": json(STAFF),
    "GET /api/roles": json(ROLES),
    ...extra,
  });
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
  const title = record.getByRole("heading", { name: copy.person.title });
  // Each role at the drawer's edge, under the heading.
  const held = record.getByText("Night desk", { exact: true });
  expect(await wordsStart(held)).toBe(await wordsStart(title));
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
  const form = page.getByRole("dialog").getByRole("group", { name: copy.person.give });
  await form.getByLabel(copy.person.role).selectOption({ label: BUILT_IN_ROLES.city_manager.name });
  const place = form.getByLabel(settingsCopy.staff.form.place);
  await expect(place.locator("option", { hasText: settingsCopy.staff.national })).toHaveCount(0);
  await place.selectOption("city:Gurgaon");
  await expect(form.getByText(copy.sight.adds("Gurgaon", ""), { exact: false })).toContainText(
    copy.sight.entries.money,
  );
  const request = sent(page, "POST", "/api/staff/roles");
  await page.getByRole("dialog").getByRole("button", { name: copy.person.give, exact: true }).click();
  expect((await request).postDataJSON()).toEqual({
    email: "gurgaon.lead@maneman.in",
    role: "city_manager",
    geography: "city",
    place: "Gurgaon",
  });
});

test("takes a role back, saying what it takes away, and shows the roles as they are read again", async ({ page }) => {
  const none = { ...ROLES, held: ROLES.held.slice(0, 1) };
  // A colleague gives another while the record is open.
  const given = { ...none, held: [...none.held, { ...ROLES.held[1], id: 3, role: "finance" }] };
  const taking = changedBy(ROLES, given, json(none));
  await openStaff(page, { "GET /api/roles": taking.read, "POST /api/staff/roles/take": taking.write });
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

  const lead = page
    .getByRole("row")
    .filter({ has: page.getByRole("button", { name: settingsCopy.staff.open("gurgaon.lead@maneman.in") }) });
  await record.getByRole("button", { name: /Close/ }).click();
  await expect(lead).toContainText(copy.person.held(FINANCE, "Gurgaon"));
});

test("says the roles did not load where reading them again is refused once one is taken back", async ({ page }) => {
  let phase: "before" | "refused" | "back" = "before";
  const none = { ...ROLES, held: ROLES.held.slice(0, 1) };
  await openStaff(page, {
    "GET /api/roles": (route) =>
      phase === "refused" ? fails(403, "not_permitted")(route) : json(phase === "before" ? ROLES : none)(route),
    "POST /api/staff/roles/take": (route) => {
      phase = "refused";
      return json(none)(route);
    },
  });
  const record = await staffRecord(page, "gurgaon.lead@maneman.in");
  const named = copy.person.held("Night desk", "Gurgaon");
  await record.getByRole("button", { name: copy.person.take.label(named) }).click();
  await record.getByRole("button", { name: copy.person.take.confirm, exact: true }).click();
  await expect(record.getByText(copy.person.none)).toBeVisible();
  await record.getByRole("button", { name: /Close/ }).click();

  await expect(page.getByText(copy.person.failed)).toBeVisible();
  phase = "back";
  await page.getByRole("button", { name: copy.person.retry }).click();
  await expect(page.getByText(copy.person.failed)).toBeHidden();
  const lead = page
    .getByRole("row")
    .filter({ has: page.getByRole("button", { name: settingsCopy.staff.open("gurgaon.lead@maneman.in") }) });
  await expect(lead).toContainText(copy.person.noneShort);
});

test("offers adding, copying, changing and deleting roles to a national Admin alone, even before enforcing", async ({
  page,
}) => {
  await openRoles(page, { "GET /api/whoami": signedIn([]) });
  await expect(page.getByRole("button", { name: copy.add })).toHaveCount(0);
  await page.getByRole("button", { name: copy.open(FINANCE) }).click();
  const builtIn = page.getByRole("dialog", { name: FINANCE });
  await expect(builtIn.getByText(copy.fixed, { exact: true })).toBeVisible();
  await expect(builtIn.getByRole("button", { name: copy.copy })).toHaveCount(0);
  await builtIn.getByRole("button", { name: /Close/ }).click();
  await page.getByRole("button", { name: copy.open("Night desk") }).click();
  const own = page.getByRole("dialog", { name: "Night desk" });
  await expect(own.getByRole("button", { name: new RegExp(`^${EDITING.change}`) })).toHaveCount(0);
  await expect(own.getByRole("button", { name: copy.deleting.label("Night desk") })).toHaveCount(0);
});

test("deletes a role nobody was named holding unconfirmed, and reads who holds it when someone does", async ({
  page,
}) => {
  const spare = { ...ROLES, custom: [...ROLES.custom, { id: "spare", name: "Spare desk", levels: {} }] };
  await openRoles(page, { "GET /api/roles": json(spare), "DELETE /api/roles/{id}": fails(409, "in_use") });
  await page.getByRole("button", { name: copy.open("Spare desk") }).click();
  const drawer = page.getByRole("dialog", { name: "Spare desk" });
  await drawer.getByRole("button", { name: copy.deleting.label("Spare desk") }).click();
  await expect(drawer.getByText(copy.deleting.warning("Spare desk"))).toBeVisible();
  // Someone was given it since the page read the roles: the API refuses, and the roles are read again.
  const given = {
    ...spare,
    held: [...spare.held, { ...ROLES.held[0], id: 9, email: "new.lead@maneman.in", role: "spare" }],
  } as OpsReply<"/api/roles">;
  await answer(page, { "GET /api/roles": json(given), "DELETE /api/roles/{id}": fails(409, "in_use") });
  const removal = sent(page, "DELETE", "/api/roles/spare");
  await drawer.getByRole("button", { name: copy.deleting.confirm, exact: true }).click();
  expect((await removal).url()).toContain("confirm=false");
  await expect(drawer.getByText(copy.errors.in_use)).toBeVisible();
  await drawer.getByRole("button", { name: copy.deleting.label("Spare desk") }).click();
  await expectAsked(drawer, copy.heldWarning("Spare desk", "new.lead@maneman.in"));
});

test("gives a Zone manager only a zone, and Admin no place but national", async ({ page }) => {
  await openStaff(page);
  const record = await staffRecord(page, "gurgaon.lead@maneman.in");
  await record.getByRole("button", { name: copy.person.give }).click();
  const form = page.getByRole("dialog").getByRole("group", { name: copy.person.give });
  await form.getByLabel(copy.person.role).selectOption({ label: BUILT_IN_ROLES.zone_manager.name });
  const place = form.getByLabel(settingsCopy.staff.form.place);
  await expect(place).toHaveValue("zone:NCR");
  await expect(place.locator("option")).toHaveText([settingsCopy.staff.zone("NCR")]);
  await form.getByLabel(copy.person.role).selectOption({ label: BUILT_IN_ROLES.admin.name });
  await expect(form.getByLabel(settingsCopy.staff.form.place)).toHaveCount(0);
});

test("keeps Give and Take back from whoever may not give roles, and says the record shows their own places'", async ({
  page,
}) => {
  await openStaff(page, {
    "GET /api/whoami": signedIn([], true, ["GET /api/staff", "GET /api/roles"]),
    "GET /api/staff": json({ ...STAFF, may_run_access: false }),
  });
  const record = await staffRecord(page, "gurgaon.lead@maneman.in");
  await expect(record.getByText(copy.person.yourPlaces)).toBeVisible();
  await expect(record.getByRole("button", { name: copy.person.give })).toHaveCount(0);
  await expect(record.getByRole("button", { name: /^Take back / })).toHaveCount(0);
});

test("says why a role was not given or taken back", async ({ page }) => {
  await openStaff(page, {
    "POST /api/staff/roles": fails(403, "not_permitted"),
    "POST /api/staff/roles/take": fails(409, "last_admin"),
  });
  const record = await staffRecord(page, "owner@maneman.in");
  await record.getByRole("button", { name: copy.person.give }).click();
  const form = page.getByRole("dialog").getByRole("group", { name: copy.person.give });
  await page.getByRole("dialog").getByRole("button", { name: copy.person.give, exact: true }).click();
  await expect(form.getByText(copy.person.errors.not_permitted)).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: DISMISS.cancel, exact: true }).click();

  const admin = copy.person.held(BUILT_IN_ROLES.admin.name, settingsCopy.staff.national);
  await record.getByRole("button", { name: copy.person.take.label(admin) }).click();
  await record.getByRole("button", { name: copy.person.take.confirm, exact: true }).click();
  await expect(record.getByText(copy.person.errors.last_admin)).toBeVisible();
});

test("says the roles did not load, rather than that nobody holds one", async ({ page }) => {
  await openStaff(page, { "GET /api/roles": fails(403, "not_permitted") });
  await expect(page.getByText(copy.person.failed).first()).toBeVisible();
  const lead = page
    .getByRole("row")
    .filter({ has: page.getByRole("button", { name: settingsCopy.staff.open("gurgaon.lead@maneman.in") }) });
  await expect(lead).not.toContainText(copy.person.noneShort);
});
