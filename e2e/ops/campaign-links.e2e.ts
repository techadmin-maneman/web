// Campaign links in the shared table, on a phone and at a desk: a link's name opens its record beside the list, where
// it is copied, its QR code saved, and it is retired or, while nothing came through it, deleted, each asked once at the
// record's foot. Retire was asked in the row's cell of buttons, its question and an unlabelled icon squeezed beside
// Copy and the QR codes, and a retired link kept its QR buttons.

import type { Locator, Page, Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { answer, empty, fails, json, type Answers, type OpsReply } from "./fixtures.ts";
import { campaignLinks as copy } from "../../apps/ops/src/content/campaign-links.ts";
import { clients, shell } from "../../apps/ops/src/content.ts";
import { phoneWords } from "../../apps/ops/src/lib/phone.ts";
import { clientFilters } from "../../apps/ops/src/content/client-city.ts";
import { askedIn, CLOSE, deleting, tables } from "../../packages/ui/words.ts";
import { expectNoPanel, leavingOf } from "./panel-leaving.ts";
import { daysButton, expectDaysNarrow } from "./period.ts";
import { expectRowsAlike, expectTableFits, expectTotals } from "./table-fits.ts";

const GREEN_VALLEY = {
  id: "33333333-3333-4333-8333-333333333333",
  kind: "society",
  slug: "green-valley-towers",
  code: "GV2345",
  name: "Green Valley Towers",
  utm_source: "society",
  utm_medium: "offline",
  utm_campaign: "green-valley-towers-20260926",
  landing: "book",
  city: "Gurgaon",
  pincode: "122002",
  held_date: "2026-09-26",
  discount_code: "SOC20",
  short_link: "https://maneman.in/s/green-valley-towers",
  created_by: "growth@maneman.in",
  created_at: "2026-09-21T06:30:00.000Z",
  retired_at: null,
  spent: 500_000,
  touches: 12,
  people: 3,
  deletable: false,
} as const;

/** An offer made by mistake: nothing came through it and nothing was spent on it. */
const MISTAKE = {
  ...GREEN_VALLEY,
  id: "66666666-6666-4666-8666-666666666666",
  kind: "offer",
  slug: "test",
  code: "7Z4RXA",
  name: "test",
  utm_source: "google",
  utm_medium: "cpc",
  utm_campaign: "gurgaon-diwali-offer",
  landing: "book",
  pincode: null,
  held_date: null,
  discount_code: null,
  short_link: "https://maneman.in/o/test",
  spent: 0,
  touches: 0,
  people: 0,
  deletable: true,
} as const;

const LINKS = {
  links: [GREEN_VALLEY, MISTAKE],
  discount_codes: [
    { id: "44444444-4444-4444-8444-444444444444", code: "SOC20", kind: "percent", value: 20, expires_on: null },
  ],
  sources: ["google", "meta"],
  mediums: ["cpc", "offline"],
  cities: ["Gurgaon"],
  people: { referred: 2, neither: 4, everyone: 9 },
} satisfies OpsReply<"/api/campaign-links">;

const KARAN = "11111111-1111-4111-8111-111111111101";

/** The three people Green Valley Towers counts. */
const FROM_GREEN_VALLEY = {
  people: [
    {
      id: KARAN,
      name: "Karan Bedi",
      mobile: "+919876511101",
      city: "Gurgaon",
      stage: "lead",
      reached_at: "2026-09-20T06:30:00.000Z",
    },
    {
      id: "11111111-1111-4111-8111-111111111102",
      name: "Nitin Arora",
      mobile: "+919876511102",
      city: "Delhi",
      stage: "active",
      reached_at: "2026-09-14T06:30:00.000Z",
    },
    {
      id: "11111111-1111-4111-8111-111111111103",
      // Someone who wrote to us and has given no name, so their number names them.
      name: "",
      mobile: "+919876511103",
      city: null,
      stage: "lead",
      reached_at: "2026-09-13T06:30:00.000Z",
    },
  ],
} satisfies OpsReply<"/api/campaign-links/{id}/people">;

const REFERRED = {
  people: [
    {
      id: "11111111-1111-4111-8111-111111111104",
      name: "Manav Arora",
      mobile: "+919876511104",
      city: "Gurgaon",
      referrer: "client",
      referrer_name: "Rohit Malhotra",
      referrer_mobile: "+919876511106",
      reached_at: "2026-09-16T06:30:00.000Z",
    },
    {
      id: "11111111-1111-4111-8111-111111111105",
      name: "Ishaan Kapoor",
      mobile: "+919876511105",
      city: "Delhi",
      referrer: "partner",
      referrer_name: "Style Studio",
      referrer_mobile: null,
      reached_at: "2026-09-15T06:30:00.000Z",
    },
  ],
} satisfies OpsReply<"/api/campaign-links/people/referred">;

/** Four, as the figure says: a channel each, and none recorded of the last. */
const NEITHER = {
  people: (["organic_search", "whatsapp", "phone", null] as const).map((channel, nth) => ({
    id: `11111111-1111-4111-8111-11111111111${String(nth)}`,
    name: `Dev Anand ${"ABCD".charAt(nth)}`,
    mobile: `+91987651112${String(nth)}`,
    city: null,
    channel,
    reached_at: "2026-09-12T06:30:00.000Z",
  })),
} satisfies OpsReply<"/api/campaign-links/people/neither">;

const PEOPLE = {
  "GET /api/campaign-links/{id}/people": json(FROM_GREEN_VALLEY),
  "GET /api/campaign-links/people/referred": json(REFERRED),
  "GET /api/campaign-links/people/neither": json(NEITHER),
};

/** Clients, narrowed to Green Valley Towers: nobody listed, the link offered. */
const CLIENTS_OF_THE_LINK = {
  clients: [],
  counts: { all: 0, booked: 0, nothing_booked: 0, needs: 0 },
  next_cursor: null,
  cities: ["Gurgaon"],
  packages: [],
  care_people: [],
  links: [{ id: GREEN_VALLEY.id, name: GREEN_VALLEY.name }],
} satisfies OpsReply<"/api/clients">;

/** Someone who sees Growth everywhere and no clients. */
const GROWTH_ALONE = {
  signed_in_as: "neha@maneman.test",
  sign_out: null,
  staff: {
    enforced: true,
    listed: true,
    roles: [{ levels: { growth: "view" }, geography: "national", place: null }],
    may_call: ["GET /api/campaign-links", "GET /api/campaign-links/{id}/people"],
  },
  cities: ["Gurgaon"],
  every_city: true,
} satisfies OpsReply<"/api/whoami">;

async function open(page: Page, size: { width: number; height: number }, more: Answers = {}): Promise<void> {
  await page.setViewportSize(size);
  await answer(page, { "GET /api/campaign-links": json(LINKS), ...more });
  await page.goto("/campaign-links");
}

const record = (page: Page) => page.getByRole("dialog");

async function openRecord(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: copy.open(name) }).click();
  await expect(record(page).getByRole("heading", { name })).toBeVisible();
}

