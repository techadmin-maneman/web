// A technician's safety on a visit (docs/decisions/0248-safety.md): the shield in a visit's header opens Safety, the
// SOS goes only once held for three seconds, with the visit and where the phone is, then says when and offers "I'm
// safe"; a refused one says to call; and the phone shares where it is every two minutes while a visit is under way.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { aboveFoot, lastReached, versionWaiting } from "../version-waiting.ts";
import { axeViolations } from "../a11y.ts";
import { JOB_ID, todayInIndia } from "./fixtures.ts";
import { fakeServiceInstead } from "./fake-service-instead.ts";
import { fakeTech, type Fake } from "./fake-tech.ts";
import { atTheDoor } from "./on-phone.ts";
import { shots, startedThrough, stepAction } from "./steps-fixtures.ts";
import { closeUnsent } from "./unsent-sos.ts";
import * as techCopy from "../../apps/tech/src/content.ts";

const { safety } = techCopy;

async function onAStep(page: Page): Promise<Fake> {
  const fake = await fakeTech(page);
  await atTheDoor(page);
  startedThrough(fake, "before_photos");
  await page.goto(`/jobs/${JOB_ID}/checklist`);
  await page.getByRole("button", { name: safety.open }).click();
  await expect(page.getByRole("dialog", { name: safety.title })).toBeVisible();
  return fake;
}

const sos = (page: Page) => page.getByRole("button", { name: new RegExp(`^${safety.sos}`) });

/** Holds the SOS down for `ms`, then lets go. */
async function hold(page: Page, ms: number): Promise<void> {
  await sos(page).hover();
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

test("the shield opens Safety: location shared, the SOS to hold, ops' line and 112", async ({ page }) => {
  await onAStep(page);
  const sheet = page.getByRole("dialog", { name: safety.title });
  await expect(sheet).toContainText(safety.sharing);
  await expect(sheet).toContainText(safety.hold);
  await expect(sheet.getByRole("link", { name: techCopy.ops.call })).toHaveAttribute("href", /^tel:\+/);
  await expect(sheet.getByRole("link", { name: safety.call112 })).toHaveAttribute("href", "tel:112");
  expect(await axeViolations(page)).toEqual([]);
});

test("an SOS let go before three seconds sends nothing", async ({ page }) => {
  const fake = await onAStep(page);
  await hold(page, 1500);
  await page.waitForTimeout(2000);
  expect(fake.writes.filter((write) => write.path === "/api/tech/sos")).toEqual([]);
  await expect(sos(page)).toBeVisible();
});

test("an SOS held for three seconds goes with the visit and where the phone is, then I'm safe", async ({ page }) => {
  const fake = await onAStep(page);
  await hold(page, 3400);

  await expect(page.getByText(/^SOS sent \d{1,2}:\d{2}\s[ap]m$/)).toBeVisible();
  await expect(page.getByText(safety.sentBody)).toBeVisible();
  // The SOS held has gone, and the keyboard with it, to the sheet it was in.
  await expect(page.getByRole("heading", { name: safety.title })).toBeFocused();
  const sent = fake.writes.find((write) => write.path === "/api/tech/sos");
  expect(sent?.body).toMatchObject({ job_id: JOB_ID, position: { lat: 28.39, lng: 77.07 } });
  // The closer reading follows to the SOS itself, and raises nothing again.
  const closer = `/api/tech/sos/${fake.sos?.id ?? ""}/position`;
  await expect.poll(() => fake.writes.filter((write) => write.path === closer).length).toBe(1);
  expect(fake.writes.filter((write) => write.path === "/api/tech/sos")).toHaveLength(1);

  await expect(async () => {
    await page.getByRole("button", { name: safety.safe }).click({ timeout: 500 });
    await expect(page.getByText(safety.safeSaid)).toBeVisible({ timeout: 300 });
  }).toPass();
  // The button pressed has gone, and the keyboard with it, to the sheet it was in.
  await expect(page.getByRole("heading", { name: safety.title })).toBeFocused();
  // Opened again, the sheet says where the SOS stands, and the SOS is there to raise again.
  await closeUnsent(page);
  await page.getByRole("button", { name: safety.open }).click();
  await expect(page.getByText(safety.safeSaid)).toBeVisible();
  await hold(page, 3400);
  await expect(page.getByText(safety.sentBody)).toBeVisible();
  expect(fake.writes.filter((write) => write.path === "/api/tech/sos").length).toBeGreaterThanOrEqual(2);
});

test("starts afresh once ops have handled the SOS", async ({ page }) => {
  const fake = await fakeTech(page);
  await atTheDoor(page);
  startedThrough(fake, "before_photos");
  fake.sos = { id: "5e000000-0000-4000-8000-000000000001", sent_at: new Date().toISOString(), safe: false };
  await page.goto(`/jobs/${JOB_ID}/checklist`);
  await page.getByRole("button", { name: safety.open }).click();
  await expect(page.getByText(safety.sentBody)).toBeVisible();

  fake.sos = null;
  await closeUnsent(page);
  await page.getByRole("button", { name: safety.open }).click();
  await expect(sos(page)).toBeVisible();
  await expect(page.getByText(safety.sentBody)).toHaveCount(0);
});

test("is there from the door on, as the visit begins, and not before the check-in", async ({ page }) => {
  await fakeTech(page);
  await atTheDoor(page);
  // Before the check-in the visit has not begun: no Safety, and nothing shared.
  await page.goto(`/jobs/${JOB_ID}`);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: safety.open })).toHaveCount(0);
  await expect(page.getByText(safety.sharing)).toHaveCount(0);
});

