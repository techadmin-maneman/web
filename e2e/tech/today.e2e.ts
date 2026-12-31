// Today, in the new look: the next job with the way there, the rest of the day, tomorrow, the empty day, the no-signal
// bar, and one job's card with its locked version.

import type { Page, Request, Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import {
  card,
  dayAfter,
  JOB_ID,
  jobsTomorrow,
  jobsToday,
  NOTHING_DONE,
  ROHITS_PIECE,
  SECOND_JOB_ID,
  secondCard,
  todayInIndia,
} from "./fixtures.ts";
import { fakeTech } from "./fake-tech.ts";
import { keptOnPhone, leftOnPhone, queuedOnPhone, silence } from "./on-phone.ts";
import * as techCopy from "../../apps/tech/src/content.ts";

/** The rest of the day, under Later today. */
const laterRows = (page: Page) => page.getByRole("region", { name: techCopy.today.later }).getByRole("listitem");

/** The next job's block. */
const nextJob = (page: Page) => page.getByRole("region", { name: /^Next|^At the door|^In progress/ });

test("puts the next job first with the way there, then the rest of the day, with no amount anywhere", async ({
  page,
}) => {
  await fakeTech(page);
  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1, name: "3 jobs today" })).toBeVisible();
  await expect(page.getByText(techCopy.today.sync.synced)).toBeVisible();

  // The next job: when to leave, the time and length, the client, the visit and how it is paid, and the drive.
  const next = nextJob(page);
  await expect(next).toContainText(/^Next · leave/);
  await expect(next.getByText("9:30 am", { exact: true })).toBeVisible();
  await expect(next.getByText("1 h 30 min", { exact: true })).toBeVisible();
  await expect(next).toContainText("Rohit M.");
  await expect(next).toContainText("Service visit · prepaid");
  await expect(next).toContainText(`Tower C, 14th floor, Sector 65 · ${techCopy.today.driveTo(18)}`);
  await expect(next.getByRole("link", { name: techCopy.job.navigate })).toHaveAttribute(
    "href",
    "https://www.google.com/maps/dir/?api=1&destination=28.39%2C77.07",
  );
  // Message and Call, once the card the phone keeps names the client's number.
  await expect(next.getByRole("link", { name: techCopy.today.call("Rohit") })).toHaveAttribute("href", /^tel:/);
  await expect(next.getByRole("button", { name: techCopy.today.message("Rohit") })).toBeVisible();

  // The rest of the day: each with its drive and when to leave, the locked one by its kind.
  const rows = laterRows(page);
  await expect(rows.first()).toContainText("Vikram S.");
  await expect(rows.first()).toContainText(`Service visit · DLF Phase 4 · ${techCopy.badgesLower.credit}`);
  await expect(rows.first()).toContainText(techCopy.today.driveAndLeave(20, "11:10 am"));
  await expect(rows.nth(1).getByText("2:00 pm", { exact: true })).toBeVisible();
  await expect(rows.nth(1).getByText("3 h", { exact: true })).toBeVisible();
  await expect(rows.nth(1)).toContainText(techCopy.today.driveAndLeave(25, "1:35 pm"));

  // "No money anywhere in the technician app": a badge only.
  await expect(page.locator("body")).not.toContainText("₹");
  expect(await axeViolations(page)).toEqual([]);
});

test("a job closed out on another phone is done with on Today, and the next is the one after", async ({ page }) => {
  const fake = await fakeTech(page);
  // The visit's status still says scheduled, and this phone holds none of the job's work.
  fake.progress = {
    ...NOTHING_DONE,
    checked_in_at: new Date(Date.now() - 90 * 60_000).toISOString(),
    started_at: new Date(Date.now() - 80 * 60_000).toISOString(),
    steps_done: ["before_photos", "checklist", "consumables", "after_photos", "outcome"],
    outcome: "partial",
  };
  await page.goto("/");

  // Once one has closed, the title counts those left, as the prototype words it.
  await expect(page.getByRole("heading", { level: 1, name: techCopy.today.left(2) })).toBeVisible();
  await expect(nextJob(page)).toContainText("Vikram S.");
  // A row done with: its time over how it closed, and its visit with it, with no drive.
  const closed = laterRows(page).first();
  await expect(closed).toContainText(techCopy.today.closed.partial);
  await expect(closed).toContainText(`Service visit · ${techCopy.today.closedAfter.partial}`);
  await expect(closed).not.toContainText("min drive");
  await closed.click();
  await expect(page.getByRole("button", { name: techCopy.job.viewSummary })).toBeVisible();
});

