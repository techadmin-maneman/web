// Growth · Marketing (docs/decisions/0426-the-marketing-page.md): for the days chosen against as many before, what the
// ads cost and brought, what each channel, campaign and ad brought in three views with each person's columns kept,
// a count opened to its people, spend by day, what holds a Google campaign or a Meta ad back, and whether the ad
// platforms, GA4 and our own visits agree. Revenue only for who may see money.

import type { Locator, Page, Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, fails, json, type Answers } from "./answer.ts";
import { signedInLocally } from "./fixtures/whoami.ts";
import {
  BRAND,
  GURGAON,
  HAIRLINE,
  LAST_MONTH,
  LINK_ID,
  META_FAILING,
  NO_GA4,
  NOTE,
  NOTHING,
  NOW,
  PLACES_FAILING,
  READ,
  REEL,
  SAME_DAY,
  SINCE_LAUNCH,
  STALL,
  STALL_PEOPLE,
  WITHOUT_MONEY,
  type MarketingRead,
} from "./fixtures/marketing.ts";
import { marketing as copy } from "../../apps/ops/src/content/marketing.ts";
import { DATES } from "../../packages/ui/date-words.ts";
import { states, tables as sorts } from "../../packages/ui/words.ts";
import { addDays, clockOf, indiaDate, listDate, shortWeekday, yearInIndia } from "../../packages/web-kit/dates.ts";
import { stepWords } from "../../apps/ops/src/lib/lead-standing.ts";
import { rupees } from "../../packages/web-kit/money.ts";
import { channelNamed } from "../../src/policy/channels.ts";

const whole = (paise: number) => rupees(Math.round(paise / 100) * 100);
const words = copy.brought;
const cols = copy.cols;
const THEN = "6 to 12 Jan";
const CHOSEN = "13 to 19 Jan";

async function open(page: Page, read: MarketingRead | Answers[keyof Answers] = READ, more: Answers = {}) {
  await page.clock.setFixedTime(NOW);
  const reply = typeof read === "function" ? read : json(read);
  await answer(page, { "GET /api/growth/marketing": reply, ...more });
  await page.goto("/marketing");
}

const brought = (page: Page) => page.getByRole("region", { name: words.title, exact: true });
const heads = (table: Locator) => table.getByRole("columnheader");
const rowOf = (within: Locator, name: string) =>
  within.getByRole("row").filter({ has: within.page().getByText(name, { exact: true }) });

/** The columns this browser keeps for whoever is signed in, once the console knows who that is. */
const keptColumns = (page: Page) => () => page.evaluate(() => localStorage.getItem("ops.marketing-columns") ?? "");

/** A tile: its name and its figure. */
const tile = (page: Page, label: string, value: string) =>
  page.getByText(label, { exact: true }).locator("..").filter({ hasText: value });

test("sets what the ads cost and brought against the days before, and asks for the seven days to yesterday", async ({
  page,
}) => {
  const asked: string[] = [];
  await open(page, (route: Route) => {
    const query = new URL(route.request().url()).searchParams;
    asked.push(`${query.get("from") ?? ""} ${query.get("to") ?? ""}`);
    return json(READ)(route);
  });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText(copy.against(7, THEN))).toBeVisible();
  await expect(
    tile(page, copy.tiles.spend, whole(6_000_000)).filter({ hasText: copy.tiles.before(whole(5_150_000)) }),
  ).toBeVisible();
  await expect(tile(page, copy.tiles.leads, "26").filter({ hasText: copy.tiles.before("21") })).toBeVisible();
  await expect(tile(page, copy.tiles.booked, "11")).toBeVisible();
  await expect(tile(page, copy.tiles.fits, "4")).toBeVisible();
  await expect(tile(page, copy.tiles.revenue, whole(13_900_000))).toBeVisible();
  expect(asked).toEqual(["2027-01-13 2027-01-19"]);
  expect(await axeViolations(page)).toEqual([]);
});

