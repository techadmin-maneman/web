// Spend, under Growth (docs/decisions/0150-spend.md, amended by 0288), which no board draws: a day's spend added, one
// taken off, and an ad account's CSV brought in. Every name and figure is made up.

import type { Locator, Page, Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, changedBy, fails, json, keeping, type OpsReply } from "./answer.ts";
import { UNCONFIRMED } from "../../apps/ops/src/content/common.ts";
import { shell } from "../../apps/ops/src/content/shell.ts";
import { spend as copy } from "../../apps/ops/src/content/spend.ts";
import { fullDate } from "../../packages/web-kit/dates.ts";
import { tables } from "../../packages/ui/words.ts";
import { between } from "./period.ts";
import { expectRowsAlike, expectTableFits } from "./table-fits.ts";
import { pressTwice } from "./twice.ts";

type List = OpsReply<"/api/spend">;
type Entry = List["entries"][number];

const FLYERS: Entry = {
  id: "5c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f",
  month: "2026-08",
  spent_date: "2026-08-14",
  city: "Gurgaon",
  channel: "partner",
  campaign: "gurgaon-salons",
  amount: 2500000,
  note: "Salon flyers",
  source: "manual",
  link_id: null,
  cost_line: null,
  entered_by: "growth@maneman.test",
  entered_at: "2026-09-01T05:00:00.000Z",
};

const LIST: List = {
  entries: [FLYERS],
  cities: ["Gurgaon", "Bengaluru"],
  channels: ["google_ads", "meta_ads", "partner", "referral", "organic_social", "organic_search", "direct"],
  first_day: "2025-09-01",
  today: "2026-09-21",
};

async function open(page: Page, extra: Parameters<typeof answer>[1] = {}) {
  await page.clock.setFixedTime(new Date("2026-09-21T06:30:00.000Z"));
  await answer(page, { "GET /api/spend": json(LIST), ...extra });
  await page.goto("/spend");
  await expect(page.getByRole("heading", { level: 1, name: copy.title })).toBeVisible();
}

/** Opens the form from the page's head and fills in an entry: Rs. 12,000 of organic social in Bengaluru. */
async function fillEntry(page: Page) {
  await page.getByRole("button", { name: copy.addOne }).click();
  const form = page.getByRole("dialog", { name: copy.addOne });
  await form.getByLabel(copy.city).selectOption("Bengaluru");
  await form.getByLabel(copy.channel).selectOption("organic_social");
  await form.getByRole("textbox", { name: copy.amount }).fill("12000");
  return form;
}

test("adds a day’s spend for a city, today unless another day is chosen, in whole rupees", async ({ page }) => {
  let sent: unknown = null;
  const spend = changedBy(LIST, WITH_ADDED, json(ADDED));
  await open(page, {
    "GET /api/spend": spend.read,
    "POST /api/spend": (route: Route) => {
      sent = route.request().postDataJSON();
      return spend.write(route);
    },
  });
  await expect(page.locator("tbody").getByRole("cell", { name: "Rs. 25,000", exact: true })).toBeVisible();

  const form = await fillEntry(page);
  await form.getByRole("button", { name: copy.add }).click();

  await expect
    .poll(() => sent)
    .toEqual({ day: "2026-09-21", city: "Bengaluru", channel: "organic_social", amount: 1200000 });
  await expect(page.locator("tbody tr")).toHaveCount(2);
});

/** Beside the flyers: reels of Rs. 5,000 on the 2nd, and a whole month's Rs. 10,000 from before entries had a day. */
const REELS: Entry = {
  ...FLYERS,
  id: "5c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e50",
  spent_date: "2026-08-02",
  city: "Bengaluru",
  channel: "organic_social",
  campaign: null,
  amount: 500_000,
  note: "Reel shoots",
};
const JULY: Entry = {
  ...FLYERS,
  id: "5c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e51",
  month: "2026-07",
  spent_date: null,
  amount: 1_000_000,
  note: "July in all",
};
const SEVERAL: List = { ...LIST, entries: [FLYERS, REELS, JULY] };

const bar = (page: Page) => page.getByRole("search", { name: copy.find });
const entries = (page: Page) => page.locator("tbody tr");
const total = (page: Page) => page.locator("tfoot");