/** The lines of the page whose last word is drawn alone, below the rest, or with one that starts on a dot. */
const wrappedBadly = (page: Page) =>
  page.getByRole("main").evaluate((main) => {
    const bad: string[] = [];
    const texts = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    const top = (text: Node, at: number) => {
      range.setStart(text, at);
      range.setEnd(text, at + 1);
      return range.getBoundingClientRect().top;
    };
    while (texts.nextNode()) {
      const text = texts.currentNode;
      const words = (text.textContent ?? "").trimEnd();
      const last = words.search(/\S+$/);
      const dots = [...words.matchAll(/·/g)].map((dot) => dot.index);
      if (last > 1 && top(text, last) - top(text, last - 2) > 4) bad.push(words);
      else if (dots.some((at) => at > 1 && top(text, at) - top(text, at - 2) > 4)) bad.push(words);
    }
    return bad;
  });

test("says when a job under way runs into the next", async ({ page }) => {
  const fake = await fakeTech(page);
  // Begun at 10:00 am, the 90-minute visit runs to 11:30, past the 11 o'clock it must be done by for Vikram's.
  const begun = `${todayInIndia()}T04:30:00.000Z`;
  fake.progress = { ...NOTHING_DONE, checked_in_at: begun, started_at: begun, steps_done: ["before_photos"] };
  await page.goto("/");
  await expect(nextJob(page)).toContainText(techCopy.today.next.inProgress);
  await expect(nextJob(page)).toContainText(techCopy.today.runsOver("11:00 am"));
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await wrappedBadly(page), `at ${String(width)} px`).toEqual([]);
  }
});

test("starts no line on a dot, however narrow the phone", async ({ page }) => {
  await fakeTech(page);
  const today = todayInIndia();
  const prepaid = jobsToday(today).map((job) => ({ ...job, badge: "prepaid" as const }));
  // Registered after the fake, so it answers first.
  await page.route(
    (url) => url.pathname === "/api/tech/jobs" && url.searchParams.get("date") === today,
    (route) => route.fulfill({ json: { date: today, jobs: prepaid, settled: true, sent_back: [] } }),
  );
  await page.goto("/");
  await expect(laterRows(page).first()).toContainText(`DLF Phase 4 · ${techCopy.badgesLower.prepaid}`);
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await wrappedBadly(page), `at ${String(width)} px`).toEqual([]);
  }
});

test("says once that every job has closed, in its title, over the list headed Today", async ({ page }) => {
  await fakeTech(page);
  const today = todayInIndia();
  const closed = jobsToday(today).map((job) => ({ ...job, status: "completed" as const }));
  // Registered after the fake, so it answers first: today's three jobs, each closed.
  await page.route(
    (url) => url.pathname === "/api/tech/jobs" && url.searchParams.get("date") === today,
    (route) => route.fulfill({ json: { date: today, jobs: closed, settled: true, sent_back: [] } }),
  );
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: techCopy.today.allDone })).toBeVisible();
  await expect(page.getByText(techCopy.today.noMore, { exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: techCopy.today.title, exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: techCopy.today.later, exact: true })).toHaveCount(0);
});

// Tomorrow's visits are given out at the evening's lock (docs/decisions/0290-allotted-the-evening-before.md).
test("says tomorrow's jobs come this evening until its list stands, and nothing booked once it does", async ({
  page,
}) => {
  await fakeTech(page);
  const tomorrow = dayAfter(todayInIndia());
  let settled = false;
  await page.route(
    (url) => url.pathname === "/api/tech/jobs" && url.searchParams.get("date") === tomorrow,
    (route) => route.fulfill({ json: { date: tomorrow, jobs: [], settled, sent_back: [] } }),
  );
  await page.goto("/");
  const line = page.getByRole("link", { name: /^Tomorrow · / });
  await expect(line).toHaveText(`${techCopy.today.tomorrow} · ${techCopy.today.comeThisEvening}`);
  settled = true;
  await page.reload();
  await expect(line).toHaveText(`${techCopy.today.tomorrow} · ${techCopy.today.nothingBooked}`);
});