test("shows each view's own columns, and channels opened down to each ad, whose spend adds up to its campaign's", async ({
  page,
}) => {
  await open(page);
  const table = brought(page).getByRole("table");
  await expect(heads(table)).toHaveText([
    words.heads.open,
    cols.spend,
    cols.leads,
    cols.cost_lead,
    cols.fits,
    cols.cost_fit,
    cols.revenue,
  ]);
  await expect(table.getByRole("rowheader")).toHaveText([
    channelNamed("google_ads"),
    channelNamed("meta_ads"),
    copy.totals.ads,
    channelNamed("society"),
    channelNamed("referral"),
    copy.totals.all,
  ]);

  await table.getByRole("button", { name: channelNamed("google_ads") }).click();
  await table.getByRole("button", { name: GURGAON }).click();
  const spendOf = async (name: string) => (await rowOf(table, name).getByRole("cell").first().innerText()).trim();
  expect(await spendOf(GURGAON)).toBe(whole(3_500_000));
  expect([await spendOf(HAIRLINE), await spendOf(SAME_DAY)]).toEqual([whole(2_400_000), whole(1_100_000)]);
  await table.getByRole("button", { name: BRAND }).click();
  await expect(rowOf(table, copy.rows.unsplit)).toContainText(whole(200_000));
  await expect(rowOf(table, copy.rows.unmatched)).toBeVisible();

  const tabs = brought(page).getByRole("tablist", { name: words.views });
  await tabs.getByRole("tab", { name: words.viewNames.far }).click();
  await expect(heads(table)).toHaveText([
    words.heads.open,
    cols.visitors,
    cols.left_number,
    cols.step_booked,
    cols.step_done,
    cols.step_fitted,
  ]);
  await tabs.getByRole("tab", { name: words.viewNames.ads }).click();
  await expect(heads(table)).toHaveText([
    words.heads.open,
    cols.spend,
    cols.views,
    cols.clicks,
    cols.click_rate,
    cols.cost_click,
  ]);
  // Clicks are the ads' alone: no channel without ads, and no line of people no ad matched.
  await expect(table.getByRole("rowheader").filter({ hasText: channelNamed("society") })).toHaveCount(0);
  await expect(rowOf(table, copy.rows.unmatched)).toHaveCount(0);
});

test("lists every ad in one list that sorts, the dearest lead first", async ({ page }) => {
  await open(page);
  const panel = brought(page);
  await panel.getByRole("radiogroup", { name: words.rows }).getByRole("radio", { name: words.levels.ad }).click();
  const table = panel.getByRole("table");
  await expect(heads(table).first()).toHaveText(words.heads.ad);
  await table.getByRole("button", { name: cols.cost_lead }).click();
  // Rs. 6,000 a lead, then Rs. 3,667, Rs. 2,667, Rs. 2,000 and Rs. 1,250; spend not split by ad, and the people no ad
  // matched, have no cost a lead.
  await expect(table.locator("tbody").getByRole("rowheader")).toHaveText([
    new RegExp(`^${NOTE}`),
    new RegExp(`^${SAME_DAY}`),
    new RegExp(`^${HAIRLINE}`),
    new RegExp(`^${REEL}`),
    /^Mane Man, hair systems/,
    new RegExp(`^${copy.rows.unsplit}`),
    new RegExp(`^${copy.rows.unmatched}`),
    new RegExp(`^${copy.rows.unmatched}`),
  ]);
  await expect(table.locator("tfoot").getByRole("rowheader")).toHaveText(copy.totals.ads);
});

test("sorts only a flat list: channels opened down to ads keep their order, and no head offers one", async ({
  page,
}) => {
  await open(page);
  const panel = brought(page);
  const levels = panel.getByRole("radiogroup", { name: words.rows });
  await levels.getByRole("radio", { name: words.levels.ad }).click();
  await panel.getByRole("table").getByRole("button", { name: cols.cost_lead }).click();
  await levels.getByRole("radio", { name: words.levels.open }).click();
  const table = panel.getByRole("table");
  await expect(table.getByRole("button", { name: cols.cost_lead })).toHaveCount(0);
  await expect(table.locator("th[aria-sort]")).toHaveCount(0);
  await expect(table.getByRole("columnheader", { name: cols.cost_lead })).toBeVisible();
});

