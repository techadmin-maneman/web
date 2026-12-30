// A visit the client was not home for, which ops charged, and the client's dispute of the charge
// (docs/decisions/0096-a-no-shows-charge-and-its-dispute.md). No route can make a no-show from outside, so the fitted
// client's first fit (e2e/app/fitted.ts) is answered as one, charged its late fee, and the dispute's route is answered
// too; each answer is held to the API's contract (e2e/contract.ts).

import type { Page } from "@playwright/test";
import { plainDay } from "../../packages/web-kit/plain-date.ts";
import { assertInContract } from "../contract.ts";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { fittedClient } from "./fitted.ts";
import { logIn } from "./signed-in.ts";
import * as appCopy from "../../apps/app/src/content.ts";
import { LOCAL_PRICES, PRICE } from "../prices.ts";

type Dispute = "open" | "refunded" | "upheld" | null;

/**
 * The first fit as a no-show ops charged its late fee, with its dispute where it stands, and when the days to dispute it
 * ended, once they have.
 */
async function charged(page: Page, dispute: Dispute, closedAt: string | null = null): Promise<string> {
  const client = fittedClient();
  await logIn(page, client.mobile);
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();
  const path = `/api/visits/${client.firstFit.id}`;
  // Read by the page, whose app.localhost only the browser resolves.
  const visit = await page.evaluate(async (url) => (await fetch(url)).json() as Promise<object>, path);
  const disputable = dispute === null && closedAt === null;
  const body = {
    ...visit,
    outcome: "no_show",
    no_show: {
      decision: "charged",
      waited_minutes: 16,
      charge: { kept: LOCAL_PRICES.lateFeeFirstFit, credit_spent: false },
      dispute,
      disputable,
      dispute_closed_at: closedAt,
      // The 30 days to dispute it, from a charge made now, while it may be disputed.
      dispute_until: disputable ? new Date(Date.now() + 30 * 86_400_000).toISOString() : null,
    },
  };
  assertInContract("client", "GET", path, 200, body);
  await page.route(`**${path}`, (route) => route.fulfill({ json: body }));
  await page.goto(`/visits/${client.firstFit.id}`);
  return client.firstFit.id;
}

test("says what the charge kept, and offers its dispute", async ({ page }) => {
  await charged(page, null);
  await expect(page.getByText(appCopy.visits.detail.noShow.line(16))).toBeVisible();
  await expect(page.getByText(appCopy.visits.detail.noShow.kept(PRICE.lateFeeFirstFit))).toBeVisible();
  // The last moment to dispute, to the minute, since the window closes at the charge's time of day.
  await expect(page.getByText(/^Dispute\sby\s\w{3}\s\d{1,2}\s\w{3}(\s\d{4})?,\s\d{1,2}:\d{2}\s[ap]m\.$/)).toBeVisible();
  await expect(page.getByRole("button", { name: appCopy.dispute.title })).toBeVisible();
});

test("sends the dispute with the client’s words, and says it is with us", async ({ page }) => {
  const visitId = await charged(page, null);
  const disputed = `/api/visits/${visitId}/dispute`;
  assertInContract("client", "POST", disputed, 201, { state: "open" });
  const { promise: letGo, resolve: answer } = Promise.withResolvers<undefined>();
  await page.route(`**${disputed}`, async (route) => {
    await letGo;
    await route.fulfill({ status: 201, json: { state: "open" } });
  });

  await page.getByRole("button", { name: appCopy.dispute.title }).click();
  const sheet = page.getByRole("dialog", { name: appCopy.dispute.title });
  // Pressed with nothing written, it sends nothing and goes to the box.
  await sheet.getByRole("button", { name: appCopy.dispute.send }).click();
  await expect(sheet.getByLabel(appCopy.dispute.label)).toBeFocused();
  await expect(sheet.getByText(appCopy.missing.disputeWhy)).toBeVisible();
  await sheet.getByLabel(appCopy.dispute.label).fill("I was home all morning. Nobody rang the bell.");
  const sent = page.waitForRequest((request) => request.url().endsWith(disputed) && request.method() === "POST");
  await sheet.getByRole("button", { name: appCopy.dispute.send }).click();
  expect((await sent).postDataJSON()).toEqual({ reason: "I was home all morning. Nobody rang the bell." });
  // It stays until it is answered, so what came of it is seen.
  await expect(sheet.getByRole("button", { name: appCopy.booking.close, exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(sheet.getByLabel(appCopy.dispute.label)).toBeVisible();
  answer(undefined);
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: appCopy.dispute.sent })).toBeVisible();
});

// A charge may be disputed for 30 days after it (src/policy/no-show.ts).
test("says the days to dispute have passed, when they pass while the sheet is open", async ({ page }) => {
  const visitId = await charged(page, null);
  const disputed = `/api/visits/${visitId}/dispute`;
  const closed = { error: { code: "dispute_window_closed", request_id: "r-1" } };
  assertInContract("client", "POST", disputed, 409, closed);
  await page.route(`**${disputed}`, (route) => route.fulfill({ status: 409, json: closed }));
  await page.getByRole("button", { name: appCopy.dispute.title }).click();
  const sheet = page.getByRole("dialog", { name: appCopy.dispute.title });
  await sheet.getByLabel(appCopy.dispute.label).fill("I was home all morning.");
  await sheet.getByRole("button", { name: appCopy.dispute.send }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: appCopy.dispute.closed })).toBeFocused();
});

// A charge past its days once showed no Dispute button and no reason why.
test("says when the days to dispute the charge ended, and offers no dispute", async ({ page }) => {
  await charged(page, null, "2026-09-17T09:30:00.000Z");
  await expect(page.getByText(appCopy.visits.detail.noShow.disputeClosed(plainDay("2026-09-17")))).toBeVisible();
  await expect(page.getByRole("button", { name: appCopy.visits.detail.noShow.dispute })).toHaveCount(0);
});

test("says a dispute is being looked at, and offers no second one", async ({ page }) => {
  await charged(page, "open");
  await expect(page.getByText(appCopy.visits.detail.noShow.disputed.open)).toBeVisible();
  await expect(page.getByRole("button", { name: appCopy.visits.detail.noShow.dispute })).toHaveCount(0);
});

test("says how ops ruled on the dispute", async ({ page }) => {
  await charged(page, "upheld");
  await expect(page.getByText(appCopy.visits.detail.noShow.kept(PRICE.lateFeeFirstFit))).toBeVisible();
  await expect(page.getByText(appCopy.visits.detail.noShow.disputed.upheld)).toBeVisible();
});

// A refund undoes the charge, so the page says only the outcome, never "we kept" above "refunded".
test("says only that the charge was refunded, once ops refund it", async ({ page }) => {
  await charged(page, "refunded");
  await expect(page.getByText(appCopy.visits.detail.noShow.disputed.refunded)).toBeVisible();
  await expect(page.getByText(appCopy.visits.detail.noShow.kept(PRICE.lateFeeFirstFit))).toHaveCount(0);
});

test("meets WCAG 2.2 AA with the charge, and with its dispute open", async ({ page }) => {
  await charged(page, null);
  await expect(page.getByRole("button", { name: appCopy.visits.detail.noShow.dispute })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  await page.getByRole("button", { name: appCopy.visits.detail.noShow.dispute }).click();
  await expect(page.getByRole("dialog", { name: appCopy.visits.detail.noShow.dispute })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});
