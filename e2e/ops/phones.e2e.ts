// The console on a phone: it ran the desk's tables off the edge, a figure to a row on Today, and a task squeezed into a
// column a few words wide.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import {
  answer,
  BOARD,
  CLIENT,
  DISCOUNT_CODES,
  fails,
  HAIR_PROFILE,
  HELD,
  json,
  RECORD,
  REFERRERS,
  TASKS,
  TASKS_READ_ON,
  type OpsReply,
} from "./fixtures.ts";
import { AFTER_THE_DEMO } from "./fixtures/flows.ts";
import { leadsFound, LEADS_READ_AT, OPEN_LEADS } from "./fixtures/leads.ts";
import { openVisits, panel } from "./book-visit-fixtures.ts";
import { READ_HAIR_PROFILE, READ_RECORD, openClient } from "./clients-fixtures.ts";
import { pageWidth } from "./page-width.ts";
import { open as openTechnicians } from "./technicians-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { ROUTE_NEEDS } from "../../src/policy/console-routes.ts";
import { EDITING, tables } from "../../packages/ui/words.ts";
import { today } from "../../apps/ops/src/content/today.ts";
import { foundUs } from "../../apps/ops/src/content/found-us.ts";
import { quality } from "../../apps/ops/src/content/quality.ts";
import { partners } from "../../apps/ops/src/content/partners.ts";
import { settings } from "../../apps/ops/src/content/settings.ts";
import { settingsGroupNames, settingsPageNames } from "../../apps/ops/src/content/settings-shell.ts";

const PHONE = { width: 390, height: 844 };

// The roster ran as cards, each value beside its column's name, under a wrapped line of heads.
test("reads the roster as a list's rows, the order chosen in the bar", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await openTechnicians(page);
  const rows = page.getByRole("list", { name: opsCopy.technicians.title }).getByRole("listitem");
  const faizan = rows.filter({ hasText: "Faizan Ali" });
  // No city, said in words beneath the name: nothing can be booked on them.
  await expect(faizan).toContainText(opsCopy.technicians.noCity);
  await expect(page.getByRole("table")).toHaveCount(0);
  expect((await faizan.boundingBox())?.width ?? 0).toBeLessThanOrEqual(PHONE.width);
  expect(await pageWidth(page)).toBeLessThanOrEqual(PHONE.width);
  const [technician] = opsCopy.technicians.columns;
  await page.getByRole("combobox", { name: tables.sortBy }).selectOption({ label: tables.sortedAs(technician, false) });
  await expect(rows.first()).toContainText("Sandeep Yadav");
  await page.getByRole("combobox", { name: tables.sortBy }).selectOption({ label: tables.sortedAs(technician, true) });
  await expect(rows.first()).toContainText("Faizan Ali");
  expect(await axeViolations(page)).toEqual([]);
});

test("sets Today's figures two to a row", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, { "GET /api/tasks": json(TASKS), "GET /api/dispatch": json(BOARD) });
  await page.goto("/today");
  const tile = (name: string) => page.locator("main a[href]").filter({ hasText: name }).first();
  await expect(tile(today.tiles.unassigned)).toBeVisible();
  const first = await tile(today.tiles.visits).boundingBox();
  const second = await tile(today.tiles.unassigned).boundingBox();
  if (first === null || second === null) throw new Error("the tiles are not drawn");
  expect(second.y).toBeCloseTo(first.y, 0);
  expect(second.x).toBeGreaterThan(first.x);
  expect(await pageWidth(page)).toBeLessThanOrEqual(PHONE.width);
  // The title starts straight under its date's line.
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toHaveCSS("padding-top", "0px");
});

test("reads a task as a list's row: what it is over whom, and when it is due at its right", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, { "GET /api/tasks": json(TASKS) });
  await page.goto("/tasks");
  const kunal = page.getByRole("main").getByRole("listitem").filter({ hasText: "Kunal Mehta" });
  const what = await kunal.getByText(opsCopy.tasks.groups.replacement_order).boundingBox();
  const whom = await kunal.getByText(/^Kunal Mehta/).boundingBox();
  const due = await kunal.getByText("3 days overdue").boundingBox();
  if (what === null || whom === null || due === null) throw new Error("the task is not drawn");
  expect(whom.y).toBeGreaterThan(what.y);
  expect(due.x).toBeGreaterThan(what.x + what.width);
  expect(await pageWidth(page)).toBeLessThanOrEqual(PHONE.width);
});

