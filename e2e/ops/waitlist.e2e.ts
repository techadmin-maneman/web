// The Waitlist and the launch. Nothing is sent until the second
// press: choosing a pincode only asks the API what a launch would send, and
// the panel shows both counts so the gap between them is visible.

import type { Page, Route } from "@playwright/test";
import { DISMISS, states } from "../../packages/ui/words.ts";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, AREAS, fails, IN_MUMBAI, json, LAUNCHED, MUMBAI_PEOPLE, PREVIEW, type Call } from "./fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import * as areasCopy from "../../apps/ops/src/content/areas.ts";

const LAUNCH = "/api/pincodes/400050/launch";
const LAUNCH_IT: Call = `POST ${LAUNCH}`;

/** Answers the launch route with the preview while confirm is false, then `confirmed` once it is true. */
function launchRoute(confirmed = json(LAUNCHED)) {
  return (route: Route) => {
    const body = route.request().postDataJSON() as { confirm: boolean };
    return body.confirm ? confirmed(route) : json(PREVIEW)(route);
  };
}

async function open(page: Page, confirmed?: ReturnType<typeof json>): Promise<void> {
  await answer(page, { "GET /api/waitlist": json(AREAS), [LAUNCH_IT]: launchRoute(confirmed) });
  await page.goto("/waitlist");
  await expect(page.getByRole("heading", { level: 1, name: opsCopy.shell.sections.waitlist })).toBeVisible();
}

// The redesign says beside the title how many wait, across the pincodes listed.
test("says beside its title how many are waiting", async ({ page }) => {
  await open(page);
  const total = AREAS.areas.reduce((sum, each) => sum + each.waiting, 0);
  await expect(
    page.getByRole("main").getByText(areasCopy.waitlist.waitingCount(total, AREAS.more), { exact: true }),
  ).toBeVisible();
});

test("lists the pincodes with their counts, and marks the ones we already come to", async ({ page }) => {
  await open(page);
  const bandra = page.getByRole("row").filter({ hasText: "400050" });
  await expect(bandra).toContainText("Bandra W");
  await expect(bandra).toContainText("117");
  await expect(bandra).toContainText("84");
  await expect(bandra).toContainText("4 Feb 2027");
  // Sector 65 is served, so it offers no launch; it offers to tell whoever there is still untold (e2e/ops/launch.e2e.ts).
  const served = page.getByRole("row").filter({ hasText: "122018" });
  await expect(served).toContainText(areasCopy.waitlist.live);
  await expect(served.getByRole("button")).toHaveAccessibleName("Tell those waiting in 122018, Sector 65");
});

/** How many lines each heading's words stand on. */
const linesOfHeadings = (page: Page) =>
  page.getByRole("table").evaluate((table) =>
    [...table.querySelectorAll("thead th")].map((head) => {
      const words = document.createRange();
      words.selectNodeContents(document.createTreeWalker(head, NodeFilter.SHOW_TEXT).nextNode() ?? head);
      return new Set([...words.getClientRects()].map((line) => Math.round(line.bottom))).size;
    }),
  );

// The area was packed into what the figure columns left, each drawn wider than it needs.
test("gives the area and the city the room the figures leave, and each figure its own width", async ({ page }) => {
  await open(page);
  // Read at one moment: the pincodes to open next, come after the list, leave the table less room.
  const widths = await page.getByRole("table").evaluate((table) => ({
    table: table.getBoundingClientRect().width,
    columns: Object.fromEntries(
      [...table.querySelectorAll("thead th")].map((head) => [
        head.textContent.trim(),
        head.getBoundingClientRect().width,
      ]),
    ),
  }));
  const width = (name: string) => widths.columns[name] ?? 0;
  // Each heading on one line: a word too long for its column stands on two.
  expect(await linesOfHeadings(page)).toEqual(areasCopy.waitlist.columns.map(() => 1));
  // The first and the last hold the panel’s 20 px edge too.
  const figures = { Pincode: 96, Waiting: 72, Oldest: 76, Referred: 72, "To tell": 82 };
  for (const [name, wide] of Object.entries(figures)) expect(Math.round(width(name)), name).toBe(wide);
  const taken = Object.values(figures).reduce((sum, wide) => sum + wide, 0);
  const [area, city] = [width("Area"), width(areasCopy.waitlist.columns[2])];
  expect(Math.abs(area + city - (widths.table - taken))).toBeLessThan(2);
  expect(Math.abs(area - city)).toBeLessThan(2);
});

