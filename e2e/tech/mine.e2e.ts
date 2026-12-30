// The technician saw nothing of how they were doing or what they had earned this month, and had no way to ask for
// leave but a call. Who they are, their quality and incentives are on Me; the week ahead is Schedule's (./schedule.e2e.ts).

import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { fakeTech } from "./fake-tech.ts";
import * as techCopy from "../../apps/tech/src/content.ts";
import hindi from "../../apps/tech/src/lang/app-hi.json" with { type: "json" };
import { DATES } from "../../packages/ui/date-words.ts";
import { phoneSays, saysNoNetwork } from "./on-phone.ts";
import { tab } from "./tabs.ts";

test("shows who they are, their quality and this month's incentives on Me", async ({ page }) => {
  await fakeTech(page);
  await page.goto("/");
  await tab(page, techCopy.tabs.me).click();
  const { me, month } = techCopy;
  await expect(page.getByText(me.who("Senior", "Gurugram", "+91 98100 00009"))).toBeVisible();
  const quality = page.getByRole("region", { name: me.quality.title });
  // The clients' rating first, as the prototype orders them.
  await expect(quality.getByRole("definition")).toHaveText([
    me.quality.rated(4.6),
    me.quality.redone(1, 9),
    me.quality.onTimeShare(17, 18),
  ]);
  const incentives = page.getByRole("region", { name: /^Incentives, / });
  await expect(incentives).toContainText("Rs. 5,400");
  await expect(incentives.getByRole("term")).toHaveText([
    me.incentives.line(month.kinds.service, 12, "Rs. 450"),
    me.incentives.line(month.kinds.first_fit, 2, null),
  ]);
  await expect(incentives.getByRole("definition")).toHaveText(["Rs. 5,400", me.incentives.noRate]);
  expect(await axeViolations(page)).toEqual([]);
});

test("says Me's quality didn't load, with the reference, and loads it on Try again", async ({ page }) => {
  await fakeTech(page);
  let asked = 0;
  // Registered after the fake, so it answers first: the first read fails, the next goes to the fake.
  await page.route("**/api/tech/quality", async (route) => {
    asked += 1;
    if (asked > 1) return route.fallback();
    return route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: { code: "unavailable", request_id: "quality-ref-1", fields: [] } }),
    });
  });
  await page.goto("/me");
  const quality = page.getByRole("region", { name: techCopy.me.quality.title });
  await expect(quality.getByRole("alert")).toContainText(techCopy.me.quality.failed);
  await expect(quality.getByRole("alert")).toContainText("Ref quality-");
  await quality.getByRole("button", { name: techCopy.me.retry }).click();
  await expect(quality.getByRole("definition")).toHaveText([
    techCopy.me.quality.rated(4.6),
    techCopy.me.quality.redone(1, 9),
    techCopy.me.quality.onTimeShare(17, 18),
  ]);
});

test("asks for leave from the phone, and shows the ask with ops", async ({ page }) => {
  const fake = await fakeTech(page);
  await page.goto("/");
  await tab(page, techCopy.tabs.me).click();
  await page.getByRole("link", { name: techCopy.me.leave, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: techCopy.leave.title })).toBeVisible();
  await expect(page.getByText(techCopy.leave.none)).toBeVisible();
  await expect(page.getByRole("radio", { name: new RegExp(`^${techCopy.leave.kinds.casual}`) })).toBeChecked();
  await expect(page.getByText(techCopy.leave.left(3.75))).toBeVisible();
  await page.getByRole("radio", { name: new RegExp(`^${techCopy.leave.kinds.sick}`) }).check();
  await page.getByLabel(techCopy.leave.note).fill("Sister's wedding");
  await page.getByRole("button", { name: techCopy.leave.ask, exact: true }).click();
  await expect(page.getByText(techCopy.leave.states.asked)).toBeVisible();
  expect(fake.writes.at(-1)?.body).toMatchObject({ note: "Sister's wedding", leave_type: "sick" });
  expect(await axeViolations(page)).toEqual([]);
});

