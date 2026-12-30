// The ops console's frame (docs/decisions/0026-hosts-and-surfaces.md, 0208-the-console-redesigned.md): served as the
// mm-ops Worker serves it, under its own policy, on the ops surface's host. Cloudflare Access guards that host in
// staging and production; locally the stub provider lets everyone through as ops@localhost (ADR 0031).

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, DISCOUNT_CODES, fails, json, SETTINGS, TASKS, TASKS_READ_ON, TECHNICIANS } from "./fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { settings as settingsCopy } from "../../apps/ops/src/content/settings.ts";
import { stock as stockCopy } from "../../apps/ops/src/content/stock.ts";
import { rolesOf } from "./fixtures/whoami.ts";

const VIEWS_SETTINGS = rolesOf([{ department: "admin", level: "view", geography: "national", place: null }]);

/**
 * Who is signed in when Access stands in front, with the routes their calls go ahead on. Each holds Settings' pages at
 * View, so a page of rules opens where its read goes ahead.
 */
const signedIn = (who: string, listed: boolean, mayCall: readonly string[]) =>
  json({
    signed_in_as: who,
    sign_out: "/cdn-cgi/access/logout",
    staff: { enforced: true, listed, roles: VIEWS_SETTINGS, may_call: mayCall },
    cities: [],
    every_city: true,
  });

const ONLY_SIGNED_IN = ["GET /api/health", "GET /api/whoami"];

const navigation = (page: Page) => page.getByRole("navigation", { name: opsCopy.shell.title });
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });

/** Today, named where the page sits: its title is a sentence on the day. */
const onToday = (page: Page) =>
  page
    .getByRole("banner")
    .getByRole("navigation", { name: opsCopy.shell.crumbs })
    .getByText(opsCopy.shell.nav.today, { exact: true });

async function expectNames(links: Locator, names: readonly string[]): Promise<void> {
  await expect(links).toHaveCount(names.length);
  for (const [index, name] of names.entries()) {
    await expect(links.nth(index)).toHaveAccessibleName(name);
  }
}

test("opens on Today, the work an entry a job by kind, Settings last, and what waits in each", async ({ page }) => {
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, {
    "GET /api/tasks": json(TASKS),
    "GET /api/message-alerts": json({ rings: false, priority: [], waiting: 3, urgent: true, push_key: null }),
  });
  await page.goto("/");
  await expect(onToday(page)).toBeVisible();
  await expect(page).toHaveURL(/\/today$/);
  const { nav, settings, waiting, chatsWaiting } = opsCopy.shell;
  await expectNames(navigation(page).getByRole("link"), [
    nav.today,
    waiting(nav.tasks, 8, true),
    nav.dispatch,
    chatsWaiting(nav.messages, 3, true),
    nav.leads,
    nav.clients,
    nav.technicians,
    nav.inventory,
    waiting(nav.requests, 2, true),
    nav.calls,
    waiting(nav.money, 2, true),
    waiting(nav.growth, 2, true),
    nav.reports,
    settings,
  ]);
  await expect(navigation(page).getByRole("link", { name: nav.today })).toHaveAttribute("aria-current", "page");
});

test("shows a person only the pages their access opens, and opens on the first of them", async ({ page }) => {
  await answer(page, {
    "GET /api/whoami": signedIn("money@maneman.in", true, [
      ...ONLY_SIGNED_IN,
      "GET /api/no-shows",
      "GET /api/services",
    ]),
  });
  await page.goto("/");
  await expect(page).toHaveURL(/\/payments$/);
  await expect(heading(page, opsCopy.shell.sections.payments)).toBeVisible();
  await expectNames(navigation(page).getByRole("link"), ["Money", "Settings"]);

  await page.goto("/waitlist");
  await expect(heading(page, opsCopy.shell.sections.waitlist)).toBeVisible();
  await expect(page.getByText(opsCopy.shell.closed)).toBeVisible();
});

// Settings showed every tab to everyone; a page a person may not open is now not there at all.
test("lists in Settings only the pages a person may open, a group with none left out", async ({ page }) => {
  await answer(page, {
    "GET /api/whoami": signedIn("care@maneman.in", true, [...ONLY_SIGNED_IN, "GET /api/care-team"]),
    "GET /api/care-team": json({ team: [], me: null }),
  });
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/settings\/care-team$/);
  // Settings' groups beneath it in the navigation, and the open group's pages a tab each, as the redesign draws them.
  const groups = page.getByRole("list", { name: opsCopy.shell.settings });
  await expectNames(groups.getByRole("link"), [opsCopy.settingsGroupNames.care]);
  await expectNames(page.getByRole("navigation", { name: opsCopy.settingsGroupNames.care }).getByRole("link"), [
    "Care team",
  ]);
});

