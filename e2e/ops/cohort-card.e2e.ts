// A PostHog cohort's card on a phone (Growth › Cohorts, apps/ops/src/cohorts/PosthogCohorts.tsx): its name and the flag
// that its counts differ, beside its two buttons. The cohort and its counts are made up.

import { expect, test } from "../support.ts";
import { answer, json, type OpsReply } from "./fixtures.ts";
import { leadGroups } from "./fixtures/cohorts.ts";
import { cohorts as copy } from "../../apps/ops/src/content/cohorts.ts";

const NAME = "Booked, never paid";
const COUNTED = {
  cohorts: [
    {
      id: 41,
      name: NAME,
      posthog_count: 1240,
      our_count: 1180,
      synced_at: "2027-01-20T05:41:00.000Z",
      members: 1180,
      not_contacted: 12,
      been: 4,
      booked_or_paid: 1,
    },
  ],
} satisfies OpsReply<"/api/cohorts">;

for (const [width, text] of [
  [390, 100],
  [390, 130],
  [320, 100],
  [320, 130],
] as const)
  test(`keeps a cohort's name and flag clear of its buttons at ${String(width)} px, text at ${String(text)}%`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await answer(page, { "GET /api/cohorts": json(COUNTED) });
    await page.goto("/cohorts");
    const card = page.getByRole("region", { name: copy.title }).getByRole("row").filter({ hasText: NAME });
    await expect(card).toBeVisible();
    const room = await card.evaluate((row, size) => {
      document.documentElement.style.fontSize = `${String(size)}%`;
      const words = document.createRange();
      words.selectNodeContents(row.querySelector("th") ?? row);
      const ends = [...words.getClientRects()].map(({ right }) => right);
      const buttons = [...row.querySelectorAll("td:last-child button")].map(
        (each) => each.getBoundingClientRect().left,
      );
      return Math.min(...buttons) - Math.max(...ends);
    }, text);
    expect(room).toBeGreaterThanOrEqual(0);
  });

for (const width of [1440, 390])
  test(`opens those not contacted from the edge of their figure's cell at ${String(width)} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await answer(page, { "GET /api/cohorts": json(COUNTED) });
    await page.goto("/cohorts");
    const opener = page.getByRole("button", { name: copy.openOn(copy.standing(12, "not_contacted"), NAME) });
    const cell = page.locator("td").filter({ has: opener });
    await cell.scrollIntoViewIfNeeded();
    // The figure's own button lies there: the row's would open the cohort on everyone.
    const isFigures = await opener.evaluate((button) => {
      const { left, top } = (button.closest("td") ?? button).getBoundingClientRect();
      return button.contains(document.elementFromPoint(left + 3, top + 3));
    });
    expect(isFigures).toBe(true);
    await cell.click({ position: { x: 3, y: 3 } });
    await expect(page.getByRole("dialog", { name: NAME })).toBeVisible();
  });

// How many lines it takes is the drawn text's to say, which differs from one system to another; the gap is not.
test("keeps the five ways of a cohort's key 12 px apart on a phone, so two lines hold them", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const times = { booked: 41, contacted: 23, not_contacted: 34, dont_contact: 6, lost: 12 };
  await answer(page, { "GET /api/lead-groups": json(leadGroups({ times })) });
  await page.goto("/cohorts");
  const parts = page.locator("td ul").first().getByRole("listitem");
  await expect(parts).toHaveCount(5);
  const gaps = await parts.evaluateAll((items) => {
    const boxes = items.map((each) => each.getBoundingClientRect());
    return boxes.flatMap((box, at) => {
      const next = boxes[at + 1];
      return next !== undefined && Math.abs(next.top - box.top) < 1 ? [Math.round(next.left - box.right)] : [];
    });
  });
  expect(new Set(gaps)).toEqual(new Set([12]));
});
