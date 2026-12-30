// Technicians: the roster, one row a technician, the jobs each has
// finished and how those ran; and each technician's own page, which the roster's
// names open: their details, then their week, hours, leave, phones and kit, a tab at a time.
// The API is answered from e2e/ops/fixtures.ts, since a local database has no
// technician until one is added and none has logged in. The clock is fixed to
// the day the fixture's leave is read against.

import { EDITING } from "../../apps/ops/src/content/common.ts";
import { TIMES } from "../../packages/ui/date-words.ts";
import { DISMISS } from "../../packages/ui/words.ts";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import {
  answer,
  BOARD,
  fails,
  json,
  RAVI,
  SWITCHED_OFF,
  TASKS_READ_ON,
  TECHNICIAN_ADDED,
  TECHNICIAN_WORK,
  TECHNICIANS,
  type Answer,
  type Answers,
  type Call,
  type OpsReply,
} from "./fixtures.ts";
import { IMRAN, READ_ROSTER, READ_WORK, detailsOf, backToRoster, pageOf } from "./technicians-fixtures.ts";
import { shortDate } from "../../packages/web-kit/dates.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { drawerNamed } from "./form-drawer.ts";
import { spokenOn } from "./spoken.ts";
import { standLevel } from "./stand-level.ts";

// ---- Adding, changing and switching off a technician ---------------------------------------------------------

const ADD: Call = "POST /api/technicians";

const CHANGE: Call = `PATCH /api/technicians/${IMRAN}`;

const SWITCH_OFF: Call = `POST /api/technicians/${IMRAN}/deactivate`;

const SWITCH_ON: Call = `POST /api/technicians/${RAVI.id}/reactivate`;

const DELETE_IT: Call = `POST /api/technicians/${IMRAN}/delete`;

type Roster = OpsReply<"/api/technicians">;

/** The roster as the API holds it: a spec swaps `current` as a change would change the API's own rows. */
function rosterOf(initial: Roster): { readonly roster: { current: Roster }; readonly reply: Answer } {
  const roster = { current: initial };
  return { roster, reply: (route) => json(roster.current)(route) };
}

async function openWith(page: Page, answers: Answers, roster: Answer = json(TECHNICIANS)): Promise<void> {
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, {
    [READ_ROSTER]: roster,
    [READ_WORK]: json(TECHNICIAN_WORK),
    "GET /api/dispatch": json(BOARD),
    ...answers,
  });
  await page.goto("/technicians");
  await expect(page.getByRole("heading", { level: 1, name: opsCopy.technicians.title })).toBeVisible();
}

const changeOf = (scope: Locator, label: string) => scope.getByRole("button", { name: `${EDITING.change} ${label}` });

/** A detail's whole row, its value with it. */
const shown = (scope: Locator, label: string) => changeOf(scope, label).locator("xpath=ancestor::*[@data-roomed][1]");

test("adds a technician, whose number signs in at once", async ({ page }) => {
  await openWith(page, { [ADD]: json(TECHNICIAN_ADDED, 201) });
  await page.getByRole("button", { name: opsCopy.technicians.add.open }).click();
  const form = page.getByRole("dialog", { name: opsCopy.technicians.add.open });

  await form.getByRole("textbox", { name: opsCopy.technicians.fields.name }).fill("Naveen Rao");
  await form.getByRole("textbox", { name: opsCopy.technicians.fields.mobile }).fill("+91 98100 00007");
  await form.getByRole("textbox", { name: opsCopy.technicians.fields.zone }).fill("Sec 66–80");
  await form.getByRole("combobox", { name: opsCopy.technicians.fields.city }).selectOption("Noida");
  const sent = page.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/technicians"));
  await form.getByRole("button", { name: opsCopy.technicians.add.save }).click();

  expect((await sent).postDataJSON()).toEqual({
    name: "Naveen Rao",
    mobile: "9810000007",
    zone: "Sec 66–80",
    city: "Noida",
    fits_trained: false,
  });
  await expect(form).toBeHidden();
  await expect(spokenOn(page)).toContainText(opsCopy.technicians.add.added("Naveen Rao"));
  expect(await axeViolations(page)).toEqual([]);
});