test("says tomorrow's jobs so far before its list stands, where ops have fixed some already", async ({ page }) => {
  await fakeTech(page);
  const today = todayInIndia();
  const tomorrow = dayAfter(today);
  const jobs = jobsTomorrow(today);
  await page.route(
    (url) => url.pathname === "/api/tech/jobs" && url.searchParams.get("date") === tomorrow,
    (route) => route.fulfill({ json: { date: tomorrow, jobs, settled: false, sent_back: [] } }),
  );
  await page.goto("/");
  await expect(page.getByRole("link", { name: /^Tomorrow · / })).toContainText(
    techCopy.today.tomorrowSoFar(jobs.length, "").replace(/, from $/, ""),
  );
});

test("says there are no jobs when the day is empty", async ({ page }) => {
  await fakeTech(page, true);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: techCopy.today.noJobs })).toBeVisible();
  await expect(page.getByText(techCopy.today.nothingBooked, { exact: true })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

test("shows the no-signal bar with no signal, and the card still opens from the phone", async ({ page, context }) => {
  const fake = await fakeTech(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();

  // The card is opened once with signal, so the phone is holding it.
  await page.getByText("Rohit M.").first().click();
  await expect(page.getByText("Tower C, 14th floor, Sector 65, Gurgaon 122018")).toBeVisible();
  await page.getByRole("button", { name: techCopy.queue.back }).click();
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();

  // Into a basement. The app is already open, as it is on a technician's phone.
  fake.online = false;
  await context.setOffline(true);

  await expect(page.getByText(techCopy.today.offline.bar)).toBeVisible();
  await expect(page.getByText(techCopy.today.sync.offline(0))).toBeVisible();
  await expect(page.getByText("Rohit M.").first()).toBeVisible();

  // The card comes from what the phone kept, not from the API, which cannot be reached.
  await page.getByText("Rohit M.").first().click();
  await expect(page.getByText("Tower C, 14th floor, Sector 65, Gurgaon 122018")).toBeVisible();

  expect(await axeViolations(page)).toEqual([]);
});

test("says there is no signal when nothing answers, even while the phone says it has a network", async ({ page }) => {
  const fake = await fakeTech(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
  await expect(page.getByText(techCopy.today.offline.bar)).toHaveCount(0);

  // A weak signal: the phone reports a network, and nothing on it answers.
  fake.online = false;
  await page.getByText("Rohit M.").first().click();
  await expect(page.getByText("Tower C, 14th floor, Sector 65, Gurgaon 122018")).toBeVisible();
  await page.getByRole("button", { name: techCopy.queue.back }).click();
  await expect(page.getByText(techCopy.today.offline.bar)).toBeVisible();

  // And once something answers again, it stops saying so.
  fake.online = true;
  await page.getByText("Rohit M.").first().click();
  await page.getByRole("button", { name: techCopy.queue.back }).click();
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
  await expect(page.getByText(techCopy.today.offline.bar)).toHaveCount(0);
});

test("keeps today’s and tomorrow’s jobs and lets go of every older day and card as the day arrives", async ({
  page,
}) => {
  await fakeTech(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
  await expect.poll(() => keptOnPhone(page)).toContain(`cards:${JOB_ID}`);

  // What a week-old day left behind: its list, a client's card and what the check-in measured.
  const old = "a0000000-0000-4000-8000-00000000000f";
  await leftOnPhone(page, {
    days: [{ date: "2020-01-01", jobs: [] }],
    cards: [{ ...card("2020-01-01", NOTHING_DONE), id: old }],
    arrivals: [{ job_id: old, arrival: { passed: true } }],
  });

  await page.reload();
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
  await expect.poll(() => keptOnPhone(page)).not.toContain(`cards:${old}`);
  const kept = await keptOnPhone(page);
  expect(kept).not.toContain("days:2020-01-01");
  expect(kept).not.toContain(`arrivals:${old}`);
  expect(kept).toContain(`days:${todayInIndia()}`);
  expect(kept).toContain(`cards:${JOB_ID}`);
});

test("opens a job’s card with its address, access notes and the way in (board A3)", async ({ page }) => {
  await fakeTech(page);
  await page.goto("/");
  await page.getByText("Rohit M.").first().click();

  await expect(page.getByRole("heading", { level: 1, name: "Rohit M." })).toBeVisible();
  await expect(page.getByText("9:30 am to 10:00 am · service")).toBeVisible();
  await expect(page.getByText("Tower C, 14th floor, Sector 65, Gurgaon 122018")).toBeVisible();
  await expect(page.getByText("Gate code 4417 · visitor bay B")).toBeVisible();
  // A Maps URL now, not `geo:`, which an iPhone ignores (ADR 0054; e2e/tech/job.e2e.ts).
  await expect(page.getByRole("link", { name: techCopy.job.navigate })).toHaveAttribute(
    "href",
    /^https:\/\/www\.google\.com\/maps\/dir\//,
  );
  await expect(page.getByRole("button", { name: techCopy.notHome.arrived.action })).toBeVisible();

  expect(await axeViolations(page)).toEqual([]);
});

test("a job further out shows time, type and sector only, and cannot be started", async ({ page }) => {
  await fakeTech(page);
  await page.goto("/");
  await laterRows(page).nth(1).click();

  // When it opens, from the card's unlocks_at, not "the day before".
  await expect(page.getByText("Opens tomorrow, 6:00 pm.")).toBeVisible();
  await expect(page.getByText("Sector 43")).toBeVisible();
  await expect(page.getByRole("button", { name: techCopy.notHome.arrived.action })).toHaveCount(0);
  await expect(page.getByRole("button", { name: techCopy.job.start })).toHaveCount(0);
});

test("scrolls the whole day on a screen shorter than it, down to tomorrow, above the tab bar", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 480 });
  const fake = await fakeTech(page);
  fake.tomorrow = true;
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "3 jobs today" })).toBeVisible();

  const tomorrow = page.getByRole("link", { name: /^Tomorrow · 1 job from/ });
  await expect(tomorrow).not.toBeInViewport({ ratio: 1 });
  // A finger's scroll, not a script's: a column that hid what overflows it would leave tomorrow out of reach.
  await page.mouse.move(180, 240);
  await expect(async () => {
    await page.mouse.wheel(0, 200);
    await expect(tomorrow).toBeInViewport({ ratio: 1, timeout: 200 });
  }).toPass();
  // At the very foot of the day, clear of the tab bar, which stays at the foot of the window.
  await page.mouse.wheel(0, 3000);
  await expect(tomorrow).toBeInViewport({ ratio: 1 });
  const bar = await page.getByRole("navigation", { name: techCopy.tabs.label }).boundingBox();
  const row = await tomorrow.boundingBox();
  expect((row?.y ?? 0) + (row?.height ?? 0)).toBeLessThanOrEqual(bar?.y ?? 0);
});

