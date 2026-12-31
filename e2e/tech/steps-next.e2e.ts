// Where each step's one action goes (docs/decisions/0245-the-steps.md): for every visit type it names the first step
// after it not yet sent, "Close visit" at the end, or the step's own words; Back opens the visit's plan; the tasks take
// a double tap as one; and a refused step opens as it was sent.

import { expect, test } from "../support.ts";
import { addDays } from "../../packages/web-kit/dates.ts";
import { JOB_ID, type Step, todayInIndia, type VisitType } from "./fixtures.ts";
import { fakeTech } from "./fake-tech.ts";
import { queuedOnPhone } from "./on-phone.ts";
import { findsMissing, startedThrough, stepAction, wearsNone, writesTo, throughTheTasks } from "./steps-fixtures.ts";
import * as techCopy from "../../apps/tech/src/content.ts";

const { oneVisit, visit, steps } = techCopy;

/** A step of the visit: what was sent before it, and what its action says. */
type Stop = readonly [step: Step, sentBefore: readonly Step[], action: string];

const ALL_BEFORE_THE_CLOSE: readonly Step[] = ["before_photos", "checklist", "consumables", "after_photos"];

const VISITS: readonly { name: string; type: VisitType; oneVisit: boolean; stops: readonly Stop[] }[] = [
  {
    name: "a service",
    type: "service",
    oneVisit: false,
    stops: [
      ["checklist", ["before_photos"], visit.next(visit.screens.consumables)],
      ["consumables", ["before_photos", "checklist"], visit.next(visit.screens.after_photos)],
      ["outcome", ALL_BEFORE_THE_CLOSE, visit.close],
    ],
  },
  {
    name: "a replacement",
    type: "replacement",
    oneVisit: false,
    stops: [
      ["piece", ["before_photos"], visit.next(visit.screens.fitting)],
      ["checklist", ["before_photos", "piece"], visit.next(visit.screens.consumables)],
      ["consumables", ["before_photos", "piece", "checklist"], visit.next(visit.screens.after_photos)],
      ["outcome", [...ALL_BEFORE_THE_CLOSE, "piece"], visit.close],
    ],
  },
  {
    name: "a first fit",
    type: "first_fit",
    oneVisit: false,
    stops: [
      ["profile", ["before_photos"], visit.next(techCopy.profile.match.title)],
      ["piece", ["before_photos", "profile"], visit.next(visit.screens.fitting)],
      ["checklist", ["before_photos", "profile", "piece"], visit.next(visit.screens.consumables)],
      ["outcome", [...ALL_BEFORE_THE_CLOSE, "profile", "piece"], visit.close],
    ],
  },
  {
    name: "a demo",
    type: "consultation",
    oneVisit: false,
    stops: [
      ["checklist", ["before_photos"], visit.next(visit.screens.hair_profile)],
      ["profile", ["before_photos", "checklist"], visit.next(techCopy.profile.match.title)],
      // The outcome opens on the consultation's Options.
      ["outcome", ["before_photos", "checklist", "profile"], visit.next(steps.titles.outcome)],
    ],
  },
  {
    name: "a demo and fit",
    type: "consultation",
    oneVisit: true,
    stops: [
      ["piece", ["before_photos", "profile"], visit.next(visit.screens.fitting)],
      ["checklist", ["before_photos", "profile", "piece"], visit.next(visit.screens.consumables)],
      ["outcome", [...ALL_BEFORE_THE_CLOSE, "profile", "piece"], visit.close],
    ],
  },
];

for (const { name, type, oneVisit, stops } of VISITS) {
  test(`on ${name}, each step’s action names the step it goes to`, async ({ page }) => {
    const fake = await fakeTech(page);
    fake.type = type;
    fake.oneVisit = oneVisit;
    for (const [step, sentBefore, action] of stops) {
      startedThrough(fake, ...sentBefore);
      await page.goto(`/jobs/${JOB_ID}/${step}`);
      // The tasks say "Next task" until the last.
      if (step === "checklist") await throughTheTasks(page);
      await expect(stepAction(page)).toHaveText(action);
    }
  });
}