// A person who could only look at a rule saw it in a box they could not type in.
test("shows a person who may only look each rule's value, with no box", async ({ page }) => {
  await answer(page, {
    "GET /api/whoami": signedIn("viewer@maneman.in", true, [...ONLY_SIGNED_IN, "GET /api/settings"]),
    "GET /api/settings": json(SETTINGS),
  });
  await page.goto("/settings/field");
  const main = page.getByRole("main");
  await expect(main.getByText("200 metres").first()).toBeVisible();
  await expect(main.getByText(settingsCopy.rules.viewOnly, { exact: true })).toBeVisible();
  await expect(main.getByRole("spinbutton")).toHaveCount(0);
  await expect(main.getByRole("textbox")).toHaveCount(0);
  await expect(main.getByRole("button", { name: opsCopy.review.next })).toHaveCount(0);
});

// A person who could only look at the discount codes saw an empty column where the actions go.
test("gives a person who may only look at the discount codes no column of actions, nor any in a record", async ({
  page,
}) => {
  await answer(page, {
    "GET /api/whoami": signedIn("viewer@maneman.in", true, [...ONLY_SIGNED_IN, "GET /api/discount-codes"]),
    "GET /api/discount-codes": json(DISCOUNT_CODES),
  });
  await page.goto("/settings/discount-codes");
  const table = page.getByRole("main").getByRole("table").first();
  await expect(table.getByRole("row").first().getByRole("columnheader")).toHaveCount(10);
  // A row's one button is its name, which opens its record.
  const [first] = DISCOUNT_CODES.codes;
  await table.getByRole("button", { name: settingsCopy.discountCodes.open(first?.code ?? "") }).click();
  const record = page.getByRole("dialog", { name: first?.code ?? "" });
  await expect(record).toBeVisible();
  // Nothing to press in it but the way out.
  await expect(record.getByRole("button")).toHaveCount(1);
  await expect(record.getByRole("button", { name: opsCopy.CLOSE })).toBeVisible();
});

test("opens each page that moved at its new address", async ({ page }) => {
  for (const [old, now, title] of [
    ["/areas", /\/waitlist$/, opsCopy.shell.sections.waitlist],
    ["/service-area", /\/settings\/areas$/, opsCopy.settingsPageNames.areas],
    ["/prices", /\/settings\/services$/, opsCopy.settingsPageNames.services],
    ["/staff", /\/settings\/staff$/, opsCopy.settingsPageNames.staff],
  ] as const) {
    await page.goto(old);
    await expect(heading(page, title)).toBeVisible();
    await expect(page).toHaveURL(now);
  }
});

// Changing page dropped the focus to the page, and nothing led past the navigation.
test("moves the keyboard to a new page’s heading, and offers a way past the navigation", async ({ page }) => {
  await page.goto("/waitlist");
  await expect(heading(page, opsCopy.shell.sections.waitlist)).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: opsCopy.shell.skip })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();

  await navigation(page).getByRole("link", { name: opsCopy.shell.nav.reports }).click();
  await expect(heading(page, opsCopy.shell.sections["care-numbers"])).toBeFocused();
  await page.goBack();
  await expect(heading(page, opsCopy.shell.sections.waitlist)).toBeFocused();
});

// Every page was titled "Mane Man Ops" (WCAG 2.4.2).
test("titles each page by what it is, and says where it sits", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Today · Mane Man Ops");
  const crumbs = page.getByRole("banner").getByRole("navigation", { name: opsCopy.shell.crumbs });
  await expect(crumbs.getByRole("listitem")).toHaveText([opsCopy.shell.nav.today]);
  await page.goto("/counts");
  await expect(page).toHaveTitle("Counts · Mane Man Ops");
  await expect(crumbs.getByRole("listitem")).toHaveText([opsCopy.shell.nav.inventory, opsCopy.shell.sections.counts]);
  await page.goto("/settings/prices");
  await expect(page).toHaveTitle("Services and fees · Settings · Mane Man Ops");
});

