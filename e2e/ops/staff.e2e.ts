// Admin · Staff: who may use the console and with which roles, the switch that enforces it, and the service tokens let
// in. A person is added with their first role; their row opens their record, where whether they are let in changes
// where it reads (docs/decisions/0212-editing-in-place.md); a refusal is said in the page's own words.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, changedBy, fails, json, type Answers, type OpsReply } from "./fixtures.ts";
import { settings as settingsCopy } from "../../apps/ops/src/content/settings.ts";
import { deleting, EDITING } from "../../apps/ops/src/content/common.ts";
import { roles as rolesCopy } from "../../apps/ops/src/content/roles.ts";
import { BUILT_IN_ROLES } from "../../src/policy/roles.ts";
import { drawerNamed } from "./form-drawer.ts";

const AT = "2026-09-24T07:03:54.415Z";

const BOOK: OpsReply<"/api/staff"> = {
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
      email: "noida.lead@maneman.in",
      active: false,
      mobile: null,
      added_by: "owner@maneman.in",
      added_at: AT,
      changed_by: "owner@maneman.in",
      changed_at: AT,
    },
  ],
  service_tokens: [
    { client_id: "a1b2c3d4.access", label: "In use before the Staff list", added_by: "migration 0069", added_at: AT },
  ],
  zones: [{ name: "NCR", cities: ["Gurgaon", "Delhi", "Noida", "Faridabad", "Ghaziabad"] }],
  cities: ["Gurgaon", "Delhi", "Noida", "Faridabad", "Ghaziabad", "Mumbai", "Bengaluru"],
};

const held = (id: number, email: string, role: string, geography: string, place: string | null) => ({
  id,
  email,
  role,
  geography,
  place,
  given_by: "owner@maneman.in",
  given_at: AT,
});

const ROLES: OpsReply<"/api/roles"> = {
  built_in: Object.entries(BUILT_IN_ROLES).map(([key, role]) => ({ key, name: role.name, levels: role.levels })),
  custom: [],
  held: [
    held(1, "owner@maneman.in", "admin", "national", null),
    held(2, "noida.lead@maneman.in", "dispatcher", "city", "Noida"),
  ],
} as OpsReply<"/api/roles">;

async function open(page: Page, extra: Answers = {}): Promise<void> {
  await answer(page, { "GET /api/staff": json(BOOK), "GET /api/roles": json(ROLES), ...extra });
  await page.goto("/staff");
  await expect(page.getByRole("heading", { level: 2, name: settingsCopy.staff.title })).toBeVisible();
}

const posted = (page: Page, path: string) =>
  page.waitForRequest((request) => request.url().endsWith(path) && request.method() === "POST");

const copy = settingsCopy.staff;

const row = (page: Page, email: string) =>
  page.getByRole("row").filter({ has: page.getByRole("button", { name: copy.open(email) }) });

async function recordOf(page: Page, email: string) {
  // One switched off is in the folded panel beneath the list: it is opened first.
  const opener = page.getByRole("button", { name: copy.open(email) });
  const fold = page.getByText(settingsCopy.staff.switchedOff, { exact: true });
  await expect(opener.or(fold).first()).toBeVisible();
  if (!(await opener.isVisible())) await fold.click();
  await opener.click();
  return drawerNamed(page, email);
}

test("lists each person with their roles and whether they are let in", async ({ page }) => {
  await open(page);
  await expect(page).toHaveTitle("Staff · Settings · Mane Man Ops");

  await expect(row(page, "owner@maneman.in")).toContainText("Admin · National");
  // Someone switched off is in a folded panel of their own, beneath those let in.
  const switchedOff = page.getByRole("region", { name: settingsCopy.staff.switchedOff });
  await expect(row(page, "noida.lead@maneman.in")).toBeHidden();
  await switchedOff.getByText(settingsCopy.staff.switchedOff, { exact: true }).click();
  await expect(row(page, "noida.lead@maneman.in")).toContainText("Dispatcher · Noida");
  await expect(switchedOff.getByRole("row").filter({ hasText: "noida.lead@maneman.in" })).toHaveCount(1);
  await expect(switchedOff.getByRole("row").filter({ hasText: "owner@maneman.in" })).toHaveCount(0);
  await expect(page.getByText("a1b2c3d4.access")).toBeVisible();
});

