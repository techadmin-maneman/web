// The buttons beneath the scanner of the hair patch step (apps/tech/src/steps/PieceScan.tsx), as wide as a phone lets them be.

import { expect, test } from "../support.ts";
import { JOB_ID, ROHITS_PIECE } from "./fixtures.ts";
import { fakeTech } from "./fake-tech.ts";
import { holding, startedThrough } from "./steps-fixtures.ts";
import * as techCopy from "../../apps/tech/src/content.ts";

// Under a gloved thumb, one beneath another and touching it would be taken for it.
test("keeps the scanner's three buttons side by side and apart on a phone, their words whole", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.type = "replacement";
  fake.pieces = [{ ...ROHITS_PIECE, fitted_at: "2020-07-02" }];
  fake.kitHairSystems = holding("standard", "MM-STD-5120-A");
  startedThrough(fake, "before_photos");
  await page.goto(`/jobs/${JOB_ID}/piece`);
  const { typeCode: type, noLabel, cannotFit } = techCopy.steps.piece;
  const three = [type, noLabel, cannotFit.action].map((name) => page.getByRole("button", { name, exact: true }));
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    const boxes = await Promise.all(
      three.map((each) =>
        each.evaluate((button) => {
          const { left, right, top } = button.getBoundingClientRect();
          return { left, right, top, cut: button.scrollWidth > button.clientWidth };
        }),
      ),
    );
    const [first, second, third] = boxes;
    if (first === undefined || second === undefined || third === undefined) throw new Error("a button is missing");
    expect(new Set(boxes.map(({ top }) => Math.round(top))).size, `one line at ${String(width)} px`).toBe(1);
    expect(Math.min(second.left - first.right, third.left - second.right)).toBeGreaterThanOrEqual(8);
    expect(third.right).toBeLessThanOrEqual(width);
    expect(boxes.some(({ cut }) => cut)).toBe(false);
  }
});
