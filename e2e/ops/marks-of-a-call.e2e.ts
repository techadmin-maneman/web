// A visit booked or moved on a call (docs/decisions/0476-a-visit-moved-on-a-call.md): what its drawer on the board and
// its client's Visits say of the call, the way from there to the call, and from the call to the visit.

import type { Page } from "@playwright/test";
import { clients, dispatch } from "../../apps/ops/src/content.ts";
import { onACall as copy } from "../../apps/ops/src/content/on-a-call.ts";
import { timeline } from "../../apps/ops/src/content/timeline.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { openClient, READ_RECORD, READ_TIMELINE, READ_TRANSCRIPT } from "./clients-fixtures.ts";
import { READ_BOARD, READ_ROOM } from "./dispatch-fixtures.ts";
import { BOARD, CLIENT, json, RECORD, ROOM, type Answers, type OpsReply } from "./fixtures.ts";
import { CALLS_TO_US, SAID_TO_US } from "./fixtures/calls-to-us.ts";
import { ROHIT } from "./fixtures/dispatch.ts";
import { TIMELINE_READ_AT } from "./fixtures/timeline.ts";
import { allBut } from "./fixtures/whoami.ts";

type Marks = (typeof BOARD_MARKS)["booked" | "moved"];
const CALL = "us-moved";
const BOARD_MARKS = {
  booked: { at: "2025-09-15T09:05:00.000Z", call: null },
  moved: { at: "2025-09-17T13:20:00.000Z", call: CALL, was_start: "2025-09-20T05:30:00.000Z" },
};
const VISIT_MARKS = {
  booked: { at: "2027-09-18T09:05:00.000Z", call: "us-1" },
  moved: { at: "2027-09-21T13:20:00.000Z", call: CALL, was_start: "2027-09-24T05:30:00.000Z" },
};

/** The board, its first visit theirs and marked so. */
const board = (marks: { booked: Marks | null; moved: typeof BOARD_MARKS.moved | null }) => {
  const read = structuredClone(BOARD) as OpsReply<"/api/dispatch">;
  const block = read.technicians[0]?.days[0]?.blocks[0];
  if (block === undefined) throw new Error("the board has no first visit");
  Object.assign(block, { person: { ...ROHIT, id: CLIENT.id }, on_a_call: marks });
  return read;
};

const [toCome] = RECORD.visits.upcoming;
if (toCome === undefined) throw new Error("the record has no visit to come");
const record = (marks: object) => ({
  ...RECORD,
  visits: { ...RECORD.visits, upcoming: [{ ...toCome, on_a_call: { booked: null, moved: null, ...marks } }] },
});

const [, aCall] = CALLS_TO_US.lines;
const MOVED_IT = {
  ...{ ...aCall, id: CALL, at: VISIT_MARKS.moved.at, told_problem: false, led_to: [], text: "Travelling on Friday." },
  visit: { did: "moved", type: "service", starts_at: toCome.starts_at, cancelled: false },
};

const ANSWERS = {
  [READ_TIMELINE]: json({ lines: [MOVED_IT, ...CALLS_TO_US.lines] }),
  [READ_TRANSCRIPT]: json(SAID_TO_US),
  [READ_RECORD]: json(record(VISIT_MARKS)),
} as Answers;

const plain = (words: string) => words.replaceAll("\u00a0", " ");
const callDrawer = (page: Page) => page.getByRole("dialog", { name: timeline.callToUs.title });
const visitDrawer = (page: Page) => page.getByRole("dialog", { name: ROHIT.name });
/** Its block on the board, and its line in a phone's list, which has their next visit too. */
const ITS_BLOCK = /^(Rohit M\., Fri 19 Sep, 9:00 am|9:00 am · Rohit M\.)/;
/** What a row of the visit's drawer says. */
const row = async (page: Page, name: string) =>
  plain(
    await visitDrawer(page)
      .getByRole("term")
      .filter({ hasText: new RegExp(`^${name}$`) })
      .locator("+ dd")
      .innerText(),
  );

async function openBoard(page: Page, marks: Parameters<typeof board>[0], over: Answers = {}): Promise<void> {
  await page.clock.setFixedTime(new Date("2025-09-19T02:30:00Z"));
  const read = { [READ_BOARD]: json(board(marks)), [READ_ROOM]: json(ROOM) };
  await openClient(page, "/dispatch?view=week", { ...ANSWERS, ...read, ...over });
  await page.getByRole("button", { name: ITS_BLOCK }).first().click();
  await expect(visitDrawer(page)).toBeVisible();
}

async function openVisits(page: Page, marks: object = VISIT_MARKS): Promise<void> {
  await page.clock.setFixedTime(TIMELINE_READ_AT);
  await openClient(page, `/clients/${CLIENT.id}/visits`, { ...ANSWERS, [READ_RECORD]: json(record(marks)) });
  await expect(page.getByRole("region", { name: clients.visits.title, exact: true })).toBeVisible();
}

