// What a visit's steps ask straight of the API, with no network: each act greyed under its own name, in a sheet or a
// question already open too, whose ways out are not; and live again by itself as the network comes back.

import type { BrowserContext, Locator, Page } from "@playwright/test";
import { closeOut, fitApproval, oneVisit, steps } from "../../apps/tech/src/content.ts";
import { expect, test } from "../support.ts";
import { addedOf, DYE, fakeAddOns, SCALP } from "./fake-add-ons.ts";
import { fakeServiceInstead } from "./fake-service-instead.ts";
import { fakeTech } from "./fake-tech.ts";
import { JOB_ID, ONE_VISIT_CHECKLIST } from "./fixtures.ts";
import { holding, startedThrough, stepAction } from "./steps-fixtures.ts";

const LINK = { url: "https://rzp.io/i/made", paid: false, closed: false };
const button = (within: Page | Locator, name: string) => within.getByRole("button", { name, exact: true });

/** Each of `acts` greys as the network goes, `ways` out of the question stay, and all are live once it is back. */
async function greyed(context: BrowserContext, acts: readonly Locator[], ways: readonly Locator[] = []): Promise<void> {
  for (const act of acts) await expect(act).toBeEnabled();
  await context.setOffline(true);
  for (const act of acts) await expect(act).toBeDisabled();
  for (const way of ways) await expect(way).toBeEnabled();
  await context.setOffline(false);
  for (const act of acts) await expect(act).toBeEnabled();
}

/** A demo closed on the phone with the client going ahead. */
async function closedGoingAhead(page: Page): Promise<void> {
  await page.goto(`/jobs/${JOB_ID}/outcome`);
  await stepAction(page).click();
  await page.getByRole("radio", { name: steps.outcome.yes, exact: true }).click();
  await stepAction(page).click();
  await expect(page.getByRole("heading", { level: 1, name: closeOut.titles.closed })).toBeVisible();
}

test("Resend of a visit's payment link", async ({ page, context }) => {
  const fake = await fakeTech(page);
  Object.assign(fake, {
    type: "consultation",
    oneVisit: true,
    clientChoice: { product: "natural" },
    paymentLink: LINK,
  });
  startedThrough(fake, "before_photos", "profile", "piece", "checklist", "consumables", "after_photos", "outcome");
  fake.progress = { ...fake.progress, outcome: "done" };
  await page.goto(`/jobs/${JOB_ID}/done`);
  await greyed(context, [button(page, closeOut.payment.resend)]);
});

test("the advance's send, its sheet's and its question's", async ({ page, context }) => {
  const fake = await fakeTech(page);
  fake.type = "consultation";
  fake.advance = {
    state: "not_sent",
    hair_system: "Mane Man Natural",
    price: 4_500_000,
    share_percent: 20,
    amount: 900_000,
    hours: 24,
    url: null,
  };
  startedThrough(fake, "before_photos", "checklist", "consumables", "profile");
  await closedGoingAhead(page);
  const copy = closeOut.advance;
  await greyed(context, [button(page, copy.send)]);
  await button(page, copy.send).click();
  const sheet = page.getByRole("dialog", { name: copy.sheet.title });
  await greyed(context, [button(sheet, copy.sheet.send)], [button(sheet, copy.sheet.close)]);
  await button(sheet, copy.sheet.send).click();
  const sure = page.getByRole("dialog", { name: copy.sure.title("Rohit M.", "Rs. 9,000") });
  await greyed(context, [button(sure, copy.sheet.send)], [button(sure, copy.sure.no)]);
});