test("still says the location is shared once a check-in made with no signal lands", async ({ page, context }) => {
  const fake = await fakeTech(page);
  fake.startsAt = new Date(Date.now() - 60 * 60_000).toISOString();
  await atTheDoor(page);
  await page.goto(`/jobs/${JOB_ID}`);
  await expect(page.getByRole("button", { name: techCopy.notHome.arrived.action })).toBeVisible();
  fake.online = false;
  await context.setOffline(true);
  await page.getByRole("button", { name: techCopy.notHome.arrived.action }).click();
  await expect(page.getByRole("heading", { level: 1, name: techCopy.notHome.door.title })).toBeVisible();
  await page.getByRole("button", { name: safety.open }).click();
  await expect(page.getByText(safety.sharing)).toBeVisible();
  await closeUnsent(page);

  // Signal back: the check-in lands on the same screen, and leaves the outbox.
  fake.online = true;
  await context.setOffline(false);
  await expect.poll(() => fake.writes.filter((write) => write.path.endsWith("/checkin")).length).toBe(1);
  await expect(page.getByText(techCopy.notHome.door.fromTap)).toHaveCount(0);
  await page.getByRole("button", { name: safety.open }).click();
  await expect(page.getByText(safety.sharing)).toBeVisible();
});

test("a slow read from before the SOS never undoes it", async ({ page }) => {
  const fake = await fakeTech(page);
  await atTheDoor(page);
  startedThrough(fake, "before_photos");
  fake.slowSosReadMs = 6000;
  await page.goto(`/jobs/${JOB_ID}/checklist`);
  await page.getByRole("button", { name: safety.open }).click();
  await hold(page, 3400);
  await expect(page.getByText(safety.sentBody)).toBeVisible();
  // The read asked as the sheet opened answers "none open" after the SOS landed.
  await page.waitForTimeout(3500);
  await expect(page.getByText(safety.sentBody)).toBeVisible();
});

test("an SOS that cannot go says to call ops or 112 now", async ({ page }) => {
  const fake = await onAStep(page);
  fake.sosRefused = true;
  await hold(page, 3400);
  await expect(page.getByRole("alert").filter({ hasText: safety.failed })).toBeVisible();
});

test("the sheet closes while an SOS is on its way, and one that cannot go opens it again to say so", async ({
  page,
}) => {
  await onAStep(page);
  const { promise: letGo, resolve: refuse } = Promise.withResolvers<undefined>();
  await page.route("**/api/tech/sos", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await letGo;
    return route.abort("internetdisconnected");
  });
  await hold(page, 3400);
  await expect(page.getByRole("status").filter({ hasText: safety.sending })).toBeVisible();
  await closeUnsent(page);
  refuse(undefined);
  await expect(page.getByRole("alert").filter({ hasText: safety.failed })).toBeVisible();
  await closeUnsent(page);
  await expect(page).toHaveURL(new RegExp(`/jobs/${JOB_ID}/checklist$`));
});