// The waitlist was read whole, however many pincodes had people waiting.
test("says when more pincodes are waiting than the table lists", async ({ page }) => {
  await answer(page, { "GET /api/waitlist": json({ ...AREAS, more: true }) });
  await page.goto("/waitlist");
  await expect(page.getByText(areasCopy.waitlist.more)).toBeVisible();
});

test("asks what a launch would send before anything goes out", async ({ page }) => {
  await open(page);
  const asked = page.waitForRequest(LAUNCH);
  await page.getByRole("button", { name: "Mark 400050 live, Bandra W" }).click();
  expect((await asked).postDataJSON()).toEqual({ confirm: false });

  const panel = page.getByRole("dialog", { name: "Mark 400050 live" });
  await expect(panel.getByText("Messages 84 people")).toBeVisible();
  await expect(panel.getByText(areasCopy.areas.launch.rows.waiting)).toBeVisible();
  await expect(panel.getByText(areasCopy.areas.launch.rows.alerts, { exact: true })).toBeVisible();
  await expect(panel.getByText(areasCopy.areas.launch.rows.referred)).toBeVisible();
  await expect(panel).toContainText("Mane Man now comes to Bandra W");
  await expect(panel).toContainText(areasCopy.areas.launch.note(33));
});

test("launches the pincode on the second press, and says how many went out", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Mark 400050 live, Bandra W" }).click();
  await expect(page.getByText("Messages 84 people")).toBeVisible();

  // The first call was the preview; this one confirms it, and only this one sends anything.
  const sent = page.waitForRequest((request) => request.url().includes(LAUNCH) && request.method() === "POST");
  await page.getByRole("button", { name: "Send to 84" }).click();
  expect((await sent).postDataJSON()).toEqual({ confirm: true });
  await expect(page.getByRole("status").filter({ hasText: "Live." })).toHaveText("Live. 84 messages on their way.");
});

test("closes the panel on Not now, without sending anything", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Mark 400050 live, Bandra W" }).click();
  await page.getByRole("button", { name: DISMISS.cancel }).click();
  await expect(page.getByText("Messages 84 people")).toBeHidden();
});

test("says so when the launch is refused, and keeps the panel open", async ({ page }) => {
  await open(page, fails(404, "not_found"));
  await page.getByRole("button", { name: "Mark 400050 live, Bandra W" }).click();
  await page.getByRole("button", { name: "Send to 84" }).click();
  await expect(page.getByRole("alert")).toContainText(areasCopy.areas.launch.errors.not_found);
  await expect(page.getByRole("button", { name: "Send to 84" })).toBeVisible();
});

test("says nobody is waiting when the list is empty", async ({ page }) => {
  await answer(page, { "GET /api/waitlist": json({ areas: [], more: false, cities: [] }) });
  await page.goto("/waitlist");
  await expect(page.getByText(areasCopy.waitlist.empty)).toBeVisible();
});