/** Each of the words' boxes that runs past the cell, row or drawer that holds them. */
const cut = (page: Page, words: string) =>
  page
    .getByText(words)
    .last()
    .evaluate((found) => {
      const holds = found.closest("td, li, dd") ?? document.body;
      const range = document.createRange();
      range.selectNodeContents(found.closest("span:not(a *)")?.parentElement ?? found);
      const { left, right } = holds.getBoundingClientRect();
      const past = [...range.getClientRects()].filter((box) => box.left < left - 1 || box.right > right + 1);
      return past.length + Number(holds.scrollWidth > holds.clientWidth + 1);
    });

test("the board's drawer says which calls booked and moved a visit, and leads to the one on the Timeline", async ({
  page,
}) => {
  await openBoard(page, BOARD_MARKS);
  // The first call is not on the Timeline yet: words alone. A link's says its row's name first, unseen.
  expect(await row(page, copy.rows.booked)).toBe("On a call, Mon 15 Sep, 2:35 pm");
  expect(await row(page, copy.rows.moved)).toBe("Moved ·\nOn a call, Wed 17 Sep, 6:50 pm\nWas Sat 20 Sep, 11:00 am");
  await expect(visitDrawer(page).getByRole("link", { name: copy.how })).toHaveCount(1);
  expect(await axeViolations(page)).toEqual([]);
  await visitDrawer(page).getByRole("link", { name: copy.how }).click();
  await expect(callDrawer(page)).toContainText("Travelling on Friday.");
});

test("the board's drawer has neither row for a visit no call touched", async ({ page }) => {
  await openBoard(page, { booked: null, moved: null });
  await expect(visitDrawer(page).getByRole("term").filter({ hasText: dispatch.drawer.rows.state })).toBeVisible();
  await expect(visitDrawer(page).getByText(copy.how)).toHaveCount(0);
});

test("someone who may not open clients reads the words, and no link", async ({ page }) => {
  await openBoard(page, BOARD_MARKS, { "GET /api/whoami": allBut((call) => call === "POST /api/clients/find") });
  expect(await row(page, copy.rows.moved)).toContain("On a call, Wed 17 Sep, 6:50 pm");
  await expect(visitDrawer(page).getByRole("link", { name: copy.how })).toHaveCount(0);
});

test("Visits leads to the call that moved a visit, once: closed, a reload does not open it again", async ({ page }) => {
  await openVisits(page);
  await expect(page.getByText(copy.line.booked)).toHaveCount(0);
  await page.getByRole("link", { name: copy.line.moved }).click();
  await expect(callDrawer(page)).toContainText("Travelling on Friday.");
  await page.keyboard.press("Escape");
  await expect(callDrawer(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("region", { name: timeline.title, exact: true }).getByRole("listitem")).not.toHaveCount(
    0,
  );
  await expect(callDrawer(page)).toHaveCount(0);
});

test("Visits says a visit was booked on a call where nobody has moved it on one", async ({ page }) => {
  await openVisits(page, { booked: VISIT_MARKS.booked });
  await expect(page.getByRole("link", { name: copy.line.booked })).toBeVisible();
  await expect(page.getByText(copy.line.moved)).toHaveCount(0);
});

test("a call that is not on the Timeline opens the Timeline alone", async ({ page }) => {
  await page.clock.setFixedTime(TIMELINE_READ_AT);
  await openClient(page, `/clients/${CLIENT.id}/timeline?call=nobodys`, ANSWERS);
  await expect(page.getByRole("region", { name: timeline.title, exact: true }).getByRole("listitem")).not.toHaveCount(
    0,
  );
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the call says it moved a visit, and leads to it", async ({ page }) => {
  await page.clock.setFixedTime(TIMELINE_READ_AT);
  await openClient(page, `/clients/${CLIENT.id}`, ANSWERS);
  await page.getByRole("button", { name: "Called us, moved a visit" }).click();
  await expect(callDrawer(page).getByText("Moved a visit")).toBeVisible();
  await callDrawer(page).getByRole("link", { name: "Service visit, Sat 25 Sep, 9:00 am" }).click();
  await expect(page.getByRole("region", { name: clients.visits.title, exact: true })).toBeVisible();
  await expect(callDrawer(page)).toHaveCount(0);
});

for (const width of [1440, 1280, 1024, 768, 390, 320])
  test(`none of the words is cut at ${String(width)}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openVisits(page);
    expect(await cut(page, copy.line.moved)).toBe(0);
    await openBoard(page, BOARD_MARKS);
    expect(await cut(page, copy.how)).toBe(0);
  });
