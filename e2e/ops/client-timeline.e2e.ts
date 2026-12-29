// The Timeline, the first tab of a person's page (docs/decisions/0422-one-profile-one-timeline.md): everything that has
// happened with them, newest first, each line under its day, saying whose it was and opening its record.

import type { Page } from "@playwright/test";
import { clients, states } from "../../apps/ops/src/content.ts";
import { customOrders } from "../../apps/ops/src/content/custom-orders.ts";
import { timeline as copy } from "../../apps/ops/src/content/timeline.ts";
import { axeViolations } from "../a11y.ts";
import { linesOfLastTwo } from "../holds.ts";
import { expect, test } from "../support.ts";
import { openClient, READ_RECORD, READ_TIMELINE, READ_TRANSCRIPT } from "./clients-fixtures.ts";
import { CLIENT, fails, json, NEW_RECORD, type Answers } from "./fixtures.ts";
import {
  CALL_ASKS_STORY,
  CALL_TASKS_STORY,
  CALLS_STORY,
  LEAD_STORY,
  longStory,
  MESSAGES_STORY,
  MONEY_STORY,
  SAID_ON_A_CALL,
  STORY,
  TASKS_CLOSED_STORY,
  TIMELINE_READ_AT,
} from "./fixtures/timeline.ts";
import { allBut } from "./fixtures/whoami.ts";

const HERE = `/clients/${CLIENT.id}`;

async function openStory(page: Page, over: Answers = {}): Promise<void> {
  await page.clock.setFixedTime(TIMELINE_READ_AT);
  await openClient(page, HERE, { [READ_TIMELINE]: json(STORY), ...over });
}

const story = (page: Page) => page.getByRole("region", { name: copy.title, exact: true });
const lines = (page: Page) => story(page).getByRole("listitem");
const filter = (page: Page, name: string) =>
  story(page)
    .getByRole("radiogroup", { name: copy.show })
    .getByRole("radio", { name: new RegExp(`^${name} ?\\d+$`) });

/** A line's words, and where it leads. */
const told = (page: Page) =>
  lines(page).evaluateAll((all) =>
    all.map((line) => [
      line.textContent.replaceAll("\u00a0", " "),
      line.querySelector("a")?.getAttribute("href") ?? null,
    ]),
  );

test("opens on everything that has happened with them, newest first, each line opening its record", async ({
  page,
}) => {
  await openStory(page);
  await expect(page.getByRole("navigation", { name: CLIENT.name }).getByRole("link").first()).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(lines(page)).toHaveCount(STORY.lines.length);
  expect(await story(page).getByRole("heading", { level: 3 }).allTextContents()).toEqual(
    [
      ...["Today", "Yesterday", "Mon 20 Sep", "Sun 22 Aug", "Fri 20 Aug", "Thu 19 Aug", "Wed 18 Aug", "Mon 2 Aug"],
      ...["Sat 10 Jul", "Fri 9 Jul", "Tue 5 Jan", "Sat 14 Nov 2026", "Tue 3 Nov 2026", "Sun 1 Nov 2026"],
    ].map((day) => day.replaceAll(" ", "\u00a0")),
  );
  expect(await told(page)).toEqual([
    [
      "Chat on WhatsApp, 6 messages · RohitSaturday morning works. Please send the same person as last time.10:42 am",
      `${HERE}/messages`,
    ],
    ["Task opened: Confirm Saturday’s visit9:15 am", "/tasks"],
    ["Service visit moved to Sat 25 Sep, 9:00 am · RohitWas Fri 24 Sep, 4:30 pm6:20 pm", `${HERE}/visits`],
    ["Task closed: Address to confirmOpened Mon 20 Sep, 11:30 am4:05 pm", `${HERE}/visits`],
    ["Note · NehaFront edge lifts after the gym. Asked Imran to carry the stronger tape.4:02 pm", null],
    ["Call, spoke to them · NehaWants a weekend slot from now on.11:31 am", null],
    ["Task opened: Address to confirm11:30 am", `${HERE}/visits`],
    ["Service visit done · Imran Qureshi10:34 am", `${HERE}/visits`],
    ["Rs. 2,360 paid by UPI · RohitService visit · MM-2027-084111:30 am", `${HERE}/payments`],
    ["Service visit booked for Sun 22 Aug, 9:00 am · Rohit5:10 pm", `${HERE}/visits`],
    ["Service visit cancelled · Farah AliWas Fri 20 Aug, 9:00 am · They are travelling5:10 pm", `${HERE}/visits`],
    ["Rs. 500 refunded · Farah AliThe technician came late1:15 pm", `${HERE}/payments`],
    ["Rs. 35,400 paid by card · RohitCU-00073:40 pm", `${HERE}/payments`],
    ["Custom order placed · Farah AliCU-0007 · Mane Man Essential 10 × 8 in3:40 pm", `${HERE}/pieces`],
    ["Photos for the visit record: withdrawn · RohitProfile3:30 pm", `${HERE}/consents`],
    ["Now a client, fitted · Imran Qureshi1:20 pm", `${HERE}/visits`],
    ["Photos in marketing: not given · RohitSite11:37 am", `${HERE}/consents`],
    ["Photos for the visit record: given · RohitSite11:36 am", `${HERE}/consents`],
    ["Left their details on the site · Meta Ads · Gurgaon hair patch11:30 am", `${HERE}/referrals`],
    ["Try-on made · RohitCrown, black9:12 pm", `${HERE}/photos`],
  ]);
  expect(await axeViolations(page)).toEqual([]);
});