test.describe("under a finger", () => {
  test.use({ hasTouch: true });

  test("every target on every screen is at least the design’s 48 px, and the primary action the brief’s 56", async ({
    page,
  }) => {
    const fake = await fakeTech(page);
    fake.type = "replacement";
    fake.pieces = [ROHITS_PIECE];
    await page.goto(`/jobs/${JOB_ID}`);
    const arrive = page.getByRole("button", { name: techCopy.notHome.arrived.action });
    await expect(arrive).toBeVisible();

    const box = await arrive.boundingBox();
    // The new look's primary action (docs/prompts/tech-redesign.md, "Spacing": 52 to 56 px).
    expect(box?.height).toBe(56);
    expect(Math.round(box?.width ?? 0)).toBe(390 - 32);

    // "Nothing under 48 px", on Today, Me and its pages, the card, the queue, each of the steps, and the sign-in.
    fake.progress = {
      ...fake.progress,
      checked_in_at: "2030-01-01T04:00:00.000Z",
      started_at: "2030-01-01T04:10:00.000Z",
    };
    const screens = [
      "/",
      "/me",
      `/jobs/${JOB_ID}`,
      "/waiting",
      "/leave",
      "/payslips",
      "/alerts",
      "before-photos",
      "checklist",
      "consumables",
      "piece",
      "outcome",
      "the sign-in",
    ];
    for (const screen of screens) {
      fake.signedIn = screen !== "the sign-in";
      const address = screen.startsWith("/") ? screen : `/jobs/${JOB_ID}/${screen}`;
      await page.goto(fake.signedIn ? address : "/");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.getByText(techCopy.session.checking)).toHaveCount(0);
      for (const target of await page.locator("button, a[href], input").all()) {
        if (!(await target.isVisible())) continue;
        // A radio's tap is its whole labelled row, as the result's rows on the outcome are.
        const radio = (await target.getAttribute("type")) === "radio";
        // A switch is drawn smaller than its reach, which is its ::after.
        const each =
          (await target.getAttribute("role")) === "switch"
            ? await target.evaluate((element) => {
                const reach = getComputedStyle(element, "::after");
                return { width: Number.parseFloat(reach.width), height: Number.parseFloat(reach.height) };
              })
            : await (radio ? target.locator("xpath=ancestor::label[1]") : target).boundingBox();
        const name = `${screen}: ${(await target.textContent()) ?? ""}${(await target.getAttribute("aria-label")) ?? ""}`;
        expect(each?.height ?? 0, name).toBeGreaterThanOrEqual(48);
        expect(each?.width ?? 0, name).toBeGreaterThanOrEqual(48);
      }
    }
  });
});

