// Schedule (docs/prompts/tech-redesign.md, "Schedule"): today and the six days after it as a strip, the day chosen down
// the hours with each job and the drive before it; a later job opens a read-only preview, and a job today opens its
// card, whose way back is Schedule. A step back shows the seven days before, and on again comes back to this week.

import { plainDay } from "../../packages/web-kit/plain-date.ts";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { expectHoursInStep } from "./day-column.ts";
import { fakeTech } from "./fake-tech.ts";
import { dayAfter, JOB_ID, jobsToday, jobsTomorrow, todayInIndia, TOMORROW_JOB_ID } from "./fixtures.ts";
import * as techCopy from "../../apps/tech/src/content.ts";
import { saysNoNetwork } from "./on-phone.ts";
import { tab } from "./tabs.ts";

const copy = techCopy.schedule;

test("opens today and the six days after it, today down the hours with the drive before each job", async ({ page }) => {
  await fakeTech(page);
  await page.goto("/");
  await tab(page, techCopy.tabs.schedule).click();
  await expect(page.getByRole("heading", { level: 1, name: copy.title })).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: copy.title }).getByRole("radio")).toHaveCount(7);
  await expect(page.getByRole("table", { name: copy.dayView })).toBeVisible();
  // Only today is named, as the prototype writes it: "Today, Thu 12 Nov".
  await expect(page.getByRole("heading", { level: 2 }).first()).toHaveText(
    /^Today, [A-Z][a-z]{2}\s\d{1,2}\s[A-Z][a-z]{2}$/,
  );
  const drive = page.getByText(/^18\smin · leave \d{1,2}:\d{2}\s[ap]m\b/);
  await expect(drive).toBeVisible();
  // The arrow out stands clear of the words it follows.
  const room = await drive.evaluate((said) => {
    const words = document.createRange();
    const arrow = [...(said.closest("a")?.querySelectorAll("svg") ?? [])].at(-1);
    if (arrow === undefined) return null;
    words.selectNodeContents(said);
    return arrow.getBoundingClientRect().left - words.getBoundingClientRect().right;
  });
  expect(room).toBeGreaterThanOrEqual(0);
  await expect(page.locator(`a[href="/jobs/${JOB_ID}"]`)).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

test("shows a keyboard which visit it is on, and which drive", async ({ page }) => {
  await fakeTech(page);
  await page.goto("/");
  await tab(page, techCopy.tabs.schedule).click();
  const links = page.getByRole("table", { name: copy.dayView }).getByRole("link");
  await expect(links.first()).toBeVisible();
  await page.getByRole("radiogroup", { name: copy.title }).getByRole("radio").first().focus();
  for (const link of await links.all()) {
    await page.keyboard.press("Tab");
    await expect(link).toBeFocused();
    const [ring, ground] = await link.evaluate((block) => [
      getComputedStyle(block).outlineColor,
      getComputedStyle(block.closest("td") ?? block).backgroundColor,
    ]);
    expect(ring).not.toBe(ground);
  }
});

test("a job closed today keeps its drive, with no time to leave by and no way there", async ({ page }) => {
  const fake = await fakeTech(page);
  // The API's answer from before the job closed still gives when to leave, as one the phone kept would.
  fake.progress = { ...fake.progress, outcome: "done" };
  await page.goto("/");
  await tab(page, techCopy.tabs.schedule).click();
  const drive = page.getByText(/^18\smin\sdrive$/);
  await expect(drive).toBeVisible();
  await expect(drive.locator("xpath=ancestor-or-self::a")).toHaveCount(0);
  await expect(page.getByText(/^18\smin · leave /)).toHaveCount(0);
});