test("says how each task closed and who cleared it, the system where nobody did", async ({ page }) => {
  await openStory(page, { [READ_TIMELINE]: json(TASKS_CLOSED_STORY) });
  await expect(lines(page)).toHaveCount(TASKS_CLOSED_STORY.lines.length);
  expect((await told(page)).map(([words]) => words)).toEqual([
    "Task closed: Recall call · Farah AliCall logged · Opened Mon 20 Sep, 11:30 am9:15 am",
    "Task closed: Address to confirm · SystemLapsed · Opened Mon 20 Sep, 11:30 am12:00 pm",
    "Task closed: Payment owed · RohitPayment recorded · Opened Mon 20 Sep, 11:30 am11:00 am",
    "Task closed: Address to confirm · NehaClosed by hand: Wrong number · Opened Mon 20 Sep, 11:30 am10:00 am",
    "Task closed: Address to confirmOpened Mon 20 Sep, 11:30 am4:05 pm",
  ]);
});

test("leads nowhere from a closed task about a call of our assistant’s, whose record is here", async ({ page }) => {
  await openStory(page, { [READ_TIMELINE]: json(CALL_TASKS_STORY) });
  await expect(lines(page)).toHaveCount(CALL_TASKS_STORY.lines.length);
  expect(await told(page)).toEqual([
    ["Task opened: Asked for a person9:15 am", "/tasks"],
    ["Task closed: Call not confirmed · NehaCall logged · Opened Mon 20 Sep, 11:30 am12:00 pm", null],
    ["Task closed: Asked for a person · Farah AliCall logged · Opened Mon 20 Sep, 11:30 am11:00 am", null],
    ["Task opened: Call not confirmed11:30 am", null],
    ["Task opened: Asked for a person11:30 am", null],
  ]);
});

test("tells a lead’s calls, follow-ups, losses and how they reached us", async ({ page }) => {
  await openStory(page, { [READ_RECORD]: json(NEW_RECORD), [READ_TIMELINE]: json(LEAD_STORY) });
  await expect(lines(page)).toHaveCount(LEAD_STORY.lines.length);
  expect(await told(page)).toEqual([
    ["Call, no answer · Neha6:10 pm", `${HERE}/follow-up`],
    ["Follow-up set for today, 1:00 pm · Neha6:10 pm", `${HERE}/follow-up`],
    ["Tag to Diwali offer taken off · Neha6:20 pm", `${HERE}/referrals`],
    ["Tagged to Diwali offer · Neha6:15 pm", `${HERE}/referrals`],
    ["Reopened · Neha6:11 pm", `${HERE}/referrals`],
    ["Marked lost: The price · NehaWaiting for my bonus in March6:11 pm", `${HERE}/referrals`],
    ["Note in the chat · NehaPrefers Hindi.6:10 pm", `${HERE}/messages`],
    ["First wrote on Instagram · Organic social6:04 pm", `${HERE}/referrals`],
  ]);
  // The calls and what follows them are one filter.
  await expect(filter(page, copy.kinds.contact)).toHaveText(/2$/);
});