test("an I'm safe that cannot go says to call ops, and forgets it for the next SOS", async ({ page }) => {
  const fake = await onAStep(page);
  await hold(page, 3400);
  await expect(page.getByText(safety.sentBody)).toBeVisible();
  fake.sosRefused = true;
  await expect(async () => {
    await page.getByRole("button", { name: safety.safe }).click({ timeout: 500 });
    await expect(page.getByRole("alert").filter({ hasText: safety.safeFailed })).toBeVisible({ timeout: 300 });
  }).toPass();
  await expect(page.getByText(safety.safeSaid)).toHaveCount(0);

  // Ops handle it; a new SOS on the same screen says nothing of the failed word before it.
  fake.sosRefused = false;
  fake.sos = null;
  await closeUnsent(page);
  await page.getByRole("button", { name: safety.open }).click();
  await hold(page, 3400);
  await expect(page.getByText(safety.sentBody)).toBeVisible();
  await expect(page.getByText(safety.safeFailed)).toHaveCount(0);
});

test("shares where the phone is every two minutes while a visit is under way", async ({ page }) => {
  // The phone counts the visit under way on the day it reads: started near midnight, its clock would leave that day.
  await page.clock.install({ time: new Date(`${todayInIndia()}T04:05:00.000Z`) });
  const fake = await fakeTech(page);
  await atTheDoor(page);
  startedThrough(fake, "before_photos");
  // Today keeps the day the phone reads the visit under way from.
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
  await page.clock.fastForward(2 * 60_000 + 1000);
  await expect.poll(() => fake.positions.length).toBeGreaterThanOrEqual(1);
  const before = fake.positions.length;
  await page.clock.fastForward(2 * 60_000);
  await expect.poll(() => fake.positions.length).toBeGreaterThan(before);
  expect(fake.positions.at(-1)).toMatchObject({ lat: 28.39, lng: 77.07 });
});

/** Whether a press in the middle of the SOS reaches it, once the sheet has slid in. */
async function reached(page: Page): Promise<boolean> {
  await page
    .getByRole("dialog", { name: safety.title })
    .evaluate((sheet) => Promise.all(sheet.getAnimations().map((moving) => moving.finished)));
  return sos(page).evaluate((button) => {
    const { left, top, width, height } = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  });
}

/** How far the message stands above the sheet's title. */
async function room(page: Page): Promise<number> {
  const said = await page.locator("[data-messages]").getByRole("status").boundingBox();
  const title = await page.getByRole("heading", { name: safety.title }).boundingBox();
  if (said === null || title === null) throw new Error("no message, or no Safety");
  return title.y - said.y - said.height;
}

/** How far the message stands above the SOS: the whole of it, not its middle alone. */
async function clearOfSos(page: Page): Promise<number> {
  const said = await page.locator("[data-messages]").getByRole("status").boundingBox();
  const button = await sos(page).boundingBox();
  if (said === null || button === null) throw new Error("no message, or no SOS");
  return button.y - said.y - said.height;
}