test("the action passes over a step already sent", async ({ page }) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos", "consumables");
  await page.goto(`/jobs/${JOB_ID}/checklist`);
  await throughTheTasks(page);
  await expect(stepAction(page)).toHaveText(visit.next(visit.screens.after_photos));
});

/** Signed off already, so the close goes. */
const signedOff = (now = new Date().toISOString()) =>
  ({
    state: "signed",
    checks: null,
    flag_text: null,
    declined_reason: null,
    asked_at: now,
    asks: 1,
    signed_at: now,
    guarantee_days: null,
  }) as const;

test("a one visit closed as done says it sends the link", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.signOff = signedOff();
  fake.type = "consultation";
  fake.oneVisit = true;
  startedThrough(fake, ...ALL_BEFORE_THE_CLOSE, "profile", "piece");
  await page.goto(`/jobs/${JOB_ID}/outcome`);
  await page.getByRole("radio", { name: steps.outcome.done, exact: true }).click();
  await expect(stepAction(page)).toHaveText(steps.outcome.sendLinkAndClose);
  await page.getByRole("radio", { name: steps.outcome.partial, exact: true }).click();
  await expect(stepAction(page)).toHaveText(visit.close);

  // The link goes to the client, so it is asked first.
  await page.getByRole("radio", { name: steps.outcome.done, exact: true }).click();
  const question = page.getByRole("dialog", { name: steps.outcome.sureLink });
  await stepAction(page).click();
  await expect(question).toContainText(oneVisit.closeNote);
  await question.getByRole("button", { name: steps.cancel, exact: true }).click();
  await expect(question).toHaveCount(0);
  expect(writesTo(fake, "outcome")).toEqual([]);
  await stepAction(page).click();
  await question.getByRole("button", { name: steps.outcome.sendLinkAndClose }).click();
  await expect(page).toHaveURL(/\/done$/);
  await expect.poll(() => writesTo(fake, "outcome").length).toBe(1);
});

// Paid for in the client's app before the fit (ADR 0358): closing sends nothing, and the code was the client's.
test("a one visit paid for in the app closes with no link and no code to enter", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.type = "consultation";
  fake.oneVisit = true;
  fake.payBeforeFit = true;
  fake.clientChoice = { product: "natural" };
  fake.fitApproval = {
    state: "paid",
    product: "natural",
    asks: 1,
    asked_at: "2026-11-12T07:00:00.000Z",
    answered_at: "2026-11-12T07:02:00.000Z",
    paid_at: "2026-11-12T07:02:00.000Z",
    refunded: false,
  };
  fake.signOff = signedOff();
  startedThrough(fake, ...ALL_BEFORE_THE_CLOSE, "profile", "piece");
  await page.goto(`/jobs/${JOB_ID}/outcome`);
  await page.getByRole("radio", { name: steps.outcome.done, exact: true }).click();
  await expect(stepAction(page)).toHaveText(visit.close);
  await expect(page.getByLabel(techCopy.oneVisit.code.label)).toHaveCount(0);
  // Paid in the app: the close says so, never "Pays at the visit", and so does the closed screen once signed off.
  const payment = page.getByRole("term").filter({ hasText: steps.outcome.payment }).locator("xpath=..");
  await expect(payment.getByRole("definition")).toHaveText(techCopy.oneVisit.linkPaid);
  await stepAction(page).click();
  await expect(page.getByRole("heading", { level: 1, name: techCopy.closeOut.titles.closed })).toBeVisible();
  const closed = page.getByText(techCopy.closeOut.paymentRow, { exact: true }).locator("xpath=..");
  await expect(closed).toContainText(techCopy.oneVisit.linkPaid);
  await expect(page.getByText(techCopy.badges.at_visit, { exact: true })).toHaveCount(0);
});