test("tells a late fee, an order given back, crores, and the visits that did not go as planned", async ({ page }) => {
  await openStory(page, { [READ_TIMELINE]: json(MONEY_STORY) });
  await expect(lines(page)).toHaveCount(MONEY_STORY.lines.length);
  expect((await told(page)).map(([words]) => words)).toEqual([
    `Rs. 35,400 refunded · Farah AliCU-0007 · ${customOrders.reasons.late}1:15 pm`,
    `Rs. 500 paid · Rohit${clients.payments.lateFee}12:15 pm`,
    "Rs. 1,23,45,678 paid · Rohit12:15 pm",
    "Custom order cancelled · Farah AliCU-0008 · Mane Man Essential 10 × 8 in11:15 am",
    "Service visit partly done · Imran Qureshi12:15 pm",
    "Service visit: not home · Imran Qureshi12:15 pm",
    "Service visit not done · Imran Qureshi12:15 pm",
  ]);
});

const openCalls = (page: Page, over: Answers = {}) =>
  openStory(page, { [READ_TIMELINE]: json(CALLS_STORY), [READ_TRANSCRIPT]: json(SAID_ON_A_CALL), ...over });
const callLine = (page: Page, words: string) => story(page).getByRole("button", { name: words });
const drawer = (page: Page) => page.getByRole("dialog", { name: copy.call.title });

/** A drawer's words, its rows and its turns alike. */
const drawn = async (page: Page) =>
  (await drawer(page).locator("[data-roomed] > span, dt, dd, h3").allTextContents()).map((words) =>
    words.replaceAll("\u00a0", " "),
  );

test("tells what each of our assistant’s calls came to, under the contacts", async ({ page }) => {
  await openCalls(page);
  await expect(lines(page)).toHaveCount(CALLS_STORY.lines.length);
  expect(await told(page)).toEqual([
    ["Assistant’s call, not confirmed · New lead10:12 am", null],
    ["Assistant’s call, spoke to them · New leadWants a demo on Saturday morning. Works on weekdays.10:12 am", null],
    [
      "Assistant’s call, asked for a person · New leadWants to ask someone about the price before a demo.10:12 am",
      null,
    ],
    [
      "Assistant’s call, asked not to be called · New leadAsked us not to call again. Calls and offers have stopped.10:12 am",
      null,
    ],
    ["Assistant’s call, no answer · New lead10:12 am", null],
    [
      "Assistant’s call, answered, result not known · New leadThey answered, and the line dropped as we asked about a demo.10:12 am",
      null,
    ],
  ]);
  await expect(filter(page, copy.kinds.contact)).toHaveText(/6$/);
  expect(await axeViolations(page)).toEqual([]);
});

test("tells what came of each call to a number nobody had proved, under the contacts, none opening", async ({
  page,
}) => {
  await openStory(page, { [READ_TIMELINE]: json(CALL_ASKS_STORY) });
  await expect(lines(page)).toHaveCount(CALL_ASKS_STORY.lines.length);
  expect(await told(page)).toEqual([
    ["Call turned down, number not proved · NehaNew lead, Second call10:22 am", null],
    ["Not called, nobody decided in timeNew lead, First call3:00 pm", null],
    ["Number proved, so the call went · RohitNew lead, First call10:22 am", null],
    ["Call agreed, number not proved · NehaNew lead, First call10:22 am", null],
  ]);
  await expect(lines(page).getByRole("button")).toHaveCount(0);
  await expect(filter(page, copy.kinds.contact)).toHaveText(/4$/);
  expect(await axeViolations(page)).toEqual([]);
});

