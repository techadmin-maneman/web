import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { DISMISS } from "../../packages/ui/words.ts";
import {
  answer,
  BOARD,
  changedBy,
  chooseCity,
  fails,
  json,
  signedInLocally,
  TECHNICIAN_WORK,
  TECHNICIANS,
} from "./fixtures.ts";
import { expectNoPanel } from "./panel-leaving.ts";
import {
  IMRAN,
  SANDEEP,
  REVOKE,
  READ_ROSTER,
  READ_WORK,
  REVOKE_IT,
  PHONE,
  open,
  pageOf,
  backToRoster,
} from "./technicians-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";

test("lists every active technician with the city they take visits in", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("row").filter({ hasText: "Imran Qureshi" })).toContainText("Gurgaon");
  await expect(page.getByRole("row").filter({ hasText: "Sandeep Yadav" })).toContainText("Gurgaon");
  // One with no city takes no bookings, and the roster says so.
  await expect(page.getByRole("row").filter({ hasText: "Faizan Ali" })).toContainText(opsCopy.technicians.noCity);
});

test("sorts the roster by a column, and narrows it by the header's city or a search", async ({ page }) => {
  await open(page, { "GET /api/whoami": signedInLocally(["Gurgaon", "Delhi"]) });
  const rows = page.getByRole("table").getByRole("row");
  const byName = page.getByRole("button", { name: opsCopy.clients.visits.book.technician, exact: true });
  await byName.click();
  await expect(page.getByRole("columnheader", { name: opsCopy.clients.visits.book.technician })).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
  await expect(rows.nth(1)).toContainText("Faizan Ali");
  await byName.click();
  await expect(rows.nth(1)).toContainText("Sandeep Yadav");

  await chooseCity(page, "Gurgaon");
  await expect(rows).toHaveCount(3);
  await expect(page.getByRole("table")).not.toContainText("Faizan Ali");
  await chooseCity(page, opsCopy.tables.allCities);
  await page.getByRole("searchbox", { name: opsCopy.tables.search }).fill("sandeep");
  await expect(rows).toHaveCount(2);
});

// Each technician took some 270 px with their phones and leave beneath them: 34,000 px for 168. The redesign draws a
// row in two lines, the name over whether they fit, and no more however many phones and days off.
test("gives each technician one row of two lines, however many phones and days off", async ({ page }) => {
  await open(page);
  for (const name of ["Imran Qureshi", "Sandeep Yadav", "Faizan Ali"]) {
    const box = await page.getByRole("row").filter({ hasText: name }).boundingBox();
    expect(box?.height, name).toBeLessThanOrEqual(64);
  }
  await expect(page.getByText("Chrome on Android")).toBeHidden();
});

// The roster was a card some 480 px wide in a page with room for far more.
test("lets the roster take the page’s width", async ({ page }) => {
  await open(page);
  const table = await page.getByRole("table").boundingBox();
  const main = await page.getByRole("main").boundingBox();
  expect(table?.width ?? 0).toBeGreaterThan((main?.width ?? 0) * 0.8);
});

test("counts the jobs each has finished, and how long those took", async ({ page }) => {
  await open(page);
  // Faizan is the board's own line: 1 h 48 min against the 90 minutes a service visit is planned for.
  const faizan = page.getByRole("row").filter({ hasText: "Faizan Ali" });
  await expect(faizan).toContainText("29");
  await expect(faizan).toContainText("1 h 48 min");
  await expect(page.getByRole("row").filter({ hasText: "Imran Qureshi" })).toContainText("1 h 24 min");
  await expect(page.getByRole("row").filter({ hasText: "Imran Qureshi" })).toContainText(
    opsCopy.technicians.work.onTime(46, 48),
  );
});