test("refuses a number another active technician signs in with, and keeps what was typed", async ({ page }) => {
  await openWith(page, { [ADD]: fails(409, "number_in_use") });
  await page.getByRole("button", { name: opsCopy.technicians.add.open }).click();
  const form = page.getByRole("dialog", { name: opsCopy.technicians.add.open });
  await form.getByRole("textbox", { name: opsCopy.technicians.fields.name }).fill("Naveen Rao");
  await form.getByRole("textbox", { name: opsCopy.technicians.fields.mobile }).fill("98100 00001");
  await form.getByRole("button", { name: opsCopy.technicians.add.save }).click();

  await expect(form.getByRole("alert")).toHaveText(opsCopy.technicians.errors.number_in_use);
  await expect(form.getByRole("textbox", { name: opsCopy.technicians.fields.name })).toHaveValue("Naveen Rao");
});

test("asks for a mobile it can read before it sends anything", async ({ page }) => {
  await openWith(page, {});
  await page.getByRole("button", { name: opsCopy.technicians.add.open }).click();
  const form = page.getByRole("dialog", { name: opsCopy.technicians.add.open });
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") sent.push(request.url());
  });
  await form.getByRole("textbox", { name: opsCopy.technicians.fields.name }).fill("Naveen Rao");
  await form.getByRole("textbox", { name: opsCopy.technicians.fields.mobile }).fill("12345");
  await form.getByRole("button", { name: opsCopy.technicians.add.save }).click();

  await expect(form.getByRole("alert")).toHaveText(opsCopy.technicians.errors.unreadable_mobile);
  expect(sent).toEqual([]);
});

// docs/decisions/0212-editing-in-place.md: each detail changed where it reads, and sent alone.
test("changes a technician’s detail where it reads, sending only that one", async ({ page }) => {
  const { roster, reply } = rosterOf(TECHNICIANS);
  await openWith(page, { [CHANGE]: json({ id: IMRAN }) }, reply);
  const main = await detailsOf(page, "Imran Qureshi");
  await expect(main.getByText("+91 98100 00001")).toBeVisible();

  await main.getByRole("button", { name: `${EDITING.change} ${opsCopy.technicians.details.zone}` }).click();
  const zone = main.getByRole("textbox", { name: opsCopy.technicians.details.zone });
  await zone.fill("Sec 1–39");
  const sent = page.waitForRequest((request) => request.method() === "PATCH");
  roster.current = {
    ...TECHNICIANS,
    technicians: TECHNICIANS.technicians.map((each) => (each.id === IMRAN ? { ...each, zone: "Sec 1–39" } : each)),
  };
  await zone.press("Enter");

  expect((await sent).postDataJSON()).toEqual({ zone: "Sec 1–39" });
  await expect(zone).toBeHidden();
  await expect(main).toContainText("Sec 1–39");
});

test("moves a technician to another city, or to none", async ({ page }) => {
  await openWith(page, { [CHANGE]: json({ id: IMRAN }) });
  const main = await detailsOf(page, "Imran Qureshi");
  await expect(shown(main, opsCopy.technicians.details.city)).toContainText("Gurgaon");

  await changeOf(main, opsCopy.technicians.details.city).click();
  const city = main.getByRole("combobox", { name: opsCopy.technicians.details.city });
  await expect(city).toHaveValue("Gurgaon");
  await city.selectOption(opsCopy.technicians.fields.noCity);
  const sent = page.waitForRequest((request) => request.method() === "PATCH");
  await main.getByRole("button", { name: EDITING.save }).click();

  expect((await sent).postDataJSON()).toEqual({ city: null });
});

// A technician added on a Monday could be given consultations at once, with no training at all.
test("adds a technician in training till a day", async ({ page }) => {
  await openWith(page, { [ADD]: json(TECHNICIAN_ADDED, 201) });
  await page.getByRole("button", { name: opsCopy.technicians.add.open }).click();
  const form = page.getByRole("dialog", { name: opsCopy.technicians.add.open });
  await form.getByRole("textbox", { name: opsCopy.technicians.fields.name }).fill("Naveen Rao");
  await form.getByRole("textbox", { name: opsCopy.technicians.fields.mobile }).fill("9810000007");
  await form.getByLabel(opsCopy.technicians.training.optional).fill("2026-10-20");
  await form.getByLabel(opsCopy.technicians.training.optional).press("Tab");
  const sent = page.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/technicians"));
  await form.getByRole("button", { name: opsCopy.technicians.add.save }).click();

  expect((await sent).postDataJSON()).toMatchObject({ name: "Naveen Rao", training_end_date: "2026-10-20" });
});

