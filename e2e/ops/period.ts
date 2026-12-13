// A list narrowed to a period by the From and To on its bar (packages/ui/TableTools.tsx).

import type { Locator } from "@playwright/test";
import { expect } from "../support.ts";
import { tables } from "../../packages/ui/words.ts";

/** Chooses the days given; an end left out keeps what it holds. */
export async function between(bar: Locator, days: { readonly from?: string; readonly to?: string }): Promise<void> {
  // Within the period's own group: a list beside it may be called From too, as Spend's is.
  const period = bar.getByRole("group", { name: tables.period });
  if (days.from !== undefined) await period.getByLabel(tables.from, { exact: true }).fill(days.from);
  if (days.to !== undefined) await period.getByLabel(tables.to, { exact: true }).fill(days.to);
}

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
