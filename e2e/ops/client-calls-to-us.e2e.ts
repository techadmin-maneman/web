// The calls a client or a lead made to us (docs/decisions/0470-calls-to-us.md), on their Timeline and in the drawer each
// opens: what it came to, the task it led to, and what was said.

import type { Page } from "@playwright/test";
import { timeline as copy } from "../../apps/ops/src/content/timeline.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { openClient, READ_RECORD, READ_TIMELINE, READ_TRANSCRIPT } from "./clients-fixtures.ts";
import { CLIENT, json, NEW_RECORD, type Answers } from "./fixtures.ts";
import { CALLS_TO_US, NEW_CALLER, SAID_TO_US } from "./fixtures/calls-to-us.ts";
import { TIMELINE_READ_AT } from "./fixtures/timeline.ts";
import { allBut } from "./fixtures/whoami.ts";

async function openStory(page: Page, over: Answers = {}): Promise<string[]> {
  const asked: string[] = [];
  page.on("request", (request) => asked.push(new URL(request.url()).pathname));
  await page.clock.setFixedTime(TIMELINE_READ_AT);
  const answers = { [READ_TIMELINE]: json(CALLS_TO_US), [READ_TRANSCRIPT]: json(SAID_TO_US), ...over };
  await openClient(page, `/clients/${CLIENT.id}`, answers);
  return asked;
}

const story = (page: Page) => page.getByRole("region", { name: copy.title, exact: true });
const plain = (words: string) => words.replaceAll("\u00a0", " ");
const told = async (page: Page) => (await story(page).getByRole("listitem").allTextContents()).map(plain);
const line = (page: Page, words: string | RegExp) => story(page).getByRole("button", { name: words });
/** One of two lines of the same words, told apart by its note. */
const noted = (page: Page, note: string) =>
  story(page).getByRole("listitem").filter({ hasText: note }).getByRole("button");
const drawer = (page: Page) => page.getByRole("dialog", { name: copy.callToUs.title });
/** What the drawer says, a line each, under its title and whose call it is. */
const drawn = async (page: Page) => {
  const lines = (await drawer(page).innerText()).split("\n").map((words) => plain(words).trim());
  return lines.slice(lines.indexOf(copy.call.rows.result)).filter((words) => words !== "");
};

test("tells what each of their calls to us came to, and whose it was, under the contacts", async ({ page }) => {
  await openStory(page);
  await expect(story(page).getByRole("listitem")).toHaveCount(CALLS_TO_US.lines.length);
  expect(await told(page)).toEqual([
    "Task opened: Problem with their patch10:42 am",
    "Called us, told us of a problem · RohitThe front edge lifts at the left since the gym. Wants it seen to this week.10:40 am",
    "Called us, asked for a person · RohitWanted to go over a bill with someone. Passed to Care, who took the call.11:42 am",
    "Called us, asked for a person · RohitWanted Care.11:42 am",
    "Called us, asked not to be called · RohitAsked us not to call again. Calls and offers have stopped.11:42 am",
    "Called us · RohitAsked how to wash it.11:42 am",
    "Called us, result not known · Rohit11:42 am",
    "Called us, hung up · Rohit10:32 am",
  ]);
  const contacts = story(page).getByRole("radio", { name: new RegExp(`^${copy.kinds.contact} ?7$`) });
  await expect(contacts).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

test("opens a call that told of a problem, with the way to its task, and gives the keyboard back", async ({ page }) => {
  await openStory(page);
  await line(page, "told us of a problem").focus();
  await page.keyboard.press("Enter");
  await expect(drawer(page)).toContainText("Gym ke baad se");
  expect(await drawn(page)).toEqual([
    ...["Result", "Told us of a problem", "Led to", "Task, Problem with their patch"],
    ...["When", "Wed 22 Sep, 10:40 am", "Length", "2 min 10 sec"],
    ...["Note", "The front edge lifts at the left since the gym. Wants it seen to this week."],
    ...["What we found out", "What they needed", "Something wrong with their patch", "Wants a call back", "Yes"],
    ...["Transcript", "Asha", "Hello, how can I help?"],
    ...["Rohit", "Haan, the front edge is lifting. Gym ke baad se."],
  ]);
  await expect(drawer(page).getByRole("link")).toHaveAttribute("href", "/tasks?kind=told_problem");
  expect(await axeViolations(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(line(page, "told us of a problem")).toBeFocused();
});

test("keeps a way to a task at the right on a phone, each line of it as its value's", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStory(page);
  await line(page, "told us of a problem").click();
  const ends = await drawer(page)
    .getByRole("link")
    .evaluate((link) => {
      const words = document.createRange();
      words.selectNodeContents(link);
      const value = link.closest("[data-roomed]")?.children[1]?.getBoundingClientRect().right ?? 0;
      return [...words.getClientRects()].map((each) => Math.round(value - each.right));
    });
  expect(ends.length).toBeGreaterThan(1);
  expect(Math.max(...ends)).toBeLessThanOrEqual(1);
});

test("says who took a call that asked for a person, and names the task of one nobody took", async ({ page }) => {
  await openStory(page);
  await noted(page, "go over a bill").click();
  expect((await drawn(page)).slice(0, 3)).toEqual(["Result", "Passed to Care", "When"]);
  await page.keyboard.press("Escape");
  await noted(page, "Wanted Care.").click();
  // Its task is not open, so its name leads nowhere.
  expect((await drawn(page)).slice(0, 4)).toEqual([
    ...["Result", "Asked for a person"],
    ...["Led to", "Task, Asked for a person"],
  ]);
  await expect(drawer(page).getByRole("link")).toHaveCount(0);
});

test("names the task of a call whose result is not known", async ({ page }) => {
  await openStory(page);
  await line(page, "result not known").click();
  expect((await drawn(page)).slice(0, 4)).toEqual([
    ...["Result", "Result not known"],
    ...["Led to", "Task, Call not confirmed"],
  ]);
});

test("shows of one who hung up only when and how long, and asks for nothing said", async ({ page }) => {
  const asked = await openStory(page);
  await line(page, "hung up").click();
  expect(await drawn(page)).toEqual(["Result", "Hung up", "When", "Thu 16 Sep, 10:32 am", "Length", "3 sec"]);
  expect(asked.filter((path) => path.endsWith("/transcript"))).toEqual([]);
});

test("keeps what was said from someone who may not read their chats", async ({ page }) => {
  const asked = await openStory(page, {
    "GET /api/whoami": allBut((call) => call === "GET /api/clients/{id}/calls/{call_id}/transcript"),
  });
  await line(page, "told us of a problem").click();
  await expect(drawer(page).getByRole("heading", { name: copy.call.found })).toBeVisible();
  await expect(drawer(page).getByRole("heading", { name: copy.call.transcript })).toHaveCount(0);
  expect(asked.filter((path) => path.endsWith("/transcript"))).toEqual([]);
});

test("says a call made a new lead, on its line and in its drawer", async ({ page }) => {
  await openStory(page, { [READ_TIMELINE]: json(NEW_CALLER), [READ_RECORD]: json(NEW_RECORD) });
  await expect(story(page).getByRole("listitem")).toHaveCount(1);
  expect((await told(page))[0]).toMatch(/^Called us · New leadAsked how the demo works\./);
  await line(page, "Called us").click();
  expect((await drawn(page)).slice(0, 2)).toEqual(["Result", "New lead"]);
});