test("adds a person with their first role, at a place", async ({ page }) => {
  await open(page, { "POST /api/staff": json(BOOK) });
  await page.getByRole("button", { name: copy.add }).click();
  const form = page.getByRole("group", { name: copy.form.addTitle });
  await form.getByLabel(copy.form.email).fill("delhi.care@maneman.in");
  await form.getByLabel(rolesCopy.person.role).selectOption("care_agent");
  await form.getByLabel(copy.form.place).selectOption("city:Delhi");

  const request = posted(page, "/api/staff");
  await page.getByRole("dialog").getByRole("button", { name: copy.form.add, exact: true }).click();
  expect((await request).postDataJSON()).toEqual({
    email: "delhi.care@maneman.in",
    active: true,
    first_role: { role: "care_agent", geography: "city", place: "Delhi" },
  });
  await expect(page.getByRole("status").filter({ hasText: copy.saved })).toBeVisible();
});

test("reads the roles again after an add, the list and the record saying so where that read fails", async ({
  page,
}) => {
  const added = {
    ...BOOK,
    people: [
      ...BOOK.people,
      { ...BOOK.people[0], email: "delhi.care@maneman.in", added_at: AT } as (typeof BOOK.people)[number],
    ],
  };
  const withAdded = {
    ...ROLES,
    held: [...ROLES.held, held(3, "delhi.care@maneman.in", "care_agent", "city", "Delhi")],
  };
  // The roles' read is down from the add until Try again, so every read after the add fails, the console's own too.
  let phase: "before" | "down" | "back" = "before";
  const books = { before: ROLES, back: withAdded };
  const list = changedBy(BOOK, added);
  await open(page, {
    "GET /api/staff": list.read,
    "POST /api/staff": (route) => {
      phase = "down";
      return list.write(route);
    },
    "GET /api/roles": (route) => (phase === "down" ? fails(503, "unavailable")(route) : json(books[phase])(route)),
  });
  await page.getByRole("button", { name: copy.add }).click();
  const form = page.getByRole("group", { name: copy.form.addTitle });
  await form.getByLabel(copy.form.email).fill("delhi.care@maneman.in");
  await page.getByRole("dialog").getByRole("button", { name: copy.form.add, exact: true }).click();

  // The read after the add failed: no row says its person holds nothing, and the record says the same.
  const failed = page.getByText(rolesCopy.person.failed);
  await expect(failed.first()).toBeVisible();
  await expect(row(page, "delhi.care@maneman.in")).not.toContainText(rolesCopy.person.noneShort);
  const record = await recordOf(page, "delhi.care@maneman.in");
  await expect(record.getByText(rolesCopy.person.failed)).toBeVisible();
  phase = "back";
  await record.getByRole("button", { name: rolesCopy.person.retry }).click();
  await expect(record.getByText("Care agent")).toBeVisible();
});

test("adds a City manager in a city, offering cities alone, and an Admin nationally, offering no place", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: copy.add }).click();
  const form = page.getByRole("group", { name: copy.form.addTitle });
  await form.getByLabel(rolesCopy.person.role).selectOption("city_manager");
  const where = form.getByLabel(copy.form.place);
  await expect(where.locator("option")).toHaveText(BOOK.cities);
  await form.getByLabel(rolesCopy.person.role).selectOption("admin");
  await expect(form.getByLabel(copy.form.place)).toHaveCount(0);
});

test("sends someone already listed to their record, rather than adding them twice", async ({ page }) => {
  let sent = false;
  await open(page, {
    "POST /api/staff": (route) => {
      sent = true;
      return json(BOOK)(route);
    },
  });
  await page.getByRole("button", { name: copy.add }).click();
  const form = page.getByRole("group", { name: copy.form.addTitle });
  const email = form.getByLabel(copy.form.email);
  await email.fill("Owner@ManeMan.in");
  await expect(email).toHaveAccessibleDescription(copy.errors.already_listed);
  await page.getByRole("dialog").getByRole("button", { name: copy.form.add, exact: true }).click();
  expect(sent).toBe(false);
});