/** The bar's controls, and the page's boxes and buttons, under 44 px tall. */
const shorterThanAFinger = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLElement>(
        "header button, nav a, main button, main a, main input:not([type=checkbox]):not([type=radio]), main select",
      ),
    ]
      .filter((control) => control.getBoundingClientRect().width > 0)
      .filter((control) => control.getBoundingClientRect().height < 44)
      .map((control) => {
        const name = control.innerText.trim() === "" ? control.getAttribute("aria-label") : control.innerText;
        const height = Math.round(control.getBoundingClientRect().height);
        return `${control.tagName} "${(name ?? "").trim().slice(0, 30)}" ${String(height)} px`;
      }),
  );

// The bar's Menu, Search and Mine were 32 px tall, and the settings' boxes and buttons 32 to 36: a desk's density. On a
// phone the tab bar stands for the bar, and the page's head carries the search.
test("gives the bar's controls, and a page's boxes and buttons, a finger's height", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, { "GET /api/tasks": json(TASKS) });
  await page.goto("/settings/booking");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await shorterThanAFinger(page)).toEqual([]);
  await expect(page.getByRole("banner")).toBeHidden();
  await expect(page.getByRole("navigation", { name: opsCopy.shell.title })).toBeVisible();
  // The title stops short of the search beside it.
  const title = await page.getByRole("heading", { level: 1 }).boundingBox();
  const search = await page.getByRole("main").getByRole("button", { name: opsCopy.shell.search }).boundingBox();
  if (title === null || search === null) throw new Error("the head is not drawn");
  expect(title.x + title.width).toBeLessThanOrEqual(search.x);
});

// A flow's rows are close together: a fall-off is one button, and a path's name reaches past its bar.
test("gives every button of a flow a finger's height, its paths folded and open", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await answer(page, { "GET /api/flows/{id}": json({ flow: AFTER_THE_DEMO }) });
  await page.goto("/settings/flows/after");
  const folds = page.locator("button[data-fold]");
  await expect(folds.first()).toBeVisible();
  expect(await shorterThanAFinger(page)).toEqual([]);
  for (const fold of await folds.all()) await fold.click();
  await expect(page.locator("[data-step^='folded:']").first()).toBeVisible();
  expect(await shorterThanAFinger(page)).toEqual([]);
});

// Its name was "Account" over the initials it shows, so a voice could not ask for what is on the screen.
test("names the account's button from the initials it shows", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto("/");
  const account = page.getByRole("button", { name: /, your account$/ });
  const initials = (await account.innerText()).trim();
  await expect(account).toHaveAccessibleName(opsCopy.shell.account.label(initials));
});

const ANIL = json({
  signed_in_as: "anil.verma@maneman.in",
  sign_out: "/cdn-cgi/access/logout",
  staff: { enforced: false, listed: false, roles: [], may_call: Object.keys(ROUTE_NEEDS) },
  cities: ["Gurgaon"],
  every_city: true,
});

test("heads the account's sheet by the person's name, their e-mail once beneath", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await answer(page, { "GET /api/whoami": ANIL });
  await page.goto("/");
  await page.getByRole("button", { name: /, your account$/ }).click();
  const sheet = page.getByRole("dialog", { name: "Anil Verma", exact: true });
  await expect(sheet.getByRole("heading", { name: "Anil Verma", exact: true })).toBeVisible();
  await expect(sheet.getByText("anil.verma@maneman.in")).toHaveCount(1);
});

// More stopped at Settings: the person signed in, the theme and the way out were only behind the initials at the top.
test("ends More with the person signed in, every theme in sight, and the way out", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await answer(page, { "GET /api/whoami": ANIL });
  let signedOut = false;
  await page.route("**/cdn-cgi/access/logout", (route) => {
    signedOut = true;
    return route.fulfill({ body: "" });
  });
  await page.goto("/more");
  const you = page.getByRole("region", { name: opsCopy.shell.account.you });
  await expect(you).toContainText("Anil Verma");
  await expect(you).toContainText("anil.verma@maneman.in");
  const themes = you.getByRole("group", { name: opsCopy.shell.account.theme });
  await expect(themes.getByRole("button")).toHaveCount(3);
  await themes.getByRole("button", { name: opsCopy.shell.account.themes.dark }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await axeViolations(page)).toEqual([]);
  await you.getByRole("button", { name: opsCopy.shell.account.signOut }).click();
  await expect.poll(() => signedOut).toBe(true);
});