// The narrowest phone, in Hindi with large text: the sheet's calendar keeps to the screen, and two taps are the period.
test("picks the leave's days in a sheet, one month at a time, at 360 px in Hindi with the text at 130%", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/me");
  await page.getByRole("button", { name: new RegExp(`^${techCopy.me.language}`) }).click();
  await page.getByRole("dialog").getByRole("radio", { name: techCopy.languageNames.hi }).click();
  await page.goto("/leave");
  // The app's policy refuses a style tag; the property set from script is drawn as zoom draws larger text.
  await page.evaluate(() => {
    document.documentElement.style.setProperty("zoom", "1.3");
  });
  const days = page.locator("[data-period] button[aria-haspopup=dialog]");
  await days.click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("grid")).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  expect(await sheet.evaluate((shown) => shown.scrollWidth - shown.clientWidth)).toBeLessThanOrEqual(0);
  expect(await axeViolations(page)).toEqual([]);

  // Next month, so every day of it may be asked for.
  await sheet.getByRole("button", { name: hindi.strings[DATES.nextMonth] }).click();
  const [from, to] = [sheet.locator("[data-day$='-11']"), sheet.locator("[data-day$='-13']")];
  const asked = { from: await from.getAttribute("data-day"), to: await to.getAttribute("data-day") };
  await from.click();
  await to.click();
  await expect(sheet).toHaveCount(0);
  await expect(days).toBeFocused();
  // Ask, the form's last button, with nothing asked for yet beneath it.
  await page.getByRole("main").getByRole("button").last().click();
  await expect.poll(() => fake.writes.at(-1)?.body).toMatchObject(asked);
});

// The kinds came after the form and pushed Reason and Ask down under a thumb; the form now waits for the list whole.
test("holds the ask back until the leave list has come, then draws it once", async ({ page }) => {
  await fakeTech(page);
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/tech/leave", async (route) => {
    if (route.request().method() === "GET") await held;
    await route.fallback();
  });
  await page.setViewportSize({ width: 360, height: 844 });
  await page.goto("/leave");
  await expect(page.getByRole("heading", { level: 1, name: techCopy.leave.title })).toBeVisible();
  await expect(page.getByRole("button", { name: techCopy.leave.ask, exact: true })).toHaveCount(0);
  await expect(page.getByRole("radio")).toHaveCount(0);
  const shots = process.env.LEAVE_SHOTS_DIR;
  if (shots !== undefined) await page.screenshot({ path: `${shots}/tech-leave-360-loading.png` });
  release();
  await expect(page.getByRole("button", { name: techCopy.leave.ask, exact: true })).toBeVisible();
  await expect(page.getByText(techCopy.leave.left(9))).toBeVisible();
});

test("keeps what was typed for leave while the list that failed is tried again", async ({ page }) => {
  await fakeTech(page);
  let asked = 0;
  // Registered after the fake, so it answers first: the first read fails, the next goes to the fake.
  await page.route("**/api/tech/leave", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    asked += 1;
    if (asked > 1) return route.fallback();
    return route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: { code: "unavailable", request_id: "leave-ref-1", fields: [] } }),
    });
  });
  await page.goto("/leave");
  await expect(page.getByText(techCopy.leave.failed)).toBeVisible();
  await page.getByLabel(techCopy.leave.note).fill("Sister's wedding");
  await page.getByRole("button", { name: techCopy.leave.retry }).click();
  await expect(page.getByText(techCopy.leave.none)).toBeVisible();
  await expect(page.getByLabel(techCopy.leave.note)).toHaveValue("Sister's wedding");
});

// Each kind with what is left of it, one to a row, held within a 360 px screen with its text at 130%.
test("shows every kind of leave and what is left of it at 360 px, with its text at 130%", async ({ page }) => {
  await fakeTech(page);
  for (const [width, zoom] of [
    [360, "1"],
    [360, "1.3"],
    [390, "1"],
    [390, "1.3"],
  ] as const) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/leave");
    // The app's policy refuses a style tag; the property set from script is drawn as zoom draws larger text.
    await page.evaluate((scale) => {
      document.documentElement.style.setProperty("zoom", scale);
    }, zoom);
    for (const kind of Object.values(techCopy.leave.kinds)) {
      await expect(page.getByRole("radio", { name: new RegExp(`^${kind}`) })).toBeVisible();
    }
    await expect(page.getByText(techCopy.leave.left(9))).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const shots = process.env.LEAVE_SHOTS_DIR;
    if (shots !== undefined) {
      await page.screenshot({ path: `${shots}/tech-leave-${String(width)}-${zoom}.png`, fullPage: true });
    }
  }
});

test("leave can be asked for on a phone that wrongly says it has no network, once a call is answered", async ({
  page,
}) => {
  await saysNoNetwork(page);
  const fake = await fakeTech(page);
  await page.goto("/leave");
  const ask = page.getByRole("button", { name: techCopy.leave.ask, exact: true });
  await expect(ask).toBeEnabled();
  // Said again with the form on screen: grey until the next answer.
  await phoneSays(page, false);
  await expect(ask).toBeDisabled();
  await page.locator("main header button").first().click();
  await page.getByRole("link", { name: techCopy.me.leave, exact: true }).click();
  await ask.click();
  await expect(page.getByText(techCopy.leave.states.asked)).toBeVisible();
  expect(fake.leave.requests).toHaveLength(1);
});

