// Ask ops to reschedule, from the job (docs/decisions/0249-schedule-kit-and-me.md): a sheet with why, sent straight
// with signal, then a line on the card saying when and why, which the API keeps until ops settle it.

import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { fakeTech } from "./fake-tech.ts";
import { JOB_ID } from "./fixtures.ts";
import * as techCopy from "../../apps/tech/src/content.ts";

const copy = techCopy.reschedule;

test("asks ops to move the visit, with why, and says so on the card", async ({ page }) => {
  const fake = await fakeTech(page);
  await page.goto(`/jobs/${JOB_ID}`);
  await page.getByRole("button", { name: copy.open }).click();
  const sheet = page.getByRole("dialog", { name: copy.open });
  // There from the start, as the prototype draws it, and off until a reason is picked.
  await expect(sheet.getByRole("button", { name: copy.send })).toBeDisabled();
  await sheet.getByRole("button", { name: copy.reasons.running_late }).click();
  await expect(sheet.getByRole("button", { name: copy.send })).toBeEnabled();
  // The way out sits on the sheet's dark ::backdrop, which axe cannot see: it would judge paper's words on paper.
  expect(await axeViolations(page, (axe) => axe.exclude("dialog > button"))).toEqual([]);
  await sheet.getByRole("button", { name: copy.send }).click();

  await expect(page.getByRole("status").filter({ hasText: copy.reasonsAfter.running_late })).toContainText(
    "ops will confirm with the client",
  );
  expect(fake.writes.find((write) => write.path.endsWith("/reschedule-request"))?.body).toEqual({
    reason: "running_late",
  });
  await expect(page.getByRole("button", { name: copy.open })).toHaveCount(0);
});

for (const [status, code, words] of [
  [409, "not_changeable", copy.closed],
  [404, "not_found", copy.gone],
] as const) {
  test(`says why an ask refused with ${String(status)} did not go, rather than to try again`, async ({ page }) => {
    await fakeTech(page);
    const { promise: waited, resolve: answer } = Promise.withResolvers<undefined>();
    await page.route(`**/api/tech/jobs/${JOB_ID}/reschedule-request`, async (route) => {
      await waited;
      await route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify({ error: { code, request_id: "ask-ref-1", fields: [] } }),
      });
    });
    await page.goto(`/jobs/${JOB_ID}`);
    await page.getByRole("button", { name: copy.open }).click();
    const sheet = page.getByRole("dialog", { name: copy.open });
    await sheet.getByRole("button", { name: copy.reasons.kit_problem }).click();
    await sheet.getByRole("button", { name: copy.send }).click();
    // Not left until ops have the ask or it is refused, which only the sheet says.
    const close = sheet.getByRole("button", { name: copy.close, exact: true });
    await expect(close).toBeDisabled();
    answer(undefined);
    await expect(sheet.getByRole("alert")).toHaveText(words);
    await expect(close).toBeEnabled();
  });
}

test("shows an ask already open on the card, and offers no other", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.rescheduleAsked = { asked_at: new Date().toISOString(), reason: "client_asked" };
  await page.goto(`/jobs/${JOB_ID}`);
  await expect(page.getByRole("status").filter({ hasText: copy.reasonsAfter.client_asked })).toBeVisible();
  await expect(page.getByRole("button", { name: copy.open })).toHaveCount(0);
});