// A job was a link as tall as its words, 35 px of a 90-minute block, and a short one shorter still.
test("opens a short job from anywhere on its block, and the way there from anywhere on the drive above it", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  fake.firstMinutes = 30;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await tab(page, techCopy.tabs.schedule).click();
  const job = page.locator(`a[href="/jobs/${JOB_ID}"]`);
  const block = await job.locator("..").boundingBox();
  const middle = (block?.x ?? 0) + (block?.width ?? 0) / 2;
  const top = block?.y ?? 0;
  // Half an hour is as tall as a long name and its line need, and a drive of 18 minutes as a gloved finger does.
  expect(block?.height).toBeGreaterThanOrEqual(80);
  const drive = await page
    .getByRole("cell")
    .filter({ hasText: /^18\smin · leave / })
    .boundingBox();
  expect(drive?.height).toBeGreaterThanOrEqual(48);
  expect((drive?.y ?? 0) + (drive?.height ?? 0)).toBeCloseTo(top, 0);
  const opens = await page.evaluate(
    ({ x, y }) =>
      [y - 46, y - 2, y + 2, y + 78].map(
        (at) =>
          document
            .elementFromPoint(x, at)
            ?.closest("a")
            ?.getAttribute("href")
            ?.replace(/[?].*$/, "") ?? null,
      ),
    { x: middle, y: top },
  );
  expect(opens[0]).toContain("google.com/maps");
  expect(opens).toEqual([opens[0], opens[0], `/jobs/${JOB_ID}`, `/jobs/${JOB_ID}`]);
});

// A drive shorter than its line wrote the line over the visits on either side, and took their taps; then it was cut.
test("a drive with too little room has its whole line, and takes no tap from the visit drawn before it", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  // The first job ends ten minutes before the next.
  fake.firstMinutes = 110;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await tab(page, techCopy.tabs.schedule).click();
  const drive = page.getByText(/^20\smin · leave /);
  await expect(drive).toBeAttached();
  const line = await drive.evaluate((words) => {
    const cell = words.closest("td")?.getBoundingClientRect();
    const { top, bottom } = words.getBoundingClientRect();
    return cell === undefined ? null : { above: top - cell.top, beneath: cell.bottom - bottom };
  });
  expect(line?.above).toBeGreaterThanOrEqual(0);
  expect(line?.beneath).toBeGreaterThanOrEqual(0);
  const block = await page.locator(`a[href="/jobs/${JOB_ID}"]`).locator("..").boundingBox();
  const { x, y, width, height } = block ?? { x: 0, y: 0, width: 0, height: 0 };
  // All its 110 minutes, a pixel each: the drive makes its own room and takes none of them.
  expect(height).toBeCloseTo(110, 0);
  const opens = await page.evaluate(
    ({ across, foot }) =>
      across.map((at) => document.elementFromPoint(at, foot)?.closest("a")?.getAttribute("href") ?? null),
    { across: [0.1, 0.3, 0.5, 0.9].map((part) => x + width * part), foot: y + height - 2 },
  );
  expect(opens).toEqual(Array(4).fill(`/jobs/${JOB_ID}`));
});

// An hour was 60 px, a line short of a long name and where the job is.
test("an hour's job with a long name has all its words, at 320 px in Hindi with its text at 130%", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("mm-tech-language", "hi");
    document.addEventListener("DOMContentLoaded", () => {
      document.documentElement.style.fontSize = "130%";
    });
  });
  await fakeTech(page);
  const date = todayInIndia();
  const client = "Venkatanarasimharajuvaripeta Subramaniam";
  const jobs = jobsToday(date).map((job, nth) => (nth === 1 ? { ...job, minutes: 60, client_name: client } : job));
  const answer = { date, jobs, settled: true, sent_back: [] };
  await page.route(`**/api/tech/jobs?date=${date}`, (route) => route.fulfill({ status: 200, json: answer }));
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/week");
  const block = page.getByRole("cell").filter({ hasText: client });
  await expect(block).toBeVisible();
  const spare = await block.evaluate((cell) => {
    const words = document.createRange();
    words.selectNodeContents(cell);
    const lines = [...words.getClientRects()].filter(
      ({ width, height }) => width > 1 && height < cell.clientHeight / 2,
    );
    return cell.getBoundingClientRect().bottom - Math.max(...lines.map(({ bottom }) => bottom));
  });
  expect(spare).toBeGreaterThanOrEqual(0);
});

test("keeps the hours in step with the jobs and with now", async ({ page }) => {
  await expectHoursInStep(page);
});