test("says why a change was refused", async ({ page }) => {
  await open(page, { "POST /api/staff": fails(409, "last_admin") });
  const record = await recordOf(page, "owner@maneman.in");
  await record.getByRole("button", { name: `${EDITING.change} ${copy.columns.state}` }).click();
  await record.getByRole("combobox", { name: copy.columns.state }).selectOption(copy.inactive);
  await record.getByRole("button", { name: EDITING.save }).click();
  await expect(record.getByRole("alert")).toHaveText(copy.errors.last_admin);
});

/** The list with a mobile on the first record. */
const withMobile = (mobile: string | null): OpsReply<"/api/staff"> => ({
  ...BOOK,
  people: BOOK.people.map((person) => (person.email === "owner@maneman.in" ? { ...person, mobile } : person)),
});

async function typeMobile(record: Locator, typed: string): Promise<void> {
  await record.getByRole("button", { name: `${EDITING.change} ${copy.form.mobile}` }).click();
  await record.getByRole("textbox", { name: copy.form.mobile }).fill(typed);
  await record.getByRole("button", { name: EDITING.save }).click();
}

test("keeps the mobile typed on a person's record", async ({ page }) => {
  const { read, write } = changedBy(withMobile(null), withMobile("+919810000001"));
  await open(page, { "GET /api/staff": read, "POST /api/staff/mobile": write });
  const record = await recordOf(page, "owner@maneman.in");

  const saved = posted(page, "/api/staff/mobile");
  await typeMobile(record, "+91 98100 00001");
  expect((await saved).postDataJSON()).toEqual({ email: "owner@maneman.in", mobile: "9810000001" });
  await expect(record.getByText("+91 98100 00001", { exact: true })).toBeVisible();
});

test("takes a mobile off a person's record once it is emptied", async ({ page }) => {
  const { read, write } = changedBy(withMobile("+919810000001"), withMobile(null));
  await open(page, { "GET /api/staff": read, "POST /api/staff/mobile": write });
  const record = await recordOf(page, "owner@maneman.in");

  const saved = posted(page, "/api/staff/mobile");
  await typeMobile(record, "");
  expect((await saved).postDataJSON()).toEqual({ email: "owner@maneman.in", mobile: null });
  await expect(record.getByText("+91 98100 00001", { exact: true })).toHaveCount(0);
});

test("keeps no mobile that is a client's, nor one that is none", async ({ page }) => {
  let sent = 0;
  await open(page, {
    "POST /api/staff/mobile": (route) => {
      sent += 1;
      return fails(409, "number_in_use")(route);
    },
  });
  const record = await recordOf(page, "owner@maneman.in");
  await typeMobile(record, "98100");
  await expect(record.getByRole("alert")).toHaveText(copy.errors.unreadable_mobile);
  expect(sent).toBe(0);

  await record.getByRole("textbox", { name: copy.form.mobile }).fill("98100 00002");
  await record.getByRole("button", { name: EDITING.save }).click();
  await expect(record.getByRole("alert")).toHaveText(copy.errors.number_in_use);
});

