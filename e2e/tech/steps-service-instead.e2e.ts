// A demo changed into a service of the hair patch the client came with
// (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md): offered on the demo's first task and under All steps,
// asked once more as it cannot be changed back, then the client agrees in their app and the payment link is followed.

import type { Page } from "@playwright/test";
import { closeOut, ownPatch, steps, visit } from "../../apps/tech/src/content.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { fakeServiceInstead, type Instead } from "./fake-service-instead.ts";
import { fakeTech, type Fake } from "./fake-tech.ts";
import { JOB_ID, type Step } from "./fixtures.ts";
import { ago, startedThrough, stepAction, writesTo } from "./steps-fixtures.ts";
import { SECOND_TAPS, tapTwice } from "../tap-twice.ts";
import { wrappedButtons } from "../wrapped-buttons.ts";

const copy = steps.serviceInstead;
const PRICE = 120_000;
const OFFERED = { minutes: 60, ends_at: "2026-12-21T05:10:00.000Z", price: PRICE };
const OFFER: Instead["answer"] = { offer: OFFERED, refusal: null };
const LINK = { url: "https://rzp.io/rzp/abc123", paid: false, closed: false };

async function atTheDemo(page: Page, screen = "checklist"): Promise<{ fake: Fake; instead: Instead }> {
  const fake = await fakeTech(page);
  fake.type = "consultation";
  fake.mayBeService = true;
  const instead = await fakeServiceInstead(page, fake, OFFER);
  startedThrough(fake, "before_photos");
  await page.goto(`/jobs/${JOB_ID}/${screen}`);
  await expect(opens(page)).toBeVisible();
  return { fake, instead };
}