// Money has more tabs than a phone is wide, and the page open is one of the last.
test("keeps a row of tabs on one line, the page open in sight and the rest a scroll away", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto("/partner-commission");
  const money = page.getByRole("main").getByRole("navigation", { name: opsCopy.shell.nav.money });
  await expect(money.locator('[aria-current="page"]')).toBeInViewport({ ratio: 1 });
  const tabs = await money.getByRole("link").all();
  const tops = await Promise.all(tabs.map((tab) => tab.evaluate((link) => link.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  for (const tab of tabs) {
    await tab.focus();
    await expect(tab).toBeInViewport({ ratio: 1 });
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(PHONE.width);
});

// The lot's box ran past the screen's edge, and a partner's link past its panel's.
test("keeps a long choice and a long link inside the screen", async ({ page }) => {
  await page.setViewportSize(PHONE);
  const lot = { id: "lot-1", lot_code: "SUPPLIER-LOT-2026-09-21-0004417", consumable_code: "hs-1" };
  await answer(page, {
    "GET /api/recalls": json({
      recalls: [],
      lots: [{ ...lot, name: "Essential 8x10, natural wave, 1B with 20% grey" }],
    }),
  });
  await page.goto("/quality");
  // The lot is chosen in the drawer Start a recall opens, which a phone fills.
  await page.getByRole("button", { name: quality.raise }).click();
  const raising = page.getByRole("dialog", { name: quality.raise });
  const right = (element: Element) => element.getBoundingClientRect().right;
  expect(await raising.getByLabel(quality.lot).evaluate(right)).toBeLessThanOrEqual(PHONE.width);
  await page.keyboard.press("Escape");

  const partner = {
    id: "7b0c8e3a-4d5f-4a6b-8c7d-2e3f4a5b6c7d",
    name: "Looks Salon, Sector 29",
    code: "LSK7P2QXLSK7P2QXLSK7P2QX",
    friend_visits: 2,
    valid_days: 180,
    commission: 150000,
    paused_at: null,
    opens: 0,
    referred: 0,
    fitted: 0,
    earned: 0,
    owed: 0,
    discount_code: null,
  };
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, {
    "GET /api/referrals/held": json(HELD),
    "GET /api/referrers": json(REFERRERS),
    "GET /api/referral-channels": json({
      channels: [partner],
      limits: { max_visits: 12, min_days: 30, max_days: 1095, max_commission: 5000000 },
    }),
  });
  await page.goto("/settings/partners");
  await page.getByRole("button", { name: partners.open(partner.name) }).click();
  const link = page.getByRole("dialog", { name: partner.name }).getByRole("link", { name: new RegExp(partner.code) });
  expect(await link.evaluate(right)).toBeLessThanOrEqual(PHONE.width);
  expect(await pageWidth(page)).toBeLessThanOrEqual(PHONE.width);
});

test("keeps each of a client's hair profile values whole, and its Change, inside the profile", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await openClient(page, `/clients/${CLIENT.id}/pieces`, { [READ_HAIR_PROFILE]: json(HAIR_PROFILE) });
  const profile = page.getByRole("region", { name: opsCopy.clients.profile.title });
  const changes = profile.getByRole("button", { name: new RegExp(`^${EDITING.change} `) });
  await expect(changes.first()).toBeVisible();
  const edge = await profile.evaluate((region) => region.getBoundingClientRect().right);
  // Each row's value is what its Change is described by. Change is an icon with no words to cut, and a finger's reach
  // around it that is not drawn.
  const past = await changes.evaluateAll(
    (buttons, right) =>
      buttons
        .flatMap((button) => [button, document.getElementById(button.getAttribute("aria-describedby") ?? "")])
        .filter((each) => each !== null)
        .filter(
          (each) =>
            each.getBoundingClientRect().right > right ||
            (each.tagName !== "BUTTON" && each.scrollWidth > each.clientWidth + 1),
        )
        .map((each) => each.textContent),
    edge,
  );
  expect(past).toEqual([]);
});

// Settings opened on its first page, under two rows of tabs (docs/decisions/0374-the-consoles-phone-screens.md).
test("opens Settings on its groups, each naming its pages, and comes back to them from a page", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto("/more");
  await page.getByRole("main").getByRole("link", { name: opsCopy.shell.settings }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(opsCopy.shell.settings);
  const business = page.getByRole("main").getByRole("link", { name: new RegExp(`^${settingsGroupNames.business}`) });
  await expect(business).toContainText(settingsPageNames.areas);
  expect(await pageWidth(page)).toBeLessThanOrEqual(PHONE.width);
  expect(await axeViolations(page)).toEqual([]);

  await business.click();
  await expect(page).toHaveURL(/\/settings\/cities$/);
  await page.getByRole("link", { name: opsCopy.shell.settings, exact: true }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await page.getByRole("main").getByRole("link", { name: opsCopy.shell.more, exact: true }).click();
  await expect(page).toHaveURL(/\/more$/);
});

test("opens Settings on its first page at a desk, one whose sign-in could not be read too", async ({ page }) => {
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/settings\/cities$/);
  await answer(page, { "GET /api/whoami": fails(503, "unavailable") });
  await page.goto("/settings");
  await expect(page.getByRole("heading", { level: 1, name: settingsPageNames.cities })).toBeVisible();
});

// A page's one button had a line of its own under the title.
test("stands a page's one button on its title's row, beside the search", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, { "GET /api/tasks": json(TASKS) });
  await page.goto("/tasks");
  const main = page.getByRole("main");
  const add = await main.getByRole("button", { name: opsCopy.tasks.write.open }).boundingBox();
  const search = await main.getByRole("button", { name: opsCopy.shell.search }).boundingBox();
  if (add === null || search === null) throw new Error("the head is not drawn");
  expect(add.y + add.height / 2).toBeCloseTo(search.y + search.height / 2, 0);
  expect(add.x + add.width).toBeLessThanOrEqual(search.x);
  // The button beside it makes the title no smaller, on a narrower phone too.
  const title = page.getByRole("heading", { level: 1, name: opsCopy.tasks.title });
  const words = title.locator("> span");
  await expect(words).toHaveCSS("font-size", "28px");
  await page.setViewportSize({ width: 360, height: 700 });
  await expect(words).toHaveCSS("font-size", "28px");
});