test("keeps a number not proved on one line on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStory(page, { [READ_TIMELINE]: json(CALL_ASKS_STORY) });
  const told = lines(page).getByText(/number not.proved/);
  await expect(told).toHaveCount(2);
  for (const each of await told.all()) expect(await linesOfLastTwo(each)).toBe(1);
});

test("tells the messages our flows sent beside their calls, under the contacts, each opening the chat", async ({
  page,
}) => {
  await openStory(page, { [READ_TIMELINE]: json(MESSAGES_STORY) });
  await expect(lines(page)).toHaveCount(MESSAGES_STORY.lines.length);
  expect(await told(page)).toEqual([
    ["WhatsApp, Fit nudge · New leadPick a day for your free demo at home.10:04 am", `${HERE}/messages`],
    ["Assistant’s call, no answer · New lead10:12 am", null],
    [
      "WhatsApp, Pick another day · New leadSorry, that day went. Pick another for your demo.9:32 am",
      `${HERE}/messages`,
    ],
    ["WhatsApp, Demo booked · New lead9:36 am", `${HERE}/messages`],
  ]);
  await expect(filter(page, copy.kinds.contact)).toHaveText(new RegExp(`${String(MESSAGES_STORY.lines.length)}$`));
  expect(await axeViolations(page)).toEqual([]);
});