test("names the page and the one above it whole in the bar, at the narrowest desk", async ({ page }) => {
  await answer(page, { "GET /api/tasks": json(TASKS) });
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto("/settings/booking");
  await expect(page.getByRole("banner").getByRole("button", { name: opsCopy.shell.mine.label(0) })).toBeVisible();
  const crumbs = page.getByRole("banner").getByRole("navigation", { name: opsCopy.shell.crumbs });
  const last = crumbs.getByRole("listitem").last();
  await expect(last).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  expect(await last.evaluate((name) => name.scrollWidth - name.clientWidth)).toBe(0);
});

test("keeps the search and the city where they stand as the tasks come", async ({ page }) => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  await answer(page, {
    "GET /api/tasks": async (route) => {
      await held;
      return json(TASKS)(route);
    },
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/today");
  const bar = page.getByRole("banner");
  const [search, city] = [bar.getByRole("combobox"), bar.getByRole("button", { name: opsCopy.tables.allCities })];
  await expect(city).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const placed = async () => [await search.boundingBox(), await city.boundingBox()];
  const waiting = await placed();
  expect(waiting).not.toContain(null);
  release();
  await expect(bar.getByRole("button", { name: opsCopy.shell.mine.label(0) })).toBeVisible();
  expect(await placed()).toEqual(waiting);
});

test("draws the menu's scroll bar thin, in the menu's own colour", async ({ page }) => {
  await page.goto("/stock");
  const entries = navigation(page).getByRole("list").first();
  await expect(entries).toHaveCSS("scrollbar-width", "thin");
  await expect(entries).toHaveCSS("scrollbar-color", "rgb(51, 67, 95) rgba(0, 0, 0, 0)");
});

test("says who is signed in, at the navigation's foot and in the account's panel", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: opsCopy.shell.account.named("") }).click();
  await expect(navigation(page)).toContainText("ops@localhost");
  // No Access stands in front of a laptop, so there is no session to leave.
  await expect(navigation(page).getByRole("link", { name: opsCopy.shell.account.signOut })).toHaveCount(0);
});

test("signs out through Access, where Access stands in front", async ({ page }) => {
  await answer(page, { "GET /api/whoami": signedIn("aditya.kumar@maneman.in", true, ONLY_SIGNED_IN) });
  await page.goto("/");
  const account = page.getByRole("button", { name: opsCopy.shell.account.named("Aditya Kumar") });
  await expect(account).toHaveText("AKAditya Kumaraditya.kumar@maneman.in");
  await account.click();
  await expect(navigation(page).getByRole("link", { name: opsCopy.shell.account.signOut })).toHaveAttribute(
    "href",
    "/cdn-cgi/access/logout",
  );
});

test("draws the frame at its approved weights and widths at a desk", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/stock");
  const menu = navigation(page);
  await expect(menu.locator("li > span").nth(1)).toHaveCSS("font-weight", "600");
  await expect(menu.getByRole("link", { name: opsCopy.shell.sections.stock, exact: true })).toHaveCSS(
    "font-weight",
    "600",
  );
  const bar = page.getByRole("banner");
  const crumbs = bar.getByRole("navigation", { name: opsCopy.shell.crumbs });
  await expect(crumbs.getByRole("listitem").last()).toHaveCSS("font-weight", "500");
  // Each menu is as wide as its button, where its words fit.
  for (const [button, width] of [
    [bar.getByRole("button", { name: opsCopy.tables.allCities }), 152],
    [menu.locator("button[aria-expanded]").last(), 212],
  ] as const) {
    await button.click();
    const panel = page.locator("[popover]:popover-open:not([data-leaving])");
    await expect.poll(async () => (await panel.boundingBox())?.width).toBe(width);
    expect((await button.boundingBox())?.width).toBe(width);
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
  }
});

test("draws a phone's head at its approved sizes, its search edged in forced colours", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/stock");
  await expect(heading(page, opsCopy.shell.sections.stock).locator("> span")).toHaveCSS("font-size", "24px");
  const icon = page.getByRole("main").getByRole("button", { name: stockCopy.upload.title });
  await expect.poll(async () => await icon.boundingBox()).toMatchObject({ width: 48, height: 48 });
  await page.emulateMedia({ forcedColors: "active" });
  const search = page.getByRole("button", { name: opsCopy.shell.search });
  await expect(search).toHaveCSS("border-top-width", "1px");
  await expect(search).not.toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
});