// Decided against after paying, the close said "Payment: Paid", though it gives the payment back.
test("a one visit paid for in the app and then declined says nothing of the payment as it closes, or after", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  fake.type = "consultation";
  fake.oneVisit = true;
  fake.payBeforeFit = true;
  fake.clientChoice = { declined: true };
  fake.fitApproval = {
    state: "paid",
    product: "natural",
    asks: 1,
    asked_at: "2026-11-12T07:00:00.000Z",
    answered_at: "2026-11-12T07:02:00.000Z",
    paid_at: "2026-11-12T07:02:00.000Z",
    refunded: false,
  };
  startedThrough(fake, ...ALL_BEFORE_THE_CLOSE, "profile", "piece");
  await page.goto(`/jobs/${JOB_ID}/outcome`);
  await page.getByRole("radio", { name: steps.outcome.done, exact: true }).click();
  await expect(page.getByRole("term").filter({ hasText: steps.outcome.client })).toBeVisible();
  await expect(page.getByRole("term").filter({ hasText: steps.outcome.payment })).toHaveCount(0);
  await wearsNone(page);
  // Nor once it is closed, where it said "Pays at the visit".
  await stepAction(page).click();
  await expect(page.getByRole("heading", { level: 1, name: techCopy.closeOut.titles.closed })).toBeVisible();
  await expect(page.getByText(techCopy.closeOut.duration, { exact: true })).toBeVisible();
  await expect(page.getByText(techCopy.closeOut.paymentRow, { exact: true })).toHaveCount(0);
});

test("Back from a step opens the visit’s plan", async ({ page }) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos");
  await page.goto(`/jobs/${JOB_ID}/checklist`);
  await expect(page.getByText(visit.task(1, 3))).toBeVisible();
  await page.getByRole("button", { name: steps.back }).click();
  await expect(page).toHaveURL(new RegExp(`/jobs/${JOB_ID}/plan$`));
});

test("a double tap on Next task moves one task", async ({ page }) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos");
  await page.goto(`/jobs/${JOB_ID}/checklist`);
  await expect(page.getByText(visit.task(1, 3))).toBeVisible();

  await stepAction(page).dblclick();

  await expect(page.getByText(visit.task(2, 3))).toBeVisible();
  // Once the task has arrived the action takes taps again, and the second tap moved nothing.
  await expect(stepAction(page)).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText(visit.task(2, 3))).toBeVisible();
});

test("a list refused with every task done opens on its last task, ready to send", async ({ page }) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos");
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
  await queuedOnPhone(page, [
    {
      id: "01000000-0000-7000-8000-00000000000d",
      kind: "checklist",
      route: "checklist",
      body: { done: ["piece_removed", "scalp_cleaned", "piece_cleaned"] },
      refused: { note: "invalid_request", fields: ["done"] },
    },
  ]);

  await page.goto(`/jobs/${JOB_ID}/checklist`);
  await expect(page.getByText(visit.task(3, 3))).toBeVisible();
  await expect(stepAction(page)).toHaveText(visit.next(visit.screens.consumables));
  await expect(stepAction(page)).toBeEnabled();
});

