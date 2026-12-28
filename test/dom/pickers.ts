// Days chosen in a date range (packages/ui/DateRange.tsx) as a person types them: the panel opened, each end typed and
// entered, and Done pressed. An end left out keeps what it holds; "" leaves it open. And the grid of times a time's box
// opens (packages/ui/TimePicker.tsx).

import { act } from "react";
import { vi } from "vitest";
import { DATES } from "../../packages/ui/date-words.ts";
// What both open is fetched at its first opening: here with the tests, so that no test spends its time on the file.
import "../../packages/ui/picker-panels.ts";
import "../../packages/ui/TimeGrid.tsx";

/** A range's or a time's button pressed, and what it opens drawn: it waits on the panel's import, never on the clock. */
export async function openPanel(opener: HTMLElement | null): Promise<void> {
  if (opener === null) throw new Error("nothing to open");
  act(() => {
    opener.click();
  });
  await act(() => vi.dynamicImportSettled());
}

export async function chooseDays(
  label: string,
  days: { readonly from?: string; readonly to?: string },
  within: ParentNode = document,
): Promise<void> {
  const button = within.querySelector<HTMLButtonElement>(
    `button[aria-label^="${label}: "], button[aria-label^="${label} "]`,
  );
  if (button === null) throw new Error(`no date range called ${label}`);
  await openPanel(button);
  const panel = document.querySelector(`[role="group"][aria-label="${label}"]`);
  if (panel === null) throw new Error(`${label} opened nothing`);
  const typeInto = (name: string, day: string) => {
    const box = [...panel.querySelectorAll("input")].find((each) => each.labels?.[0]?.textContent === name);
    if (box === undefined) throw new Error(`no ${name} in ${label}`);
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, day);
      box.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    });
  };
  if (days.from !== undefined) typeInto(DATES.from, days.from);
  if (days.to !== undefined) typeInto(DATES.to, days.to);
  act(() => {
    const whole = panel.closest("dialog, [popover]") ?? panel;
    [...whole.querySelectorAll("button")].find((each) => each.textContent === DATES.done)?.click();
  });
}

/** A time's box pressed, and the times its grid offers. */
export async function timesOffered(box: HTMLElement): Promise<HTMLElement[]> {
  await openPanel(box);
  const times = [...document.querySelectorAll<HTMLElement>('[role="gridcell"]')];
  if (times.length === 0) throw new Error("no times offered");
  return times;
}