// The figures counted a fixed 90 days, and nothing on the page could change that.
test("counts over the period chosen, ops’s own until then", async ({ page }) => {
  await open(page);
  const period = page.getByRole("radiogroup", { name: opsCopy.technicians.work.over, exact: true });
  await expect(period.getByRole("radio", { name: opsCopy.technicians.work.days(91) })).toBeChecked();
  const asked = page.waitForRequest((request) => request.url().includes("/api/technicians/work?from="));
  await period.getByRole("radio", { name: opsCopy.technicians.work.days(30) }).click();
  expect(new URL((await asked).url()).searchParams.get("from")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

// The average is of the jobs the phone timed from Start to the outcome, which
// is not always every job finished, so the cell says what it is of.
test("says what the average is of when the phone timed fewer jobs than were finished", async ({ page }) => {
  await open(page);
  const sandeep = page.getByRole("row").filter({ hasText: "Sandeep Yadav" });
  await expect(sandeep).toContainText("1 h 31 min");
  await expect(sandeep).toContainText(opsCopy.technicians.work.base(30, 34));
});

// The board letters 1 h 48 min in the warning red and leaves 1 h 31 min quiet, so a
// minute over the planned length is not a technician running over: the API says
// which run over, by the minutes ops set (technician_work.over_by).
test("letters an average that runs over in the warning red, and leaves one a minute over quiet", async ({ page }) => {
  await open(page);
  const warning = "rgb(122, 91, 36)"; // --status-warning: the amber, --amber-700
  const over = page.getByRole("row").filter({ hasText: "Faizan Ali" }).getByText("1 h 48 min");
  const near = page.getByRole("row").filter({ hasText: "Sandeep Yadav" }).getByText("1 h 31 min");
  await expect(over).toHaveCSS("color", warning);
  await expect(near).not.toHaveCSS("color", warning);
});

// A job that was done and never timed is not a job that took no time.
test("reads as a gap, never as a nought, when the phone timed none of the jobs", async ({ page }) => {
  const untimed = TECHNICIAN_WORK.technicians.map((each) => ({
    ...each,
    timed_jobs: 0,
    on_time_jobs: 0,
    average_minutes: null,
    average_planned_minutes: null,
    runs_over: false,
  }));
  await answer(page, {
    [READ_ROSTER]: json(TECHNICIANS),
    [READ_WORK]: json({ ...TECHNICIAN_WORK, technicians: untimed }),
  });
  await page.goto("/technicians");

  const imran = page.getByRole("row").filter({ hasText: "Imran Qureshi" });
  await expect(imran).toContainText("48");
  await expect(imran).toContainText("—");
  await expect(imran).not.toContainText("0 min");
});

// Nothing records what a technician is trained for, so the board's fifth column
// holds leave instead (docs/open-points.md, item 59). The design note that said so
// beneath the table was ours, not ops', and is gone.
test("puts Leave where the board draws Skill, with no design note beneath the table", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("columnheader", { name: "Skill" })).toBeHidden();
  await expect(page.getByRole("columnheader", { name: opsCopy.technicians.tabs.leave })).toBeVisible();
  await expect(page.getByText("Nothing records what a technician is trained for")).toBeHidden();
  // The page's clock is in 2027, so its days are said without the year.
  const period = opsCopy.technicians.work.period("2027-06-24", "2027-09-22").replaceAll(/\s2027/g, "");
  await expect(page.getByText(period)).toBeVisible();
});

// "AWAY" never said until when.
test("says in the roster when a technician’s next leave begins, or until when they are away", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("row").filter({ hasText: "Sandeep Yadav" })).toContainText("From 2 Oct");

  await page.clock.setFixedTime(new Date("2027-10-03T05:00:00.000Z"));
  await page.reload();
  const row = page.getByRole("row").filter({ hasText: "Sandeep Yadav" });
  const away = row.getByText("Away until 6 Oct").filter({ visible: true });
  await expect(away).toBeVisible();
  // In ordinary letters, neither small capitals nor capitals.
  await expect(away).toHaveCSS("font-variant-caps", "normal");
  await expect(away).toHaveCSS("text-transform", "none");
});

// A technician off sick or a lost phone meant finding them in three sections, and the panel had no address.
test("opens a technician’s own page from their name, a tab at a time, each at an address of its own", async ({
  page,
}) => {
  await open(page);
  const main = await pageOf(page, "Imran Qureshi");
  await expect(page).toHaveURL(new RegExp(`/technicians/${IMRAN}$`));
  await expect(page).toHaveTitle("This week · Technicians · Mane Man Ops");

  const tabs = main.getByRole("navigation", { name: "Imran Qureshi: week, hours, leave, phones and kit" });
  await expect(tabs.getByRole("link")).toHaveText([
    opsCopy.technicians.tabs.week,
    opsCopy.technicians.tabs.hours,
    opsCopy.technicians.tabs.leave,
    opsCopy.technicians.tabs.phones,
    opsCopy.technicians.tabs.kit,
  ]);
  await expect(tabs.getByRole("link", { name: opsCopy.technicians.tabs.week })).toHaveAttribute("aria-current", "page");
  await expect(main.getByRole("link", { name: opsCopy.technicians.week.open })).toHaveAttribute(
    "href",
    "/dispatch?find=Imran+Qureshi",
  );

  await tabs.getByRole("link", { name: opsCopy.technicians.tabs.phones }).click();
  await expect(page).toHaveURL(new RegExp(`/technicians/${IMRAN}/phones$`));
  await expect(main.getByText("Chrome on Android · 7f3b")).toBeVisible();

  // A tab's address opens it directly, as a link from anywhere would.
  await page.goto(`/technicians/${SANDEEP}/leave`);
  await expect(page.getByRole("heading", { level: 1, name: "Sandeep Yadav" })).toBeVisible();
  await expect(main.getByText("Family wedding")).toBeVisible();

  await backToRoster(page);
  await expect(page).toHaveURL(/\/technicians$/);
});