/** A figure of people, where the table draws it at this width. */
const figure = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true });

for (const size of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`opens as many people as a link's figure counts, each to their page, at ${String(size.width)}`, async ({
    page,
  }) => {
    await open(page, size, PEOPLE);
    await expect(page.getByRole("button", { name: copy.peopleFrom(0, MISTAKE.name) })).toHaveCount(0);
    await figure(page, copy.peopleFrom(3, GREEN_VALLEY.name)).click();
    const drawer = page.getByRole("dialog", { name: copy.peopleFrom(3, GREEN_VALLEY.name) });
    const people = drawer.getByRole("link");
    await expect(people).toHaveCount(3);
    await expect(people.first()).toHaveAttribute("href", `/clients/${KARAN}/timeline`);

    await drawer.getByRole("combobox", { name: copy.people.stage }).selectOption({ label: clients.stages.lead });
    await expect(people).toHaveCount(2);
    await drawer.getByRole("searchbox").fill("98765 11103");
    await expect(people).toHaveCount(1);
    await expect(people).toContainText(phoneWords("+919876511103"));

    await drawer.getByRole("button", { name: CLOSE }).click();
    await expect(drawer).toBeHidden();
    await expect(figure(page, copy.peopleFrom(3, GREEN_VALLEY.name))).toBeFocused();
  });
}

