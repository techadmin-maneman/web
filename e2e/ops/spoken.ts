import type { Locator, Page } from "@playwright/test";

/**
 * The status line that has words in it. A list with filters has one of its own, empty until how many rows match is read
 * out (packages/ui/count-said.tsx).
 */
export const spokenOn = (place: Page | Locator): Locator => place.getByRole("status").filter({ hasText: /\S/ });