test("says so when the technician is not on the roster any more", async ({ page }) => {
  await open(page);
  await page.goto("/technicians/88000000-0000-4000-8000-000000000009");
  await expect(page.getByText(opsCopy.technicians.page.notFound)).toBeVisible();
  await expect(page.getByRole("link", { name: opsCopy.technicians.page.back })).toBeVisible();
});

// Every phone read "last used 2 Oct 2026": no time, and nothing said whether it was still signed in.
test("names each phone, says when it was last used, and whether it is signed in, signed out or revoked", async ({
  page,
}) => {
  await open(page);
  const imran = await pageOf(page, "Imran Qureshi", "Phones");
  const android = imran.getByRole("listitem").filter({ hasText: "Chrome on Android · 7f3b" });
  await expect(android).toContainText("Last used Wed 22 Sep, 10:30 am");
  await expect(android).toContainText(opsCopy.technicians.phones.signedIn);
  const iphone = imran.getByRole("listitem").filter({ hasText: "Safari on iPhone" });
  await expect(iphone).toContainText("Revoked 5 Aug 2027");
  await expect(iphone).not.toContainText("Signed");
  await backToRoster(page);

  // A phone whose browser gave no label at login, signed out on its own, and a technician who has logged in on none.
  const sandeep = await pageOf(page, "Sandeep Yadav", "Phones");
  await expect(sandeep.getByRole("listitem").filter({ hasText: "Phone · 902d" })).toContainText(
    opsCopy.technicians.phones.signedOut,
  );
  await backToRoster(page);
  const faizan = await pageOf(page, "Faizan Ali", "Phones");
  await expect(faizan.getByText(opsCopy.technicians.phones.none)).toBeVisible();
});

// A revoke stops them signing in on any phone, since their code reaches the lost phone too; ops let them back.
test("says when a revoke stopped them signing in, and lets them in again", async ({ page }) => {
  const [imran, ...others] = TECHNICIANS.technicians;
  const stopped = {
    ...TECHNICIANS,
    technicians: [{ ...imran, sign_in_stopped_at: "2027-08-05T05:00:00.000Z" }, ...others],
  };
  const allowing = changedBy(stopped, TECHNICIANS, json({ allowed: true }));
  await open(page, {
    [READ_ROSTER]: allowing.read,
    [`POST /api/technicians/${IMRAN}/allow-sign-in`]: allowing.write,
  });
  const main = await pageOf(page, "Imran Qureshi", "Phones");
  await expect(main.getByText(opsCopy.technicians.phones.stopped("5 Aug 2027"))).toBeVisible();

  const readAgain = page.waitForResponse((reply) => reply.url().endsWith("/api/technicians"));
  await main.getByRole("button", { name: opsCopy.technicians.phones.allow }).click();
  const allowed = page.getByRole("status").filter({ hasText: opsCopy.technicians.phones.allowed });
  await expect(allowed).toHaveText(opsCopy.technicians.phones.allowed);
  await expect(main).toBeFocused();
  // Read again, nothing stops them, and what was done is still said.
  await readAgain;
  await expect(main.getByText(opsCopy.technicians.phones.stopped("5 Aug 2027"))).toBeHidden();
  await expect(allowed).toBeVisible();
});

// Their number's codes for the day used up, after a lost code or a new phone; ops give them back.
test("says when they are out of login codes for today, and lets them in again", async ({ page }) => {
  const [imran, ...others] = TECHNICIANS.technicians;
  await open(page, {
    [READ_ROSTER]: json({ ...TECHNICIANS, technicians: [{ ...imran, out_of_codes: true }, ...others] }),
    [`POST /api/technicians/${IMRAN}/allow-sign-in`]: json({ allowed: true }),
  });
  const main = await pageOf(page, "Imran Qureshi", "Phones");
  await expect(main.getByText(opsCopy.technicians.phones.outOfCodes)).toBeVisible();

  const sent = page.waitForRequest((request) => request.url().endsWith(`/api/technicians/${IMRAN}/allow-sign-in`));
  await main.getByRole("button", { name: opsCopy.technicians.phones.allow }).click();
  await sent;
  await expect(page.getByRole("status").filter({ hasText: opsCopy.technicians.phones.allowed })).toHaveText(
    opsCopy.technicians.phones.allowed,
  );
});