test("meets WCAG 2.2 AA with the list, and with the launch panel open", async ({ page }) => {
  await open(page);
  expect(await axeViolations(page)).toEqual([]);

  await page.getByRole("button", { name: "Mark 400050 live, Bandra W" }).click();
  await expect(page.getByText("Messages 84 people")).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

test("sorts the waitlist by a column, and narrows it by a search", async ({ page }) => {
  await open(page);
  const rows = page.getByRole("table").getByRole("row");
  await page.getByRole("button", { name: areasCopy.areas.add.pincode, exact: true }).click();
  await expect(page.getByRole("columnheader", { name: areasCopy.areas.add.pincode, exact: true })).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
  await expect(rows.nth(1)).toContainText("122018");
  await page.getByRole("searchbox", { name: opsCopy.tables.search }).fill("bandra");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toContainText("400050");
});

// docs/decisions/0424-a-city-with-no-pincode.md
test.describe("by city", () => {
  const PUNE = { ...AREAS.areas[0], pincode: "411001", area: null, city: null, place: "Pune, Maharashtra" };
  const UNLISTED = { ...PUNE, pincode: "899999", place: null };
  const LIST = { ...AREAS, areas: [...AREAS.areas, PUNE, UNLISTED, IN_MUMBAI] };
  const PEOPLE: Call = "GET /api/waitlist/people";
  const { people } = areasCopy.waitlist;
  const opener = (page: Page) => page.getByRole("button", { name: areasCopy.waitlist.who("Mumbai") });
  const drawer = (page: Page) => page.getByRole("dialog", { name: "Mumbai" });

  async function openList(page: Page, named: ReturnType<typeof json> = json(MUMBAI_PEOPLE)) {
    await answer(page, { "GET /api/waitlist": json(LIST), [PEOPLE]: named });
    await page.goto("/waitlist");
    await expect(opener(page)).toBeVisible();
  }

  test("names every row's city, served or not, and sorts and searches by it", async ({ page }) => {
    await openList(page);
    const row = (text: string) => page.getByRole("row").filter({ hasText: text });
    await expect(row("400050").getByRole("cell").nth(1)).toHaveText("Mumbai");
    await expect(row("411001")).toContainText("Pune, Maharashtra");
    await expect(row("411001")).toContainText(areasCopy.waitlist.notHeld);
    await page.getByRole("button", { name: areasCopy.waitlist.columns[2], exact: true }).click();
    await expect(page.getByRole("columnheader", { name: areasCopy.waitlist.columns[2], exact: true })).toHaveAttribute(
      "aria-sort",
      "ascending",
    );
    await page.getByRole("searchbox", { name: opsCopy.tables.search }).fill("mumbai");
    await expect(page.getByRole("table").getByRole("row")).toHaveCount(4);
    await page.getByRole("searchbox", { name: opsCopy.tables.search }).fill("no pincode");
    await expect(page.getByRole("table").getByRole("row")).toHaveCount(2);
    expect(await axeViolations(page)).toEqual([]);
  });

  // From 601 px it is a table, not a phone's cards, with two columns of names among its figures.
  test("keeps each name inside its own column in a window little wider than a phone's", async ({ page }) => {
    await openList(page);
    for (const width of [601, 640, 680, 760, 761]) {
      await page.setViewportSize({ width, height: 900 });
      // The area and the city, whose longest word is never broken to fit either.
      const past = await page
        .getByRole("table")
        .locator("tbody td:nth-child(-n + 3)")
        .evaluateAll((cells) =>
          cells
            .filter((cell) => {
              cell.style.overflowWrap = "normal";
              return cell.scrollWidth > cell.clientWidth;
            })
            .map((cell) => cell.textContent),
        );
      expect(past, `at ${String(width)}`).toEqual([]);
    }
  });

  test("opens who gave no pincode, with who will not be messaged, each going to their page", async ({ page }) => {
    const asked = page.waitForRequest((request) => request.url().includes("/api/waitlist/people"));
    await openList(page);
    await opener(page).click();
    expect(new URL((await asked).url()).searchParams.get("city")).toBe("Mumbai");
    const rows = drawer(page).getByRole("listitem");
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText("Aditya Rao");
    await expect(rows.nth(0)).toContainText(people.added(true, "3 May 2027"));
    await expect(rows.nth(0)).toContainText(people.optedIn);
    await expect(rows.nth(1)).toContainText(people.added(false, "9 May 2027"));
    await expect(rows.nth(1)).toContainText(people.noConsent);
    // One who has given no name goes by their number.
    await expect(rows.nth(2)).toContainText("98100");
    expect(await axeViolations(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(opener(page)).toBeFocused();
    await opener(page).click();
    await rows.nth(0).getByRole("link").click();
    await expect(page).toHaveURL(/clients\/a1b2c3d4-0000-4000-8000-000000000001/);
  });

  test("offers to try again where the names did not come", async ({ page }) => {
    let down = true;
    await openList(page, (route) => (down ? fails(500, "internal_error") : json(MUMBAI_PEOPLE))(route));
    await opener(page).click();
    const again = drawer(page).getByRole("button", { name: states.retry });
    await expect(again).toBeVisible();
    down = false;
    await again.click();
    await expect(drawer(page).getByRole("listitem")).toHaveCount(3);
  });

  test("counts those who gave the city alone among whom a launch messages", async ({ page }) => {
    const preview = { ...PREVIEW, in_city: 3, alerts: 85 };
    await answer(page, { "GET /api/waitlist": json(LIST), [LAUNCH_IT]: json(preview) });
    await page.goto("/waitlist");
    await page.getByRole("button", { name: "Mark 400050 live, Bandra W" }).click();
    const panel = page.getByRole("dialog", { name: "Mark 400050 live" });
    await expect(panel.getByText("Messages 85 people")).toBeVisible();
    await expect(panel.getByText(areasCopy.areas.launch.rows.inCity("Mumbai"))).toBeVisible();
    await expect(panel).toContainText(areasCopy.areas.launch.note(117 + 3 - 85));
  });
});