test("never lets the last column showing go", async ({ page }) => {
  await open(page);
  const panel = brought(page);
  await panel.getByRole("button", { name: words.columns }).click();
  const boxes = page.getByRole("checkbox", { checked: true });
  const ticked = await boxes.count();
  for (let left = ticked; left > 1; left -= 1) await boxes.first().uncheck();
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(1);
  await expect(page.getByRole("checkbox", { checked: true })).toBeDisabled();
  await expect(page.getByRole("checkbox", { checked: true })).toHaveAccessibleDescription(words.lastColumn);
  // In the window as it stands, not below its foot, and beneath every box rather than over one.
  await expect(page.getByText(words.lastColumn)).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: words.reset })).toBeInViewport({ ratio: 1 });
  const lastBox = await page.getByRole("checkbox", { checked: true }).boundingBox();
  const why = await page.getByText(words.lastColumn).boundingBox();
  expect((lastBox?.y ?? Infinity) + (lastBox?.height ?? 0)).toBeLessThanOrEqual(why?.y ?? -Infinity);
  await expect(heads(panel.getByRole("table"))).toHaveCount(2);
});

test("brings the chooser's foot into a window shorter than the chooser", async ({ page }) => {
  const short = 320;
  await page.setViewportSize({ width: 1440, height: short });
  await open(page);
  await brought(page).getByRole("button", { name: words.columns }).click();
  const first = page.getByRole("checkbox", { checked: true }).first();
  const chooser = page.locator("div").filter({ has: first }).filter({ hasText: words.reset }).last();
  await first.uncheck();
  await expect(page.getByRole("button", { name: words.reset })).toBeInViewport({ ratio: 1 });
  const tall = await chooser.boundingBox();
  expect(tall?.height ?? 0).toBeGreaterThan(short);
});

test("keeps each person's columns after a reload, and goes back to how it was", async ({ page }) => {
  await open(page);
  const panel = brought(page);
  const table = panel.getByRole("table");
  await panel.getByRole("button", { name: words.columns }).click();
  const chooser = page.getByRole("group", { name: copy.groups.people });
  await expect(chooser).toBeVisible();
  await expect(page.getByRole("button", { name: words.reset })).toHaveCount(0);
  await chooser.getByRole("checkbox", { name: cols.booked }).check();
  await expect(page.getByRole("button", { name: words.reset })).toBeInViewport({ ratio: 1 });
  await expect(heads(table)).toContainText([cols.booked]);
  await expect.poll(keptColumns(page)).toContain('"booked"');
  await page.reload();
  await expect(heads(brought(page).getByRole("table"))).toContainText([cols.booked]);
  await brought(page).getByRole("button", { name: words.columns }).click();
  await page.getByRole("button", { name: words.reset }).click();
  await expect(heads(brought(page).getByRole("table"))).not.toContainText([cols.booked]);
  await expect(page.getByRole("button", { name: words.reset })).toHaveCount(0);
  await expect(page.getByRole("checkbox").first()).toBeFocused();
});

test("keeps a choice made before the console knows who is signed in", async ({ page }) => {
  let answerWho: () => void = () => undefined;
  const known = new Promise<void>((done) => {
    answerWho = done;
  });
  await open(page, READ, {
    "GET /api/whoami": async (route: Route) => {
      await known;
      return signedInLocally([])(route);
    },
  });
  const panel = brought(page);
  await panel.getByRole("button", { name: words.columns }).click();
  await page.getByRole("group", { name: copy.groups.people }).getByRole("checkbox", { name: cols.booked }).check();
  answerWho();
  await page.keyboard.press("Escape");
  await expect(heads(panel.getByRole("table"))).toContainText([cols.booked]);
  await expect.poll(keptColumns(page)).toContain('"booked"');
  await page.reload();
  await expect(heads(brought(page).getByRole("table"))).toContainText([cols.booked]);
});

test("sets the days before beneath every figure with Compare on", async ({ page }) => {
  await open(page);
  const panel = brought(page);
  await panel.getByRole("button", { name: words.columns }).click();
  await page.getByRole("switch", { name: words.compare(THEN) }).click();
  await page.keyboard.press("Escape");
  await expect(panel.getByText(words.under(THEN))).toBeVisible();
  // Google's spend, Rs. 42,000, with Rs. 34,500 the week before beneath it.
  await expect(rowOf(panel.getByRole("table"), channelNamed("google_ads")).getByRole("cell").first()).toHaveText(
    `${whole(4_200_000)}${whole(3_450_000)}`,
  );
});

