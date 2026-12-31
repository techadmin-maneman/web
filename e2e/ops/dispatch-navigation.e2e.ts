import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, BOARD, chooseCity, fails, json, ROHIT, ROOM, signedInLocally } from "./fixtures.ts";
import {
  BOARD_PATH,
  READ_BOARD,
  READ_ROOM,
  MOVE_IT,
  ROHIT_BLOCK,
  moveTo,
  ROHIT_JOB,
  open,
  press,
} from "./dispatch-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";

// The brief's "city and week picker"; the route took both, and the board sent neither.
test("moves between weeks and cities, asking the route for each", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === BOARD_PATH) asked.push(url.search);
  });
  await open(page, { "GET /api/whoami": signedInLocally(["Gurgaon", "Delhi"]) });

  await page.getByRole("button", { name: opsCopy.dispatch.tools.next }).click();
  await expect.poll(() => asked.at(-1)).toBe("?from=2025-09-26");
  await chooseCity(page, "Delhi");
  await expect.poll(() => asked.at(-1)).toBe("?from=2025-09-26&city=Delhi");
  // The week between the steps (the answer here is always the same week) brings this week back.
  await page.getByRole("button", { name: "19 to 25 Sep", exact: true }).click();
  await expect.poll(() => asked.at(-1)).toBe("?city=Delhi");
});

// A technician's page shows their days by linking here with the week and their name.
test("opens on the week and the search a link asks for", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === BOARD_PATH) asked.push(url.search);
  });
  await answer(page, { [READ_BOARD]: json(BOARD), [READ_ROOM]: json(ROOM) });
  await page.goto("/dispatch?from=2025-09-19&find=Sohna");

  await expect(page.getByRole("searchbox", { name: opsCopy.dispatch.tools.find })).toHaveValue("Sohna");
  await expect(page.getByRole("rowheader")).toHaveText(["Faizan AliSohna Rd"]);
  await expect.poll(() => asked[0]).toBe("?from=2025-09-19");
});

