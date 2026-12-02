// Home on a visit's day, in the app's browser tests: no route moves a visit through its day from outside, so the
// fitted client's next visit is answered as on its day, at each stage; each answer is held to the API's contract
// (e2e/support.ts).

import type { Page } from "@playwright/test";
import { indiaDate } from "../../packages/web-kit/dates.ts";
import { expect } from "../support.ts";
import { fittedClient } from "./fitted.ts";
import { logIn } from "./signed-in.ts";
import * as appCopy from "../../apps/app/src/content.ts";

export type Visit = Record<string, unknown> & { id: string };

/** Home, with the next visit answered as `change` makes it, on today. */
export async function onTheDay(page: Page, change: (visit: Visit) => Visit): Promise<Visit> {
  await logIn(page, fittedClient().mobile);
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();
  const me = await page.evaluate(async () => (await fetch("/api/me")).json() as Promise<{ next_visit: Visit }>);
  const visit = change({ ...me.next_visit, date: indiaDate(new Date().toISOString()) });
  await page.route("**/api/me", (route) => route.fulfill({ json: { ...me, next_visit: visit } }));
  await page.reload();
  return visit;
}

/**
 * Home answered again with `visit` as the next one. The new answer goes over the last one, never in its place, so a
 * read the app makes meanwhile gets one or the other, never the API's own.
 */
export async function answerAgain(page: Page, visit: Visit): Promise<void> {
  const me = await page.evaluate(async () => (await fetch("/api/me")).json() as Promise<Record<string, unknown>>);
  await page.route("**/api/me", (route) => route.fulfill({ json: { ...me, next_visit: visit } }));
}