/** The service the demo became, its client agreed, and its payment link as given. */
async function onTheChanged(page: Page, over: Partial<Fake>, done: Step[], screen: string): Promise<Fake> {
  const fake = await fakeTech(page);
  Object.assign(fake, {
    type: "service",
    service: { tier: "own_patch", name: "Service, your own hair patch" },
    ownPatch: { accepted_at: ago(2), asked_at: ago(4), asks: 1, price: PRICE },
    badge: "at_visit",
    paymentLink: LINK,
    ...over,
  });
  startedThrough(fake, ...done);
  await page.goto(`/jobs/${JOB_ID}/${screen}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  return fake;
}

const opens = (page: Page) => page.getByRole("button", { name: copy.action });
const sheetOf = (page: Page) => page.getByRole("dialog", { name: copy.action });
const sureOf = (page: Page) => page.getByRole("alertdialog").or(page.getByRole("dialog", { name: copy.sure.title }));
const link = (page: Page) => page.getByRole("region", { name: closeOut.payment.title });

async function sayYes(page: Page): Promise<void> {
  await opens(page).click();
  await sheetOf(page).getByRole("button", { name: copy.change }).click();
  await sureOf(page).getByRole("button", { name: copy.change }).click();
}

test.describe("changing it", () => {
  test("says the time and the price, asks once more, and waits for the client to agree", async ({ page }) => {
    const { fake } = await atTheDemo(page);
    await opens(page).click();
    const sheet = sheetOf(page);
    await expect(sheet).toContainText(copy.doneBy(60, "10:40 am"));
    await expect(sheet).toContainText(copy.inclGst("Rs. 1,200"));
    await expect(sheet).toContainText(copy.byLink);
    expect(await axeViolations(page)).toEqual([]);
    await sheet.getByRole("button", { name: copy.change }).click();
    await expect(sureOf(page)).toContainText(copy.sure.body("Rs. 1,200"));
    expect(await axeViolations(page)).toEqual([]);

    await sureOf(page).getByRole("button", { name: copy.sure.no }).click();
    await expect(sheet).toHaveCount(0);
    await expect(opens(page)).toBeFocused();
    expect(writesTo(fake, "service-instead")).toEqual([]);

    await sayYes(page);
    await expect(page.getByText(ownPatch.waiting).first()).toBeVisible();
    await expect(page.getByText(ownPatch.price("Rs. 1,200"))).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: steps.checklistTitles.service })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    await expect(opens(page)).toHaveCount(0);
    await expect(sheet).toHaveCount(0);
    expect(writesTo(fake, "service-instead")).toHaveLength(1);
    await expect.poll(() => writesTo(fake, "own-patch-request").length).toBe(1);

    fake.paymentLink = LINK;
    fake.ownPatch = { accepted_at: ago(0), asked_at: ago(0), asks: 1, price: PRICE };
    await expect(page.getByText(ownPatch.agreed)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(ownPatch.linkSent)).toBeVisible();
    await stepAction(page).click();
    await expect(page.getByText(visit.task(2, 3))).toBeVisible();
    await expect(page.getByText(ownPatch.agreed)).toHaveCount(0);
  });

  test("keeps the word whole while it is sent, on the narrowest phone and in larger text", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 760 });
    await atTheDemo(page);
    await page.route("**/service-instead", (route) =>
      route.request().method() === "POST" ? new Promise<never>(() => undefined) : route.fallback(),
    );
    await sayYes(page);
    await expect(sureOf(page).getByRole("button", { name: copy.changing })).toBeVisible();
    const broken = async () => (await wrappedButtons(page)).filter((each) => each.includes(copy.changing));
    expect(await broken()).toEqual([]);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "130%";
    });
    expect(await broken()).toEqual([]);
  });

  test("is offered on the first task alone, and under All steps until the visit closes", async ({ page }) => {
    await atTheDemo(page);
    await stepAction(page).click();
    await expect(page.getByText(visit.task(2, 3))).toBeVisible();
    await expect(opens(page)).toHaveCount(0);
    await page.goto(`/jobs/${JOB_ID}/plan`);
    await sayYes(page);
    await expect(opens(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    // The service's own tasks, from the first: how far the demo's were says nothing of them.
    await page.getByRole("button", { name: visit.plan.continue }).click();
    await expect(page.getByText(ownPatch.waiting).first()).toBeVisible();
  });

  test("is not offered where the card does not say so", async ({ page }) => {
    const fake = await fakeTech(page);
    fake.type = "consultation";
    startedThrough(fake, "before_photos");
    await page.goto(`/jobs/${JOB_ID}/checklist`);
    await expect(page.getByText(visit.task(1, 3))).toBeVisible();
    await expect(opens(page)).toHaveCount(0);
  });

  test("sends what the phone still holds of the demo first", async ({ page, context }) => {
    const { fake } = await atTheDemo(page, "plan");
    fake.online = false;
    await context.setOffline(true);
    await page.getByRole("button", { name: visit.plan.continue }).click();
    for (const task of [1, 2, 3]) {
      await expect(page.getByText(visit.task(task, 3))).toBeVisible();
      await stepAction(page).click();
    }
    await expect(page).not.toHaveURL(/checklist$/);
    fake.online = true;
    await context.setOffline(false);
    await page.goto(`/jobs/${JOB_ID}/plan`);
    await sayYes(page);
    await expect(opens(page)).toHaveCount(0);
    const order = fake.writes.map((write) => write.path.split("/").at(-1));
    expect(order.indexOf("checklist")).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("checklist")).toBeLessThan(order.indexOf("service-instead"));
  });
});

test.describe("not changed", () => {
  test("says the day has no room, and offers nothing to tap", async ({ page }) => {
    const { instead } = await atTheDemo(page);
    instead.answer = { offer: null, refusal: "no_room" };
    await opens(page).click();
    await expect(sheetOf(page)).toContainText(copy.failed.no_room);
    await expect(sheetOf(page).getByRole("button", { name: copy.change })).toHaveCount(0);
  });

  test("says so where the room went between the offer and the yes", async ({ page }) => {
    const { instead } = await atTheDemo(page);
    instead.refused = "taken";
    await sayYes(page);
    await expect(sheetOf(page)).toContainText(copy.failed.no_room);
    await expect(sheetOf(page).getByRole("button", { name: copy.change })).toHaveCount(0);
  });

  test("with no signal says so, and goes once there is", async ({ page, context }) => {
    const { fake } = await atTheDemo(page);
    await opens(page).click();
    await sheetOf(page).getByRole("button", { name: copy.change }).click();
    fake.online = false;
    await context.setOffline(true);
    await sureOf(page).getByRole("button", { name: copy.change }).click();
    // The question stays, with why above its buttons.
    await expect(sureOf(page).getByRole("alert")).toContainText(copy.failed.offline);
    fake.online = true;
    await context.setOffline(false);
    await sureOf(page).getByRole("button", { name: copy.change }).click();
    await expect(page.getByText(ownPatch.waiting).first()).toBeVisible();
  });

  test("says so where the visit changed since, until it is put away, and goes with the card", async ({ page }) => {
    const { fake, instead } = await atTheDemo(page);
    instead.answer = { offer: null, refusal: "not_offered" };
    fake.mayBeService = false;
    await opens(page).click();
    await expect(sheetOf(page)).toContainText(copy.failed.not_offered);
    await page.waitForLoadState("networkidle");
    await expect(sheetOf(page)).toContainText(copy.failed.not_offered);
    await sheetOf(page).getByRole("button", { name: copy.dismiss }).click();
    await expect(opens(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  });
});

test.describe("with a free service visit the client holds", () => {
  test("says it is free, asks with nothing to pay, and says so once they agree", async ({ page }) => {
    const { fake, instead } = await atTheDemo(page);
    instead.answer = { offer: { ...OFFERED, price: 0 }, refusal: null };
    await opens(page).click();
    const sheet = sheetOf(page);
    await expect(sheet).toContainText(copy.free);
    await expect(sheet).not.toContainText(copy.byLink);
    await expect(sheet.getByText(copy.payment, { exact: true })).toHaveCount(0);
    await sheet.getByRole("button", { name: copy.change }).click();
    await expect(sureOf(page)).toContainText(copy.sure.free);
    await sureOf(page).getByRole("button", { name: copy.change }).click();
    await expect(page.getByText(ownPatch.waiting).first()).toBeVisible();
    await expect(page.getByText(ownPatch.free, { exact: true })).toBeVisible();

    fake.ownPatch = { accepted_at: ago(0), asked_at: ago(0), asks: 1, price: 0 };
    await expect(page.getByText(ownPatch.agreed)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(ownPatch.free, { exact: true })).toBeVisible();
    await expect(page.getByText(ownPatch.linkNotMade)).toHaveCount(0);
    await page.goto(`/jobs/${JOB_ID}/plan`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(link(page)).toHaveCount(0);
  });
});

test.describe("its payment link", () => {
  test("stands under All steps and at the close, to send again", async ({ page }) => {
    const fake = await onTheChanged(page, {}, ["before_photos"], "plan");
    await expect(link(page)).toContainText(closeOut.payment.notPaid);
    await link(page).getByRole("button", { name: closeOut.payment.resend }).click();
    await expect(page.getByRole("status").filter({ hasText: closeOut.payment.said.resent })).toBeVisible();
    startedThrough(fake, "before_photos", "checklist", "consumables", "profile", "after_photos");
    await page.goto(`/jobs/${JOB_ID}/outcome`);
    await expect(link(page)).toContainText(closeOut.payment.notPaid);
    // The link says how it is paid, so the summary does not as well.
    await expect(page.getByText(steps.outcome.payment, { exact: true })).toHaveCount(0);
    await page.getByRole("radio", { name: steps.outcome.done, exact: true }).check();
    await stepAction(page).click();
    await expect(page.getByRole("heading", { level: 1, name: closeOut.titles.closed })).toBeVisible();
    await expect(link(page)).toContainText(closeOut.payment.notPaid);
  });

  test("reads paid once it is", async ({ page }) => {
    await onTheChanged(page, { badge: "prepaid", paymentLink: { ...LINK, paid: true } }, ["before_photos"], "plan");
    await expect(link(page)).toContainText(closeOut.payment.paid);
    await expect(link(page).getByRole("button")).toHaveCount(0);
    await page.goto(`/jobs/${JOB_ID}/checklist`);
    await expect(page.getByText(ownPatch.agreed)).toBeVisible();
    await expect(page.getByText(ownPatch.linkPaid, { exact: true })).toBeVisible();
  });

  test("says where Razorpay has not made one", async ({ page }) => {
    const fake = await onTheChanged(page, { paymentLink: { ...LINK, url: null } }, ["before_photos"], "checklist");
    await expect(page.getByText(ownPatch.linkNotMade)).toBeVisible();
    await page.goto(`/jobs/${JOB_ID}/plan`);
    await expect(link(page)).toContainText(closeOut.payment.notMade);
    fake.resendOutcome = "sent";
    await link(page).getByRole("button", { name: closeOut.payment.send, exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: closeOut.payment.said.sent })).toBeVisible();
    await expect(link(page)).toContainText(closeOut.payment.notPaid);
    await expect(link(page).getByRole("button", { name: closeOut.payment.resend })).toBeVisible();
  });

  test("reads sent where the link was made after the page read the job", async ({ page }) => {
    const fake = await onTheChanged(page, { paymentLink: { ...LINK, url: null } }, ["before_photos"], "plan");
    fake.resendOutcome = "resent";
    await link(page).getByRole("button", { name: closeOut.payment.send, exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: closeOut.payment.said.resent })).toBeVisible();
    await expect(link(page)).toContainText(closeOut.payment.notPaid);
    await expect(link(page)).not.toContainText(closeOut.payment.notMade);
    await expect(link(page).getByRole("button", { name: closeOut.payment.resend })).toBeVisible();
  });

  test("closes with a visit that can’t be serviced", async ({ page }) => {
    await onTheChanged(page, {}, ["before_photos"], "checklist");
    await page.getByRole("button", { name: steps.cannotService.action }).click();
    await expect(page.getByRole("dialog", { name: steps.cannotService.title })).toContainText(
      steps.cannotService.linkCloses,
    );
  });
});

test("a second tap on what asks changes no visit into a service", async ({ page }) => {
  await atTheDemo(page);
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") writes.push(request.url());
  });
  for (const after of SECOND_TAPS) {
    await opens(page).click();
    await tapTwice(page, sheetOf(page).getByRole("button", { name: copy.change }), after);
    await expect(sureOf(page), `${String(after)} ms`).toBeVisible();
    await sureOf(page).getByRole("button", { name: copy.sure.no }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  expect(writes).toEqual([]);
});