for (const height of [844, 664, 568]) {
  test.describe(`with a message said, on a phone ${String(height)} px high`, () => {
    test.use({ viewport: { width: height === 568 ? 320 : 390, height }, reducedMotion: "no-preference" });

    test("the SOS is never beneath it", async ({ page }) => {
      const fake = await fakeTech(page);
      fake.startsAt = new Date(Date.now() - 10 * 60_000).toISOString();
      await atTheDoor(page);
      await page.goto(`/jobs/${JOB_ID}`);
      await page.getByRole("button", { name: techCopy.notHome.arrived.action }).click();
      const said = page.locator("[data-messages]").getByRole("status");
      await expect(said).toHaveText(techCopy.notHome.door.arrived("40 m"));
      await page.getByRole("button", { name: safety.open }).click();
      expect(await reached(page)).toBe(true);
      await expect(said).toBeVisible();
      expect(await room(page)).toBeGreaterThan(0);
      // Were the sheet to grow, the message would go up with it, or stand above its foot where the window has no room.
      await page.getByRole("dialog", { name: safety.title }).evaluate((sheet) => {
        const panel = sheet.firstElementChild;
        if (panel instanceof HTMLElement) panel.style.minHeight = `${String(panel.offsetHeight + 80)}px`;
      });
      if (height > 568) await expect.poll(() => room(page)).toBeGreaterThan(0);
      await expect.poll(() => clearOfSos(page)).toBeGreaterThan(0);
      expect(await reached(page)).toBe(true);
    });

    test("a new version waits until Safety is closed", async ({ page }) => {
      await versionWaiting(page);
      const fake = await fakeTech(page);
      await atTheDoor(page);
      startedThrough(fake, "before_photos");
      await page.goto(`/jobs/${JOB_ID}/checklist`);
      const ready = page.getByRole("button", { name: techCopy.update.action });
      await expect(ready).toBeVisible();
      await page.getByRole("button", { name: safety.open }).click();
      expect(await reached(page)).toBe(true);
      await expect(ready).toHaveCount(0);
      await closeUnsent(page);
      await expect(ready).toBeVisible();
    });

    test("a new version leaves the page's last control to be scrolled to and pressed", async ({ page }) => {
      await versionWaiting(page);
      const fake = await fakeTech(page);
      const ready = page.getByRole("button", { name: techCopy.update.action });
      await page.goto("/");
      await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
      await expect(ready).toBeVisible();
      await expect.poll(() => lastReached(page)).toBe(true);

      fake.type = "consultation";
      fake.mayBeService = true;
      await fakeServiceInstead(page, fake, {
        offer: { minutes: 60, ends_at: "2026-12-21T05:10:00.000Z", price: 120_000 },
        refusal: null,
      });
      startedThrough(fake, "before_photos");
      await page.goto(`/jobs/${JOB_ID}/checklist`);
      await expect(page.getByRole("button", { name: techCopy.steps.serviceInstead.action })).toBeVisible();
      await expect(ready).toBeVisible();
      await expect.poll(() => lastReached(page)).toBe(true);
      // The words set larger while it stands, it grows, and the room with it.
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "130%";
      });
      await expect.poll(() => lastReached(page)).toBe(true);
      const spills = await page
        .getByRole("button", { name: techCopy.steps.serviceInstead.action })
        .evaluate((button) => button.scrollHeight - button.clientHeight);
      expect(spills).toBeLessThanOrEqual(0);
    });

    test("a new version waits while the camera is open, its tiles and shutter clear", async ({ page }) => {
      await versionWaiting(page);
      await fakeTech(page);
      await atTheDoor(page);
      const ready = page.getByRole("button", { name: techCopy.update.action });
      await page.goto(`/jobs/${JOB_ID}/before-photos`);
      const shutter = page.getByRole("button", { name: techCopy.capture.take });
      await expect(shutter).toBeEnabled();
      // Seen on the plan, so the version is known to be waiting as the camera opens again.
      await page.getByRole("button", { name: techCopy.capture.close }).click();
      await expect(ready).toBeVisible();
      await page.getByRole("button", { name: techCopy.visit.plan.continue }).click();
      await expect(shutter).toBeEnabled();
      await expect(ready).toHaveCount(0);
      await shutter.click();
      await expect(page.getByText(shots(1), { exact: true })).toBeVisible();
      await expect(ready).toHaveCount(0);
    });

    test("what was said at the door stands clear of the camera's shutter", async ({ page }) => {
      const fake = await fakeTech(page);
      fake.startsAt = new Date(Date.now() - 10 * 60_000).toISOString();
      await atTheDoor(page);
      await page.goto(`/jobs/${JOB_ID}`);
      await page.getByRole("button", { name: techCopy.notHome.arrived.action }).click();
      const said = page.locator("[data-messages]").getByRole("status");
      await expect(said).toHaveText(techCopy.notHome.door.arrived("40 m"));
      await page.getByRole("button", { name: techCopy.notHome.door.take, exact: true }).click();
      const shutter = page.getByRole("button", { name: techCopy.onePhoto.shutter });
      await expect(shutter).toBeVisible();
      const [message, key] = [await said.boundingBox(), await shutter.boundingBox()];
      if (message === null || key === null) throw new Error("no message, or no shutter");
      expect(message.y + message.height).toBeLessThan(key.y);
    });

    test("a new version stands clear of a step's action, and of the line it gains above it", async ({ page }) => {
      await versionWaiting(page);
      const fake = await fakeTech(page);
      startedThrough(fake, "before_photos", "checklist", "consumables", "after_photos");
      await page.goto(`/jobs/${JOB_ID}/sign-off`);
      await expect(page.getByRole("button", { name: techCopy.update.action })).toBeVisible();
      await expect.poll(() => aboveFoot(page)).toBeGreaterThan(0);
      await stepAction(page).click();
      await expect(page.locator("[data-page-foot] p")).toHaveText(techCopy.signOff.unfinished);
      await expect.poll(() => aboveFoot(page)).toBeGreaterThan(0);
    });
  });
}