test("keeps a long address inside the account's sheet, at twice the text on the narrowest phone", async ({ page }) => {
  const who = "venkatanarasimha.raghunathan@maneman.in";
  await answer(page, { "GET /api/whoami": signedIn(who, true, ONLY_SIGNED_IN) });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: opsCopy.shell.account.label("VR") }).click();
  const sheet = page.getByRole("dialog", { name: "Venkatanarasimha Raghunathan" });
  await expect(sheet.getByText(who)).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  const past = await sheet.evaluate((dialog: HTMLElement) =>
    [dialog, ...dialog.querySelectorAll<HTMLElement>("*")]
      .filter((part) => part.scrollWidth > part.clientWidth + 1 && getComputedStyle(part).overflowX !== "visible")
      .map((part) => part.textContent),
  );
  expect(past).toEqual([]);
});

test("keeps the theme chosen, and draws the console dark", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: opsCopy.shell.account.named("") }).click();
  await page.getByRole("button", { name: opsCopy.shell.account.themes.dark }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const ground = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  // The dark page (apps/ops/src/styles/tokens.css, --console-dark-ground).
  expect(ground).toBe("rgb(15, 22, 34)");
});

test("folds the navigation to its icons, and keeps it folded", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: opsCopy.shell.fold }).click();
  await expect(navigation(page)).toHaveAttribute("data-folded", "true");
  await page.reload();
  await expect(navigation(page)).toHaveAttribute("data-folded", "true");
  // Folded, each entry is still named for a screen reader.
  await expect(navigation(page).getByRole("link", { name: opsCopy.shell.nav.dispatch })).toBeVisible();
});

test("tells a person the enforced Staff list does not name that the console is closed to them", async ({ page }) => {
  await answer(page, { "GET /api/whoami": signedIn("new.joiner@maneman.in", false, ONLY_SIGNED_IN) });
  await page.goto("/waitlist");
  await expect(page.getByRole("status").filter({ hasText: "You’re not on the Staff list" })).toBeVisible();
  await expect(navigation(page).getByRole("link")).toHaveCount(0);
  await expect(page.getByText("Your access does not reach this page.")).toHaveCount(0);
});

// A spent Access session sent every call to Access's login page, and the console said "You are offline".
test("says the sign-in has run out when Access turns a call away, and offers the reload that signs in", async ({
  page,
}) => {
  await page.route("**/api/waitlist", (route) =>
    route.fulfill({ status: 302, headers: { Location: "https://maneman.cloudflareaccess.com/cdn-cgi/access/login" } }),
  );
  await page.goto("/waitlist");
  const lapsed = page.getByRole("alert").filter({ hasText: "Your session has expired" });
  await expect(lapsed).toBeVisible();
  await expect(page.getByRole("button", { name: opsCopy.shell.reload })).toBeVisible();
  await expect(page.getByText("You are offline")).toHaveCount(0);
});

// A Ctrl-click was swallowed, so a page could not be opened in a tab of its own.
test("leaves a click that asks for a new tab to the browser", async ({ page, context }) => {
  await page.goto("/");
  // Settled on /today first: the console opens before whoami answers, and is drawn again once / becomes /today, so a
  // click before then can land on a link that is being replaced.
  await expect(onToday(page)).toBeVisible();
  await expect(page).toHaveURL(/\/today$/);
  // A click that lands as the navigation is drawn again opens nothing, so it is pressed again until a tab opens.
  let tab: Page | undefined;
  await expect(async () => {
    const opened = context.waitForEvent("page", { timeout: 5_000 });
    await navigation(page)
      .getByRole("link", { name: opsCopy.shell.nav.growth })
      .click({ modifiers: ["ControlOrMeta"] });
    tab = await opened;
  }).toPass();
  // Growth opens on its first page, Marketing. The tab opens on about:blank before it loads the link. Its address is
  // what the browser was asked for; waiting for its whole page to load as well timed out on a busy runner with the
  // address already right.
  await tab?.waitForURL(/\/marketing$/, { waitUntil: "commit" });
  await expect(onToday(page)).toBeVisible();
  await expect(page).toHaveURL(/\/today$/);
});