test("puts a card for each job still open from yesterday at the top, which opens it", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.yesterday = true;
  await page.goto("/");
  const open = page.getByRole("button", { name: /^Still open from yesterday · 11:30 am · Vikram S\./ });
  await expect(open).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  await open.click();
  await expect(page).toHaveURL(new RegExp(`/jobs/${SECOND_JOB_ID}$`));
});

test("says the day did not load, and loads it on Try again", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.dayFails = true;
  await page.goto("/");
  await expect(page.getByText(techCopy.today.failed)).toBeVisible();
  fake.dayFails = false;
  await page.getByRole("button", { name: techCopy.today.retry }).click();
  await expect(page.getByRole("heading", { level: 1, name: "3 jobs today" })).toBeVisible();
});

test("a day that did not load is a card like the rest, and the bell ends where the cards do", async ({ page }) => {
  await fakeTech(page);
  await page.route(`**/api/tech/jobs?date=${todayInIndia()}`, (route) => route.abort("failed"));
  await page.goto("/");
  await expect(page.getByRole("button", { name: techCopy.today.retry })).toBeVisible();
  // Tomorrow's own list, which may come after.
  await expect(page.locator('main a[href^="/week/"]')).toBeVisible();
  const edges = await page.evaluate((bell) => {
    const box = (part: Element | null | undefined) => part?.getBoundingClientRect() ?? new DOMRect();
    /** The card a part is drawn in: the nearest with a ground of its own. */
    const cardOf = (part: string) => {
      let card = document.querySelector(part);
      while (card !== null && getComputedStyle(card).backgroundColor === "rgba(0, 0, 0, 0)") card = card.parentElement;
      return box(card);
    };
    const [failed, tomorrow] = [cardOf('main [role="alert"]'), cardOf('main a[href^="/week/"]')];
    const top = box(document.querySelector("main header")).bottom;
    const end = box(document.querySelector(`main [aria-label^="${bell}"]`)).right;
    return {
      above: failed.top - top,
      between: tomorrow.top - failed.bottom,
      ends: [failed.right, tomorrow.right, end],
    };
  }, techCopy.alerts.title);
  expect(edges).toEqual({ above: 0, between: 12, ends: [374, 374, 374] });
});