// Drawn a moment after the rows, the count beside the title moved them.
for (const size of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test.describe(`a panel closing at ${String(size.width)}`, () => {
    test.describe("as it slides", () => {
      test.use({ reducedMotion: "no-preference" });
      test("is laid out as it was open: a drawer with a search, a choice and a table", async ({ page }) => {
        await open(page, size, PEOPLE);
        await figure(page, copy.peopleFrom(3, GREEN_VALLEY.name)).click();
        const drawer = page.getByRole("dialog", { name: copy.peopleFrom(3, GREEN_VALLEY.name) });
        await expect(drawer.getByRole("link")).toHaveCount(3);
        await drawer.evaluate((panel) => Promise.all(panel.getAnimations().map((each) => each.finished)));
        const { moved, parts, moves } = await leavingOf(page, () => page.keyboard.press("Escape"));
        expect(moved).toEqual([]);
        expect(parts).toBeGreaterThan(40);
        expect(moves).toMatch(/go$|_go_/);
        await expectNoPanel(page);
      });
    });

    test("only fades with less motion, a drawer and a menu", async ({ page }) => {
      await open(page, size);
      await openRecord(page, GREEN_VALLEY.name);
      const drawer = await leavingOf(page, () => page.keyboard.press("Escape"));
      expect(drawer).toMatchObject({ moves: "mm-fade", moved: [] });
      await expectNoPanel(page);
      // At a desk a menu, and on a phone the sheet a choice opens as.
      const account = page.getByRole("button", { name: shell.account.named("") });
      const menuButton = size.width > 600 ? account : daysButton(page.getByRole("main"), tables.period);
      await menuButton.filter({ visible: true }).click();
      const opened = page.locator("dialog[open], [popover]:popover-open").last();
      await expect(opened).toHaveCSS("animation-name", "mm-fade");
      const menu = await leavingOf(page, () => page.keyboard.press("Escape"));
      expect(menu).toMatchObject({ moves: "mm-fade", moved: [] });
      await expectNoPanel(page);
    });

    test("goes with its page, leaving nothing over the next", async ({ page }) => {
      await open(page, size, PEOPLE);
      await figure(page, copy.peopleFrom(3, GREEN_VALLEY.name)).click();
      await page.getByRole("dialog").getByRole("link").first().click();
      await expect(page).toHaveURL(new RegExp(`/clients/${KARAN}`));
      await expectNoPanel(page);
      await page.goBack();
      await expect(page).toHaveURL(/\/campaign-links$/);
      await expect(figure(page, copy.peopleFrom(3, GREEN_VALLEY.name))).toBeVisible();
      await expectNoPanel(page);
    });
  });
}

test("says how many are live as its rows are drawn, never after", async ({ page }) => {
  await page.addInitScript((live) => {
    new MutationObserver((_, watching) => {
      if (document.querySelector("main table tbody tr") === null) return;
      document.documentElement.dataset.withRows = String(document.body.innerText.includes(live));
      watching.disconnect();
    }).observe(document, { childList: true, subtree: true });
  }, copy.live(2));
  await open(page, { width: 390, height: 844 }, PEOPLE);
  await expect(page.locator("html")).toHaveAttribute("data-with-rows", "true");
});

test("presses a one-digit figure in a finger's square, and the lines beside it open the link", async ({ page }) => {
  await open(page, { width: 390, height: 844 }, PEOPLE);
  const people = figure(page, copy.peopleFrom(3, GREEN_VALLEY.name));
  await people.scrollIntoViewIfNeeded();
  const box = await people.boundingBox();
  if (box === null) throw new Error("the figure is not drawn");
  expect(box.width).toBeLessThan(20);
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const pressed = async (across: number, down: number, name: string) => {
    await page.mouse.click(across, middle.y + down);
    await expect(page.getByRole("dialog"), `${String(down)} px down`).toHaveAccessibleName(name);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  };
  const itsPeople = copy.peopleFrom(3, GREEN_VALLEY.name);
  for (const down of [-20, 0, 20]) await pressed(middle.x, down, itsPeople);
  await pressed(middle.x - 200, 0, itsPeople);
  for (const down of [-20, 20]) await pressed(middle.x - 200, down, GREEN_VALLEY.name);
});