test("opens a campaign link's people by name, the person it tagged among them", async ({ page }) => {
  const asked: string[] = [];
  await open(page, READ, {
    "GET /api/growth/marketing/people": (route: Route) => {
      const query = new URL(route.request().url()).searchParams;
      asked.push(`${query.get("row") ?? ""} ${query.get("step") ?? ""}`);
      return json(STALL_PEOPLE)(route);
    },
  });
  const table = brought(page).getByRole("table");
  await table.getByRole("button", { name: channelNamed("society") }).click();
  await rowOf(table, STALL).getByRole("button", { name: "2", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: copy.people.title(2, "leads", STALL) });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole("rowheader")).toHaveText([/Rohan Mehra/, /Karan Sethi/]);
  // Where each lives, where they stand in Cohorts' words, and the day they joined.
  await expect(drawer.getByRole("row").filter({ hasText: "Karan Sethi" })).toHaveText(
    new RegExp(`Gurgaon.*${stepWords({ step: "talking", visit: null })}.*14 Jan 2027`),
  );
  expect(asked).toEqual([`society>link:${LINK_ID} leads`]);
  expect(await axeViolations(page)).toEqual([]);
});

test("counts in the people's title only those it lists, never someone since erased", async ({ page }) => {
  const [kept] = STALL_PEOPLE.people;
  await open(page, READ, { "GET /api/growth/marketing/people": json({ people: [kept] }) });
  const table = brought(page).getByRole("table");
  await table.getByRole("button", { name: channelNamed("society") }).click();
  await rowOf(table, STALL).getByRole("button", { name: "2", exact: true }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("rowheader")).toHaveText([/Rohan Mehra/]);
  await expect(drawer).toHaveAccessibleName(copy.people.title(1, "leads", STALL));
});

test("says the people are on their way, that they did not come with another go, and when there are none", async ({
  page,
}) => {
  let answered = 0;
  let letGo: () => void = () => undefined;
  const held = new Promise<void>((done) => {
    letGo = done;
  });
  await open(page, READ, {
    "GET /api/growth/marketing/people": async (route: Route) => {
      answered += 1;
      if (answered > 1) return json({ people: [] })(route);
      await held;
      return fails(503, "unavailable")(route);
    },
  });
  const table = brought(page).getByRole("table");
  await table.getByRole("button", { name: channelNamed("society") }).click();
  await rowOf(table, STALL).getByRole("button", { name: "2", exact: true }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toHaveAccessibleName(copy.people.title(2, "leads", STALL));
  await expect(drawer.getByText(states.loading)).toBeVisible();
  letGo();
  await expect(drawer.getByRole("alert")).toContainText(states.failed);
  await drawer.getByRole("button", { name: states.retry }).click();
  await expect(drawer.getByText(copy.people.none)).toBeVisible();
  await expect(drawer.getByRole("table")).toHaveCount(0);
  // Both pressed were erased since: the title counts the none it lists, not the two pressed.
  await expect(drawer).toHaveAccessibleName(copy.people.title(0, "leads", STALL));
});

test("shows no revenue, nor offers it, to someone who may not see money", async ({ page }) => {
  await open(page, WITHOUT_MONEY);
  await expect(page.getByText(copy.tiles.spend, { exact: true })).toBeVisible();
  await expect(page.getByText(copy.tiles.revenue, { exact: true })).toHaveCount(0);
  const panel = brought(page);
  await expect(heads(panel.getByRole("table"))).not.toContainText([cols.revenue]);
  await panel.getByRole("button", { name: words.columns }).click();
  await expect(page.getByRole("checkbox", { name: cols.revenue })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: cols.back })).toHaveCount(0);
});

test("says what holds each Google campaign and Meta ad back, against the limits set", async ({ page }) => {
  await open(page);
  const google = page.getByRole("region", { name: copy.google.title });
  await expect(rowOf(google, GURGAON)).toContainText(copy.held.budget);
  await expect(rowOf(google, BRAND)).toContainText(copy.held.none);
  const meta = page.getByRole("region", { name: copy.meta.title });
  await expect(meta.getByRole("row").filter({ hasText: NOTE })).toContainText(copy.held.arrive);
  await expect(meta.getByRole("row").filter({ hasText: NOTE })).toContainText(copy.rating.low.conversion);
  await expect(meta.getByRole("row").filter({ hasText: REEL })).toContainText(copy.rating.fine);
  await expect(meta.locator("img").first()).toHaveAttribute("src", /^blob:/);
});