test("adds up the entries that match, narrowed to a period, a month's own entry with any day of it", async ({
  page,
}) => {
  await open(page, { "GET /api/spend": json(SEVERAL) });
  await expect(total(page)).toContainText("Rs. 40,000");

  await between(bar(page), { from: "2026-08-01", to: "2026-08-10" });
  await expect(entries(page)).toHaveCount(1);
  await expect(total(page)).toContainText("Rs. 5,000");
  await between(bar(page), { from: "2026-07-20" });
  await expect(entries(page)).toHaveCount(2);
  await expect(total(page)).toContainText("Rs. 15,000");

  await bar(page).getByRole("button", { name: tables.clear, exact: true }).click();
  await expect(total(page)).toContainText("Rs. 40,000");
});

test("keeps an entry's own paise, and adds them up in whole rupees", async ({ page }) => {
  await open(page, { "GET /api/spend": json({ ...LIST, entries: [{ ...FLYERS, amount: 123_456 }] }) });
  await expect(entries(page).getByRole("cell", { name: "Rs. 1,234.56", exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: copy.removeLabel("14 Aug 2026", "Gurgaon", "Rs. 1,234.56") }),
  ).toBeVisible();
  await expect(total(page)).toContainText("Rs. 1,235");
});

test("takes off several entries chosen together, what they come to said first", async ({ page }) => {
  const gone: string[] = [];
  const spend = keeping(SEVERAL);
  await open(page, {
    "GET /api/spend": spend.read,
    "POST /api/spend/{id}/remove": (route: Route) => {
      gone.push(new URL(route.request().url()).pathname.split("/").at(-2) ?? "");
      const left = SEVERAL.entries.filter(({ id }) => !gone.includes(id));
      return spend.to({ ...SEVERAL, entries: left }, json({ ok: true }))(route);
    },
  });
  for (const note of ["Salon flyers", "Reel shoots"]) {
    await entries(page).filter({ hasText: note }).getByRole("checkbox").check();
  }
  const chosen = page.getByRole("group", { name: tables.chosen(2) });
  await chosen.getByRole("button", { name: tables.onChosen(copy.remove, 2) }).click();
  await expect(chosen).toContainText(copy.removingSeveral.ask(2, "Rs. 30,000"));
  expect(gone).toEqual([]);
  expect(await axeViolations(page)).toEqual([]);

  await chosen.getByRole("button", { name: copy.remove, exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: copy.removingSeveral.done(2) })).toBeVisible();
  expect(gone).toEqual([FLYERS.id, REELS.id]);
  await expect(entries(page)).toHaveCount(1);
  await expect(total(page)).toContainText("Rs. 10,000");
});

// The run took its entries off the list as it stood when it began, and the one added meanwhile went with them.
test("keeps an entry added while others are being taken off", async ({ page }) => {
  const { promise: held, resolve: letGo } = Promise.withResolvers<undefined>();
  let reads = 0;
  await open(page, {
    // Read again after each change, and slow to answer: until then the page shows what it made of the changes itself.
    "GET /api/spend": (route: Route) => {
      reads += 1;
      return reads === 1 ? json(SEVERAL)(route) : new Promise(() => undefined);
    },
    "POST /api/spend": json({ ...ADDED, note: "Added meanwhile" }),
    "POST /api/spend/{id}/remove": async (route: Route) => {
      await held;
      return json({ ok: true })(route);
    },
  });
  await entries(page).filter({ hasText: "Salon flyers" }).getByRole("checkbox").check();
  const chosen = page.getByRole("group", { name: tables.chosen(1) });
  await chosen.getByRole("button", { name: tables.onChosen(copy.remove, 1) }).click();
  await chosen.getByRole("button", { name: copy.remove, exact: true }).click();
  await expect(page.getByRole("button", { name: copy.removingSeveral.sending })).toBeVisible();

  const form = await fillEntry(page);
  await form.getByRole("button", { name: copy.add }).click();
  await expect(entries(page).filter({ hasText: "Added meanwhile" })).toBeVisible();
  letGo(undefined);
  await expect(page.getByRole("status").filter({ hasText: copy.removingSeveral.done(1) })).toBeVisible();
  await expect(entries(page).filter({ hasText: "Salon flyers" })).toHaveCount(0);
  await expect(entries(page).filter({ hasText: "Added meanwhile" })).toBeVisible();
});