test("an add-on's Resend, Remove and Add; the list still opens", async ({ page, context }) => {
  const copy = steps.addOns;
  const fake = await fakeTech(page);
  const link = { url: "https://rzp.io/rzp/dye1", sent: true, paid: false };
  await fakeAddOns(page, fake, [SCALP], [{ ...addedOf(DYE), agreed: true, link }]);
  startedThrough(fake, "before_photos");
  await page.goto(`/jobs/${JOB_ID}/plan`);
  const remove = button(page, copy.removeOne(DYE.name));
  const opens = page.getByRole("button", { name: new RegExp(`^${copy.add}`) });
  const resend = button(page, copy.resendOne(DYE.name));
  await greyed(context, [resend, remove], [opens]);
  // The bin's red is for one that can be pressed.
  const ink = (of: Locator) => of.evaluate((each) => getComputedStyle(each).color);
  await context.setOffline(true);
  await expect(remove).toBeDisabled();
  await expect.poll(() => ink(remove)).toBe(await ink(resend));
  await context.setOffline(false);
  await expect(remove).toBeEnabled();

  await remove.click();
  const sure = page.getByRole("dialog", { name: copy.sure.title(DYE.name) });
  await greyed(context, [button(sure, copy.sure.yes)], [button(sure, copy.sure.no)]);
  await button(sure, copy.sure.no).click();

  await context.setOffline(true);
  await opens.click();
  await page
    .getByRole("dialog", { name: copy.add })
    .getByRole("button", { name: new RegExp(`^${SCALP.name}`) })
    .click();
  const sheet = page.getByRole("dialog", { name: copy.addOne(SCALP.name) });
  await expect(button(sheet, copy.addOne(SCALP.name))).toBeDisabled();
  await context.setOffline(false);
  await greyed(
    context,
    [button(sheet, copy.addOne(SCALP.name))],
    [button(sheet, steps.back), button(sheet, copy.dismiss)],
  );
});

test("Fit today, and its question's yes", async ({ page, context }) => {
  const fake = await fakeTech(page);
  fake.type = "consultation";
  const offer = {
    product: "Mane Man Natural",
    stock_code: "hs_natural_8x10_1b",
    stock_name: "Mane Man Natural 8×10 1B",
    minutes: 120,
    pays_by: "link",
    starts_at: new Date(Date.now() + 30 * 60_000).toISOString(),
  };
  await page.route(`**/api/tech/jobs/${JOB_ID}/fit-today`, (route) =>
    route.fulfill({ json: { offer, refusal: null } }),
  );
  startedThrough(fake, "before_photos", "checklist", "consumables", "profile");
  await closedGoingAhead(page);
  const copy = closeOut.fitToday;
  await greyed(context, [button(page, copy.action)]);
  await button(page, copy.action).click();
  const question = page.getByRole("dialog", { name: `${copy.title}?` });
  await greyed(context, [button(question, copy.action)], [button(question, steps.cancel)]);
});

test("Change to a service, its sheet's and its question's", async ({ page, context }) => {
  const copy = steps.serviceInstead;
  const fake = await fakeTech(page);
  Object.assign(fake, { type: "consultation", mayBeService: true });
  await fakeServiceInstead(page, fake, {
    offer: { minutes: 60, ends_at: "2026-12-21T05:10:00.000Z", price: 120_000 },
    refusal: null,
  });
  startedThrough(fake, "before_photos");
  await page.goto(`/jobs/${JOB_ID}/checklist`);
  await greyed(context, [button(page, copy.action)]);
  await button(page, copy.action).click();
  const sheet = page.getByRole("dialog", { name: copy.action });
  await greyed(context, [button(sheet, copy.change)], [button(sheet, copy.dismiss)]);
  await button(sheet, copy.change).click();
  const sure = page.getByRole("dialog", { name: copy.sure.title });
  await greyed(context, [button(sure, copy.change)], [button(sure, copy.sure.no)]);
});

test("Apply of a discount code, and what was typed stays", async ({ page, context }) => {
  const fake = await fakeTech(page);
  Object.assign(fake, { type: "first_fit", oneVisit: true, clientChoice: { product: "natural" } });
  startedThrough(fake, "before_photos", "piece", "checklist", "consumables", "profile", "after_photos");
  await page.goto(`/jobs/${JOB_ID}/outcome`);
  await page.getByRole("radio", { name: steps.outcome.done, exact: true }).click();
  const box = page.getByLabel(oneVisit.code.label);
  await box.fill("WEDDNG25");
  await greyed(context, [button(page, oneVisit.code.apply)]);
  await expect(box).toHaveValue("WEDDNG25");
});

test("Check payment, under its own name", async ({ page, context }) => {
  const fake = await fakeTech(page);
  Object.assign(fake, {
    type: "first_fit",
    oneVisit: true,
    payBeforeFit: true,
    checklist: ONE_VISIT_CHECKLIST,
    kitHairSystems: holding("natural", "MM-NAT-5120-A"),
  });
  startedThrough(fake, "before_photos");
  await page.goto(`/jobs/${JOB_ID}/piece`);
  await page.getByRole("radio", { name: "Mane Man Natural", exact: true }).click();
  await stepAction(page).click();
  await expect(page.getByText(fitApproval.waiting, { exact: true })).toBeVisible();
  await greyed(context, [button(page, fitApproval.check)], [button(page, fitApproval.change)]);
});