test("shows no picture the read did not keep as one, an SVG among them", async ({ page }) => {
  const svg = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')}`;
  await open(page, { ...READ, meta_ads: READ.meta_ads.map((ad) => ({ ...ad, picture: svg })) });
  const meta = page.getByRole("region", { name: copy.meta.title });
  await expect(meta.getByRole("row").filter({ hasText: REEL })).toBeVisible();
  await expect(meta.locator("img")).toHaveCount(0);
});

test("shows an ad's empty picture on the dark theme as on the light", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("mm-ops-theme", "dark");
  });
  await open(page);
  const empty = page.getByRole("region", { name: copy.meta.title }).getByRole("row").filter({ hasText: NOTE });
  const mark = empty.getByRole("rowheader").locator("svg");
  await expect(mark).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
  const [ink, ground] = await mark.evaluate((svg) => [
    getComputedStyle(svg).color,
    getComputedStyle(svg.closest("section") ?? svg).backgroundColor,
  ]);
  expect(ink).not.toBe(ground);
});

for (const theme of ["light", "dark"]) {
  test(`edges the days before's mark in the panel's own colour on the ${theme} theme, so it shows on Meta's part`, async ({
    page,
  }) => {
    await page.addInitScript((chosen) => {
      localStorage.setItem("mm-ops-theme", chosen);
    }, theme);
    await open(page);
    const panel = page.getByRole("region", { name: copy.byDay.title });
    const marks = panel.locator("svg rect[height='2']");
    await expect(marks.first()).toBeVisible();
    const ground = await panel.evaluate((p) => getComputedStyle(p).backgroundColor);
    const looks = await marks.evaluateAll((all) =>
      all.map((m) => {
        const look = getComputedStyle(m);
        return { stroke: look.stroke, wide: parseFloat(look.strokeWidth) >= 1, fill: look.fill };
      }),
    );
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
    for (const look of looks) {
      expect(look).toMatchObject({ stroke: ground, wide: true });
      expect(look.fill).not.toBe(ground);
    }
  });
}

for (const count of [7, 60]) {
  test(`draws ${String(count)} days as high as the table beneath says each came to`, async ({ page }) => {
    const from = addDays(READ.days.to, 1 - count);
    const spend_days = Array.from({ length: count }, (_, at) => ({
      ...{ day: addDays(from, at), leads: 0, booked: 0 },
      google_ads: at === 2 ? 0 : 100_000 * ((at * 7) % 11),
      meta_ads: 100_000 * ((at * 5) % 9),
    }));
    await open(page, { ...READ, days: { ...READ.days, from }, spend_days, before: null });
    const panel = page.getByRole("region", { name: copy.byDay.title });
    await panel.getByText(copy.byDay.every, { exact: true }).click();
    const sums = await panel
      .locator("tbody tr")
      .evaluateAll((rows) =>
        rows
          .map((row) =>
            [...row.querySelectorAll("td")]
              .slice(0, 2)
              .reduce((sum, cell) => sum + Number(cell.textContent.replace(/\D/g, "")), 0),
          )
          .reverse(),
      );
    const heights = await panel.locator("svg > g").evaluateAll((days) => {
      const foot = Number(days[0]?.parentElement?.querySelector(":scope > rect")?.getAttribute("y"));
      return days.map((day) =>
        Math.max(0, ...[...day.querySelectorAll("path")].map((part) => foot - part.getBBox().y)),
      );
    });
    expect(sums).toEqual(spend_days.map((day) => (day.google_ads + day.meta_ads) / 100));
    const most = Math.max(...sums);
    expect(heights).toHaveLength(count);
    // Each of its two parts is drawn to the whole pixel.
    for (const [at, high] of heights.entries()) {
      expect(Math.abs(high - ((sums[at] ?? 0) / most) * Math.max(...heights))).toBeLessThanOrEqual(1.5);
    }
  });
}