// The list was read again from loading after an import, and the run over its entries lost what it came to.
test("says what taking several off came to though a report was brought in meanwhile", async ({ page }) => {
  const { promise: held, resolve: letGo } = Promise.withResolvers<undefined>();
  await open(page, {
    "GET /api/spend": json(SEVERAL),
    "POST /api/spend/import": json({ added: 2 }),
    "POST /api/spend/{id}/remove": async (route: Route) => {
      await held;
      return fails(403, "not_permitted")(route);
    },
  });
  const flyers = entries(page).filter({ hasText: "Salon flyers" }).getByRole("checkbox");
  await flyers.check();
  const chosen = page.getByRole("group", { name: tables.chosen(1) });
  await chosen.getByRole("button", { name: tables.onChosen(copy.remove, 1) }).click();
  await chosen.getByRole("button", { name: copy.remove, exact: true }).click();
  await expect(page.getByRole("button", { name: copy.removingSeveral.sending })).toBeVisible();

  const form = await chooseReport(page);
  await form.getByRole("button", { name: copy.import.submit }).click();
  await expect(page.getByRole("status").filter({ hasText: copy.import.done(2, 0) })).toBeVisible();
  letGo(undefined);
  await expect(page.getByRole("main")).toContainText(copy.removingSeveral.notDone(1));
  await expect(flyers).toBeChecked();
});

test("takes an entry off the figures", async ({ page }) => {
  const spend = changedBy(LIST, { ...LIST, entries: [] }, json({ ok: true }));
  await open(page, { "GET /api/spend": spend.read, "POST /api/spend/{id}/remove": spend.write });
  await page.getByRole("button", { name: copy.removeLabel(fullDate("2026-08-14"), "Gurgaon", "Rs. 25,000") }).click();
  const question = page.getByRole("dialog");
  await question.getByRole("button", { name: copy.remove, exact: true }).click();
  await expect(question).toHaveCount(0);
  await expect(page.getByText(copy.none)).toBeVisible();
});

for (const height of [844, 664]) {
  test.describe(`on a phone ${String(height)} px high`, () => {
    test.use({ viewport: { width: 390, height }, reducedMotion: "no-preference" });

    test("a refused Remove is clear of the form's own buttons, and gives way as Add is pressed", async ({ page }) => {
      await open(page, { "POST /api/spend/{id}/remove": fails(503, "unavailable") });
      const label = copy.removeLabel(fullDate("2026-08-14"), "Gurgaon", "Rs. 25,000");
      await page.getByRole("button", { name: label }).click();
      const refused = page.locator("[data-messages]").getByRole("alert");
      await expect(refused).toBeVisible();
      await page.getByRole("button", { name: copy.addOne }).click();
      const form = page.getByRole("dialog", { name: copy.addOne });
      await form.evaluate((sheet) => Promise.all(sheet.getAnimations().map((moving) => moving.finished)));
      const add = form.getByRole("button", { name: copy.add });
      await expect(refused).toBeVisible();
      const said = await refused.boundingBox();
      const acts = await add.boundingBox();
      expect((said?.y ?? 0) + (said?.height ?? 0)).toBeLessThanOrEqual(acts?.y ?? 0);
      await add.click();
      await expect(refused).toHaveCount(0);
    });
  });
}

const ADDED = {
  ...FLYERS,
  id: "6d2e3f4a-5b6c-4d7e-8f9a-0b1c2d3e4f5a",
  month: "2026-09",
  spent_date: "2026-09-21",
  note: null,
};

/** The list with it, as read after it is added. */
const WITH_ADDED: List = { ...LIST, entries: [ADDED, FLYERS] };

test("adds an entry once, however fast Add is pressed twice", async ({ page }) => {
  let sent = 0;
  const spend = changedBy(LIST, WITH_ADDED, json(ADDED));
  await open(page, {
    "GET /api/spend": spend.read,
    "POST /api/spend": (route: Route) => {
      sent += 1;
      return spend.write(route);
    },
  });
  const form = await fillEntry(page);
  await pressTwice(form.getByRole("button", { name: copy.add }));
  await expect(page.locator("tbody tr")).toHaveCount(2);
  expect(sent).toBe(1);
});