test("offers no revoke on a phone that is revoked already", async ({ page }) => {
  await open(page);
  const main = await pageOf(page, "Imran Qureshi", "Phones");
  await expect(main.getByRole("button", { name: /^Revoke Safari on iPhone/ })).toBeHidden();
});

/** The question before a phone is revoked, in its own drawer. */
const revokeAsked = (page: Page) => page.getByRole("dialog", { name: `${opsCopy.technicians.phones.confirm}?` });

test("asks before it revokes a phone, and says what a revoke does", async ({ page }) => {
  const [imran, ...others] = TECHNICIANS.technicians;
  const revokedAt = { revoked_at: "2027-09-22T06:00:00.000Z" };
  const stopped = { sign_in_stopped_at: revokedAt.revoked_at };
  const gone = imran?.devices.map((phone, nth) => (nth === 0 ? { ...phone, ...revokedAt, signed_in: false } : phone));
  const left = { ...TECHNICIANS, technicians: [{ ...imran, ...stopped, devices: gone }, ...others] };
  const revoking = changedBy(TECHNICIANS, left, json(revokedAt));
  await open(page, { [READ_ROSTER]: revoking.read, [REVOKE_IT]: revoking.write });
  const main = await pageOf(page, "Imran Qureshi", "Phones");
  await main.getByRole("button", { name: PHONE }).click();
  await expect(revokeAsked(page)).toContainText(opsCopy.technicians.phones.warning);
  await expect(revokeAsked(page).getByRole("button", { name: DISMISS.cancel })).toBeFocused();

  const sent = page.waitForRequest((request) => request.url().endsWith(REVOKE) && request.method() === "POST");
  await revokeAsked(page).getByRole("button", { name: opsCopy.technicians.phones.confirm }).click();
  await sent;
  await expect(main.getByText("Revoked 22 Sep 2027")).toBeVisible();
  // The buttons are gone: the keyboard goes on from the phone's state.
  await expect(main.locator(":focus")).toHaveText("Revoked 22 Sep 2027");
});

test("shows a revoked phone signed in again once it is", async ({ page }) => {
  const [imran, ...others] = TECHNICIANS.technicians;
  const lastSeen = { last_seen_at: "2027-09-22T07:00:00.000Z" };
  const back = {
    ...imran,
    devices: imran?.devices.map((phone, nth) => (nth === 0 ? { ...phone, ...lastSeen } : phone)),
  };
  const revoking = changedBy(
    TECHNICIANS,
    { ...TECHNICIANS, technicians: [back, ...others] },
    json({ revoked_at: "2027-09-22T06:00:00.000Z" }),
  );
  await open(page, { [READ_ROSTER]: revoking.read, [REVOKE_IT]: revoking.write });
  const main = await pageOf(page, "Imran Qureshi", "Phones");
  await main.getByRole("button", { name: PHONE }).click();
  await revokeAsked(page).getByRole("button", { name: opsCopy.technicians.phones.confirm }).click();

  const android = main.getByRole("listitem").filter({ hasText: "Chrome on Android · 7f3b" });
  await expect(android).toContainText("Last used Wed 22 Sep, 12:30 pm");
  await expect(android).toContainText(opsCopy.technicians.phones.signedIn);
  await expect(android).toContainText(opsCopy.technicians.phones.errors.unconfirmed);
  await expect(main.getByRole("button", { name: PHONE })).toBeVisible();
});

// A phone is said to be revoked only where the roster shows it: an answer kept from before may have stopped nothing.
test("says a revoke is not confirmed while the roster cannot be read again, and offers it once more", async ({
  page,
}) => {
  let revoked = false;
  await open(page, {
    [READ_ROSTER]: (route) => (revoked ? fails(503, "unavailable") : json(TECHNICIANS))(route),
    [REVOKE_IT]: async (route) => {
      revoked = true;
      await json({ revoked_at: "2027-09-22T06:00:00.000Z" })(route);
    },
  });
  const main = await pageOf(page, "Imran Qureshi", "Phones");
  await main.getByRole("button", { name: PHONE }).click();
  const unread = page.waitForResponse((reply) => reply.url().endsWith("/api/technicians") && reply.status() === 503);
  await revokeAsked(page).getByRole("button", { name: opsCopy.technicians.phones.confirm }).click();
  await unread;
  await expect(main.getByText(opsCopy.technicians.phones.errors.unconfirmed)).toBeVisible();
  await expect(main.getByText("Revoked 22 Sep 2027")).toHaveCount(0);
  await expect(main.getByText(opsCopy.technicians.phones.stopped("22 Sep 2027"))).toHaveCount(0);
  await expect(main.getByRole("button", { name: PHONE })).toBeVisible();
});

