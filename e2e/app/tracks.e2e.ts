// The client app's tracks of options, each on its own screen, at every width and text size (../tracks.ts).

import type { Page } from "@playwright/test";
import * as appCopy from "../../apps/app/src/content.ts";
import { expect, test } from "../support.ts";
import { trackHolds } from "../tracks.ts";
import { passedThrough } from "./booking-fixtures.ts";
import { fittedClient } from "./fitted.ts";
import { logIn } from "./signed-in.ts";

/** Visits' track, a count on its issues. */
async function onVisits(page: Page) {
  await passedThrough(page, "**/api/me", (me: Record<string, unknown>) =>
    "alerts_unread" in me ? { ...me, issues_open: 2 } : me,
  );
  await logIn(page, fittedClient().mobile);
  await page.getByRole("navigation", { name: appCopy.shell.tabsLabel }).waitFor();
  await page.goto("/visits");
  const track = page.getByRole("radiogroup", { name: appCopy.visits.show });
  await track.getByText("2").waitFor();
  return track;
}

test("the track of Visits, a count on its issues, holds its words", async ({ page }) => {
  await trackHolds(await onVisits(page), "Visits");
});

test("the tile sets out from the option left, at its size, and keeps inside the track across two rows", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const track = await onVisits(page);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  const { past, issues } = appCopy.visits;
  await track.getByRole("radio", { name: past }).click();
  const boxes = await track.evaluate(async (node, issues) => {
    const [, left, chosen] = [...node.querySelectorAll("button")];
    if (left === undefined || !chosen?.textContent.startsWith(issues)) throw new Error("no option");
    chosen.click();
    await new Promise((drawn) => requestAnimationFrame(drawn));
    const [slide] = chosen
      .getAnimations({ subtree: true })
      .filter(({ effect }) => effect?.getTiming().duration === 160);
    if (slide === undefined) throw new Error("the tile does not slide");
    slide.pause();
    slide.currentTime = 0;
    const to = chosen.getBoundingClientRect();
    const from = left.getBoundingClientRect();
    const tile = getComputedStyle(chosen, "::before");
    const drawn = [
      to.left + parseFloat(tile.left),
      to.top + parseFloat(tile.top),
      parseFloat(tile.width),
      parseFloat(tile.height),
    ];
    return {
      drawn: drawn.map(Math.round),
      left: [from.left, from.top, from.width, from.height].map(Math.round),
      rows: to.top > from.top,
    };
  }, issues);
  expect(boxes.rows, "the two options stand on two rows").toBe(true);
  expect(boxes.drawn).toEqual(boxes.left);
});

test("the track of a time asked for holds its words", async ({ page }) => {
  await passedThrough(page, "**/api/me", (me: { booking?: object }) =>
    me.booking === undefined
      ? me
      : { ...me, next_visit: null, booking: { ...me.booking, self_serve: false, self_serve_kinds: [] } },
  );
  await passedThrough(page, "**/api/visits", (all: object) => ({ ...all, upcoming: [] }));
  await logIn(page, fittedClient().mobile);
  await page.getByRole("navigation", { name: appCopy.shell.tabsLabel }).waitFor();
  await page.goto("/visits");
  await page.getByRole("button", { name: appCopy.home.next.book }).click();
  const sheet = page.getByRole("dialog", { name: appCopy.booking.request.title });
  await trackHolds(sheet.getByRole("radiogroup", { name: appCopy.booking.request.part }), "Ask for a time");
});