test("keeps a page's title on one line beside its button at text a third larger", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await openTechnicians(page);
  const title = page.getByRole("heading", { level: 1, name: opsCopy.technicians.title });
  await expect(page.getByRole("main").getByRole("button", { name: opsCopy.technicians.add.open })).toBeVisible();
  const lines = () =>
    title.locator("> span").evaluate((drawn) => {
      const words = document.createRange();
      words.selectNodeContents(drawn);
      return new Set([...words.getClientRects()].map(({ top }) => Math.round(top / 8))).size;
    });
  // Every width between, as a scroll bar takes its own from the line on some machines and not on others.
  const broken: number[] = [];
  for (let width = PHONE.width; width >= 300; width -= 5) {
    await page.setViewportSize({ width, height: 650 });
    if ((await lines()) !== 1) broken.push(width);
  }
  expect(broken).toEqual([]);
});

test("keeps the line under a title clear of the page's button at larger text", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.clock.setFixedTime(LEADS_READ_AT);
  await answer(page, { "POST /api/leads/find": json(leadsFound(OPEN_LEADS)) });
  await page.goto("/leads");
  const add = page.getByRole("main").getByRole("button", { name: foundUs.call.open, exact: true });
  await expect(add).toBeVisible();
  const covered: string[] = [];
  for (const text of [100, 130])
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 650 });
      const over = await add.evaluate((button, size) => {
        document.documentElement.style.fontSize = `${String(size)}%`;
        const own = button.getBoundingClientRect();
        const words = document.createRange();
        words.selectNodeContents(document.querySelector("h1")?.parentElement ?? document.body);
        return [...words.getClientRects()].some(
          (line) => line.left < own.right && line.right > own.left && line.top < own.bottom && line.bottom > own.top,
        );
      }, text);
      if (over) covered.push(`${String(width)} px, text at ${String(text)}%`);
    }
  expect(covered).toEqual([]);
});

