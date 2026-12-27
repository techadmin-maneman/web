// The edges of a group's boxes or dots (packages/ui/ticks.module.css): each not chosen is red while the group's choice is
// still to make, and none is once it is made.

import type { Locator } from "@playwright/test";
import { expect } from "../support.ts";

/** Fails unless `group` has `count` choices, and every one is edged in red, or with `marked` false none is. */
export async function expectMarkedChoices(group: Locator, count: number, marked: boolean): Promise<void> {
  const reds = () =>
    group.evaluate((fieldset) => {
      const probe = fieldset.appendChild(document.createElement("i"));
      probe.style.color = "var(--ui-error)";
      const red = getComputedStyle(probe).color;
      probe.remove();
      return [...fieldset.querySelectorAll('input[type="checkbox"], input[type="radio"]')].map((input) => {
        const edged = input.getAttribute("type") === "radio" ? input.nextElementSibling : input.parentElement;
        return edged !== null && getComputedStyle(edged).borderTopColor === red;
      });
    });
  await expect.poll(reds).toEqual(Array.from({ length: count }, () => marked));
}
