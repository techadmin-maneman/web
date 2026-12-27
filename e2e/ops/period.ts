// A period chosen in the date range (packages/ui/DateRange.tsx), by typing its days: on a list's bar, or in a form.

import type { Locator } from "@playwright/test";
import { expect } from "../support.ts";
import { DATES } from "../../packages/ui/date-words.ts";
import { tables } from "../../packages/ui/words.ts";

interface Days {
  readonly from?: string;
  readonly to?: string;
}

/** The button of the period called `label`, which says the days it holds: "Between: 12 to 14 Oct", "Joined today". */
export const daysButton = (within: Locator, label: string = DATES.dates): Locator =>
  within.getByRole("button", { name: new RegExp(`^${label}:? `) });

/** Types the days given into the period called `label`; an end left out keeps what it holds. */
export async function chooseDays(within: Locator, days: Days, label: string = DATES.dates): Promise<void> {
  await daysButton(within, label).click();
  const panel = within.page().getByRole("dialog", { name: label, exact: true });
  for (const end of ["from", "to"] as const) {
    const day = days[end];
    if (day === undefined) continue;
    const box = panel.getByLabel(DATES[end], { exact: true });
    await box.fill(day);
    await box.press("Enter");
  }
  await panel.getByRole("button", { name: DATES.done }).click();
  await expect(panel).toHaveCount(0);
}

/** Chooses the days given on a list's bar. */
export const between = (bar: Locator, days: Days): Promise<void> => chooseDays(bar, days, tables.period);

/** Expects the rows of the days chosen alone, `kept` but not `gone`, and both again once no day is. */
export async function expectDaysNarrow(
  bar: Locator,
  days: { readonly from: string; readonly to: string },
  { kept, gone }: { readonly kept: Locator; readonly gone: Locator },
): Promise<void> {
  await expect(kept).toBeVisible();
  await expect(gone).toBeVisible();
  await between(bar, days);
  await expect(gone).toHaveCount(0);
  await expect(kept).toBeVisible();
  await between(bar, { from: "", to: "" });
  await expect(gone).toBeVisible();
}
