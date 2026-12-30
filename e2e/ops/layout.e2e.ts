// What axe cannot see in the console: a control that takes the keyboard without drawing that it has (WCAG
// 2.4.7). The skip link that comes first is console.e2e.ts's.

import type { Locator } from "@playwright/test";
import { focusRing } from "../focus-ring.ts";
import { expect, test } from "../support.ts";
import { openClient, READ_RECORD } from "./clients-fixtures.ts";
import { answer, CLIENT, json, RECORD, signedInLocally, TASKS, TASKS_READ_ON } from "./fixtures.ts";
import { leadsFound, LEADS_READ_AT, OPEN_LEADS } from "./fixtures/leads.ts";
import { open } from "./settings-fixtures.ts";
import { open as openTechnicians } from "./technicians-fixtures.ts";
import { clients, tasks, shell } from "../../apps/ops/src/content.ts";
import { callKinds } from "../../apps/ops/src/content/call-kinds.ts";
import { cities } from "../../apps/ops/src/content/cities.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { foundUs } from "../../apps/ops/src/content/found-us.ts";
import { packagesCopy } from "../../apps/ops/src/content/packages.ts";
import { givenAddress } from "../../apps/ops/src/content/given-address.ts";
import { purchasing } from "../../apps/ops/src/content/purchasing.ts";
import { birthYear } from "../../apps/ops/src/content/birth-year.ts";
import { serviceEvery } from "../../apps/ops/src/content/service-every.ts";
import { settings } from "../../apps/ops/src/content/settings.ts";
import { technicians } from "../../apps/ops/src/content/technicians.ts";
import { staffName } from "../../apps/ops/src/lib/who.ts";

test("draws where the keyboard is on the navigation and the Tasks board, in the order they come", async ({ page }) => {
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, { "GET /api/tasks": json(TASKS) });
  await page.goto("/tasks");
  await expect(page.getByRole("heading", { level: 1, name: tasks.title })).toBeVisible();
  let seen = 0;
  for (let press = 0; press < 30; press += 1) {
    await page.keyboard.press("Tab");
    const drawn = await focusRing(page);
    if (drawn === null) continue;
    seen += 1;
    const name = await page.evaluate(() => document.activeElement?.textContent.trim().slice(0, 40) ?? "");
    expect(drawn, `"${name}" takes the keyboard without a ring`).not.toBe("none");
  }
  expect(seen).toBeGreaterThan(20);
});

// A member of staff the log has only by their e-mail is named as the redesign names them, and a long name runs to a
// second line rather than past the row.
test("keeps a long name in Activity's sentence inside its row", async ({ page }) => {
  const email = "gurgaon.operations.head@maneman.in";
  const entry = {
    id: 1,
    at: "2026-10-30T05:00:00.000Z",
    surface: "ops",
    actor: { kind: "staff", id: "owner@maneman.in", name: null },
    action: "staff.set",
    subject: { kind: "staff", id: email, label: null },
    detail: null,
  } as const;
  await answer(page, { "GET /api/activity": json({ entries: [entry], next_cursor: null }) });
  await page.goto("/activity");
  const row = page.getByRole("listitem").filter({ hasText: staffName(email) });
  await expect(row).toBeVisible();
  const rightEdge = (element: Element) => element.getBoundingClientRect().right;
  const [rowEnds, textEnds] = await Promise.all([
    row.evaluate(rightEdge),
    row.getByText(staffName(email), { exact: false }).evaluate(rightEdge),
  ]);
  expect(textEnds).toBeLessThanOrEqual(rowEnds);
});

// Only the section scrolls: a long page, its rules' legends hidden for a screen reader, never scrolls the console's
// frame, so the navigation stays where it is.
test("keeps the navigation in place while a long section scrolls", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  await open(page, "/settings/booking");
  const scrollsPastTheWindow = () => page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight);
  expect(await scrollsPastTheWindow()).toBe(false);
  await page.getByRole("main").evaluate((main) => {
    main.scrollTop = main.scrollHeight;
  });
  await expect(page.getByRole("navigation", { name: shell.title })).toBeInViewport();
});