/** The dates beneath the spend chart: each inside the chart, none running into the next, and no bar cut off. */
async function datesKeptApart(page: Page) {
  const chart = page.getByRole("region", { name: copy.byDay.title }).locator("svg").first();
  await expect(chart).toBeVisible();
  const drawn = await chart.evaluate((svg) => {
    const box = (svg.parentElement ?? svg).getBoundingClientRect();
    const dates = [...svg.querySelectorAll("text")].map((t) => t.getBoundingClientRect());
    return {
      cut: svg.getBoundingClientRect().width - box.width,
      outside: dates.filter((d) => d.left < box.left - 0.5 || d.right > box.right + 0.5).length,
      touching: dates.slice(1).filter((d, i) => (dates[i]?.right ?? 0) + 2 > d.left).length,
      count: dates.length,
    };
  });
  expect(drawn.count).toBeGreaterThan(1);
  expect(drawn.cut).toBeLessThanOrEqual(0.5);
  expect(drawn.outside).toBe(0);
  expect(drawn.touching).toBe(0);
}

for (const width of [1440, 390]) {
  test(`writes a long chart's dates at ${String(width)} inside it, none running into the next`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, (route: Route) => {
      const from = new URL(route.request().url()).searchParams.get("from");
      let read: MarketingRead = READ;
      if (from === null) read = SINCE_LAUNCH;
      else if (from === LAST_MONTH.days.from) read = LAST_MONTH;
      return route.fulfill({ json: read });
    });
    await expect(brought(page)).toBeVisible();
    await page.getByText(CHOSEN, { exact: true }).click();
    const asked = page.waitForResponse((r) => r.url().includes(`from=${LAST_MONTH.days.from ?? ""}`));
    await page.getByRole("button", { name: DATES.presets.lastMonth }).click();
    const done = page.getByRole("button", { name: DATES.done, exact: true });
    if (await done.isVisible()) await done.click();
    await asked;
    await datesKeptApart(page);
    const all = page.waitForResponse((r) => r.url().includes("/api/growth/marketing") && !r.url().includes("from="));
    await page.getByRole("button", { name: new RegExp(`^${DATES.clear}: `) }).click();
    await all;
    await datesKeptApart(page);
  });
}

test("keeps each Meta ad's row as high at 1024 as at 1440", async ({ page }) => {
  await open(page);
  const rows = page.getByRole("region", { name: copy.meta.title }).locator("table").first().locator("tbody tr");
  await expect(rows.first()).toBeVisible();
  const heights = () => rows.evaluateAll((all) => all.map((r) => Math.round(r.getBoundingClientRect().height)));
  const wide = await heights();
  await page.setViewportSize({ width: 1024, height: 900 });
  await expect.poll(heights).toEqual(wide);
});

test("keeps each ad's name, and what it belongs to, on a line each at 1024 as at 1440", async ({ page }) => {
  await open(page);
  await brought(page)
    .getByRole("radiogroup", { name: words.rows })
    .getByRole("radio", { name: words.levels.ad })
    .click();
  const rows = brought(page).locator("tbody tr");
  const heights = () => rows.evaluateAll((all) => all.map((r) => Math.round(r.getBoundingClientRect().height)));
  const wide = await heights();
  await page.setViewportSize({ width: 1024, height: 900 });
  await expect.poll(heights).toEqual(wide);
});

test("keeps a row that opens nothing unlit under the pointer, the columns kept in view too, at 1024", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await open(page);
  const row = page.getByRole("region", { name: copy.meta.title }).locator("table").first().locator("tbody tr").first();
  const grounds = () =>
    row.evaluate((element) => [...element.children].map((cell) => getComputedStyle(cell).backgroundColor));
  await expect(row).toBeVisible();
  // At rest a kept one hides the figures that pass beneath it.
  const [, kept = ""] = (await grounds()).slice(-2);
  expect((await grounds()).slice(-2)).toEqual([kept, kept]);
  expect(kept).not.toMatch(/, 0\)$/);
  const rest = await grounds();
  await row.hover();
  expect(await grounds()).toEqual(rest);
});

