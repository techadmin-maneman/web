// Dispatch on a phone (docs/decisions/0374-the-consoles-phone-screens.md): the city, the kind of visit and the
// technician chosen from three lists, the day and the week one technician's visits in a list. Every name is made up.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, BOARD, fails, json, type Answers } from "./fixtures.ts";
import { signedInLocally } from "./fixtures/whoami.ts";
import { READ_BOARD } from "./dispatch-fixtures.ts";
import { pageWidth } from "./page-width.ts";
import { dispatch, shell } from "../../apps/ops/src/content.ts";
import { tables } from "../../packages/ui/words.ts";

const PHONE = { width: 390, height: 844 };
const { kinds } = dispatch;
const [IMRAN, , , FAIZAN] = BOARD.technicians;

const citySelect = (page: Page) => page.getByRole("main").getByRole("combobox", { name: shell.city.name });
const kindSelect = (page: Page) => page.getByRole("combobox", { name: kinds.label });
const technicianSelect = (page: Page) => page.getByRole("combobox", { name: dispatch.views.technician });
const visit = (page: Page, title: string) =>
  page.getByRole("region").getByRole("button", { name: new RegExp(`^${title.replaceAll(".", "\\.")}`) });

async function open(
  page: Page,
  view: "day" | "week",
  over: Answers = {},
  now = new Date("2025-09-19T02:30:00Z"),
): Promise<void> {
  await page.clock.setFixedTime(now);
  await page.setViewportSize(PHONE);
  await answer(page, {
    "GET /api/whoami": signedInLocally(["Gurgaon", "Delhi", "Noida"]),
    [READ_BOARD]: json(BOARD),
    ...over,
  });
  await page.goto(`/dispatch?view=${view}`);
  await expect(technicianSelect(page)).toBeEnabled();
}

test("chooses the city, the kind of visit and the technician from three lists, none of them a row of chips", async ({
  page,
}) => {
  const asked: (string | null)[] = [];
  await open(page, "day", {
    [READ_BOARD]: (route) => {
      asked.push(new URL(route.request().url()).searchParams.get("city"));
      return json(BOARD)(route);
    },
  });
  const main = page.getByRole("main");
  await expect(main.getByRole("radiogroup", { name: kinds.label })).toHaveCount(0);
  await expect(citySelect(page).locator("option")).toHaveText([tables.allCities, "Gurgaon", "Delhi", "Noida"]);
  await expect(technicianSelect(page).locator("option")).toHaveText(BOARD.technicians.map((row) => row.name));
  await expect(visit(page, "9:00 am · Rohit M.")).toBeVisible();
  expect(await pageWidth(page)).toBeLessThanOrEqual(PHONE.width);
  expect(await axeViolations(page)).toEqual([]);

  await technicianSelect(page).selectOption({ label: "Arjun Negi" });
  await expect(visit(page, "9:00 am · Gaurav D.")).toBeVisible();
  await expect(visit(page, "9:00 am · Rohit M.")).toHaveCount(0);

  // The technician chosen is kept while another city is read, and the list keeps its place.
  const place = await technicianSelect(page).boundingBox();
  await citySelect(page).selectOption("Delhi");
  await expect.poll(() => asked.at(-1)).toBe("Delhi");
  await expect(technicianSelect(page)).toHaveValue(BOARD.technicians[2]?.technician_id ?? "");
  await expect(technicianSelect(page)).toBeEnabled();
  expect(await technicianSelect(page).boundingBox()).toEqual(place);
});

// A phone has no search box: the link from a technician's page left nobody else to choose, and no way to clear it.
test("opens on the technician its address names, and offers the rest", async ({ page }) => {
  await open(page, "day");
  await page.goto("/dispatch?view=day&find=Faizan%20Ali");
  await expect(page.getByRole("region", { name: /^Faizan Ali/ })).toBeVisible();
  await expect(technicianSelect(page).locator("option")).toHaveText(BOARD.technicians.map((row) => row.name));
  await technicianSelect(page).selectOption({ label: "Arjun Negi" });
  await expect(visit(page, "9:00 am · Gaurav D.")).toBeVisible();
});