test("adds a technician with the day they started, said in their head, and changed on their details", async ({
  page,
}) => {
  await openWith(page, { [ADD]: json(TECHNICIAN_ADDED, 201) });
  await page.getByRole("button", { name: opsCopy.technicians.add.open }).click();
  const form = page.getByRole("dialog", { name: opsCopy.technicians.add.open });
  await form.getByRole("textbox", { name: opsCopy.technicians.fields.name }).fill("Naveen Rao");
  await form.getByRole("textbox", { name: opsCopy.technicians.fields.mobile }).fill("9810000007");
  await form.getByLabel(opsCopy.technicians.started.optional).fill("2026-03-03");
  await form.getByLabel(opsCopy.technicians.started.optional).press("Tab");
  const added = page.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/technicians"));
  await form.getByRole("button", { name: opsCopy.technicians.add.save }).click();
  expect((await added).postDataJSON()).toMatchObject({ name: "Naveen Rao", start_date: "2026-03-03" });
});

test("says in a technician's head the day they started, and changes it on their details", async ({ page }) => {
  const started = {
    ...TECHNICIANS,
    technicians: TECHNICIANS.technicians.map((each) =>
      each.id === IMRAN ? { ...each, start_date: "2026-03-03" } : each,
    ),
  };
  const { roster, reply } = rosterOf(started);
  await openWith(page, { [CHANGE]: json({ id: IMRAN }) }, reply);
  await pageOf(page, "Imran Qureshi");
  await expect(page.getByText(opsCopy.technicians.head.started("3 Mar 2026"))).toBeVisible();

  await page.getByRole("button", { name: opsCopy.technicians.head.edit }).click();
  const main = await drawerNamed(page, "Imran Qureshi");
  const words = opsCopy.technicians.started;
  await main.getByRole("button", { name: `${EDITING.change} ${words.label}` }).click();
  const day = main.getByLabel(words.label, { exact: true });
  await expect(day).toHaveValue("Tue 3 Mar 2026");
  await day.fill("2026-04-01");
  await day.press("Tab");
  const sent = page.waitForRequest((request) => request.method() === "PATCH");
  roster.current = {
    ...TECHNICIANS,
    technicians: TECHNICIANS.technicians.map((each) =>
      each.id === IMRAN ? { ...each, start_date: "2026-04-01" } : each,
    ),
  };
  await main.getByRole("button", { name: EDITING.save }).click();
  expect((await sent).postDataJSON()).toEqual({ start_date: "2026-04-01" });

  // Cleared, it is not known: the day goes, and the row says so.
  await main.getByRole("button", { name: `${EDITING.change} ${words.label}` }).click();
  const emptied = main.getByRole("combobox", { name: words.label });
  await emptied.fill("");
  await emptied.blur();
  const cleared = page.waitForRequest((request) => request.method() === "PATCH");
  roster.current = TECHNICIANS;
  await main.getByRole("button", { name: EDITING.save }).click();
  expect((await cleared).postDataJSON()).toEqual({ start_date: null });
  await expect(shown(main, words.label)).toContainText(words.none);
});

// Training ends with its day, nobody marking it done (docs/decisions/0278-a-technician-in-training-takes-no-visits.md).
test("reads a training whose day has passed as ended, with no in-training mark", async ({ page }) => {
  const ended = {
    ...TECHNICIANS,
    technicians: TECHNICIANS.technicians.map((each) =>
      each.id === IMRAN ? { ...each, training_end_date: "2027-09-01" } : each,
    ),
  };
  const { reply } = rosterOf(ended);
  await openWith(page, {}, reply);
  await pageOf(page, "Imran Qureshi");
  await expect(page.getByText(opsCopy.technicians.head.inTraining(shortDate("2027-09-01")))).toHaveCount(0);
  await page.getByRole("button", { name: opsCopy.technicians.head.edit }).click();
  const main = await drawerNamed(page, "Imran Qureshi");
  const training = opsCopy.technicians.training;
  await expect(shown(main, training.label)).toContainText(training.ended(shortDate("2027-09-01")));
});