// A write whose answer never came may have been done: the console says so, and the next press goes with the same key,
// which the API answers as it did rather than adding the entry twice.
test("says an entry whose answer never came may have gone, and sends it again under the same key", async ({ page }) => {
  const keys: string[] = [];
  const spend = changedBy(LIST, WITH_ADDED, json(ADDED));
  await open(page, {
    "GET /api/spend": spend.read,
    "POST /api/spend": (route: Route) => {
      keys.push(route.request().headers()["idempotency-key"] ?? "");
      return keys.length === 1 ? route.abort("timedout") : spend.write(route);
    },
  });
  const form = await fillEntry(page);
  await form.getByRole("button", { name: copy.add }).click();
  await expect(form.getByText(UNCONFIRMED)).toBeVisible();

  await form.getByRole("button", { name: copy.add }).click();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
});

/** Chooses a Google Ads report of two days in the import's form, opened first where it is not already. */
async function chooseReport(page: Page, opened?: Locator) {
  if (opened === undefined) await page.getByRole("button", { name: copy.importOne }).click();
  const form = opened ?? page.getByRole("dialog", { name: copy.importOne });
  await form.getByLabel(copy.import.file).setInputFiles({
    name: "campaigns.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      [
        "Campaign report",
        "Day,Campaign,Cost",
        "2026-09-19,gurgaon-search,1250.00",
        "2026-09-20,national-brand,300.00",
      ].join("\n"),
    ),
  });
  return form;
}

test("brings in a Google Ads report by the day, read in the browser, its total shown before it goes", async ({
  page,
}) => {
  let sent: unknown = null;
  await open(page, {
    "POST /api/spend/import": (route: Route) => {
      sent = route.request().postDataJSON();
      return json({ added: 2 })(route);
    },
  });
  const form = await chooseReport(page);
  await expect(form.getByText(copy.import.read(2, "Rs. 1,550"))).toBeVisible();
  await form.getByRole("button", { name: copy.import.submit }).click();

  await expect
    .poll(() => sent)
    .toEqual({
      platform: "google",
      rows: [
        { day: "2026-09-19", campaign: "gurgaon-search", amount: 125000 },
        { day: "2026-09-20", campaign: "national-brand", amount: 30000 },
      ],
    });
  await expect(form).toBeHidden();
});

test("locks the report and its ad account while it is being imported, and opens both again if refused", async ({
  page,
}) => {
  const { promise: held, resolve: letGo } = Promise.withResolvers<undefined>();
  await open(page, {
    "POST /api/spend/import": async (route: Route) => {
      await held;
      return fails(400, "invalid_request", ["rows"])(route);
    },
  });
  const form = await chooseReport(page);
  const file = form.getByLabel(copy.import.file);
  const account = form.getByLabel(copy.import.platform);
  await expect(file).toBeEnabled();
  await expect(account).toBeEnabled();
  await form.getByRole("button", { name: copy.import.submit }).click();
  await expect(form.getByRole("button", { name: copy.import.importing })).toBeVisible();
  await expect(file).toBeDisabled();
  await expect(account).toBeDisabled();

  letGo(undefined);
  await expect(form.getByText(copy.errors.rows)).toBeVisible();
  await expect(file).toBeEnabled();
  await expect(account).toBeEnabled();
});

// It was told to a screen reader alone: the form named a box for it that it does not draw.
test("says a report holds a day too old to bring in", async ({ page }) => {
  await open(page, { "POST /api/spend/import": fails(400, "invalid_request", ["rows"]) });
  const form = await chooseReport(page);
  await form.getByRole("button", { name: copy.import.submit }).click();
  await expect(form.getByText(copy.errors.rows)).toBeInViewport();
});

test("says nothing of a report still being read, neither that one is missing nor why the last was refused", async ({
  page,
}) => {
  await open(page, { "POST /api/spend/import": fails(400, "invalid_request", ["rows"]) });
  await page.getByRole("button", { name: copy.importOne }).click();
  const empty = page.getByRole("dialog", { name: copy.importOne });
  await empty.getByRole("button", { name: copy.import.submit }).click();
  await expect(empty.getByText(copy.import.missing)).toBeVisible();
  const form = await chooseReport(page, empty);
  await form.getByRole("button", { name: copy.import.submit }).click();
  await expect(form.getByText(copy.errors.rows)).toBeVisible();

  await page.evaluate(() => {
    File.prototype.text = () => new Promise<never>(() => undefined);
  });
  await form.getByLabel(copy.import.file).setInputFiles({
    name: "tuesday.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Day,Campaign,Cost"),
  });
  await expect(form.getByText("tuesday.csv")).toBeVisible();
  await expect(form.getByRole("alert")).toHaveCount(0);
  await form.getByRole("button", { name: copy.import.submit }).click();
  await expect(form.getByLabel(copy.import.file)).not.toHaveAttribute("aria-invalid");
});