test("serves its policy: its own origin only, its own camera, no payment, and noindex", async ({ page }) => {
  const response = await page.goto("/");
  const headers = response?.headers() ?? {};
  expect(headers["content-security-policy"]).toContain("default-src 'none'");
  expect(headers["content-security-policy"]).toContain("connect-src 'self'");
  expect(headers["content-security-policy"]).toContain("frame-src 'none'");
  expect(headers["permissions-policy"]).toContain("camera=(self)");
  expect(headers["permissions-policy"]).toContain("payment=()");
  expect(headers["x-robots-tag"]).toBe("noindex, nofollow");
});

test("answers any page path with the console, as a single-page app", async ({ page }) => {
  const response = await page.goto("/waitlist");
  expect(response?.status()).toBe(200);
  await expect(heading(page, opsCopy.shell.sections.waitlist)).toBeVisible();
});

test("reaches mm-api as the ops surface, on its own host", async ({ page }) => {
  await page.goto("/");
  const statuses = await page.evaluate(async () => {
    const [health, board, me] = await Promise.all(
      ["/api/health", "/api/dispatch", "/api/me"].map((path) => fetch(path)),
    );
    return { health: health?.status, board: board?.status, me: me?.status };
  });
  // /api/me belongs to the client surface, so it does not exist on this host.
  expect(statuses).toEqual({ health: 200, board: 200, me: 404 });
});

// Each page drew its own frame, so every move drew the navigation again.
test("moves between pages without a reload, keeping its frame, and back", async ({ page }) => {
  await page.goto("/");
  await expect(onToday(page)).toBeVisible();
  await navigation(page).evaluate((nav) => {
    nav.dataset.drawn = "once";
  });
  // Growth opens on its first page, Marketing.
  await navigation(page).getByRole("link", { name: opsCopy.shell.nav.growth }).click();
  await expect(heading(page, opsCopy.shell.sections.marketing)).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/marketing");
  await expect(navigation(page)).toHaveAttribute("data-drawn", "once");
  await page.goBack();
  await expect(onToday(page)).toBeVisible();
});