test("counts down to leaving while Today stays open", async ({ page }) => {
  // 9:00 am in India today: twelve minutes before 9:12, when the first job is left for.
  await page.clock.install({ time: new Date(`${todayInIndia()}T03:30:00.000Z`) });
  await fakeTech(page);
  await page.goto("/");
  await expect(nextJob(page)).toContainText(techCopy.today.next.leaveIn(12));
  await page.clock.fastForward("02:00");
  await expect(nextJob(page)).toContainText(techCopy.today.next.leaveIn(10));
});

/** The boxes in the rest of the day's rows that cut short what runs past them, by what they hold that they cut. */
const clipped = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('section[aria-labelledby="today-later"] li *')]
      .filter((box) => getComputedStyle(box).overflowX === "hidden" && box.scrollWidth > box.clientWidth + 1)
      .map((box) => box.textContent.trim()),
  );

test("cuts no time or length short at 360 px in Hindi, nor with its text at 130%", async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("mm-tech-language", "hi");
  });
  await page.setViewportSize({ width: 360, height: 760 });
  await fakeTech(page);
  await page.goto("/");
  // "1 घंटे 30 मिनट" is wider than the time's column: it breaks between its parts, never inside one, and none is cut.
  await expect(page.locator('section[aria-labelledby="today-later"] li').first()).toBeVisible();
  expect(await clipped(page)).toEqual([]);
  // The app's policy refuses a style tag; the property set from script is drawn as zoom draws larger text.
  await page.evaluate(() => {
    document.documentElement.style.setProperty("zoom", "1.3");
  });
  expect(await clipped(page)).toEqual([]);
});

test("Message on the next job opens the job's own sheet, and sends the client the word from there", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  await page.goto("/");
  await nextJob(page)
    .getByRole("button", { name: techCopy.today.message("Rohit") })
    .click();

  const sheet = page.getByRole("dialog", { name: techCopy.job.tell.title("Rohit") });
  await sheet.getByRole("button", { name: techCopy.job.tell.late(20) }).click();
  await expect(sheet).toHaveCount(0);
  await expect.poll(() => fake.writes.filter((write) => write.path.endsWith("/updates")).length).toBe(1);
  expect(fake.writes.find((write) => write.path.endsWith("/updates"))?.body).toEqual({
    preset: "running_late",
    minutes: 20,
  });
});

/** A visit as the day's list has it. */
interface Listed {
  readonly id: string;
  readonly starts_at: string;
}

const later = (start: string) => new Date(Date.parse(start) + 30 * 60_000).toISOString();

/** Message on the next job, opened. */
async function messageSheet(page: Page, who: string) {
  await nextJob(page)
    .getByRole("button", { name: techCopy.today.message(who) })
    .click();
  return page.getByRole("dialog", { name: techCopy.job.tell.title(who) });
}

test("says at the foot, and on its button, that a word went only once the API has sent it", async ({ page }) => {
  const { tell } = techCopy.job;
  await fakeTech(page);
  let sent = false;
  await page.route("**/api/tech/jobs/*/updates", (route) => route.fulfill({ status: 200, json: { sent } }));
  await page.goto("/");
  const sheet = await messageSheet(page, "Rohit");
  await sheet.getByRole("button", { name: tell.onTheWay(20) }).click();
  await expect(page.getByText(tell.notSent, { exact: true })).toBeVisible();
  await messageSheet(page, "Rohit");
  await expect(sheet.getByRole("button", { name: tell.onTheWay(20) })).toBeEnabled();
  sent = true;
  await sheet.getByRole("button", { name: tell.onTheWay(20) }).click();
  await expect(page.getByText(tell.sent(tell.onTheWay(20)))).toBeVisible();
  await messageSheet(page, "Rohit");
  await expect(sheet.getByRole("button", { name: /^Sent at / })).toBeDisabled();
  await expect(sheet.getByRole("button", { name: tell.late(20) })).toBeEnabled();
});