// A figure at the foot is one digit by itself, so its whole line answers, a finger's height less its neighbour's.
test("opens those referred and those neither brought from anywhere on their line of a phone's foot", async ({
  page,
}) => {
  await open(page, { width: 390, height: 844 }, PEOPLE);
  for (const name of [copy.people.ofReferrals(2), copy.people.ofNeither(4)]) {
    const line = page.locator("tfoot tr").filter({ has: figure(page, name) });
    await line.scrollIntoViewIfNeeded();
    const box = await line.boundingBox();
    if (box === null) throw new Error("the line is not drawn");
    expect(box.height).toBeGreaterThan(32);
    for (const position of [
      { x: 4, y: 4 },
      { x: box.width - 4, y: box.height - 4 },
    ]) {
      await line.click({ position, force: true });
      await expect(page.getByRole("dialog")).toHaveAccessibleName(name);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
  }
});

// Whoever is on no link stands under the links' total, so that the rows add up to everyone.
test("places everyone under the links, and opens those referred and those neither brought", async ({ page }) => {
  await open(page, { width: 1440, height: 900 }, PEOPLE);
  const { links, referrals, neither, everyone } = copy.foot;
  const all = [links, "Rs. 5,000", "12", "3"];
  await expectTotals(page, page.getByRole("table"), [...all, referrals.label, "2", neither.label, "4", everyone, "9"]);

  await figure(page, copy.people.ofReferrals(2)).click();
  const referred = page.getByRole("dialog", { name: copy.people.ofReferrals(2) });
  await expect(referred.getByRole("link")).toHaveCount(2);
  await expect(referred.getByRole("row").filter({ hasText: "Ishaan Kapoor" })).toContainText("Style StudioPartner");
  await referred
    .getByRole("combobox", { name: copy.people.from })
    .selectOption({ label: copy.people.referrers.client });
  await expect(referred.getByRole("link")).toHaveText(["Manav Arora"]);
  await page.keyboard.press("Escape");

  await figure(page, copy.people.ofNeither(4)).click();
  const others = page.getByRole("dialog", { name: copy.people.ofNeither(4) });
  await expect(others.getByRole("link")).toHaveCount(4);
  await others.getByRole("combobox", { name: copy.people.channel }).selectOption({ label: "Direct" });
  await expect(others.getByRole("link")).toHaveText(["Dev Anand D"]);
  await page.keyboard.press("Escape");

  // Narrowed, the table no longer holds every link, so only its own total stands.
  await page.getByRole("search", { name: copy.find }).getByRole("searchbox").fill("green");
  await expectTotals(page, page.getByRole("table"), [tables.total, "Rs. 5,000", "12", "3"]);
});

// At this width the people stand beneath the visits, in the total too.
test("draws the people's total as the figure over it, the table narrowed or not", async ({ page }) => {
  await open(page, { width: 1024, height: 900 }, PEOPLE);
  const total = page.getByRole("table").locator("tfoot tr").first();
  const visits = total.getByRole("cell", { name: /12/ });
  const people = visits.locator("span").filter({ hasText: copy.columns.people }).first();
  const ink = (figure: Locator) =>
    figure.evaluate((said) => [getComputedStyle(said).color, getComputedStyle(said).fontWeight]);
  await expect(people).toBeVisible();
  expect(await ink(people)).toEqual(await ink(visits));
  await page.getByRole("search", { name: copy.find }).getByRole("searchbox").fill("green");
  await expect(total).toContainText(tables.total);
  expect(await ink(people)).toEqual(await ink(visits));
});

// Growth without Clients & Care may count the people, and not see who they are.
test("leaves the figures plain for who may not see clients by name", async ({ page }) => {
  await open(page, { width: 1440, height: 900 }, { "GET /api/whoami": json(GROWTH_ALONE) });
  await expect(page.getByRole("row").filter({ hasText: copy.foot.everyone })).toContainText("9");
  await expect(page.getByRole("button", { name: /^\d+ (person|people)/ })).toHaveCount(0);
});

// A link the list does not offer, as an old address may name, goes by the filter's own name; "Any link" clears it.
test("names a link Clients does not offer by the filter's name, and clears it with Any link", async ({ page }) => {
  const UNOFFERED = "77777777-7777-4777-8777-777777777777";
  await page.setViewportSize({ width: 1440, height: 900 });
  await answer(page, { "GET /api/clients": json({ ...CLIENTS_OF_THE_LINK, links: [] }) });
  await page.goto(`/clients?link=${UNOFFERED}`);
  const pick = page.getByRole("combobox", { name: clientFilters.link });
  await expect(pick).toHaveValue(UNOFFERED);
  await expect(pick.locator("option:checked")).toHaveText(clientFilters.link);
  const cleared = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return url.pathname === "/api/clients" && !url.searchParams.has("link");
  });
  await pick.selectOption({ label: clientFilters.anyLink });
  await cleared;
  await expect(pick).toHaveValue("");
});