test("shows the day a technician's training ends, and marks it done on their details", async ({ page }) => {
  const inTraining = {
    ...TECHNICIANS,
    technicians: TECHNICIANS.technicians.map((each) =>
      each.id === IMRAN ? { ...each, training_end_date: "2027-10-20" } : each,
    ),
  };
  const { roster, reply } = rosterOf(inTraining);
  await openWith(page, { [CHANGE]: json({ id: IMRAN }) }, reply);
  await pageOf(page, "Imran Qureshi");
  await expect(page.getByText(opsCopy.technicians.head.inTraining(shortDate("2027-10-20")))).toBeVisible();

  await page.getByRole("button", { name: opsCopy.technicians.head.edit }).click();
  const main = await drawerNamed(page, "Imran Qureshi");
  const training = opsCopy.technicians.training;
  await main.getByRole("button", { name: `${EDITING.change} ${training.label}` }).click();
  const day = main.getByLabel(training.label, { exact: true });
  await expect(day).toHaveValue("Wed 20 Oct");
  await day.fill("");
  const sent = page.waitForRequest((request) => request.method() === "PATCH");
  roster.current = TECHNICIANS;
  await main.getByRole("button", { name: EDITING.save }).click();

  expect((await sent).postDataJSON()).toEqual({ training_end_date: null });
  await expect(shown(main, training.label)).toContainText(training.none);
});

test("switches a technician off only once asked, and lists the visits they no longer hold", async ({ page }) => {
  const { roster, reply } = rosterOf(TECHNICIANS);
  await openWith(page, { [SWITCH_OFF]: json(SWITCHED_OFF) }, reply);
  const main = await detailsOf(page, "Imran Qureshi");

  await main.getByRole("button", { name: "Switch off Imran Qureshi" }).click();
  // Said before it is confirmed: the visits it leaves with nobody.
  await expect(main.getByText(opsCopy.technicians.switchOff.warning(2))).toBeVisible();
  const answers = main.getByRole("group", { name: "Switch off Imran Qureshi?" });
  const no = answers.getByRole("button", { name: DISMISS.cancel });
  await standLevel(no, answers.getByRole("button", { name: opsCopy.technicians.switchOff.confirm }));
  await no.click();
  await main.getByRole("button", { name: "Switch off Imran Qureshi" }).click();

  roster.current = {
    ...TECHNICIANS,
    technicians: TECHNICIANS.technicians.filter((each) => each.id !== IMRAN),
    switched_off: [
      {
        id: IMRAN,
        name: "Imran Qureshi",
        zone: "Sec 40–65",
        city: "Gurgaon",
        mobile: "+919810000001",
        fits_trained: true,
        training_end_date: null,
        start_date: null,
        visits_to_come: 0,
      },
    ],
  };
  // The last press of the question says its words, on one line.
  const switchOff = answers.getByRole("button", { name: opsCopy.technicians.switchOff.confirm });
  const offBox = await switchOff.boundingBox();
  expect(offBox?.height).toBe(40);
  await switchOff.click();

  // The drawer shuts once switched, and the page says what went back on the board.
  await expect(main).toBeHidden();
  const returned = spokenOn(page.getByRole("main"));
  await expect(returned).toContainText(opsCopy.technicians.switchOff.returned(2));
  await expect(returned).toContainText("Fri 24 Sep, 10:00 am · Rohit Malhotra");
  await expect(returned).toContainText(opsCopy.technicians.switchOff.noClient);
  await expect(returned.getByRole("link", { name: opsCopy.technicians.switchOff.move })).toHaveAttribute(
    "href",
    "/dispatch",
  );
  await expect(page.getByRole("main")).toContainText(opsCopy.technicians.head.off);
  // Switched off, they have no phone signed in and no leave to record: their page is their details alone.
  await expect(page.getByRole("main").getByRole("navigation", { name: /^Imran Qureshi:/ })).toBeHidden();
  expect(await axeViolations(page)).toEqual([]);

  // They are off the roster's table, and listed in the folded panel of those switched off.
  await backToRoster(page);
  await expect(page.getByRole("table").first().getByRole("row").filter({ hasText: "Imran Qureshi" })).toHaveCount(0);
  const off = page.getByRole("region", { name: opsCopy.technicians.switchedOff });
  await off.getByText(opsCopy.technicians.switchedOffLine(1), { exact: true }).click();
  await expect(off.getByRole("row").filter({ hasText: "Imran Qureshi" })).toHaveCount(1);
});