test("opens tomorrow's job, its card open since 6:00 pm, from Schedule, and goes back to that day", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  fake.tomorrow = true;
  const tomorrow = dayAfter(todayInIndia());
  await page.goto("/");
  await page.getByRole("link", { name: new RegExp(`^${techCopy.today.tomorrow}`) }).click();
  await expect(page).toHaveURL(new RegExp(`/week/${tomorrow}$`));
  // Any other day plainly: "Fri 13 Nov", and "Fri 1 Jan 2027" where the year turns.
  await expect(page.getByRole("heading", { level: 2 }).first()).toHaveText(plainDay(tomorrow));
  await page.locator(`a[href="/jobs/${TOMORROW_JOB_ID}"]`).click();
  await expect(page).toHaveURL(new RegExp(`/jobs/${TOMORROW_JOB_ID}$`));
  await page.getByRole("button", { name: techCopy.job.back }).click();
  await expect(page).toHaveURL(new RegExp(`/week/${tomorrow}$`));
});

test("opens a later job still locked as a preview, which says when its card opens", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.tomorrow = true;
  const tomorrow = dayAfter(todayInIndia());
  const locked = jobsTomorrow(todayInIndia()).map((job) => ({ ...job, unlocked: false }));
  // Registered after the fake, so it answers first: tomorrow's job before its card opens.
  await page.route(`**/api/tech/jobs?date=${tomorrow}`, (route) =>
    route.fulfill({ json: { date: tomorrow, jobs: locked, settled: true, sent_back: [] } }),
  );
  await page.goto(`/week/${tomorrow}`);
  await page.locator(`a[href="/week/${tomorrow}/${TOMORROW_JOB_ID}"]`).click();
  await expect(page.getByText(copy.preview.time)).toBeVisible();
  await expect(page.getByText(copy.preview.payment)).toBeVisible();
  await expect(page.getByText(/^Name and address from /)).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  await page.getByRole("button", { name: techCopy.job.back }).click();
  await expect(page).toHaveURL(new RegExp(`/week/${tomorrow}$`));
});

test("with no signal shows the days the phone keeps, says the rest didn't load, and reads them all once back", async ({
  page,
  context,
}) => {
  const fake = await fakeTech(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
  // The rest of the app is fetched once the first screen has drawn, as a phone fetches it in its first seconds.
  await page.waitForLoadState("networkidle");
  fake.online = false;
  await context.setOffline(true);
  await tab(page, techCopy.tabs.schedule).click();
  await expect(page.getByText(techCopy.today.offline.bar)).toBeVisible();
  await expect(page.getByRole("table", { name: copy.dayView })).toBeVisible();
  await page
    .getByRole("radio", { name: /^Saturday|^Sunday|^Monday|^Tuesday|^Wednesday|^Thursday|^Friday/ })
    .last()
    .check();
  await expect(page.getByText(copy.dayFailed)).toBeVisible();

  fake.online = true;
  await context.setOffline(false);
  await expect(page.getByText(copy.dayFailed)).toHaveCount(0);
  // Six days ahead, its visits are given out the evening before.
  await expect(page.getByText(copy.comeEveningBefore)).toBeVisible();
});

test("keeps the days it showed when it reads the week again with no signal", async ({ page, context }) => {
  const fake = await fakeTech(page);
  await page.goto("/week");
  await page.getByRole("radio").last().check();
  await expect(page.getByText(copy.comeEveningBefore)).toBeVisible();
  let unanswered = 0;
  page.on("requestfailed", (request) => {
    if (request.url().includes("/api/tech/jobs?date=")) unanswered += 1;
  });
  fake.online = false;
  await context.setOffline(true);
  // The app back in front: the week is read again, and no day answers.
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => unanswered).toBeGreaterThanOrEqual(7);
  // The read goes on to the phone's kept days once the calls fail; nothing on screen marks its end, so let it.
  await page.waitForTimeout(1000);
  await expect(page.getByText(copy.comeEveningBefore)).toBeVisible();
  await expect(page.getByText(copy.dayFailed)).toHaveCount(0);
});

// At 9:35 am in India, inside the fixture's 9:30 job, so the now-line crosses it: it was cut there once, its link left
// above the line under the part below, and the job could not be opened from Schedule while it was on.
test("a job on now opened from Schedule goes back to Schedule", async ({ page }) => {
  await page.clock.install({ time: new Date(`${todayInIndia()}T04:05:00.000Z`) });
  await fakeTech(page);
  await page.goto("/week");
  await page.locator(`a[href="/jobs/${JOB_ID}"]`).click();
  await expect(page).toHaveURL(new RegExp(`/jobs/${JOB_ID}$`));
  await page.getByRole("button", { name: techCopy.job.back }).click();
  await expect(page).toHaveURL(/\/week$/);
});