test("leave that nothing answered keeps what was typed, and can be asked for again", async ({ page }) => {
  const fake = await fakeTech(page);
  await page.goto("/leave");
  const [ask, note] = [
    page.getByRole("button", { name: techCopy.leave.ask, exact: true }),
    page.getByLabel(techCopy.leave.note),
  ];
  await note.fill("Sister's wedding");
  fake.online = false;
  await ask.click();
  await expect(page.getByText(techCopy.leave.notDone)).toBeVisible();
  await expect(ask).toBeEnabled();
  await expect(note).toHaveValue("Sister's wedding");
  fake.online = true;
  await ask.click();
  await expect(page.getByText(techCopy.leave.states.asked)).toBeVisible();
  await expect(page.getByText(techCopy.leave.notDone)).toHaveCount(0);
});

test("a network lost and found under the days' sheet leaves it open, and Ask as the phone now says", async ({
  page,
}) => {
  await fakeTech(page);
  await page.goto("/leave");
  await page.locator("[data-period] button[aria-haspopup=dialog]").click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("button", { name: DATES.nextMonth })).toBeVisible();
  const ask = page.locator("main button", { hasText: techCopy.leave.ask });
  await phoneSays(page, false);
  await expect(ask).toBeDisabled();
  await expect(sheet).toBeVisible();
  await phoneSays(page, true);
  await expect(ask).toBeEnabled();
  await expect(sheet).toBeVisible();
});

// Each month's payslip and its net pay, read from Frappe HR as Payslips opens; a tap opens its PDF in a tab of its own.
test("lists each month's payslip with its net pay, and opens one's PDF in a tab of its own", async ({ page }) => {
  await fakeTech(page);
  await page.goto("/me");
  await page.getByRole("link", { name: techCopy.me.payslips, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: techCopy.payslips.title })).toBeVisible();
  const slips = page.getByRole("list", { name: techCopy.payslips.title }).getByRole("button");
  await expect(slips).toHaveText([/^January\s2027\s*Rs\.\s30,988$/, /^December\s2026\s*Rs\.\s29,500$/]);
  const december = page.getByRole("button", {
    name: `December 2026, Rs. 29,500, ${techCopy.payslips.newTab}`,
    exact: true,
  });
  const asked = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/tech/payslips/pdf");
  // Headless Chromium has no PDF viewer, so the tab saves the file rather than showing it; a phone shows it.
  const saved = page.waitForEvent("popup").then((tab) => tab.waitForEvent("download"));
  await december.click();
  expect(new URL((await asked).url()).searchParams.get("slip")).toBe("Sal Slip/HR-EMP-00002/00001");
  await (await saved).page().close();
  await expect(page.getByText(techCopy.payslips.notOpened)).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);
});

test("says a payslip that would not open didn't, and says so of none at all", async ({ page }) => {
  const fake = await fakeTech(page);
  // Registered after the fake, so it answers first: Frappe is down as the PDF is asked for.
  await page.route("**/api/tech/payslips/pdf?*", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: { code: "unavailable", request_id: "payslip-ref-1", fields: [] } }),
    }),
  );
  await page.goto("/payslips");
  await page.getByRole("button", { name: /^January\s2027, / }).click();
  await expect(page.locator("[data-messages]").getByText(techCopy.payslips.notOpened)).toBeVisible();
  fake.payslips = { payslips: [] };
  await page.reload();
  await expect(page.getByText(techCopy.payslips.none)).toBeVisible();
});

// Each month and its net pay on one row, held within a 360 px screen with its text at 130%.
test("holds each payslip's month and net pay on its row at 360 and 390 px, with the text at 130%", async ({ page }) => {
  await fakeTech(page);
  for (const [width, zoom] of [
    [360, "1"],
    [360, "1.3"],
    [390, "1"],
    [390, "1.3"],
  ] as const) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/payslips");
    // The app's policy refuses a style tag; the property set from script is drawn as zoom draws larger text.
    await page.evaluate((scale) => {
      document.documentElement.style.setProperty("zoom", scale);
    }, zoom);
    await expect(page.getByText("Rs. 30,988")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const shots = process.env.PAYSLIPS_SHOTS_DIR;
    if (shots !== undefined) {
      await page.screenshot({ path: `${shots}/tech-payslips-${String(width)}-${zoom}.png`, fullPage: true });
    }
  }
});

test("a payslip opens on a phone that wrongly says it has no network, once a call is answered", async ({ page }) => {
  await saysNoNetwork(page);
  await fakeTech(page);
  await page.goto("/payslips");
  const slip = page.getByRole("list", { name: techCopy.payslips.title }).getByRole("button").first();
  await expect(slip).toBeEnabled();
  const asked = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/tech/payslips/pdf");
  await slip.click();
  await asked;
});