// "Move in Dispatch" landed on this week's bare board, and Back from a client reset it.
test("opens the visit a link names, in its drawer, on the week the link asks for", async ({ page }) => {
  // A day of the board's own week, so that a block's day is said without its year.
  await page.clock.setFixedTime(new Date("2025-09-19T02:30:00Z"));
  await answer(page, { [READ_BOARD]: json(BOARD), [READ_ROOM]: json(ROOM) });
  await page.goto(`/dispatch?from=2025-09-19&visit=${ROHIT_JOB?.appointment_id ?? ""}`);

  await expect(page.getByRole("dialog", { name: "Rohit Malhotra" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: opsCopy.CLOSE, exact: true }).click();
  await expect(page.getByRole("button", { name: ROHIT_BLOCK })).toBeFocused();
  await expect(page).toHaveURL(/\/dispatch\?from=2025-09-19$/);
});

test("keeps its week, city, search and open visit in the address, so Back from a client finds it as it was", async ({
  page,
}) => {
  await open(page, { "GET /api/whoami": signedInLocally(["Gurgaon", "Delhi"]) });
  await page.getByRole("button", { name: opsCopy.dispatch.tools.next }).click();
  await chooseCity(page, "Delhi");
  await page.getByRole("searchbox", { name: opsCopy.dispatch.tools.find }).fill("Rohit");
  await press(page, opsCopy.dispatch.board.found(ROHIT_BLOCK));
  const kept = `?from=2025-09-26&city=Delhi&find=Rohit&visit=${ROHIT_JOB?.appointment_id ?? ""}`;
  await expect.poll(() => new URL(page.url()).search).toBe(kept);

  await page.getByRole("dialog").getByRole("heading").getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/clients/${ROHIT.id}/visits$`));
  await page.goBack();

  await expect(page.getByRole("dialog", { name: "Rohit Malhotra" })).toBeVisible();
  await expect(page.getByRole("banner").getByRole("button", { name: opsCopy.shell.city.label("Delhi") })).toBeVisible();
  await expect(page.getByRole("searchbox", { name: opsCopy.dispatch.tools.find })).toHaveValue("Rohit");
});

// 168 technicians made a board 15,000 px tall whose day headers scrolled away, with no way to find a row.
test("keeps its header row and technicians' column in place, and finds a row by name, zone or client", async ({
  page,
}) => {
  await open(page);
  const position = (element: HTMLElement) => getComputedStyle(element).position;
  expect(await page.getByRole("columnheader").first().evaluate(position)).toBe("sticky");
  expect(await page.getByRole("rowheader").first().evaluate(position)).toBe("sticky");

  const find = page.getByRole("searchbox", { name: opsCopy.dispatch.tools.find });
  await find.fill("Sohna");
  await expect(page.getByRole("rowheader")).toHaveText(["Faizan AliSohna Rd"]);
  await find.fill("kabir");
  await expect(page.getByRole("rowheader")).toHaveText(["Arjun NegiDLF 1–5"]);
  await find.fill("nobody");
  await expect(page.getByText("Nothing this week matches “nobody”.")).toBeVisible();
});

// An area on a block found nothing, and a client found left a row of eight with no sign of theirs.
test("finds a visit by its area or its client, and outlines the blocks it found", async ({ page }) => {
  await open(page);
  const find = page.getByRole("searchbox", { name: opsCopy.dispatch.tools.find });
  const found = page.locator("[data-match]");

  await find.fill("dlf 4");
  await expect(page.getByRole("rowheader")).toHaveCount(2);
  await expect(found).toHaveCount(2);
  await expect(found.first()).toHaveAccessibleName(
    "Vikram S., Fri 19 Sep, 12:00 pm, DLF 4, Service visit, matches the search",
  );

  await find.fill("Sanjay");
  await expect(found).toHaveCount(1);
  await expect(found).toHaveAccessibleName("Sanjay B., Sat 20 Sep, 9:00 am, Sec 43, First fit, matches the search");

  // A technician found by name has no one block to point at.
  await find.fill("Faizan");
  await expect(page.getByRole("rowheader")).toHaveCount(1);
  await expect(found).toHaveCount(0);
});

// Where every visit has a technician there is no tray to see; a full one runs beneath the week, as wide as it.
test("draws no tray with nothing unassigned, and a full one beneath the board, across its width", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, { [READ_BOARD]: json({ ...BOARD, unassigned: [] }) });
  await expect(page.getByRole("complementary", { name: opsCopy.dispatch.tray.title })).toHaveCount(0);

  await open(page);
  const unassigned = page.getByRole("complementary", { name: opsCopy.dispatch.tray.title });
  const tray = await unassigned.boundingBox();
  const board = await page.getByRole("table").first().boundingBox();
  const main = await page.getByRole("main").boundingBox();
  if (tray === null || board === null || main === null) throw new Error("the tray or the board is not drawn");
  expect(tray.y).toBeGreaterThan(board.y);
  expect(tray.x).toBeLessThan(board.x + board.width / 2);
  expect(tray.width).toBeGreaterThan(main.width * 0.9);
  // Every job's words start as high in its cell, however many lines each has.
  const starts = await unassigned.getByRole("listitem").evaluateAll((jobs) =>
    jobs.map((job) => {
      const words = job.querySelector("button > *")?.getBoundingClientRect().top ?? 0;
      return Math.round(words - job.getBoundingClientRect().top);
    }),
  );
  expect(starts.length).toBeGreaterThan(1);
  expect(new Set(starts).size).toBe(1);
  // Their words start where the page's do, and the rule beneath them runs the tray's whole width.
  const name = await unassigned.getByRole("button").first().locator("span").nth(1).boundingBox();
  const title = await unassigned.getByRole("heading").boundingBox();
  const list = await unassigned.getByRole("list").boundingBox();
  expect(name?.x).toBe(title?.x);
  expect(list).toMatchObject({ x: tray.x, width: tray.width });
});

// At 1280 wide and 200% zoom the days shrank to 15 px and the navigation ran off the page.
test("keeps every day readable, and the navigation in reach, at 200% zoom", async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 450 });
  await open(page);
  for (const head of await page.getByRole("columnheader").all()) {
    expect((await head.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(96);
  }
  // Too narrow to keep the navigation beside the page, the header's Menu brings it in.
  await page.getByRole("button", { name: opsCopy.shell.menu }).click();
  const settings = page
    .getByRole("navigation", { name: opsCopy.shell.title })
    .getByRole("link", { name: opsCopy.shell.settings, exact: true });
  await settings.scrollIntoViewIfNeeded();
  await expect(settings).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(settings).toBeHidden();
});

test("meets WCAG 2.2 AA on the board, the drawer, a job in hand, the picker and a refusal", async ({ page }) => {
  await open(page, { [MOVE_IT]: fails(409, "clash") });
  expect(await axeViolations(page)).toEqual([]);

  await press(page, ROHIT_BLOCK);
  await expect(page.getByRole("dialog", { name: "Rohit Malhotra" })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  await press(page, "Move visit");
  await expect(page.getByLabel(opsCopy.dispatch.landing.list)).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  await moveTo(page, "Sandeep Yadav", "Sat 20 Sep");
  expect(await axeViolations(page)).toEqual([]);

  await page.getByRole("radio", { name: "Client asked" }).check();
  await page.getByRole("button", { name: opsCopy.dispatch.move.send }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

test("Escape lets go of the picker, then of the move itself", async ({ page }) => {
  await open(page);
  await press(page, ROHIT_BLOCK);
  await press(page, "Move visit");
  await moveTo(page, "Sandeep Yadav", "Sat 20 Sep");
  await expect(page.getByRole("dialog")).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Moving Rohit M.")).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.getByText("Moving Rohit M.")).toBeHidden();
});
