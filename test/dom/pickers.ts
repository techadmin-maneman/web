// Days chosen in a date range (packages/ui/DateRange.tsx) as a person types them: the panel opened, each end typed and
// entered, and Done pressed. An end left out keeps what it holds; "" leaves it open. And the grid of times a time's box
// opens (packages/ui/TimePicker.tsx).

import { act } from "react";
import { DATES } from "../../packages/ui/date-words.ts";

export async function chooseDays(
  label: string,
  days: { readonly from?: string; readonly to?: string },
  within: ParentNode = document,
): Promise<void> {
  const button = within.querySelector<HTMLButtonElement>(`button[aria-label^="${label}: "]`);
  if (button === null) throw new Error(`no date range called ${label}`);
  act(() => {
    button.click();
  });
  const panelOf = () => document.querySelector(`[role="group"][aria-label="${label}"]`);
  // The panel's code is fetched the first time one opens.
  for (let wait = 0; panelOf() === null && wait < 50; wait++) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
  }
  const panel = panelOf();
  const typeInto = (name: string, day: string) => {
    const box = [...(panel?.querySelectorAll("input") ?? [])].find((each) => each.labels?.[0]?.textContent === name);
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
    [...(panel?.querySelectorAll("button") ?? [])].find((each) => each.textContent === DATES.done)?.click();
  });
}

/** A time's box pressed, and the times its grid offers. */
export async function timesOffered(box: HTMLElement): Promise<HTMLElement[]> {
  const times = () => [...document.querySelectorAll<HTMLElement>('[role="gridcell"]')];
  act(() => {
    box.click();
  });
  // The grid's code is fetched the first time one opens.
  for (let wait = 0; times().length === 0 && wait < 50; wait++) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
  }
  return times();
}