// The head set the brand's name in a typeface; the brand kit draws it, with the product beside it.
test("draws the brand's wordmark in the navigation's head, read out as the console's name", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "/settings/booking");
  const head = page.getByRole("navigation", { name: shell.title });
  // The mark, then the wordmark drawn beside it; the console's name said, and the product seen.
  await expect(head.locator("svg").nth(1)).toBeVisible();
  const name = head.getByText(shell.title, { exact: true });
  await expect(name).toBeAttached();
  // Once the foot names who is signed in, "Ops" here too: the product is the one beside the drawing.
  await expect(head.getByRole("button", { name: shell.account.named("") })).toBeVisible();
  await expect(name.locator("..").getByText(shell.product, { exact: true })).toBeVisible();
});

/** A title's words, whose size is worked out from its line. */
const wordsOf = (title: Locator) => title.locator("> span");

/** How many lines a button's words, or a title's, stand on. */
const linesOf = (at: Locator) =>
  at.evaluate((element) => {
    const words = document.createRange();
    words.selectNodeContents(element);
    return new Set([...words.getClientRects()].map(({ top }) => Math.round(top / 8))).size;
  });

test("keeps a page's main act on one line at 390 px, and never breaks a title's word for it", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(LEADS_READ_AT);
  await answer(page, {
    "GET /api/whoami": signedInLocally(["Gurgaon", "Delhi"]),
    "POST /api/leads/find": json(leadsFound(OPEN_LEADS)),
  });
  await page.goto("/leads");
  expect(await linesOf(page.getByRole("button", { name: foundUs.call.open, exact: true }))).toBe(1);

  // The longest pair of the console's: the act takes two lines, the title's one word none but its own.
  await openTechnicians(page);
  const title = page.getByRole("heading", { level: 1, name: technicians.title });
  await expect(title).toBeVisible();
  expect(await linesOf(wordsOf(title))).toBe(1);
  expect(await linesOf(page.getByRole("button", { name: technicians.add.open, exact: true }))).toBeLessThanOrEqual(2);
});

// One size from tab to tab: a title is smaller only where its longest word is wider than the line its page's act leaves
// it, as "Technicians" and "Packages" are; one of short words takes a second line instead, as "Kinds of call".
for (const [path, act, size] of [
  ["/purchasing", purchasing.draft.title, "smaller"],
  ["/suppliers", settings.suppliers.form.addTitle, "smaller"],
  ["/items", settings.consumables.add, "full"],
  ["/technicians", technicians.add.open, "smaller"],
  ["/settings/kinds-of-call", callKinds.add, "full"],
  ["/settings/cities", cities.list.add, "full"],
  ["/settings/packages", packagesCopy.add, "smaller"],
] as const) {
  test(`titles ${path} at its ${size} size on a phone, each word whole beside its page's act`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(path);
    // A page's act comes with what it read, and takes its room from the title once its own letters have loaded.
    await expect(page.getByRole("button", { name: act, exact: true }).first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => document.fonts.ready);
    const title = page.getByRole("heading", { level: 1 });
    // And where a window's own scroll bar takes some of the line.
    for (const width of [390, 380]) {
      await page.setViewportSize({ width, height: 844 });
      const drawn = await wordsOf(title).evaluate((words) => parseFloat(getComputedStyle(words).fontSize));
      expect(drawn, `at ${String(width)} px`).toBeGreaterThanOrEqual(size === "full" ? 24 : 18);
      if (size === "smaller" && width === 380) expect(drawn, `at ${String(width)} px`).toBeLessThan(24);
      const words = (await title.innerText()).trim().split(/\s+/).length;
      expect(await linesOf(wordsOf(title)), "a word of the title is broken").toBeLessThanOrEqual(words);
    }
  });
}