test("lists the technicians switched off apart, and switches one back on", async ({ page }) => {
  const { roster, reply } = rosterOf({ ...TECHNICIANS, switched_off: [RAVI] });
  await openWith(page, { [SWITCH_ON]: json({ active: true }) }, reply);
  const off = page.getByRole("region", { name: opsCopy.technicians.switchedOff });
  // In a folded panel of its own, its line saying how many: never among those at work.
  await off.getByText(opsCopy.technicians.switchedOffLine(1), { exact: true }).click();
  await expect(off.getByRole("row").filter({ hasText: "Ravi Kumar" })).toHaveCount(1);
  await expect(page.getByRole("table").first().getByRole("row").filter({ hasText: "Ravi Kumar" })).toHaveCount(0);

  const main = await detailsOf(page, "Ravi Kumar");
  await expect(page.getByRole("main").getByRole("navigation", { name: /^Ravi Kumar:/ })).toBeHidden();
  roster.current = {
    ...TECHNICIANS,
    technicians: [
      ...TECHNICIANS.technicians,
      {
        ...RAVI,
        initials: "RK",
        sign_in_stopped_at: null,
        out_of_codes: false,
        devices: [],
        leave: [],
        hours: [],
        home: null,
        radius_km: null,
        frappe_url: null,
      },
    ],
    switched_off: [],
  };
  await main.getByRole("button", { name: "Switch Ravi Kumar back on" }).click();

  await expect(page.getByRole("status").filter({ hasText: "Ravi Kumar can sign in again." })).toContainText(
    "Ravi Kumar can sign in again.",
  );
  await expect(page.getByRole("main").getByRole("navigation", { name: /^Ravi Kumar:/ })).toBeVisible();
  await backToRoster(page);
  await expect(off).toBeHidden();
  await expect(page.getByRole("row").filter({ hasText: "Ravi Kumar" })).toBeVisible();
});

test("says so when the number they sign in with is another’s now", async ({ page }) => {
  await openWith(page, { [SWITCH_ON]: fails(409, "number_in_use") }, json({ ...TECHNICIANS, switched_off: [RAVI] }));
  const main = await detailsOf(page, "Ravi Kumar");
  await main.getByRole("button", { name: "Switch Ravi Kumar back on" }).click();

  await expect(page.locator("[data-messages]").getByRole("alert")).toHaveText(
    `Ravi Kumar: ${opsCopy.technicians.errors.number_in_use_now}`,
  );
});

test("deletes a technician added by mistake, once asked, and goes back to the roster", async ({ page }) => {
  const { roster, reply } = rosterOf(TECHNICIANS);
  await openWith(page, { [DELETE_IT]: json({ deleted: true }) }, reply);
  const main = await detailsOf(page, "Imran Qureshi");

  const erase = main.getByRole("button", { name: "Delete Imran Qureshi" });
  await standLevel(erase, main.getByRole("button", { name: "Switch off Imran Qureshi" }));
  await erase.click();
  for (const said of ["Delete Imran Qureshi?", "This can’t be undone."])
    await expect(main.locator("[data-question]")).toContainText(said);
  roster.current = { ...TECHNICIANS, technicians: TECHNICIANS.technicians.filter((each) => each.id !== IMRAN) };
  await main.getByRole("button", { name: opsCopy.deleting.open, exact: true }).click();

  await expect(page).toHaveURL(/\/technicians$/);
  await expect(page.getByRole("row").filter({ hasText: "Imran Qureshi" })).toHaveCount(0);
});