test("keeps an entry with no campaign or note as tall as the others on a laptop", async ({ page }) => {
  const bare = { ...FLYERS, id: "5c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e50", campaign: null, note: null };
  await open(page, { "GET /api/spend": json({ ...LIST, entries: [FLYERS, bare] }) });
  await expectRowsAlike(page, page.getByRole("table"));
});

// A campaign read from Meta's own account pushed where it came from beneath the row's button, and the note off the page.
test("keeps an ad account's long campaign names to the page", async ({ page }) => {
  const read = { ...FLYERS, channel: "meta_ads" as const, note: null, source: "api" as const, entered_by: "system" };
  const sentence = "Gurgaon | Leads | Hair patch demo | Men 28-55 | Reels + Stories | Sep 2026 – Copy";
  const oneWord = "GGN_Leads_HairPatchDemo_Men28to55_ReelsStories_LookalikeSep2026_AdvantagePlus_v2";
  const entries = [
    { ...read, campaign: sentence },
    { ...read, id: "5c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e50", campaign: oneWord },
  ];
  await open(page, { "GET /api/spend": json({ ...LIST, entries }) });
  await expectTableFits(page, page.getByRole("table"));
  await page.setViewportSize({ width: 1440, height: 900 });
  const row = page.getByRole("row").filter({ hasText: "Hair patch demo" });
  await expect(row.getByRole("cell", { name: copy.from.api, exact: true })).toBeInViewport({ ratio: 1 });
  await expect(row.getByRole("cell", { name: shell.serviceToken, exact: true })).toBeInViewport({ ratio: 1 });
});

test("keeps the entries to the page on a narrow screen, what has no column beneath what has", async ({ page }) => {
  const reels = { ...FLYERS, id: "5c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e50", city: "Bengaluru", note: "Reel shoots" };
  await open(page, { "GET /api/spend": json({ ...LIST, entries: [FLYERS, { ...reels, campaign: null }] }) });
  await expectTableFits(page, page.getByRole("table"));
  const row = page.getByRole("row").filter({ hasText: "Salon flyers" });
  await expect(row.getByText(`${copy.columns.from}: ${copy.from.manual}`)).toBeVisible();
  await expect(row.getByText("growth@maneman.test").filter({ visible: true })).toHaveCount(1);

  const sort = page.getByLabel(tables.sortBy);
  const first = page.getByRole("row").nth(1);
  await expect(first).toContainText("Salon flyers");
  await sort.selectOption({ label: tables.sortedAs(copy.columns.city, true) });
  await expect(first).toContainText("Reel shoots");
  await sort.selectOption({ label: tables.sortedAs(copy.columns.city, false) });
  await expect(first).toContainText("Salon flyers");

  // Beside the lists that narrow the table, the order keeps to their line.
  await page.setViewportSize({ width: 1024, height: 900 });
  const search = await page.getByRole("searchbox").boundingBox();
  expect((await sort.boundingBox())?.y).toBe(search?.y);
});

// The order's icon said "As listed" over a table sorted from the keyboard, until the focus left it.
test("the order's icon says the order in force as it is chosen", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await open(page);
  const sort = page.getByLabel(tables.sortBy);
  await page.getByRole("searchbox").focus();
  while (!(await sort.evaluate((list) => list === document.activeElement))) await page.keyboard.press("Tab");
  const tip = page.locator("[popover]:not([data-messages])");
  await expect(tip).toHaveText(tables.asListed);
  const byCity = tables.sortedAs(copy.columns.city, true);
  await sort.selectOption({ label: byCity });
  await expect(tip).toHaveText(byCity);
  await expect(tip).toBeVisible();

  // A phone's list shows its choice itself.
  await page.setViewportSize({ width: 390, height: 844 });
  await sort.blur();
  await sort.focus();
  await expect(tip).toBeHidden();
});

test.describe("under a finger", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 1024, height: 900 } });

  test("the order's icon is a finger's square", async ({ page }) => {
    await open(page);
    // Others stand in place of the list's own while it is read.
    await expect(page.getByRole("row").nth(1)).toBeVisible();
    const sort = await page.getByLabel(tables.sortBy).boundingBox();
    expect(sort?.width).toBeGreaterThanOrEqual(44);
    expect(sort?.height).toBeGreaterThanOrEqual(44);
  });
});
