// How the console keeps a move between pages quick and sound (docs/decisions/0350-the-consoles-speed.md): once open it
// fetches every page's code while the browser is idle, so a page opened later asks for none; and a release out under
// the open console loads it afresh at the next page, on the release's own files, rather than ask for files the release
// removed and say the page did not open.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { answer } from "./fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";

const navigation = (page: Page) => page.getByRole("navigation", { name: opsCopy.shell.title });
const linkTo = (page: Page, href: string) => navigation(page).locator(`a[href="${href}"]`).first();

/** The paths of the scripts the page has asked for so far. */
function scriptsAsked(page: Page): string[] {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "script") asked.push(new URL(request.url()).pathname);
  });
  return asked;
}

test("fetches every page's code once it has opened, so a page opened later asks for none of its own", async ({
  page,
}) => {
  // Fetched while the browser is idle: on a runner busy with other tests, idle comes late.
  test.setTimeout(120_000);
  await answer(page, {});
  const asked = scriptsAsked(page);
  await page.goto("/");
  await expect(linkTo(page, "/settings/cities")).toBeVisible();
  // Settings' own pages are made by Settings, so they are fetched in a later round than the console's.
  await expect.poll(() => asked.some((path) => path.includes("CitiesScreen-")), { timeout: 90_000 }).toBe(true);
  const before = asked.length;

  await linkTo(page, "/settings/cities").click();
  await expect(page).toHaveURL(/\/settings\/cities$/);
  await page.waitForTimeout(500);
  // Other pages' code may still be coming; none of this page's is asked for again.
  expect(asked.slice(before).filter((path) => /\/(SettingsHub|CitiesScreen)-/.test(path))).toEqual([]);
});

test("loads the console afresh at the next page once a release went out under it, and in place before", async ({
  page,
}) => {
  await answer(page, {});
  // The page runs a build of its own, whatever this run was built as, and the host serves it until a release.
  await page.addInitScript(() => {
    new MutationObserver((_records, watching) => {
      const meta = document.querySelector('meta[name="mm-version"]');
      if (meta === null) return;
      meta.setAttribute("content", "this-build");
      watching.disconnect();
    }).observe(document, { childList: true, subtree: true });
  });
  let hosted = "this-build";
  await page.route("**/build.json", (route) => route.fulfill({ json: { version: hosted } }));
  await page.goto("/");
  await expect(linkTo(page, "/clients")).toBeVisible();
  await page.evaluate(() => {
    Reflect.set(window, "openedHere", true);
  });

  // The host serves this page's own build: a move stays in place.
  const sameBuild = page.waitForResponse("**/build.json");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await sameBuild;
  await linkTo(page, "/technicians").click();
  await expect(page).toHaveURL(/\/technicians$/);
  expect(await page.evaluate(() => Reflect.get(window, "openedHere") as unknown)).toBe(true);

  // A release went out: the next move loads the page afresh.
  hosted = "a-later-release";
  const released = page.waitForResponse("**/build.json");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await released;
  await linkTo(page, "/clients").click();
  await expect(page).toHaveURL(/\/clients$/);
  await expect(linkTo(page, "/clients")).toBeVisible();
  expect(await page.evaluate(() => Reflect.get(window, "openedHere") as unknown)).toBeUndefined();
});