test("says to switch off instead a technician with work on record", async ({ page }) => {
  await openWith(page, { [DELETE_IT]: fails(409, "in_use") });
  const main = await detailsOf(page, "Imran Qureshi");
  await main.getByRole("button", { name: "Delete Imran Qureshi" }).click();
  await main.getByRole("button", { name: opsCopy.deleting.open, exact: true }).click();

  await expect(main.getByRole("alert")).toHaveText(opsCopy.technicians.inUse);
  await expect(main.getByRole("button", { name: "Switch off Imran Qureshi" })).toBeVisible();
});

test("says plainly when the person’s access does not reach a switch", async ({ page }) => {
  await openWith(page, { [SWITCH_OFF]: fails(403, "not_permitted") });
  const main = await detailsOf(page, "Imran Qureshi");
  await main.getByRole("button", { name: "Switch off Imran Qureshi" }).click();
  await main.getByRole("button", { name: opsCopy.technicians.switchOff.confirm, exact: true }).click();

  await expect(main.getByRole("alert")).toHaveText(opsCopy.technicians.errors.not_permitted);
});

// The sheet stands inside the row's own form, whose Escape puts the whole change away.
test("gives a phone's sheet of times its Escape, and the hours being changed the next", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWith(page, {});
  const { hours } = opsCopy.technicians;
  await page.goto(`/technicians/${IMRAN}/hours`);
  await page
    .getByRole("main")
    .getByRole("button", { name: new RegExp(hours.title) })
    .click();
  const starts = page.getByRole("combobox", { name: hours.starts, exact: true });
  await starts.click();
  const times = page.getByRole("grid", { name: TIMES.times });
  await times.getByRole("gridcell", { name: "10:00 am", exact: true }).click();
  await expect(starts).toHaveValue("10:00 am");
  await starts.click();
  await expect(times).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(times).toHaveCount(0);
  await expect(starts).toHaveValue("10:00 am");
  await page.keyboard.press("Escape");
  await expect(starts).toHaveCount(0);
});

// The foot stays in view over the step's boxes, and what refused them stands beneath the last.
for (const size of [
  { width: 844, height: 390 },
  { width: 320, height: 568 },
]) {
  test(`shows why hours were refused above the foot, at ${String(size.width)} by ${String(size.height)}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await openWith(page, {});
    const { hours } = opsCopy.technicians;
    await page.goto(`/technicians/${IMRAN}/hours`);
    await page
      .getByRole("main")
      .getByRole("button", { name: new RegExp(hours.title) })
      .click();
    const step = await drawerNamed(page, hours.title);
    await step.getByRole("radio").last().check();
    for (const day of await step.getByRole("checkbox").all()) await day.uncheck();
    await step.getByRole("button", { name: EDITING.save, exact: true }).click();
    const why = step.getByRole("alert");
    await expect(why).toHaveText(hours.errors.no_days);
    await expect(why).toBeInViewport({ ratio: 1 });
    // The mark as it is drawn: a rule that marks another kind of group leaves the days plain.
    const red = await why.evaluate((each) => getComputedStyle(each).color);
    const day = step.getByRole("group", { name: hours.worksOn }).getByRole("checkbox").first().locator("..");
    await expect(day).toHaveCSS("border-color", red);
  });
}

test("shows whole what a search for where their day starts finds on a phone, its box as wide as the step", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 780 });
  const found = { place_id: "p1", primary: "Sunrise Greens", secondary: "Sector 65, Gurugram, Haryana" };
  await openWith(page, {});
  await page.route("**/home/suggestions", json({ suggestions: [found], attribution: "Google Maps" }));
  await page.goto(`/technicians/${IMRAN}/hours`);
  await page.getByRole("button", { name: `${EDITING.change} ${opsCopy.technicians.hours.home}` }).click();
  const box = page.getByRole("dialog").getByRole("combobox");
  await box.fill("Sunrise");
  await expect(page.getByRole("option")).toBeInViewport({ ratio: 1 });
  expect((await box.boundingBox())?.width).toBe(350);
});
