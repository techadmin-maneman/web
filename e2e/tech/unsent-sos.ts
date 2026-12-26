// The Safety sheet as the tests press it (./unsent-sos.e2e.ts, ./safety.e2e.ts): a press counts only half a second or more
// after what it lands on was drawn.

import type { Page } from "@playwright/test";
import { expect } from "../support.ts";
import * as techCopy from "../../apps/tech/src/content.ts";

/** Its cross, pressed until it counts. */
export async function closeUnsent(page: Page): Promise<void> {
  const cross = page
    .getByRole("dialog", { name: techCopy.safety.title })
    .getByRole("button", { name: techCopy.safety.close, exact: true });
  await expect(async () => {
    if (await cross.isVisible()) await cross.click({ timeout: 500 });
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 300 });
  }).toPass();
}