test("keeps a client's long name whole on a phone, and Book a visit out to the line's end", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 844 });
  await openClient(page, `/clients/${CLIENT.id}`, { [READ_RECORD]: json({ ...RECORD, name: "Ramachandran Iyer" }) });
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toHaveText("Ramachandran Iyer");
  await page.evaluate(() => document.fonts.ready);
  for (const width of [390, 375, 360]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await linesOf(wordsOf(title)), `at ${String(width)} px`).toBeLessThanOrEqual(2);
    const ends = await page.getByRole("button", { name: clients.visits.book.open }).evaluate((button) => {
      let line = button.parentElement;
      // What holds the acts draws no box of its own.
      while (line !== null && getComputedStyle(line).display === "contents") line = line.parentElement;
      return Math.abs((line?.getBoundingClientRect().right ?? 0) - button.getBoundingClientRect().right);
    });
    expect(ends, `at ${String(width)} px`).toBeLessThanOrEqual(1);
  }
});

test("draws a row's Change at the middle of its name and its value, inside its card", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}`);
  const change = page.getByRole("button", { name: new RegExp(`${serviceEvery.label}$`) });
  const place = await change.evaluate((button) => {
    const row = button.closest("[data-roomed]");
    const [name, value] = [...(row?.children ?? [])].map((part) => part.getBoundingClientRect());
    if (row === null || name === undefined || value === undefined) throw new Error("a row is a name and a value");
    const own = button.getBoundingClientRect();
    return {
      off: Math.abs((own.top + own.bottom) / 2 - (name.top + value.bottom) / 2),
      past: own.bottom - row.getBoundingClientRect().bottom,
    };
  });
  expect(place.off).toBeLessThanOrEqual(1);
  expect(place.past).toBeLessThanOrEqual(0);
});

test("stands the pencils beside a client's tabs in one line at a desk, the last clear of its card's edge", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openClient(page, `/clients/${CLIENT.id}`);
  const pencil = (label: string) => page.getByRole("button", { name: `${EDITING.change} ${label}`, exact: true });
  const every = pencil(serviceEvery.label);
  await expect(pencil(birthYear.label)).toBeVisible();
  const right = (at: Locator) => at.evaluate((element) => element.getBoundingClientRect().right);
  expect(Math.abs((await right(pencil(birthYear.label))) - (await right(every)))).toBeLessThanOrEqual(1);
  const beneath = await every.evaluate(
    (button) =>
      (button.closest("section")?.getBoundingClientRect().bottom ?? 0) - button.getBoundingClientRect().bottom,
  );
  expect(beneath).toBeGreaterThanOrEqual(8);
});

test("stands a panel head's pencil over those of the rows beneath it on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openClient(page, `/clients/${CLIENT.id}`);
  const right = (name: string) =>
    page.getByRole("button", { name, exact: true }).evaluate((element) => {
      const icon = element.querySelector("svg")?.getBoundingClientRect();
      return icon === undefined ? 0 : icon.left + icon.width / 2;
    });
  const address = page.getByRole("button", { name: givenAddress.change, exact: true });
  await expect(address).toBeVisible();
  expect(await right(givenAddress.change)).toBe(await right(`${EDITING.change} ${birthYear.label}`));
});

for (const width of [390, 320]) {
  test(`keeps a row's Change clear of its rules and its name at ${String(width)} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    for (const [go, name] of [
      [() => open(page, "/settings/services"), new RegExp(`^${EDITING.change} `)],
      [() => openClient(page, `/clients/${CLIENT.id}`), new RegExp(`${serviceEvery.label}$`)],
    ] as const) {
      await go();
      const changes = page.getByRole("main").getByRole("button", { name });
      await expect(changes.first()).toBeVisible();
      const tight = await changes.evaluateAll((all) =>
        all.flatMap((button) => {
          const row = button.closest("[data-roomed]");
          if (row === null) return [];
          const [its, own] = [row.getBoundingClientRect(), button.getBoundingClientRect()];
          const words = document.createRange();
          words.selectNodeContents(row.firstElementChild ?? row);
          const named = Math.max(...[...words.getClientRects()].map(({ right }) => right));
          const room = Math.min(own.top - its.top, its.bottom - own.bottom);
          return room >= 8 && named <= own.left ? [] : [`${button.ariaLabel ?? ""}: ${room.toFixed(1)}`];
        }),
      );
      expect(tight).toEqual([]);
    }
  });
}