// Each page is a test of its own, so one that fails is named.
for (const path of [
  "/",
  "/referrals",
  "/waitlist",
  "/technician-pay",
  "/partner-commission",
  "/spend",
  "/settings/targets",
  "/settings/words",
  "/settings/field",
  "/messages",
  "/care-numbers",
  "/activity",
]) {
  test(`meets WCAG 2.2 AA on ${path}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    // The frame's heading stands from the first paint: axe reads the page once its calls have answered.
    await page.waitForLoadState("networkidle");
    expect(await axeViolations(page)).toEqual([]);
  });
}

// The dark theme's own colours, read by axe as the light theme's are.
for (const path of ["/", "/waitlist", "/settings/field", "/activity"]) {
  test(`meets WCAG 2.2 AA on ${path} in the dark theme`, async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("mm-ops-theme", "dark");
    });
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(await axeViolations(page)).toEqual([]);
  });
}

// Inventory's eight pages are one entry of the navigation, listed beneath it while it is open; a phone, which has no
// side navigation, has them as tabs at the head of each.
test("lists an entry's pages beneath it, marks the one open, and has Inventory's as tabs short of a wide desk", async ({
  page,
}) => {
  await answer(page, { "GET /api/tasks": json(TASKS) });
  await page.goto("/counts");
  const pages = navigation(page).getByRole("list", { name: opsCopy.shell.nav.inventory });
  await expect(pages.getByRole("link", { name: opsCopy.shell.sections.counts })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(pages.getByRole("link", { name: opsCopy.shell.sections.items })).toBeVisible();
  // The entry holds the page shown; the page's own line is the current page.
  await expect(navigation(page).getByRole("link", { name: opsCopy.shell.nav.inventory })).toHaveAttribute(
    "aria-current",
    "true",
  );
  const tabs = page.getByRole("main").getByRole("navigation", { name: opsCopy.shell.nav.inventory });
  await expect(tabs).toHaveCount(0);

  for (const size of [
    { width: 800, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    await expect(tabs.getByRole("link", { name: opsCopy.shell.sections.counts })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(tabs.getByRole("link", { name: opsCopy.shell.sections.items })).toBeVisible();
  }
});

// A section's pages are in the navigation beneath it, as the redesign draws them, and tabs only where it is folded.
test("lists a section's pages only in the navigation while it is open, and as tabs once it is folded", async ({
  page,
}) => {
  await answer(page, { "GET /api/tasks": json(TASKS) });
  await page.goto("/payments");
  const money = page.getByRole("main").getByRole("navigation", { name: opsCopy.shell.nav.money });
  await expect(money).toHaveCount(0);
  await expect(
    page
      .getByRole("list", { name: opsCopy.shell.nav.money })
      .getByRole("link", { name: opsCopy.shell.sections.payments }),
  ).toHaveAttribute("aria-current", "page");
  await page.goto("/counts");
  const inventory = page.getByRole("main").getByRole("navigation", { name: opsCopy.shell.nav.inventory });
  await expect(inventory).toHaveCount(0);
  await page.getByRole("button", { name: opsCopy.shell.fold }).click();
  await expect(inventory.getByRole("link", { name: opsCopy.shell.sections.counts })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const crumbs = page.getByRole("banner").getByRole("navigation", { name: opsCopy.shell.crumbs });
  await expect(crumbs.getByRole("link", { name: opsCopy.shell.nav.inventory })).toHaveAttribute("href", "/stock");
});

test("goes to a page by its name from anywhere, with / or the header's search", async ({ page }) => {
  // Where it goes is answered here, refused, so the page it opens reads nothing the other specs left behind.
  await answer(page, {
    "GET /api/tasks": json(TASKS),
    "GET /api/dispatch": fails(403, "access_required"),
    "GET /api/technicians": json(TECHNICIANS),
  });
  await page.goto("/tasks");
  await expect(heading(page, opsCopy.shell.sections.tasks)).toBeVisible();
  const search = page.getByRole("combobox", { name: opsCopy.shell.palette.label });
  await page.keyboard.press("/");
  await expect(search).toBeFocused();
  await page.keyboard.type("disp");
  await page.getByRole("option", { name: opsCopy.dispatch.title }).click();
  await expect(page).toHaveURL(/\/dispatch$/);
  await expect(page.getByRole("listbox")).toBeHidden();

  await search.fill("packages");
  await page.getByRole("option", { name: opsCopy.shell.palette.setting(opsCopy.settingsPageNames.packages) }).click();
  await expect(page).toHaveURL(/\/settings\/packages$/);
});

// Short of a laptop the search is a button that opens a sheet: "/" opens it, as it goes to the header's box at a desk.
test("opens the search with / short of a laptop, its box ready for words", async ({ page }) => {
  await answer(page, { "GET /api/tasks": json(TASKS) });
  await page.setViewportSize({ width: 900, height: 800 });
  await page.goto("/tasks");
  await expect(heading(page, opsCopy.shell.sections.tasks)).toBeVisible();
  await page.keyboard.press("/");
  await expect(page.getByRole("dialog", { name: opsCopy.shell.search })).toBeVisible();
  await expect(page.getByRole("combobox", { name: opsCopy.shell.palette.label })).toBeFocused();
});

// On a phone the hidden bar drew a search too, so "/" opened two sheets, one unseen, and closing the one seen left the
// page held behind the other.
test("opens one search with / on a phone, and closing it frees the page", async ({ page }) => {
  await answer(page, { "GET /api/tasks": json(TASKS) });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/tasks");
  await expect(heading(page, opsCopy.shell.sections.tasks)).toBeVisible();
  await page.keyboard.press("/");
  const sheet = page.getByRole("dialog", { name: opsCopy.shell.search });
  await expect(sheet).toBeVisible();
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  await sheet.getByRole("button", { name: opsCopy.CLOSE }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});

// Search found pages and clients only; arrow keys did nothing and Enter took the first alone.
test("finds a technician by name, and moves through what it found with the arrow keys", async ({ page }) => {
  await answer(page, { "GET /api/tasks": json(TASKS), "GET /api/technicians": json(TECHNICIANS) });
  await page.goto("/tasks");
  await expect(heading(page, opsCopy.shell.sections.tasks)).toBeVisible();
  const search = page.getByRole("combobox", { name: opsCopy.shell.palette.label });
  await search.fill("imran");
  const found = page.getByRole("group", { name: opsCopy.shell.palette.technicians });
  await expect(found.getByRole("option", { name: "Imran Qureshi", exact: true })).toBeVisible();
  // The first is marked from the start, so what Enter opens is always seen.
  await expect(found.getByRole("option", { name: "Imran Qureshi", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/technicians\/[0-9a-f-]{36}$/);
});