test("opens a call with what was found out and said, and gives the keyboard back to its line", async ({ page }) => {
  await openCalls(page);
  const line = callLine(page, "spoke to them");
  await line.focus();
  await page.keyboard.press("Enter");
  await expect(drawer(page)).toContainText("Hello, am I speaking to Rohit?");
  expect(await drawn(page)).toEqual([
    ...["Result", "Spoke to them", "Flow", "New lead, First call", "When", "Mon 20 Sep, 10:12 am"],
    ...["Length", "1 min 48 sec", "Tries", "2 of 3"],
    ...["Note", "Wants a demo on Saturday morning. Works on weekdays."],
    ...[copy.call.found, "Wants a demo", "Yes", "Day that suits", "Sat 25 Sep", "Asked about", "Not known"],
    ...[copy.call.transcript, "Assistant", "Hello, am I speaking to Rohit?", "Rohit", "Yes, who is this?"],
    ...["Assistant", "This is the assistant from Mane Man. You left us your number. Is now a good time?"],
  ]);
  expect(await axeViolations(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(drawer(page)).toHaveCount(0);
  await expect(line).toBeFocused();
});

test("leaves out of a call what it has none of", async ({ page }) => {
  await openCalls(page);
  await callLine(page, "no answer").click();
  expect(await drawn(page)).toEqual([
    ...["Result", "No answer", "Flow", "New lead, First call", "When", "Fri 17 Sep, 10:12 am", "Tries", "3 of 3"],
  ]);
  await page.keyboard.press("Escape");
  await callLine(page, "asked for a person").click();
  await expect(drawer(page)).toContainText("New lead, Second call");
  await expect(drawer(page).getByRole("heading", { name: copy.call.transcript })).toBeVisible();
  await expect(drawer(page).getByRole("heading", { name: copy.call.found })).toHaveCount(0);
});

test("opens a call nobody can say was made with when it was tried, and asks for nothing said on it", async ({
  page,
}) => {
  const asked: string[] = [];
  page.on("request", (request) => asked.push(new URL(request.url()).pathname));
  await openCalls(page);
  await callLine(page, "not confirmed").click();
  expect(await drawn(page)).toEqual([
    ...["Result", "Not confirmed", "Flow", "New lead, First call", "When", "Tue 21 Sep, 10:12 am", "Tries", "2 of 3"],
  ]);
  expect(await axeViolations(page)).toEqual([]);
  expect(asked.filter((path) => path.endsWith("/transcript"))).toEqual([]);
});

test("asks again for what was said on a call when it does not come", async ({ page }) => {
  await openCalls(page, { [READ_TRANSCRIPT]: fails(503, "unavailable") });
  await callLine(page, "spoke to them").click();
  await expect(drawer(page).getByRole("alert")).toContainText(states.failed);
  await page.route(`**/api/clients/${CLIENT.id}/calls/call-1/transcript`, json(SAID_ON_A_CALL));
  await drawer(page).getByRole("button", { name: states.retry }).click();
  await expect(drawer(page)).toContainText("Yes, who is this?");
});

test("shows a call without what was said to someone who may not read their chats, and never asks for it", async ({
  page,
}) => {
  const asked: string[] = [];
  page.on("request", (request) => asked.push(new URL(request.url()).pathname));
  await openCalls(page, {
    "GET /api/whoami": allBut((call) => call === "GET /api/clients/{id}/calls/{call_id}/transcript"),
  });
  await callLine(page, "spoke to them").click();
  await expect(drawer(page).getByRole("heading", { name: copy.call.found })).toBeVisible();
  await expect(drawer(page).getByRole("heading", { name: copy.call.transcript })).toHaveCount(0);
  expect(asked.filter((path) => path.endsWith("/transcript"))).toEqual([]);
});

test("holds a client's tabs whole at 1440, and scrolls them inside their row where they do not fit", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await openStory(page);
  const tabs = page.getByRole("navigation", { name: CLIENT.name });
  /** How far the row's tabs run past it, and whether the current one is whole inside it. */
  const read = () =>
    tabs.evaluate((nav) => {
      const row = nav.firstElementChild ?? nav;
      const shown = row.getBoundingClientRect();
      const current = nav.querySelector("[aria-current]")?.getBoundingClientRect() ?? shown;
      return {
        past: row.scrollWidth - row.clientWidth,
        inView: current.left >= shown.left - 1 && current.right <= shown.right + 1,
        page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
  await expect(tabs).toBeVisible();
  expect(await read()).toEqual({ past: 0, inView: true, page: 0 });
  await tabs.getByRole("link").last().click();
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await expect.poll(read, `at ${String(width)} px`).toMatchObject({ inView: true, page: 0 });
  }
  expect((await read()).past).toBeGreaterThan(0);
});

test("narrows to one kind, offering only the kinds there are, on one row", async ({ page }) => {
  await openStory(page);
  await expect(filter(page, copy.kinds.all)).toBeChecked();
  await filter(page, copy.kinds.payment).click();
  await expect(lines(page)).toHaveCount(3);
  await expect(filter(page, copy.kinds.payment)).toBeChecked();
  for (const { width, height } of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize({ width, height });
    const tops = await story(page)
      .getByRole("radiogroup", { name: copy.show })
      .getByRole("radio")
      .evaluateAll((all) => all.map((each) => Math.round(each.getBoundingClientRect().top)));
    expect(new Set(tops).size, `${String(width)} px`).toBe(1);
  }
  await filter(page, copy.kinds.all).click();
  await expect(lines(page)).toHaveCount(STORY.lines.length);
});

test("shows a long story a part at a time, the keyboard going on to what each press brings", async ({ page }) => {
  await openStory(page, { [READ_TIMELINE]: json(longStory(120)) });
  await expect(lines(page)).toHaveCount(50);
  const earlier = story(page).getByRole("button", { name: copy.earlier });
  await earlier.click();
  await expect(lines(page)).toHaveCount(100);
  await expect(earlier).toBeFocused();
  await earlier.click();
  await expect(lines(page)).toHaveCount(120);
  await expect(earlier).toHaveCount(0);
  await expect(lines(page).nth(100)).toBeFocused();
});

test("says so when nothing has happened, and when it cannot be read, with a way to try again", async ({ page }) => {
  await openStory(page, { [READ_TIMELINE]: fails(503, "unavailable") });
  await expect(story(page).getByRole("alert")).toContainText(states.failed);
  await page.route(`**/api/clients/${CLIENT.id}/timeline`, json({ lines: [] }));
  await story(page).getByRole("button", { name: states.retry }).click();
  await expect(story(page)).toContainText(copy.nothing);
  expect(await axeViolations(page)).toEqual([]);
});

test("opens a client’s page on it where a link still names their Follow-up", async ({ page }) => {
  await page.clock.setFixedTime(TIMELINE_READ_AT);
  await openClient(page, `${HERE}/follow-up`, { [READ_TIMELINE]: json(STORY) });
  await expect(lines(page)).toHaveCount(STORY.lines.length);
});
