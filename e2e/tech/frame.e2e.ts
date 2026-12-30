// The technician app's frame, the same on every screen: its arrow and the phone's own Back are one way back, and with no
// network a screen says so once, with every button under its own name.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { fakeTech } from "./fake-tech.ts";
import { JOB_ID } from "./fixtures.ts";
import { tab } from "./tabs.ts";
import * as techCopy from "../../apps/tech/src/content.ts";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const opensJob = (page: Page) => page.locator(`a[href^="/jobs/${JOB_ID}"]`).first().click();
const row = (page: Page, name: string) => page.getByRole("link", { name: new RegExp(`^${name}`) }).click();

/** One of the four tabs, once what it lists is there. */
const onTab = (name: string, lists: string | RegExp) => async (page: Page) => {
  await page.goto("/");
  await tab(page, name).click();
  await expect(page.getByText(lists).first()).toBeVisible();
};
const onPage = (address: string, lists: string | RegExp) => async (page: Page) => {
  await page.goto(address);
  await expect(page.getByText(lists).first()).toBeVisible();
};
const today = onPage("/", "Rohit M.");
const schedule = onTab(techCopy.tabs.schedule, "Rohit M.");
const alerts = onPage("/alerts", "18 min drive to Sector 65");
const me = onTab(techCopy.tabs.me, techCopy.me.leave);

const anAlert = () => ({
  id: "al-1",
  kind: "time_to_leave" as const,
  read: true,
  sent_at: new Date().toISOString(),
  job_id: JOB_ID,
  date: "2026-09-21",
  type: "service" as const,
  sector: "Sector 65",
  client_name: "Rohit M.",
  starts_at: new Date(Date.now() + 38 * 60_000).toISOString(),
  was_starts_at: null,
  leave_by: new Date(Date.now() + 8 * 60_000).toISOString(),
  drive_minutes: 18,
  finish_by: null,
  jobs: null,
  note: null,
  navigate: null,
});

for (const { from, starts, opens } of [
  { from: "Today", starts: today, opens: opensJob },
  { from: "Schedule", starts: schedule, opens: opensJob },
  { from: "Alerts", starts: alerts, opens: opensJob },
  { from: "Me", starts: me, opens: (page: Page) => row(page, techCopy.me.leave) },
]) {
  test(`the arrow and the phone's Back land on the same screen, from ${from}`, async ({ page }) => {
    const fake = await fakeTech(page);
    fake.inbox = { ...fake.inbox, alerts: [anAlert()] };
    await starts(page);
    const [at, title] = [page.url(), (await heading(page).textContent()) ?? ""];
    for (const back of [
      () => page.locator("main header button").first().click(),
      () =>
        page.evaluate(() => {
          history.back();
        }),
    ]) {
      await opens(page);
      await expect(heading(page)).not.toHaveText(title);
      await back();
      await expect(heading(page)).toHaveText(title);
      expect(page.url()).toBe(at);
    }
  });
}

const strips = (page: Page) => page.getByRole("status").filter({ hasText: techCopy.noSignal.line });
const names = (page: Page) =>
  page
    .getByRole("main")
    .getByRole("button")
    .evaluateAll((all) => all.map((each) => each.getAttribute("aria-label") ?? each.textContent));

test("with no network each tab and each page of Me opens, and says so in one strip", async ({ page, context }) => {
  const fake = await fakeTech(page);
  await page.goto("/");
  await expect(heading(page)).toHaveText(techCopy.today.jobs(3));
  fake.online = false;
  await context.setOffline(true);
  await expect(strips(page)).toHaveCount(1);
  for (const name of [techCopy.tabs.schedule, techCopy.tabs.kit, techCopy.tabs.me, techCopy.tabs.today]) {
    await tab(page, name).click();
    await expect(tab(page, name)).toHaveAttribute("aria-current", "page");
    await expect(heading(page)).toBeVisible();
    await expect(strips(page)).toHaveCount(1);
  }
  for (const name of [
    techCopy.guides.title,
    techCopy.me.leave,
    techCopy.me.payslips,
    techCopy.alerts.title,
    techCopy.me.pending,
  ]) {
    await tab(page, techCopy.tabs.me).click();
    await row(page, name);
    await expect(heading(page)).toHaveText(new RegExp(name));
    await expect(strips(page)).toHaveCount(1);
    await page.goBack();
  }
});

for (const { name, opens } of [
  { name: "Today", opens: today },
  { name: "Schedule", opens: schedule },
  { name: "Me", opens: me },
  { name: "Leave", opens: onPage("/leave", techCopy.leave.askedTitle) },
  { name: "Payslips", opens: onPage("/payslips", "Rs. 30,988") },
  { name: "Alerts", opens: alerts },
]) {
  test(`losing the network changes no button's name on ${name}`, async ({ page, context }) => {
    const fake = await fakeTech(page);
    fake.inbox = { ...fake.inbox, alerts: [anAlert()] };
    await opens(page);
    const before = await names(page);
    expect(before).not.toEqual([]);
    fake.online = false;
    await context.setOffline(true);
    await expect(strips(page)).toHaveCount(1);
    expect(await names(page)).toEqual(before);
  });
}

test("a page longer than the phone scrolls beneath its head, and never the window with it", async ({ page }) => {
  await fakeTech(page);
  // Its failure holds words for a screen reader alone, which would stretch the window from outside the scroller.
  await page.route("**/api/tech/leave", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: { code: "unavailable", request_id: "leave-ref-1", fields: [] } }),
    }),
  );
  await page.goto("/leave");
  await expect(page.getByText(techCopy.leave.failed)).toBeAttached();
  const [tall, shown] = await page.evaluate(() => [document.documentElement.scrollHeight, window.innerHeight]);
  expect(tall).toBe(shown);
});

test("under a phone's notch, the arrow stands level with its title and neither is beneath it", async ({ page }) => {
  const notch = 47;
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: notch, bottom: 34 } });
  await fakeTech(page);
  await page.goto("/leave");
  const title = await heading(page).boundingBox();
  const arrow = await page.locator("main header button").first().boundingBox();
  if (title === null || arrow === null) throw new Error("no head");
  expect(title.y).toBeGreaterThanOrEqual(notch);
  expect(Math.abs(title.y + title.height / 2 - (arrow.y + arrow.height / 2))).toBeLessThanOrEqual(1);
});
