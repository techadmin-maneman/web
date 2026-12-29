// The board's day along the hours: booking and moving were done blind, from a week of cards and a list of days, with no
// picture of who was free when. The board now opens on the day: each technician's visits across the hours, a visit
// opening its drawer, and, with a job in hand, each start it could take there a button that places it.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { answer, BOARD, json, type OpsReply, ROOM } from "./fixtures.ts";
import { press, READ_BOARD, READ_ROOM } from "./dispatch-fixtures.ts";
import { axeViolations } from "../a11y.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";

const copy = opsCopy.dispatch;

type Block = OpsReply<"/api/dispatch">["technicians"][number]["days"][number]["blocks"][number];

test("opens on the day, a row of hours a technician, and places a job in hand at the start chosen", async ({
  page,
}) => {
  await answer(page, { [READ_BOARD]: json(BOARD), [READ_ROOM]: json(ROOM) });
  await page.goto("/dispatch");
  const views = page.getByRole("radiogroup", { name: copy.views.label });
  await expect(views.getByRole("radio", { name: copy.views.day })).toBeChecked();
  const day = page.getByRole("table", { name: copy.day.label("Fri 19 Sep") });
  await expect(day.getByRole("rowheader")).toHaveCount(BOARD.technicians.length);
  expect(await axeViolations(page)).toEqual([]);

  await day.getByRole("button", { name: "Rohit M., " }).click();
  await press(page, "Move visit");
  const place = day.getByRole("button", { name: copy.day.placeLabel("4:00 pm", "Sandeep Yadav") });
  // The hour is said once, over the day.
  await expect(day.getByText("4:00 pm", { exact: true })).toHaveCount(1);
  await place.click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByLabel(copy.move.start)).toHaveValue("2025-09-19T10:30:00.000Z");

  // The week is a click away, and shows the week of cards.
  await page.keyboard.press("Escape");
  await views.getByRole("radio", { name: copy.views.week }).click();
  await expect(page.getByRole("table", { name: copy.day.label("Fri 19 Sep") })).toHaveCount(0);
});