// The redesign says beside the title how many links are live; a retired one is not.
test("says beside its title how many links are live", async ({ page }) => {
  const retired = {
    ...GREEN_VALLEY,
    id: "55555555-5555-4555-8555-555555555555",
    name: "An old stall",
    retired_at: "2027-09-01T06:00:00.000Z",
  };
  await answer(page, { "GET /api/campaign-links": json({ ...LINKS, links: [...LINKS.links, retired] }) });
  await page.goto("/campaign-links");
  await expect(page.getByRole("main").getByText(copy.live(LINKS.links.length), { exact: true })).toBeVisible();
  // Its state is a column of its own, not words run on after its name.
  const row = page.getByRole("row").filter({ hasText: "An old stall" });
  await expect(row.getByRole("cell", { name: copy.states.retired, exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: copy.open("An old stall") })).toHaveText("An old stall");
});

test("adds up what was spent on the links, the visits and the people they brought, those that match alone", async ({
  page,
}) => {
  const diwali = { ...MISTAKE, name: "Diwali offer", spent: 120_000, touches: 1005, people: 2 };
  await answer(page, { "GET /api/campaign-links": json({ ...LINKS, links: [GREEN_VALLEY, diwali] }) });
  await page.goto("/campaign-links");
  const kinds = page.getByRole("combobox", { name: copy.columns.state });
  await kinds.selectOption({ label: copy.states.live });
  await expectTotals(page, page.getByRole("table"), [tables.total, "Rs. 6,200", "1,017", "5"]);
  await page.getByRole("search", { name: copy.find }).getByRole("searchbox").fill("diwali offer");
  await expectTotals(page, page.getByRole("table"), [tables.total, "Rs. 1,200", "1,005", "2"]);
});

test("narrows the links to the days they were made on", async ({ page }) => {
  const summer = { ...MISTAKE, created_at: "2026-06-03T06:30:00.000Z" };
  await answer(page, { "GET /api/campaign-links": json({ ...LINKS, links: [GREEN_VALLEY, summer] }) });
  await page.goto("/campaign-links");
  await expectDaysNarrow(
    page.getByRole("search", { name: copy.find }),
    { from: "2026-09-01", to: "2026-09-30" },
    {
      kept: page.getByRole("button", { name: copy.open("Green Valley Towers") }),
      gone: page.getByRole("button", { name: copy.open("test") }),
    },
  );
});

test("keeps the links to the page on a narrow screen, what has no column beneath its neighbour", async ({ page }) => {
  await open(page, { width: 1440, height: 900 });
  await expectTableFits(page, page.getByRole("table"), { to: 768 });
  const row = page.getByRole("row").filter({ hasText: "Green Valley Towers" });
  await expect(row.getByText("SOC20").filter({ visible: true })).toHaveCount(1);
  await expect(row.getByText("GV2345").filter({ visible: true })).toHaveCount(1);
});

test("keeps the links' rows as tall as each other, an address on one line and a missing discount a dash", async ({
  page,
}) => {
  const reel = { ...MISTAKE, id: GREEN_VALLEY.id, short_link: "https://maneman.in/o/reel-before-and-after" };
  await open(
    page,
    { width: 1440, height: 900 },
    { "GET /api/campaign-links": json({ ...LINKS, links: [reel, { ...GREEN_VALLEY, id: MISTAKE.id }] }) },
  );
  await expectRowsAlike(page, page.getByRole("table"), { to: 1024 });
});