/** The date `days` from `date`. */
const daysFrom = (date: string, days: number) =>
  new Date(new Date(`${date}T00:00:00Z`).getTime() + days * 86_400_000).toISOString().slice(0, 10);

test("says a past week did not load, and still steps back on to this week", async ({ page }) => {
  await fakeTech(page);
  const today = todayInIndia();
  await page.route("**/api/tech/past-week?**", (route) =>
    route.fulfill({ status: 503, json: { error: { code: "unavailable", request_id: "req-past-1" } } }),
  );
  await page.goto("/week");
  await page.getByRole("button", { name: copy.earlier }).click();
  await expect(page.getByText(copy.failed)).toBeVisible();
  // The week's span is known before it loads.
  const first = String(Number(daysFrom(today, -7).slice(8, 10)));
  await expect(page.getByText(new RegExp(`^${first}(\\s[A-Z][a-z]{2}(\\s\\d{4})?)?\\sto `))).toBeVisible();
  await page.getByRole("button", { name: copy.later }).click();
  await expect(page).toHaveURL(/\/week$/);
  await expect(page.getByRole("table", { name: copy.dayView })).toBeVisible();
});

// Back only (ADR 0298): a past week's jobs say how they closed and open nothing, and nothing of the client is asked for.
test("steps back to the week before, its jobs as they closed, and on again to this week, never past it", async ({
  page,
}) => {
  await fakeTech(page);
  const today = todayInIndia();
  const from = daysFrom(today, -7);
  const asked: string[] = [];
  // Registered after the fake, so it answers first.
  await page.route("**/api/tech/past-week?**", (route) => {
    const start = new URL(route.request().url()).searchParams.get("from") ?? "";
    asked.push(start);
    const days = Array.from({ length: 7 }, (_, at) => ({
      date: daysFrom(start, at),
      jobs:
        at === 2
          ? [
              {
                id: "22222222-2222-4222-8222-222222222231",
                starts_at: `${daysFrom(start, 2)}T05:30:00.000Z`,
                minutes: 90,
                type: "service",
                one_visit: false,
                status: "completed",
                progress: { started_at: null, outcome: null },
                drive_minutes: 24,
              },
            ]
          : [],
    }));
    return route.fulfill({ json: { from: start, days } });
  });
  await page.goto("/week");
  const later = page.getByRole("button", { name: copy.later });
  await expect(later).toBeDisabled();
  await page.getByRole("button", { name: copy.earlier }).click();
  await expect(page).toHaveURL(new RegExp(`/week/${from}$`));
  await expect(page.getByRole("radiogroup", { name: copy.title }).getByRole("radio")).toHaveCount(7);
  await expect(page.getByText(copy.noneThen)).toBeVisible();
  await page.getByRole("radio").nth(2).check();
  await expect(page.getByText("Done · 1 h 30 min")).toBeVisible();
  // The drive to it, hatched before it, with no time to leave and no way there.
  await expect(page.getByText(/^24\smin drive$/)).toBeVisible();
  await expect(page.locator('main a[href*="google.com/maps"]')).toHaveCount(0);
  await expect(page.locator('main a[href^="/jobs/"], main a[href^="/week/"]')).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);
  await later.click();
  await expect(page).toHaveURL(/\/week$/);
  await expect(later).toBeDisabled();
  // Only that week was asked for: each day chosen reads it again, as this week's days are read.
  expect(new Set(asked)).toEqual(new Set([from]));
});

test("a day that did not load is tried again on a phone that wrongly says it has no network", async ({ page }) => {
  await saysNoNetwork(page);
  await fakeTech(page);
  const last = daysFrom(todayInIndia(), 6);
  let failing = true;
  await page.route(`**/api/tech/jobs?date=${last}`, (route) =>
    failing
      ? route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ error: { code: "unavailable", request_id: "day-ref-1", fields: [] } }),
        })
      : route.fallback(),
  );
  await page.goto("/");
  await tab(page, techCopy.tabs.schedule).click();
  await page.getByRole("radio", { name: /day/ }).last().check();
  await expect(page.getByText(copy.dayFailed)).toBeVisible();
  failing = false;
  await page.getByRole("button", { name: copy.retry, exact: true }).click();
  await expect(page.getByText(copy.dayFailed)).toHaveCount(0);
});