test("starts enforcing only once asked, for someone who may switch it", async ({ page }) => {
  const enforcing = changedBy(BOOK, { ...BOOK, enforced: { on: true, set_by: "owner@maneman.in", set_at: AT } });
  await open(page, { "GET /api/staff": enforcing.read, "POST /api/staff/enforcement": enforcing.write });
  await page.getByRole("button", { name: copy.enforcement.starting.label() }).click();
  const [title = "", detail = ""] = copy.enforcement.starting.warning().split("? ");
  await expect(page.getByRole("dialog", { name: `${title}?` })).toContainText(detail);
  const request = posted(page, "/api/staff/enforcement");
  await page.getByRole("button", { name: copy.enforcement.starting.confirm, exact: true }).click();
  expect((await request).postDataJSON()).toEqual({ on: true });
  await expect(page.getByRole("button", { name: copy.enforcement.stopping.label() })).toBeVisible();

  // Turning it off reaches everyone: pressed without the word, it sends nothing and goes to the box.
  await page.getByRole("button", { name: copy.enforcement.stopping.label() }).click();
  const off = page.getByRole("button", { name: copy.enforcement.stopping.confirm, exact: true });
  const word = page.getByRole("textbox", { name: deleting.typeToConfirm(copy.enforcement.typed) });
  // As every box: 6 px beneath its label, and as tall as any.
  const label = page.getByText(deleting.typeToConfirm(copy.enforcement.typed), { exact: true });
  for (const [width, height] of [
    [390, 48],
    [1440, 40],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    const over = await label.evaluate((words) => words.getBoundingClientRect().bottom);
    const box = await word.evaluate((each) => each.getBoundingClientRect().toJSON() as DOMRect);
    expect([Math.round(box.top - over), box.height], `${String(width)} px`).toEqual([6, height]);
  }
  await off.click();
  await expect(word).toBeFocused();
  await expect(word).toHaveAttribute("aria-invalid", "true");
  await word.fill(copy.enforcement.typed);
  await expect(word).not.toHaveAttribute("aria-invalid", "true");
  const switched = posted(page, "/api/staff/enforcement");
  await off.click();
  expect((await switched).postDataJSON()).toEqual({ on: false });
});

test("shows how enforcing stands once read again, where a change was answered as an earlier one had been", async ({
  page,
}) => {
  const enforced = { on: true, set_by: "owner@maneman.in", set_at: AT };
  let read = 0;
  await open(page, {
    "GET /api/staff": (route) => {
      read += 1;
      return json(BOOK)(route);
    },
    "POST /api/staff/enforcement": json({ ...BOOK, enforced }),
  });
  const panel = page.getByRole("region", { name: copy.enforcement.title });
  await panel.getByRole("button", { name: copy.enforcement.starting.label() }).click();
  const before = read;
  const question = page.getByRole("dialog");
  await question.getByRole("button", { name: copy.enforcement.starting.confirm, exact: true }).click();
  await expect.poll(() => read).toBeGreaterThan(before);
  await expect(panel.getByText(copy.enforcement.off, { exact: true })).toBeVisible();
  await expect(panel.getByText(copy.enforcement.on, { exact: true })).toBeHidden();
});

test("offers the switch and the service tokens to nobody who does not run access", async ({ page }) => {
  await open(page, { "GET /api/staff": json({ ...BOOK, may_run_access: false }) });
  await expect(page.getByRole("button", { name: copy.enforcement.starting.label() })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Remove / })).toHaveCount(0);
  await expect(page.getByRole("button", { name: copy.tokens.addTitle })).toHaveCount(0);
});

/** Signed in as `email`, who may read the list, change it and take people off it. */
const signedInAs = (email: string) =>
  json({
    signed_in_as: email,
    sign_out: null,
    cities: [],
    every_city: true,
    staff: {
      enforced: false,
      listed: true,
      roles: [],
      may_call: ["GET /api/staff", "POST /api/staff", "POST /api/staff/delete"],
    },
  });

test("removes a person from staff, once asked", async ({ page }) => {
  const left = { ...BOOK, people: BOOK.people.filter((each) => each.email !== "noida.lead@maneman.in") };
  const removing = changedBy(BOOK, left);
  await open(page, {
    "GET /api/whoami": signedInAs("owner@maneman.in"),
    "GET /api/staff": removing.read,
    "POST /api/staff/delete": removing.write,
  });
  const record = await recordOf(page, "noida.lead@maneman.in");
  await record.getByRole("button", { name: copy.removing.label("noida.lead@maneman.in") }).click();
  await expect(record.getByText(copy.removing.warning("noida.lead@maneman.in"))).toBeVisible();

  const sent = posted(page, "/api/staff/delete");
  await record.getByRole("button", { name: copy.removing.confirm, exact: true }).click();
  expect((await sent).postDataJSON()).toEqual({ email: "noida.lead@maneman.in" });
  await expect(page.getByRole("status").filter({ hasText: settingsCopy.staff.removed })).toBeVisible();
  await expect(row(page, "noida.lead@maneman.in")).toHaveCount(0);
});

test("offers nobody a way to remove themselves", async ({ page }) => {
  await open(page, { "GET /api/whoami": signedInAs("owner@maneman.in") });
  const record = await recordOf(page, "owner@maneman.in");
  await expect(record.getByRole("button", { name: copy.removing.label("owner@maneman.in") })).toHaveCount(0);
});

test("meets WCAG 2.2 AA, with a person's record open", async ({ page }) => {
  await open(page);
  await recordOf(page, "owner@maneman.in");
  expect(await axeViolations(page)).toEqual([]);
});
