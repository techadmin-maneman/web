// A kind of call's page (docs/decisions/0453-kinds-of-call.md): what it says, changed in its drawers and approved.

import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, json } from "./fixtures.ts";
import { DEMO_BOOKING, NOT_WRITTEN } from "./fixtures/call-kinds.ts";
import { callKinds as copy } from "../../apps/ops/src/content/call-kinds.ts";

for (const kind of [DEMO_BOOKING, NOT_WRITTEN]) {
  test(`${kind.name}'s page has its approval in a drawer, and both can be read by anyone`, async ({ page }) => {
    await answer(page, { "GET /api/call-kinds/{kind}": json({ kind }) });
    await page.goto(`/settings/kinds-of-call/${kind.id}`);
    await expect(page.getByRole("heading", { name: kind.name, exact: true })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole("button", { name: copy.approve.button, exact: true }).click();
    await expect(page.getByRole("dialog", { name: copy.approve.title })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
  });
}
