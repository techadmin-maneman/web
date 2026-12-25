// The Safety sheet that says an SOS did not go, for the tests that close it (./unsent-sos.e2e.ts).

import type { Page } from "@playwright/test";
import { expect } from "../support.ts";
import * as techCopy from "../../apps/tech/src/content.ts";

/** Its cross, which alone closes it, and by a press begun half a second or more after it says so. */
export async function closeUnsent(page: Page): Promise<void> {
  const cross = page
    .getByRole("dialog", { name: techCopy.safety.title })
    .getByRole("button", { name: techCopy.safety.close, exact: true });
  await expect(async () => {
    if (await cross.isVisible()) await cross.click({ timeout: 500 });
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 300 });
  }).toPass();
}