// At 390 px a record's one button may take a line of its own; a Settings page's, whose arrow back is narrow, does not.
test("keeps a Settings page's one button on its title's line at text a third larger, read or not", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await answer(page, { "GET /api/discount-codes": json(DISCOUNT_CODES) });
  let letGo: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  await page.route("**/api/discount-codes", async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto("/settings/discount-codes");
  const add = page.getByRole("main").getByRole("button", { name: settings.discountCodes.make });
  // Both in one look, as the button is drawn anew once the codes have come.
  const head = (text: number) =>
    add.evaluate((button, size) => {
      document.documentElement.style.fontSize = `${String(size)}%`;
      const place = (element: Element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return { x, y, width, height };
      };
      const title = document.querySelector("h1");
      if (title === null) throw new Error("the head is not drawn");
      return { title: place(title), add: place(button) };
    }, text);
  await expect(add).toHaveAttribute("aria-disabled", "true");
  // A face that lands between the two looks would move what it draws.
  await page.evaluate(() => document.fonts.ready);
  const waiting = await head(130);
  letGo();
  await expect(add).not.toHaveAttribute("aria-disabled", "true");
  const come = await head(130);
  expect(come.add.y).toBeLessThan(come.title.y + come.title.height);
  expect(come).toEqual(waiting);
  await head(100);

  // Nor does its title break inside a word there, or on the narrowest phone.
  const broken: string[] = [];
  for (let width = 390; width >= 320; width -= 5) {
    await page.setViewportSize({ width, height: 650 });
    const words = await page.getByRole("heading", { level: 1 }).evaluate((heading) => {
      const found: string[] = [];
      const texts = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
      for (let node = texts.nextNode(); node !== null; node = texts.nextNode())
        for (const { 0: word, index } of (node.textContent ?? "").matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(node, index);
          range.setEnd(node, index + word.length);
          if (new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1) found.push(word);
        }
      return found;
    });
    broken.push(...words.map((word) => `${word} at ${String(width)}`));
  }
  expect(broken).toEqual([]);
});

// Each visit was a card, a value to a line under its column's name.
test("reads a client's visits as a list's rows, how each stands at its end", async ({ page }) => {
  await page.setViewportSize(PHONE);
  const code = { code: "WEDDNG25", amount_off: 50_000, given_by: "technician" as const };
  const upcoming = RECORD.visits.upcoming.map((each) => ({ ...each, price_open: true, discount_code: code }));
  await openClient(page, `/clients/${CLIENT.id}/visits`, {
    [READ_RECORD]: json({
      ...RECORD,
      visits: { ...RECORD.visits, upcoming },
    } satisfies OpsReply<"/api/clients/{id}">),
  });
  const visits = page.getByRole("region", { name: opsCopy.clients.visits.title });
  await expect(visits.getByText(/WEDDNG25/)).toBeVisible();
  const done = visits.getByRole("listitem").filter({ hasText: opsCopy.clients.visits.outcomes.done }).first();
  const badge = await done.getByText(opsCopy.clients.visits.outcomes.done, { exact: true }).boundingBox();
  const row = await done.boundingBox();
  if (badge === null || row === null) throw new Error("the visit is not drawn");
  expect(badge.x).toBeGreaterThan(row.x + row.width / 2);
  await expect(visits.getByRole("table")).toHaveCount(0);
  expect(await pageWidth(page)).toBeLessThanOrEqual(PHONE.width);
  expect(await axeViolations(page)).toEqual([]);
});

// Crossing from a phone's rows to a desk's table drew each row anew, and the form it had opened went with it. The two
// ordered its buttons differently too.
test("keeps a visit's form open, what was typed in it and its buttons' order, as the phone is turned", async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  const upcoming = RECORD.visits.upcoming.map((each) => ({ ...each, price_open: true }));
  await openClient(page, `/clients/${CLIENT.id}/visits`, {
    [READ_RECORD]: json({
      ...RECORD,
      visits: { ...RECORD.visits, upcoming },
    } satisfies OpsReply<"/api/clients/{id}">),
  });
  const { code } = opsCopy.clients.visits;
  const visits = page.getByRole("region", { name: opsCopy.clients.visits.title });
  const steps = () =>
    visits.locator("a[aria-label], button[aria-label]").evaluateAll((all) => all.map((each) => each.ariaLabel));
  await expect(
    visits.getByText(`${opsCopy.clients.visits.stages.booked} · ${opsCopy.clients.visits.prepaid}`),
  ).toBeVisible();
  const onAPhone = await steps();
  await page.getByRole("button", { name: /^Enter a discount code/ }).click();
  const box = page.getByRole("dialog").getByLabel(code.label);
  await box.fill("WEDDNG25");
  await page.setViewportSize({ width: PHONE.height, height: PHONE.width });
  await expect(page.getByRole("table").first()).toBeAttached();
  await expect(box).toHaveValue("WEDDNG25");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await steps()).toEqual(onAPhone);
});

test("stands Book a visit's times four to a row on a 360 px phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await openVisits(page);
  await page.getByRole("button", { name: opsCopy.clients.visits.book.open }).click();
  const time = panel(page).getByRole("radio", { name: "12:00 pm", exact: true });
  await expect(time).toBeVisible();
  const columns = await time.evaluate((radio) => {
    const grid = radio.closest("label")?.parentElement;
    return grid ? getComputedStyle(grid).gridTemplateColumns.split(" ").length : 0;
  });
  expect(columns).toBe(4);
});