// 1280: the side menu is in full, and Meta's ads run past their panel.
for (const width of [1024, 1280]) {
  test(`keeps what holds each row back, and Meta's rating, in view at ${String(width)} as the figures scroll`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    const kept = { [copy.google.title]: [copy.heldBy], [copy.meta.title]: [copy.meta.rating, copy.heldBy] };
    for (const [title, names] of Object.entries(kept)) {
      const table = page.getByRole("region", { name: title }).locator("table").first();
      await expect(table.getByRole("columnheader", { name: copy.heldBy })).toBeVisible();
      const cells = [
        ...names.map((name) => table.getByRole("columnheader", { name })),
        table.locator("tbody td").last(),
      ];
      const inside = () =>
        Promise.all(
          cells.map((cell) =>
            cell.evaluate((c) => {
              const box = c.closest("[data-table]")?.getBoundingClientRect();
              const own = c.getBoundingClientRect();
              return box !== undefined && own.left >= box.left - 1 && own.right <= box.right + 1;
            }),
          ),
        );
      expect(await inside(), title).toEqual(cells.map(() => true));
    }
  });
}

for (const colorScheme of ["light", "dark"] as const)
  test(`stands every head on its panel's ground, those kept in view too, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(page);
    for (const title of [copy.google.title, copy.meta.title]) {
      const panel = page.getByRole("region", { name: title });
      const heads = panel.locator("table").first().locator("thead th");
      await expect(heads.last()).toBeVisible();
      const ground = await panel.evaluate((card) => getComputedStyle(card).backgroundColor);
      const those = await heads.evaluateAll((all) => all.map((head) => getComputedStyle(head).backgroundColor));
      expect(new Set(those), title).toEqual(new Set([ground]));
    }
  });

test("sets the ad platforms' clicks, GA4's sessions and our visitors side by side, or says GA4 is not read", async ({
  page,
}) => {
  await open(page);
  const agree = page.getByRole("region", { name: copy.agree.title });
  await expect(heads(agree.getByRole("table"))).toHaveText([copy.agree.channel, ...copy.agree.heads, copy.agree.state]);
  // Google: 1,150 clicks, 720 sessions and 740 visitors over the week, one day apart.
  await expect(rowOf(agree, channelNamed("google_ads"))).toContainText(
    ["1,150", "720", "740", "—", states.none, copy.agree.daysApart(1)].join(""),
  );
  await expect(rowOf(agree, channelNamed("meta_ads"))).toContainText(copy.agree.agree);
  await expect(agree.locator("tbody td").first()).toHaveCSS("font-weight", "400");
  // Opened by day, newest first: the days before any page said so have a dash, and so has the total they are in.
  await agree.getByRole("button", { name: channelNamed("meta_ads") }).click();
  const seen = agree.locator("tbody td:nth-of-type(4)");
  await expect(seen).toHaveText([/^—/, /^—/, "52", "52", "52", "52", /^—/, /^—/, /^—/]);
  await expect(agree.getByText(copy.agree.notRead)).toHaveCount(0);

  // Every day known: the total is theirs.
  await open(page, { ...READ, sources: READ.sources.map((day) => ({ ...day, seen: day.seen ?? 60 })) });
  await expect(seen).toHaveText(["584", "388"]);

  await open(page, NO_GA4);
  await expect(page.getByRole("region", { name: copy.agree.title }).getByText(copy.agree.notRead)).toBeVisible();
});

test("says when a failing source was last read, and nothing for those reading well", async ({ page }) => {
  await open(page, META_FAILING);
  const readAt = META_FAILING.reads.find((read) => read.source === "meta_ads")?.read_at ?? "";
  // The page's clock is NOW's, in the same year as the read, so the day has no year.
  const day = indiaDate(readAt);
  const at = `${shortWeekday(day)} ${listDate(day, yearInIndia(Date.parse(NOW)))}, ${clockOf(readAt)}`;
  await expect(page.getByText(copy.stale(copy.sources.meta_ads, at))).toBeVisible();
  await expect(page.getByText(copy.stale(copy.sources.google_ads, at))).toHaveCount(0);
  await expect(page.getByText(copy.stale(copy.sources.ga4, at))).toHaveCount(0);
});

test("says on Meta's panel when where its ads ran is as last read, and nothing while it reads well", async ({
  page,
}) => {
  await open(page, READ);
  const meta = page.getByRole("region", { name: copy.meta.title });
  await expect(meta.getByRole("columnheader", { name: copy.meta.place })).toBeVisible();
  await expect(meta.getByText(copy.meta.placesStale)).toHaveCount(0);

  await open(page, PLACES_FAILING);
  await expect(meta.getByText(copy.meta.placesStale)).toBeVisible();
  await expect(meta.getByRole("columnheader", { name: copy.meta.place })).toBeVisible();

  // None kept from an earlier read: no table, so nothing is "as last read".
  await open(page, { ...PLACES_FAILING, meta_places: [] });
  await expect(meta.getByText(copy.meta.placesUnread)).toBeVisible();
  await expect(meta.getByText(copy.meta.placesStale)).toHaveCount(0);
  await expect(meta.getByRole("columnheader", { name: copy.meta.place })).toHaveCount(0);
});

test("says when nothing was spent and nobody came, and offers another go when the read fails", async ({ page }) => {
  await open(page, NOTHING);
  await expect(page.getByText(copy.empty)).toBeVisible();
  await expect(page.getByText(copy.against(7, THEN))).toHaveCount(0);
  await open(page, fails(503, "unavailable"));
  await expect(page.getByRole("button", { name: /try again/i })).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("gives each line a card, a figure to a line and none for what it has none of, the columns in a sheet", async ({
    page,
  }) => {
    await open(page);
    const panel = brought(page);
    const google = rowOf(panel, channelNamed("google_ads"));
    await expect(google).toContainText(whole(4_200_000));
    const lines = await google
      .locator("td:visible")
      .evaluateAll((cells) => cells.map((c) => c.getBoundingClientRect().top));
    expect(new Set(lines).size).toBe(lines.length);
    await expect(rowOf(panel, channelNamed("society")).locator("td:visible")).not.toContainText(["—"]);
    await panel.getByRole("button", { name: words.columns }).click();
    await expect(page.getByRole("dialog", { name: words.columns })).toBeVisible();
  });

  test("keeps Columns where it stands at every level, the order on a line beneath the tools", async ({ page }) => {
    await open(page);
    const panel = brought(page);
    const columns = panel.getByRole("button", { name: words.columns });
    const levels = panel.getByRole("radiogroup", { name: words.rows });
    const topOf = async (target: Locator) => (await target.boundingBox())?.y ?? -1;
    const atChannels = await topOf(columns);
    const firstCard = await topOf(panel.locator("tbody tr").first());
    await levels.getByRole("radio", { name: words.levels.ad }).click();
    const order = panel.getByRole("combobox", { name: sorts.sortBy });
    await expect(order).toBeVisible();
    expect(await topOf(columns)).toBe(atChannels);
    expect(await topOf(order)).toBeGreaterThan(atChannels + ((await columns.boundingBox())?.height ?? 0) - 1);
    // Only the order's own line comes between the tools and the cards.
    expect(await topOf(panel.locator("tbody tr").first())).toBeGreaterThan(firstCard);
  });

  test("sorts the flat list by any column shown, and opens a channel by a finger's square", async ({ page }) => {
    await open(page);
    const panel = brought(page);
    await expect(panel.getByRole("combobox", { name: sorts.sortBy })).toHaveCount(0);
    const opener = panel.getByRole("button", { name: channelNamed("google_ads") });
    await opener.evaluate((el) => {
      el.scrollIntoView({ block: "center" });
    });
    // A press anywhere on the card is its name's, so one a finger's half above or below the words opens it too.
    for (const [away, isOpen] of [
      [-21, "true"],
      [21, "false"],
    ] as const) {
      const box = await opener.boundingBox();
      await page.mouse.click((box?.x ?? 0) + 40, (box?.y ?? 0) + (box?.height ?? 0) / 2 + away);
      await expect(opener).toHaveAttribute("aria-expanded", isOpen);
    }

    await panel.getByRole("radiogroup", { name: words.rows }).getByRole("radio", { name: words.levels.ad }).click();
    await panel
      .getByRole("combobox", { name: sorts.sortBy })
      .selectOption({ label: sorts.sortedAs(cols.cost_lead, false) });
    await expect(panel.locator("tbody tr").first()).toContainText(NOTE);
    await expect(panel.locator("tbody tr").nth(1)).toContainText(SAME_DAY);
  });
});