test("with no signal says a word is saved, and sends the last one pressed alone once there is", async ({
  page,
  context,
}) => {
  const { tell } = techCopy.job;
  const fake = await fakeTech(page);
  await page.goto("/");
  await expect(nextJob(page).getByRole("button", { name: techCopy.today.message("Rohit") })).toBeVisible();
  fake.online = false;
  await context.setOffline(true);
  const sheet = await messageSheet(page, "Rohit");
  await sheet.getByRole("button", { name: tell.onTheWay(20) }).click();
  await expect(sheet).toHaveCount(0);
  await messageSheet(page, "Rohit");
  // In the sheet, over its words, and in the message at the foot.
  await expect(sheet.getByRole("status").filter({ hasText: techCopy.today.offline.bar }).first()).toBeVisible();
  await expect(page.locator("span", { hasText: techCopy.today.offline.bar }).last()).toBeVisible();
  await sheet.getByRole("button", { name: tell.late(20) }).click();
  await expect(sheet).toHaveCount(0);
  fake.online = true;
  await context.setOffline(false);
  const words = () => fake.writes.filter((write) => write.path.endsWith("/updates")).map((write) => write.body);
  await expect.poll(words).toEqual([{ preset: "running_late", minutes: 20 }]);
  await messageSheet(page, "Rohit");
  await expect(sheet.getByRole("button", { name: /^Sent at / })).toBeDisabled();
  await expect(sheet.getByRole("button", { name: tell.onTheWay(20) })).toBeEnabled();
  expect(words()).toHaveLength(1);
});

test("offers no message to the client while the check-in is still on the phone", async ({ page }) => {
  await fakeTech(page);
  const unavailable = { status: 503, json: { error: { code: "unavailable", request_id: "test" } } };
  await page.route("**/api/tech/jobs/*/checkin", (route) => route.fulfill(unavailable));
  await page.goto("/");
  const message = nextJob(page).getByRole("button", { name: techCopy.today.message("Rohit") });
  await expect(message).toBeVisible();
  const id = "01000000-0000-7000-8000-000000000033";
  await queuedOnPhone(page, [{ id, kind: "check_in", route: "checkin", body: {} }]);
  await page.reload();
  await expect(nextJob(page).getByRole("link", { name: techCopy.today.call("Rohit") })).toBeVisible();
  await expect(message).toHaveCount(0);
});

test("the sheet of words stays with its client as the next job changes, and sends nothing for one done with", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  await page.goto("/");
  const sheet = await messageSheet(page, "Rohit");
  await expect(sheet).toBeVisible();
  fake.progress = { ...fake.progress, outcome: "done" };
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.locator("main")).toContainText("2 jobs left");
  await expect(sheet.getByText(techCopy.job.changed.title)).toBeVisible();
  await expect(sheet.getByRole("button", { name: techCopy.job.tell.onTheWay(20) })).toBeDisabled();
  await sheet.getByRole("button", { name: techCopy.job.tell.close }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  expect(fake.writes.filter((write) => write.path.endsWith("/updates"))).toEqual([]);
});

for (const [what, change] of [
  [
    "moved to another time",
    (jobs: Listed[]) => jobs.map((job) => (job.id === JOB_ID ? { ...job, starts_at: later(job.starts_at) } : job)),
  ],
  ["given away", (jobs: Listed[]) => jobs.filter((job) => job.id !== JOB_ID)],
] as const) {
  test(`the sheet of words sends nothing for a visit ${what} while it is open`, async ({ page }) => {
    await fakeTech(page);
    await page.goto("/");
    const sheet = await messageSheet(page, "Rohit");
    await expect(sheet.getByRole("button", { name: techCopy.job.tell.late(20) })).toBeEnabled();
    const today = await page.evaluate(async (date) => {
      const answer = await fetch(`/api/tech/jobs?date=${date}`);
      return (await answer.json()) as { jobs: { id: string; starts_at: string }[] };
    }, todayInIndia());
    await page.route(`**/api/tech/jobs?date=${todayInIndia()}`, (route) =>
      route.fulfill({ status: 200, json: { ...today, jobs: change(today.jobs) } }),
    );
    await page.evaluate(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(sheet.getByText(techCopy.job.changed.title)).toBeVisible();
    await expect(sheet.getByRole("button", { name: techCopy.job.tell.late(20) })).toBeDisabled();

    // The list read next with no signal, from the phone, then not at all: what the API said still holds.
    const unavailable = { status: 503, json: { error: { code: "unavailable", request_id: "test" } } };
    for (const [ends, fails] of [
      ["requestfailed", (route: Route) => route.abort("internetdisconnected")],
      ["requestfinished", (route: Route) => route.fulfill(unavailable)],
    ] as const) {
      await page.route(`**/api/tech/jobs?date=${todayInIndia()}`, fails);
      const read = (request: Request) => request.url().endsWith(`/api/tech/jobs?date=${todayInIndia()}`);
      const isRead = ends === "requestfailed" ? page.waitForEvent(ends, read) : page.waitForEvent(ends, read);
      await page.evaluate(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await isRead;
      await page.evaluate(() => new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn))));
      await expect(sheet.getByText(techCopy.job.changed.title)).toBeVisible();
      await expect(sheet.getByRole("button", { name: techCopy.job.tell.late(20) })).toBeDisabled();
    }
  });
}