test("wraps a society's long name and address, and keeps the links to the page", async ({ page }) => {
  const long = {
    ...GREEN_VALLEY,
    name: "Green Valley Towers, phase two, South City",
    short_link: "https://maneman.in/s/green-valley-towers-phase-two-south-city-x",
  };
  await open(
    page,
    { width: 1440, height: 900 },
    { "GET /api/campaign-links": json({ ...LINKS, links: [long, MISTAKE] }) },
  );
  await expectTableFits(page, page.getByRole("table"), { to: 1024 });
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    const past = await page.getByRole("main").evaluate((main) => main.scrollWidth - main.clientWidth);
    expect(past, `at ${String(width)} px`).toBe(0);
  }
});

for (const size of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`opens a link's record from its name, its row holding no other button but its people, at ${String(size.width)}`, async ({
    page,
  }) => {
    await open(page, size);
    const row = page.getByRole("row").filter({ hasText: "Green Valley Towers" });
    await expect(row.getByRole("button").filter({ visible: true })).toHaveText(["Green Valley Towers", "3"]);
    await openRecord(page, "Green Valley Towers");
    await expect(record(page)).toContainText("society · offline · green-valley-towers-20260926");
    await expect(record(page)).toContainText("21 Sep, by growth@maneman.in");
    await expect(record(page)).toContainText(copy.landings.book);
    for (const name of [
      copy.copying.copy,
      copy.qrLabel("Green Valley Towers", "SVG"),
      copy.qrLabel("Green Valley Towers", "PNG"),
      copy.retiring.label("Green Valley Towers"),
    ]) {
      await expect(record(page).getByRole("button", { name })).toBeVisible();
    }
    // Something came through it, so it is retired, never deleted.
    await expect(record(page).getByRole("button", { name: deleting.label("Green Valley Towers") })).toHaveCount(0);
  });
}

test("says a link is copied, from its record", async ({ page }) => {
  await open(page, { width: 390, height: 844 });
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.resolve() } });
  });
  await openRecord(page, "Green Valley Towers");
  await record(page).getByRole("button", { name: copy.copying.copy, exact: true }).click();
  await expect(record(page).getByRole("button", { name: copy.copying.copied, exact: true })).toBeVisible();
  await expect(record(page).getByRole("status").filter({ hasText: copy.copying.copied })).toHaveText(
    copy.copying.copied,
  );
});

test("gives the link itself, chosen, where the browser may not copy", async ({ page }) => {
  await open(page, { width: 390, height: 844 });
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("no")) } });
  });
  await openRecord(page, "Green Valley Towers");
  await record(page).getByRole("button", { name: copy.copying.copy, exact: true }).click();
  await expect(record(page).getByRole("button", { name: copy.copying.copy, exact: true })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe(GREEN_VALLEY.short_link);
});

test("opens a figure's people from anywhere in its cell, and never the link's record", async ({ page }) => {
  await open(page, { width: 1440, height: 900 }, PEOPLE);
  const cell = page
    .getByRole("row")
    .filter({ hasText: "Green Valley Towers" })
    .getByRole("cell")
    .filter({ has: page.getByRole("button", { name: copy.peopleFrom(3, "Green Valley Towers") }), visible: true })
    .last();
  await cell.hover({ position: { x: 4, y: 4 } });
  const groundOf = (of: typeof cell) => of.evaluate((drawn) => getComputedStyle(drawn).backgroundColor);
  const quietInk = (of: typeof cell) =>
    of.evaluate((drawn) => getComputedStyle(drawn).getPropertyValue("--ui-text-muted"));
  const row = page.getByRole("row").filter({ hasText: "Green Valley Towers" });
  await page.mouse.down();
  expect(await groundOf(cell), "the cell pressed is lit alone").not.toBe(await groundOf(row.getByRole("cell").first()));
  expect(await quietInk(cell), "its quiet words take the ink that reads there").not.toBe(
    await quietInk(row.getByRole("cell").first()),
  );
  await page.mouse.up();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(page.getByRole("dialog")).toHaveAccessibleName(copy.peopleFrom(3, "Green Valley Towers"));
});