// A service visit's days to the next service (docs/decisions/0429-a-clients-own-service-interval.md).
test("a service visit closes with its changed days to the next service, kept to 7 to the most", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.serviceEvery = { own: null, package: 30, most: 45 };
  startedThrough(fake, ...ALL_BEFORE_THE_CLOSE);
  await page.goto(`/jobs/${JOB_ID}/outcome`);
  await page.getByRole("radio", { name: steps.outcome.done, exact: true }).click();
  const days = page.getByRole("button", { name: steps.outcome.typeDays });
  await expect(days).toHaveText("30");
  await expect(page.getByText(steps.outcome.packageUsual(addDays(todayInIndia(), 30)), { exact: true })).toBeVisible();

  for (let tap = 0; tap < 15; tap += 1) await page.getByRole("button", { name: steps.outcome.dayFewer }).click();
  await expect(days).toHaveText("15");
  await expect(page.getByText(steps.outcome.wasDays(addDays(todayInIndia(), 15), 30), { exact: true })).toBeVisible();

  // Typed outside what they may be, they are the nearest that they may.
  for (const [typed, taken] of [
    ["5", "7"],
    ["46", "45"],
  ] as const) {
    await days.click();
    await page.getByLabel(steps.outcome.typeDays).fill(typed);
    await page.getByLabel(steps.outcome.typeDays).press("Enter");
    await expect(days).toHaveText(taken);
  }

  await page.getByRole("button", { name: steps.outcome.typeDays }).click();
  await page.getByLabel(steps.outcome.typeDays).fill("15");
  await page.getByLabel(steps.outcome.typeDays).press("Enter");
  await stepAction(page).click();
  await expect.poll(() => writesTo(fake, "outcome").at(-1)?.body).toEqual({ outcome: "done", service_every_days: 15 });
});

test("days past the most, as a limit since lowered leaves them, are marked and hold the close", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.serviceEvery = { own: 60, package: 30, most: 45 };
  startedThrough(fake, ...ALL_BEFORE_THE_CLOSE);
  await page.goto(`/jobs/${JOB_ID}/outcome`);
  await page.getByRole("radio", { name: steps.outcome.done, exact: true }).click();
  await expect(page.getByText(steps.outcome.daysBetween(7, 45), { exact: true })).toBeVisible();
  await findsMissing(page);
  // Read with the button the press goes to.
  await expect(page.locator(":focus")).toHaveAccessibleDescription(new RegExp(steps.outcome.daysBetween(7, 45)));
  await page.getByRole("button", { name: steps.outcome.dayFewer }).click();
  await stepAction(page).click();
  await expect.poll(() => writesTo(fake, "outcome").at(-1)?.body).toEqual({ outcome: "done", service_every_days: 45 });
});

test("a service visit whose days are left as they were sends none", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.serviceEvery = { own: 21, package: 30, most: 45 };
  startedThrough(fake, ...ALL_BEFORE_THE_CLOSE);
  await page.goto(`/jobs/${JOB_ID}/outcome`);
  await page.getByRole("radio", { name: steps.outcome.done, exact: true }).click();
  await expect(page.getByRole("button", { name: steps.outcome.typeDays })).toHaveText("21");
  await expect(page.getByText(steps.outcome.packageIs(addDays(todayInIndia(), 21), 30), { exact: true })).toBeVisible();
  await stepAction(page).click();
  await expect.poll(() => writesTo(fake, "outcome").at(-1)?.body).toEqual({ outcome: "done" });
});

test("a refused close opens with its note and alert as written", async ({ page }) => {
  const fake = await fakeTech(page);
  startedThrough(fake, ...ALL_BEFORE_THE_CLOSE);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "3 jobs today" })).toBeVisible();
  const written = { handoff_note: "Edge lifting at the left temple.", client_alert: "Allergic to latex." };
  await queuedOnPhone(page, [
    {
      id: "01000000-0000-7000-8000-00000000000e",
      kind: "outcome",
      route: "outcome",
      body: { outcome: "done", ...written },
      refused: { note: "invalid_request", fields: ["client_alert"] },
    },
  ]);

  await page.goto(`/jobs/${JOB_ID}/outcome`);
  await expect(page.getByLabel(steps.outcome.nextNote)).toHaveValue(written.handoff_note);
  await expect(page.getByLabel(steps.outcome.alert)).toHaveValue(written.client_alert);
  await stepAction(page).click();
  await expect.poll(() => writesTo(fake, "outcome").at(-1)?.body).toEqual({ outcome: "done", ...written });
});
