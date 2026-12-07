// Where words start across a screen, for a test that two of them stand at one edge.

import type { Locator } from "@playwright/test";

/** Where an element's own words start across the page, its padding aside. */
export const wordsStart = (at: Locator): Promise<number> =>
  at.evaluate((element) => {
    const words = document.createRange();
    words.selectNodeContents(element);
    return Math.round(words.getBoundingClientRect().left);
  });