// A photo set the API stopped showed only as the sync label's count: the prototype draws it a card of its own.
test("a photo set the API stopped is said on Today, whose Retry opens Pending uploads to send it again", async ({
  page,
}) => {
  await fakeTech(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "3 jobs today" })).toBeVisible();
  await queuedOnPhone(page, [
    {
      id: "01000000-0000-7000-8000-000000000031",
      kind: "before_photos",
      route: "before-photos",
      body: {},
      refused: { note: "photo_invalid_file", fields: [] },
    },
  ]);
  await page.reload();
  await expect(page.getByText(techCopy.today.setFailed)).toBeVisible();
  const whose = techCopy.today.setFailedBody("Rohit M.", techCopy.today.toFixSteps.before_photos);
  await expect(page.getByText(whose)).toBeVisible();
  await page.getByRole("button", { name: techCopy.queue.retry, exact: true }).click();
  await expect(page).toHaveURL(/\/waiting$/);
});

test("a photo set stuck at our end goes again from its Retry, which is not there on a phone that saves nothing", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "3 jobs today" })).toBeVisible();
  const id = "01000000-0000-7000-8000-000000000032";
  const refused = { note: "stuck", fields: [] };
  await queuedOnPhone(page, [{ id, kind: "before_photos", route: "photos", body: { phase: "before" }, refused }]);
  await page.reload();
  const retry = page.getByRole("button", { name: techCopy.queue.retry, exact: true });
  await expect(retry).toBeVisible();

  await page.evaluate(silence);
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  // The store's own time runs out first: three seconds, then two.
  await expect(retry).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByText(techCopy.today.setFailed)).toBeVisible();
  expect(fake.writes.filter((write) => write.eventId === id)).toEqual([]);

  await page.reload();
  await retry.click();
  await expect(page).toHaveURL(/\/waiting$/);
  await expect.poll(() => fake.writes.filter((write) => write.eventId === id)).toHaveLength(1);
});

test("Call is never the last client's number, not for a moment, as the next job changes", async ({ page }) => {
  const fake = await fakeTech(page);
  const second = secondCard(todayInIndia());
  await page.route(`**/api/tech/jobs/${SECOND_JOB_ID}`, (route) => route.fulfill({ status: 200, json: second }));
  await page.goto("/");
  await expect(nextJob(page).getByRole("link", { name: techCopy.today.call("Rohit") })).toBeVisible();
  // Each name and number drawn together, from the first change on.
  await page.evaluate(() => {
    const drawn = new Set<string>();
    Object.assign(globalThis, { drawn });
    new MutationObserver(() => {
      for (const call of document.querySelectorAll('main a[href^="tel:"]')) {
        drawn.add(`${call.getAttribute("aria-label") ?? ""} ${call.getAttribute("href") ?? ""}`);
      }
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
  });
  fake.progress = { ...fake.progress, outcome: "done" };
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  const call = nextJob(page).getByRole("link", { name: techCopy.today.call("Vikram") });
  await expect(call).toHaveAttribute("href", "tel:+919810000002");
  const drawn = await page.evaluate(() => [...(globalThis as unknown as { drawn: Set<string> }).drawn]);
  expect(drawn.filter((each) => each.startsWith(techCopy.today.call("Vikram")))).toEqual([
    `${techCopy.today.call("Vikram")} tel:+919810000002`,
  ]);
});