test("narrows the day to the kind chosen, and says when the day has none of it", async ({ page }) => {
  await open(page, "day");
  const rohit = visit(page, "9:00 am · Rohit M.");
  await expect(rohit).toBeVisible();

  // Friday has service visits alone.
  await kindSelect(page).selectOption(kinds.first_fit);
  await expect(rohit).toHaveCount(0);
  await expect(page.getByText(kinds.none).first()).toBeVisible();

  await kindSelect(page).selectOption(kinds.service);
  await expect(rohit).toBeVisible();
  await expect(page.getByText(kinds.none)).toHaveCount(0);
});

test("lists a technician's week by day, each day's visits beneath it and its leave said", async ({ page }) => {
  await open(page, "week");
  const day = (name: string) => page.getByRole("region", { name, exact: true });
  await expect(day("Fri 19 Sep").getByRole("listitem")).toHaveText([
    /^9:00 am\s· Rohit M\./,
    /^12:00 pm\s· Vikram S\./,
  ]);
  await expect(day("Sat 20 Sep").getByRole("listitem")).toHaveText([/^9:00 am\s· Sanjay B\./]);
  await expect(day("Wed 24 Sep")).toContainText(dispatch.routes.none);
  const none = await day("Wed 24 Sep").getByText(dispatch.routes.none).boundingBox();
  const name = await day("Wed 24 Sep").getByRole("heading").boundingBox();
  expect(none?.x, "a day with no visits, in line with its name").toBe(name?.x);
  await expect(page.getByRole("button", { name: dispatch.routes.openLabel("Sat 20 Sep") })).toBeVisible();
  expect(await pageWidth(page)).toBeLessThanOrEqual(PHONE.width);
  expect(await axeViolations(page)).toEqual([]);

  await technicianSelect(page).selectOption({ label: "Faizan Ali" });
  await expect(day("Sun 21 Sep")).toContainText(dispatch.board.stranded(1));
  await visit(page, "9:00 am · Dev M.").click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

// The visit was written into the drawer's own entry in the history, which the client's page took the place of.
test("finds the visit open still on Back from its client, and closes it on Back without leaving the board", async ({
  page,
}) => {
  await open(page, "day");
  await visit(page, "9:00 am · Rohit M.").click();
  const drawer = page.getByRole("dialog", { name: "Rohit Malhotra" });
  await drawer.getByRole("heading").getByRole("link").click();
  await expect(page).toHaveURL(/\/clients\//);
  await page.goBack();
  await expect(drawer).toBeVisible();
  await expect(page).toHaveURL(/\/dispatch\?.*visit=/);

  await page.goBack();
  await expect(drawer).toHaveCount(0);
  await expect(page).toHaveURL(/\/dispatch(?!.*visit=)/);
  await page.reload();
  await expect(technicianSelect(page)).toBeEnabled();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

// The week said a technician was away, and the day, where a desk draws a band, only that there were no visits.
test("says a technician's leave on the day as on the week", async ({ page }) => {
  if (IMRAN === undefined || FAIZAN === undefined) throw new Error("the board has technicians");
  const date = BOARD.dates[0];
  const board = {
    ...BOARD,
    technicians: [FAIZAN, IMRAN],
    leave: [FAIZAN, IMRAN].map((row) => ({
      technician_id: row.technician_id,
      from: date,
      to: date,
      from_time: null,
      to_time: null,
      note: null,
    })),
  };
  await open(page, "day", { [READ_BOARD]: json(board) });
  // Imran, the first with a visit that day, has two left to move.
  await expect(page.getByRole("region", { name: /^Imran Qureshi/ })).toContainText(dispatch.board.stranded(2));
  await technicianSelect(page).selectOption({ label: "Faizan Ali" });
  const faizan = page.getByRole("region", { name: /^Faizan Ali/ });
  await expect(faizan.getByText(dispatch.board.away, { exact: true })).toBeVisible();
  await expect(faizan.getByText(dispatch.routes.none)).toHaveCount(0);
});

test("draws a visit where a proposed move would take it, on the day and the week, the drive where it is", async ({
  page,
}) => {
  const board = structuredClone(BOARD);
  const rohit = board.technicians[0]?.days[0]?.blocks[0];
  if (rohit === undefined) throw new Error("the board has Rohit's visit");
  const date = BOARD.dates[0];
  const proposed = {
    ...rohit,
    drive_minutes: 24,
    proposal: {
      id: "79000000-0000-4000-8000-000000000001",
      date,
      window: "evening" as const,
      hours: { start: "15:00", end: "18:00" },
      technician: { name: "Sandeep Yadav", initials: "SY" },
      technician_id: BOARD.technicians[1]?.technician_id ?? "",
      starts_at: `${date}T10:30:00.000Z`,
      expires_at: `${date}T10:30:00.000Z`,
    },
  };
  const technicians = board.technicians.map((row, at) =>
    at === 0
      ? {
          ...row,
          days: row.days.map((each, on) =>
            on === 0 ? { ...each, blocks: [proposed, ...each.blocks.slice(1)] } : each,
          ),
        }
      : row,
  );
  for (const view of ["day", "week"] as const) {
    await open(page, view, { [READ_BOARD]: json({ ...board, technicians }) });
    const booked = visit(page, "9:00 am · Rohit M.").first();
    await expect(booked).toContainText(dispatch.chips.proposal);
    await expect(booked).toContainText(dispatch.day.drive(24));
    await technicianSelect(page).selectOption({ label: "Sandeep Yadav" });
    const ghost = visit(page, "4:00 pm · Rohit M.");
    await expect(ghost).toContainText(dispatch.chips.proposed);
    await expect(ghost).not.toContainText(dispatch.day.drive(24));
    await ghost.click();
    await expect(page.getByRole("dialog", { name: "Rohit Malhotra" })).toBeVisible();
  }
});

test("steps to another week from the row that holds Day and Week, which keeps its place", async ({ page }) => {
  await open(page, "week");
  const day = page.getByText(dispatch.views.day, { exact: true });
  const next = page.getByRole("button", { name: dispatch.tools.next });
  const [one, other] = [await day.boundingBox(), await next.boundingBox()];
  if (one === null || other === null) throw new Error("the row is not drawn");
  // One row: the two stand level.
  expect(Math.abs(one.y + one.height / 2 - (other.y + other.height / 2))).toBeLessThanOrEqual(1);
  await next.click();
  await expect(technicianSelect(page)).toBeEnabled();
  expect(await day.boundingBox()).toEqual(one);
});

test("says there is nobody to choose where the board has no technician, and what failed where it cannot be read", async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await answer(page, { [READ_BOARD]: json({ ...BOARD, technicians: [], unassigned: [], leave: [] }) });
  await page.goto("/dispatch?view=day");
  await expect(page.getByText(dispatch.board.empty)).toBeVisible();
  await expect(technicianSelect(page)).toHaveCount(0);
  await answer(page, { [READ_BOARD]: fails(503, "unavailable") });
  await page.goto("/dispatch?view=day");
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  await expect(technicianSelect(page)).toHaveCount(0);
});

// "Today, Fri 19 Sep" touched both arrows' rules at 360 px, and a wider day ran over them.
test("keeps the longest day clear of its arrows on the narrowest phone", async ({ page }) => {
  await open(page, "day", {}, new Date("2025-09-24T06:30:00.000Z"));
  await page.setViewportSize({ width: 360, height: 740 });
  const day = page.getByRole("button", { name: "Today, Wed 24 Sep" });
  const room = await day.evaluate((button) => {
    const words = document.createRange();
    words.selectNodeContents(button);
    return (button.getBoundingClientRect().width - words.getBoundingClientRect().width) / 2;
  });
  expect(room).toBeGreaterThanOrEqual(4);
  expect(await pageWidth(page)).toBeLessThanOrEqual(360);
});

test("offers no technician of another city's when the city chosen cannot be read", async ({ page }) => {
  await open(page, "day", {
    [READ_BOARD]: (route) =>
      (new URL(route.request().url()).searchParams.get("city") === "Delhi" ? fails(503, "unavailable") : json(BOARD))(
        route,
      ),
  });
  await citySelect(page).selectOption("Delhi");
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  await expect(technicianSelect(page)).toHaveCount(0);
  await citySelect(page).selectOption("Noida");
  await expect(technicianSelect(page)).toBeEnabled();
});

test("lists every visit nobody is on down the page, none of them cut short", async ({ page }) => {
  await open(page, "day");
  const tray = page.getByRole("complementary", { name: dispatch.tray.title });
  expect(await tray.evaluate((box) => box.scrollHeight - box.clientHeight)).toBe(0);
});