// The day said nothing of the drive to a visit, which the technician's app did.
test("says the drive to each visit, in its drawer too, and none to one with no drive known", async ({ page }) => {
  const [imran, ...others] = BOARD.technicians;
  const [friday, ...week] = imran?.days ?? [];
  const [rohit, vikram] = friday?.blocks ?? [];
  if (imran === undefined || friday === undefined || rohit === undefined || vikram === undefined)
    throw new Error("the board has no visits");
  const blocks = [rohit, { ...vikram, drive_minutes: 24 }];
  const board = { ...BOARD, technicians: [{ ...imran, days: [{ ...friday, blocks }, ...week] }, ...others] };
  await answer(page, { [READ_BOARD]: json(board), [READ_ROOM]: json(ROOM) });
  await page.goto("/dispatch");
  const day = page.getByRole("table", { name: copy.day.label("Fri 19 Sep") });
  const drive = copy.day.drive(24);
  await expect(day.getByRole("cell").filter({ hasText: "Vikram S." })).toContainText(drive);
  await expect(day.getByText(drive)).toHaveCount(1);
  expect(await axeViolations(page)).toEqual([]);

  await day.getByRole("button", { name: "Vikram S., " }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByText(copy.drawer.rows.drive, { exact: true })).toBeVisible();
  await expect(drawer.getByText(copy.drawer.drive(24), { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await day.getByRole("button", { name: "Rohit M., " }).click();
  await expect(drawer.getByText(copy.drawer.rows.area, { exact: true })).toBeVisible();
  await expect(drawer.getByText(copy.drawer.rows.drive, { exact: true })).toHaveCount(0);
});

/** Imran's Friday holding what is made of two visits, opened on Dispatch's day at a desk. */
async function openFriday(page: Page, made: (rohit: Block, vikram: Block) => Block[]) {
  const [imran, ...others] = BOARD.technicians;
  const [friday, ...week] = imran?.days ?? [];
  const [rohit, vikram] = friday?.blocks ?? [];
  if (imran === undefined || friday === undefined || rohit === undefined || vikram === undefined)
    throw new Error("the board has no visits");
  const days = [{ ...friday, blocks: made(rohit, vikram) }, ...week];
  const board = { ...BOARD, technicians: [{ ...imran, days }, ...others] };
  await page.setViewportSize({ width: 1440, height: 900 });
  await answer(page, { [READ_BOARD]: json(board), [READ_ROOM]: json(ROOM) });
  await page.goto("/dispatch");
  return page.getByRole("table", { name: copy.day.label("Fri 19 Sep") });
}

const minutesAfter = (iso: string, minutes: number) => new Date(Date.parse(iso) + minutes * 60_000).toISOString();

// The day drew a drive as words alone, so a technician's time on the road read as free.
test("hatches the drive before its visit, and calls out one longer than the gap", async ({ page }) => {
  // The first is an hour's, though the board sizes it as a slot, an hour and a half; the next is ten minutes after it.
  const day = await openFriday(page, (rohit, vikram) => [
    { ...rohit, minutes: 60, drive_minutes: 30 },
    { ...vikram, drive_minutes: 24, starts_at: minutesAfter(rohit.starts_at, 70) },
  ]);
  const first = day.getByRole("cell").filter({ hasText: "Rohit M." });
  await expect(first).toContainText(copy.day.drive(30));
  await expect(day.getByRole("cell").filter({ hasText: "Vikram S." })).toContainText(copy.routes.tight(24, 10));
  // One hatch: the half hour up to the first visit, and none over it, though the next has too short a gap before it.
  const hatch = day.locator('[data-line="drive"] > rect');
  await expect(hatch).toHaveCount(1);
  const drive = await hatch.boundingBox();
  const visit = await first.boundingBox();
  const halfHour = await day.getByRole("columnheader").nth(1).boundingBox();
  if (drive === null || visit === null || halfHour === null) throw new Error("the day is not drawn");
  expect(Math.abs(drive.x + drive.width - visit.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(drive.width - halfHour.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(visit.width - 2 * halfHour.width)).toBeLessThanOrEqual(1);
  await expect(page.getByText(copy.drawer.rows.drive, { exact: true })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

test("says only the drive where it fits the gap, or the visit before is over", async ({ page }) => {
  const said = async (made: (rohit: Block, vikram: Block) => Block[]) => {
    const day = await openFriday(page, made);
    const next = day.getByRole("cell").filter({ hasText: "Vikram S." });
    await expect(next.getByText(copy.day.drive(24), { exact: true })).toBeVisible();
  };
  await said((rohit, vikram) => [
    { ...rohit, minutes: 60 },
    { ...vikram, drive_minutes: 24, starts_at: minutesAfter(rohit.starts_at, 90) },
  ]);
  await said((rohit, vikram) => [
    { ...rohit, status: "terminated" },
    { ...vikram, drive_minutes: 24, starts_at: minutesAfter(rohit.starts_at, 45) },
  ]);
});

test("begins the day where its first drive does, and never before midnight", async ({ page }) => {
  const opensAt = (hour: string) => expect(page.getByRole("table").getByRole("columnheader").first()).toHaveText(hour);
  await openFriday(page, (rohit) => [{ ...rohit, drive_minutes: 120 }]);
  await opensAt("7:00 am");
  await openFriday(page, (rohit) => [{ ...rohit, drive_minutes: 700 }]);
  await opensAt("12:00 am");
});

// Each half hour's head is painted after the hour's before it, over the end of "12:00 pm".
test("shows each hour's words whole over the half hour after it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await answer(page, { [READ_BOARD]: json(BOARD), [READ_ROOM]: json(ROOM) });
  await page.goto("/dispatch");
  const day = page.getByRole("table", { name: copy.day.label("Fri 19 Sep") });
  const noon = day.getByRole("columnheader", { name: "12:00 pm", exact: true });
  const covered = await noon.evaluate((head) => {
    const words = document.createRange();
    words.selectNodeContents(head);
    const { right, top, height } = words.getClientRects()[0] ?? new DOMRect();
    return document.elementFromPoint(right - 1, top + height / 2)?.closest("th") !== head;
  });
  expect(covered).toBe(false);
});

/** Where the board shows through what is held over it, with the board scrolled to a place: none, or each point. */
async function throughHeld(held: Locator, to: { readonly left?: number; readonly top?: number }) {
  return held.evaluate((each, place) => {
    let box = each.parentElement;
    while (box !== null && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
    box?.scrollTo(place);
    if (box === null || box.scrollLeft + box.scrollTop < 40) return ["the board did not scroll"];
    const seen: string[] = [];
    // A row's cells are what is held, one by one: the row itself scrolls away.
    for (const cell of each.matches("th") ? [each] : each.querySelectorAll("th")) {
      const { left, right, top, bottom } = cell.getBoundingClientRect();
      for (let x = left + 1; x < right; x += 3)
        for (let y = top + 1; y < bottom - 1; y += 3) {
          const over = document.elementFromPoint(x, y);
          if (over?.closest("tbody") && !each.contains(over))
            seen.push(`${String(x)}, ${String(y)}: ${over.textContent}`);
        }
    }
    return seen;
  }, to);
}

/** The half hours of the head with no ground: neither their own, nor that of the hour whose words run over them. */
const groundless = (head: Locator) =>
  head.evaluate((row) =>
    [...row.querySelectorAll<HTMLElement>("th")]
      .filter((step) => {
        if (getComputedStyle(step).backgroundColor !== "rgba(0, 0, 0, 0)") return false;
        const { left, right, top, height } = step.getBoundingClientRect();
        if (right > innerWidth) return false;
        step.style.pointerEvents = "none";
        const under = [left + 1, right - 1].map((x) => document.elementFromPoint(x, top + height / 2)?.closest("th"));
        step.style.pointerEvents = "";
        return under.some((other) => other !== step.previousElementSibling);
      })
      .map((step) => step.dataset.step),
  );

/** Twelve technicians, so the day is taller than its room, each with what is made of a visit at nine. */
const crowd = (made: (visit: Block) => Block) => ({
  ...BOARD,
  technicians: Array.from({ length: 12 }, (_, which) => {
    const [row] = BOARD.technicians;
    const [friday, ...week] = row?.days ?? [];
    const [visit] = friday?.blocks ?? [];
    if (row === undefined || friday === undefined || visit === undefined) throw new Error("the board has no visit");
    const own = String(which).padStart(12, "0");
    const block = { ...made(visit), appointment_id: `77000000-0000-4000-8000-${own}` };
    return { ...row, technician_id: `78000000-0000-4000-8000-${own}`, days: [{ ...friday, blocks: [block] }, ...week] };
  }),
});

// On a wide screen a half hour is wider than its 48 px, and one that begins the day has no hour before it.
for (const [begins, made] of [
  ["on the hour", (visit: Block): Block => visit],
  ["on a half hour", (visit: Block): Block => ({ ...visit, starts_at: minutesAfter(visit.starts_at, -90) })],
] as const) {
  test(`shows nothing of the visits through the hours above them, a day that begins ${begins}`, async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 900 });
    await answer(page, { [READ_BOARD]: json(crowd(made)), [READ_ROOM]: json(ROOM) });
    await page.goto("/dispatch");
    const day = page.getByRole("table", { name: copy.day.label("Fri 19 Sep") });
    await expect(day.getByRole("rowheader")).toHaveCount(12);
    const head = day.locator("thead");
    expect(await groundless(head)).toEqual([]);
    for (const top of [60, 75, 90, 105]) expect(await throughHeld(head, { top })).toEqual([]);
  });
}

test("keeps a visit's words beneath the technicians' names as the week slides", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await answer(page, { [READ_BOARD]: json(crowd((visit) => visit)), [READ_ROOM]: json(ROOM) });
  await page.goto("/dispatch?view=week");
  const name = page.getByRole("rowheader").first();
  await expect(page.getByRole("button", { name: "Rohit M., " }).first()).toBeVisible();
  for (const left of [60, 100]) expect(await throughHeld(name, { left })).toEqual([]);
});

// A visit late in the day was pinned to the board's right edge, over the afternoon, as a table keeps its buttons in view.
test("keeps the day's last hours where they fall when the hours scroll", async ({ page }) => {
  const [imran, ...others] = BOARD.technicians;
  const [friday, ...week] = imran?.days ?? [];
  const visit = friday?.blocks[0];
  if (imran === undefined || friday === undefined || visit === undefined) throw new Error("the board has no visit");
  const late = {
    ...visit,
    appointment_id: "77000000-0000-4000-8000-000000000999",
    starts_at: `${friday.date}T14:00:00.000Z`,
  };
  const board = {
    ...BOARD,
    technicians: [{ ...imran, days: [{ ...friday, blocks: [...friday.blocks, late] }, ...week] }, ...others],
  };
  await page.setViewportSize({ width: 900, height: 800 });
  await answer(page, { [READ_BOARD]: json(board), [READ_ROOM]: json(ROOM) });
  await page.goto("/dispatch");
  const day = page.getByRole("table", { name: copy.day.label("Fri 19 Sep") });
  await expect(day.getByRole("rowheader")).toHaveCount(BOARD.technicians.length);
  const last = day.getByRole("columnheader").last();
  expect(await last.evaluate((head) => getComputedStyle(head).right)).toBe("auto");
});

// A proposed move left no mark on the day it would take the visit to.
test("draws a proposed move on the day it would go to, dashed, opening the visit", async ({ page }) => {
  const [imran, ...others] = BOARD.technicians;
  const [friday, ...week] = imran?.days ?? [];
  const [rohit, ...rest] = friday?.blocks ?? [];
  if (imran === undefined || friday === undefined || rohit === undefined) throw new Error("the board has no visit");
  const proposal = {
    id: "79000000-0000-4000-8000-000000000001",
    date: friday.date,
    window: "evening" as const,
    hours: { start: "15:00", end: "18:00" },
    technician: { name: "Sandeep Yadav", initials: "SY" },
    technician_id: "66000000-0000-4000-8000-000000000002",
    starts_at: `${friday.date}T10:30:00.000Z`,
    expires_at: `${friday.date}T10:30:00.000Z`,
  };
  const board = {
    ...BOARD,
    technicians: [
      { ...imran, days: [{ ...friday, blocks: [{ ...rohit, proposal, drive_minutes: 24 }, ...rest] }, ...week] },
      ...others,
    ],
  };
  await answer(page, { [READ_BOARD]: json(board), [READ_ROOM]: json(ROOM) });
  await page.goto("/dispatch");
  const day = page.getByRole("table", { name: copy.day.label("Fri 19 Sep") });
  const ghost = day.getByRole("button", { name: new RegExp(`^Rohit M\\., .*, ${copy.chips.proposed}$`) });
  await expect(ghost).toBeVisible();
  const row = ghost.locator("xpath=ancestor::tr");
  await expect(row).toContainText("Sandeep Yadav");
  await expect(row).toContainText(copy.chips.proposed);
  // The drive is to the visit as booked, so it is said there alone.
  await expect(row).not.toContainText(copy.day.drive(24));
  await expect(day.getByText(copy.day.drive(24))).toHaveCount(1);
  expect(await axeViolations(page)).toEqual([]);
  await ghost.click();
  await expect(page.getByRole("dialog", { name: "Rohit Malhotra" })).toBeVisible();
});

// The design pins the day's visits nobody is on at the top, and offers who is free to take one.
test("pins the visits nobody is on at the top, and assigns one to a technician free at its time", async ({ page }) => {
  const [job] = BOARD.unassigned;
  if (job === undefined) throw new Error("the board has no job in its tray");
  const today = { ...job, date: "2025-09-19", starts_at: "2025-09-19T06:30:00.000Z" };
  await answer(page, { [READ_BOARD]: json({ ...BOARD, unassigned: [today] }), [READ_ROOM]: json(ROOM) });
  await page.goto("/dispatch");
  const day = page.getByRole("table", { name: copy.day.label("Fri 19 Sep") });
  await expect(day.getByRole("rowheader").first()).toContainText(opsCopy.tasks.groups.unassigned_visit);
  const nobody = day.getByRole("row").filter({ has: page.getByRole("rowheader", { name: /^No technician/ }) });
  await nobody.getByRole("button", { name: `${today.client ?? ""}, ` }).click();

  const drawer = page.getByRole("dialog");
  const free = drawer.getByRole("region", { name: copy.drawer.suggest.title });
  await expect(free.getByRole("radio")).toHaveCount(3);
  await expect(free.getByRole("radio").first()).toBeChecked();
  await free.getByRole("button", { name: /^Assign / }).click();
  await expect(page.getByRole("dialog").getByLabel(copy.move.start)).toHaveValue(today.starts_at);
});

/** Friday with a first fit to come, a consultation and fit late, and a first fit late, each on its own row. */
const FITS = {
  ...BOARD,
  technicians: BOARD.technicians.map((row, index) => ({
    ...row,
    days: row.days.map((day, at) => {
      if (at !== 0) return day;
      const blocks = day.blocks.map((block, n): Block => {
        if (index === 0 && n === 1) return { ...block, type: "first_fit", client: "Fit Due F." };
        if (index === 1) return { ...block, type: "first_fit", one_visit: true, client: "Late One V." };
        if (index === 2) return { ...block, type: "first_fit", client: "Late Fit L." };
        return block;
      });
      return { ...day, blocks };
    }),
  })),
};

// A first fit is drawn in the strong fill, and its client's name and time were drawn on it in the page's words, dark on
// the navy, where nobody could read them. The day reads in both themes, the late ones' too.
for (const theme of ["light", "dark"] as const) {
  test(`draws a first fit's words to read on its fill, in the ${theme} theme`, async ({ page }) => {
    await page.clock.setFixedTime(new Date("2025-09-19T06:30:00.000Z"));
    await page.addInitScript((chosen) => {
      localStorage.setItem("mm-ops-theme", chosen);
    }, theme);
    await answer(page, { [READ_BOARD]: json(FITS), [READ_ROOM]: json(ROOM) });
    await page.goto("/dispatch");
    const day = page.getByRole("table", { name: copy.day.label("Fri 19 Sep") });
    await expect(day.getByRole("button", { name: "Fit Due F., " })).toBeVisible();
    await expect(day.getByRole("button", { name: "Late Fit L." }).first()).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);

    // The time beneath the name: soft on a first fit, late or not, as its state is what warns.
    const colours = (client: string, token: string) =>
      day
        .getByRole("button", { name: `${client}, ` })
        .first()
        .locator("xpath=ancestor::td[1]")
        .evaluate((cell, name) => {
          const time = [...cell.querySelectorAll("span")].find(
            (span) => span.children.length === 0 && span.textContent.includes("·"),
          );
          const probe = document.createElement("span");
          probe.style.color = `var(${name})`;
          document.body.append(probe);
          const wanted = getComputedStyle(probe).color;
          probe.remove();
          return { time: time === undefined ? null : getComputedStyle(time).color, wanted };
        }, token);
    const due = await colours("Fit Due F.", "--visit-fit-soft");
    expect(due.time).toBe(due.wanted);
    const late = await colours("Late Fit L.", "--visit-fit-soft");
    expect(late.time).toBe(late.wanted);
  });
}

test("keeps a visit's words clear and its block edged in a reader's own colours", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await page.clock.setFixedTime(new Date("2025-09-19T04:00:00.000Z"));
  await answer(page, { [READ_BOARD]: json(FITS), [READ_ROOM]: json(ROOM) });
  await page.goto("/dispatch");
  const day = page.getByRole("table", { name: copy.day.label("Fri 19 Sep") });
  const visit = day.getByRole("button", { name: "Fit Due F., " });
  await expect(visit).toHaveCSS("border-top-style", "solid");
  await expect(visit.getByText("Fit Due F.", { exact: true })).toHaveCSS("-webkit-text-stroke-width", "0px");
});

test("rings a first fit inside its fill, where the ring is seen", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2025-09-19T04:00:00.000Z"));
  await answer(page, { [READ_BOARD]: json(FITS), [READ_ROOM]: json(ROOM) });
  await page.goto("/dispatch");
  const visit = page.getByRole("table").getByRole("button", { name: "Fit Due F., " });
  await visit.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(visit).toBeFocused();
  const { width, offset } = await visit.evaluate((block) => {
    const { outlineWidth, outlineOffset } = getComputedStyle(block);
    return { width: parseFloat(outlineWidth), offset: parseFloat(outlineOffset) };
  });
  expect(width).toBeGreaterThan(0);
  expect(-offset).toBeGreaterThan(width);
});