test("retires a link asked once, at its record's foot, and says so", async ({ page }) => {
  await open(page, { width: 1440, height: 900 }, { "POST /api/campaign-links/{id}/retire": empty() });
  await openRecord(page, "Green Valley Towers");
  await record(page)
    .getByRole("button", { name: copy.retiring.label("Green Valley Towers") })
    .click();
  await expect(record(page)).toContainText(copy.retiring.warning("Green Valley Towers"));
  const sent = page.waitForRequest((request) =>
    request.url().endsWith(`/api/campaign-links/${GREEN_VALLEY.id}/retire`),
  );
  await record(page).getByRole("button", { name: copy.retiring.confirm, exact: true }).click();
  await sent;
  await expect(record(page)).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: copy.retiredSaid })).toHaveText(copy.retiredSaid);
});

test("deletes a link nothing came through, asked once, and says so", async ({ page }) => {
  await open(page, { width: 1440, height: 900 }, { "DELETE /api/campaign-links/{id}": empty() });
  await openRecord(page, "test");
  await record(page)
    .getByRole("button", { name: deleting.label("test") })
    .click();
  const sent = page.waitForRequest(
    (request) => request.url().endsWith(`/api/campaign-links/${MISTAKE.id}`) && request.method() === "DELETE",
  );
  await record(page).getByRole("button", { name: deleting.confirm, exact: true }).click();
  await sent;
  await expect(record(page)).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: copy.deletedSaid })).toHaveText(copy.deletedSaid);
});

// A link whose visits brought no one may be deleted too (ADR 0354), and its question says the visits stay.
// The list was read again from loading after a record's own change, and a run over the others lost what it came to.
test("says what deleting the links chosen came to though another was retired meanwhile", async ({ page }) => {
  const { promise: held, resolve: letGo } = Promise.withResolvers<undefined>();
  await open(
    page,
    { width: 1440, height: 900 },
    {
      "POST /api/campaign-links/{id}/retire": empty(),
      "DELETE /api/campaign-links/{id}": async (route: Route) => {
        await held;
        return fails(403, "not_permitted")(route);
      },
    },
  );
  await page.getByRole("checkbox", { name: tables.choose("test"), exact: true }).check();
  await page.getByRole("button", { name: tables.onChosen(deleting.open, 1) }).click();
  await page.getByRole("button", { name: deleting.open, exact: true }).click();
  await expect(page.getByRole("button", { name: deleting.sending })).toBeVisible();

  await openRecord(page, "Green Valley Towers");
  await record(page)
    .getByRole("button", { name: copy.retiring.label("Green Valley Towers") })
    .click();
  await record(page).getByRole("button", { name: copy.retiring.confirm, exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: copy.retiredSaid })).toBeVisible();
  letGo(undefined);
  await expect(page.getByRole("main")).toContainText(`${deleting.notDone(1)} ${copy.errors.not_permitted}`);
  await expect(page.getByRole("checkbox", { name: tables.choose("test"), exact: true })).toBeChecked();
});

test("asks before deleting a link whose visits brought no one, saying they stay", async ({ page }) => {
  const visited = { ...MISTAKE, name: "Tried once", touches: 4 };
  await page.setViewportSize({ width: 390, height: 844 });
  await answer(page, { "GET /api/campaign-links": json({ ...LINKS, links: [visited] }) });
  await page.goto("/campaign-links");
  await openRecord(page, "Tried once");
  await record(page)
    .getByRole("button", { name: deleting.label("Tried once") })
    .click();

  for (const said of askedIn(copy.deletingWithVisits("Tried once", 4)))
    await expect(record(page).locator("[data-question]")).toContainText(said ?? "");
});

// It was told to a screen reader alone: the form named a box for it that it does not draw.
test("says a society's costs were refused", async ({ page }) => {
  await open(
    page,
    { width: 390, height: 844 },
    { "POST /api/campaign-links": fails(400, "invalid_request", ["costs.0.amount"]) },
  );
  await page.getByRole("button", { name: copy.newSociety }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel(copy.society.name, { exact: true }).fill("Green Valley Towers");
  await form.getByLabel(copy.society.pincode).fill("122002");
  await form.getByLabel(copy.society.stall).fill("999999999");
  await form.getByRole("button", { name: copy.make }).click();
  await expect(form.getByText(copy.errors.amount)).toBeInViewport();
});