test("keeps the phone when the revoke is called off", async ({ page }) => {
  await open(page);
  const main = await pageOf(page, "Imran Qureshi", "Phones");
  await main.getByRole("button", { name: PHONE }).click();
  await revokeAsked(page).getByRole("button", { name: DISMISS.cancel }).click();
  await expect(main.getByRole("button", { name: PHONE })).toBeFocused();
  await expect(main.getByText("Revoked 22 Sep 2027")).toBeHidden();
});

test("says so when the phone is no longer that technician’s", async ({ page }) => {
  await open(page, { [REVOKE_IT]: fails(404, "not_found") });
  const main = await pageOf(page, "Imran Qureshi", "Phones");
  await main.getByRole("button", { name: PHONE }).click();
  await revokeAsked(page).getByRole("button", { name: opsCopy.technicians.phones.confirm }).click();
  await expectNoPanel(page);
  await expect(page.getByText(opsCopy.technicians.phones.errors.not_found)).toBeVisible();
});

test("says so when the roster cannot be loaded, and loads it on Try again", async ({ page }) => {
  await answer(page, { [READ_ROSTER]: fails(503, "unavailable"), [READ_WORK]: json(TECHNICIAN_WORK) });
  await page.goto("/technicians");
  await expect(page.getByRole("alert")).toContainText(opsCopy.states.failed);

  await answer(page, { [READ_ROSTER]: json(TECHNICIANS), [READ_WORK]: json(TECHNICIAN_WORK) });
  await page.getByRole("button", { name: opsCopy.clients.visits.book.retry }).click();
  await expect(page.getByText("Imran Qureshi")).toBeVisible();
});

// The table is one table, so a figure that did not load takes the roster with
// it rather than leaving a column of gaps that look like noughts.
test("says so when the figures cannot be loaded, and loads them on Try again", async ({ page }) => {
  await answer(page, { [READ_ROSTER]: json(TECHNICIANS), [READ_WORK]: fails(503, "unavailable") });
  await page.goto("/technicians");
  await expect(page.getByRole("alert")).toContainText(opsCopy.states.failed);

  await answer(page, { [READ_ROSTER]: json(TECHNICIANS), [READ_WORK]: json(TECHNICIAN_WORK) });
  await page.getByRole("button", { name: opsCopy.clients.visits.book.retry }).click();
  await expect(page.getByRole("row").filter({ hasText: "Faizan Ali" })).toContainText("1 h 48 min");
});

test("says so when no technician is active", async ({ page }) => {
  await answer(page, {
    [READ_ROSTER]: json({ ...TECHNICIANS, technicians: [], switched_off: [] }),
    [READ_WORK]: json({ ...TECHNICIAN_WORK, technicians: [] }),
  });
  await page.goto("/technicians");
  await expect(page.getByText(opsCopy.technicians.empty)).toBeVisible();
});

// "This week" held only "Open on the board", with no jobs done, no visits and nothing of how they work.
test("opens a technician's page on their week: their jobs and average, then each visit by its day", async ({
  page,
}) => {
  const theirs = BOARD.technicians.map((each, at) => (at === 0 ? { ...each, technician_id: IMRAN } : each));
  await open(page, { "GET /api/dispatch": json({ ...BOARD, technicians: theirs }) });
  const main = await pageOf(page, "Imran Qureshi");
  // Their jobs and how often on time are the page's figures, above the tabs; the week keeps their average visit.
  await expect(main).toContainText(opsCopy.technicians.figures.jobCount(48));
  await expect(main).toContainText(opsCopy.technicians.work.onTime(46, 48));
  const week = main.getByRole("region", { name: opsCopy.technicians.tabs.week });
  await expect(week).toContainText(opsCopy.technicians.week.average("1 h 24 min"));
  await expect(week).not.toContainText(opsCopy.technicians.figures.jobCount(48));
  await expect(week.getByRole("definition").first()).toContainText("Rohit M.");
  // Open on the board stands in the page's head, beside Call and Edit details, as the redesign draws it.
  await expect(page.getByRole("link", { name: opsCopy.technicians.week.open })).toBeVisible();
});
