// The Timeline, the first tab of a person's page (docs/decisions/0422-one-profile-one-timeline.md): everything that has
// happened with them, newest first, each line under its day, saying whose it was and opening its record.

import type { Page } from "@playwright/test";
import { clients, states } from "../../apps/ops/src/content.ts";
import { timeline as copy } from "../../apps/ops/src/content/timeline.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { openClient, READ_RECORD, READ_TIMELINE } from "./clients-fixtures.ts";
import { CLIENT, fails, json, NEW_RECORD, type Answers } from "./fixtures.ts";
import {
  LEAD_STORY,
  longStory,
  MONEY_STORY,
  STORY,
  TASKS_CLOSED_STORY,
  TIMELINE_READ_AT,
} from "./fixtures/timeline.ts";

const HERE = `/clients/${CLIENT.id}`;

async function openStory(page: Page, over: Answers = {}): Promise<void> {
  await page.clock.setFixedTime(TIMELINE_READ_AT);
  await openClient(page, HERE, { [READ_TIMELINE]: json(STORY), ...over });
}

const story = (page: Page) => page.getByRole("region", { name: copy.title, exact: true });
const lines = (page: Page) => story(page).getByRole("listitem");
const filter = (page: Page, name: string) =>
  story(page)
    .getByRole("group", { name: copy.show })
    .getByRole("button", { name: new RegExp(`^${name} ?\\d+$`) });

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
    ["Service visit moved to Sat 25 Sep, 9 am · RohitWas Fri 24 Sep, 4:30 pm6:20 pm", `${HERE}/visits`],
    ["Task closed: Address to confirmOpened Mon 20 Sep, 11:30 am4:05 pm", `${HERE}/visits`],
    ["Note · NehaFront edge lifts after the gym. Asked Imran to carry the stronger tape.4:02 pm", null],
    ["Call, spoke to them · NehaWants a weekend slot from now on.11:31 am", null],
    ["Task opened: Address to confirm11:30 am", `${HERE}/visits`],
    ["Service visit done · Imran Qureshi10:34 am", `${HERE}/visits`],
    ["Rs. 2,360 paid by UPI · RohitService visit · MM-2027-084111:30 am", `${HERE}/payments`],
    ["Service visit booked for Sun 22 Aug, 9 am · Rohit5:10 pm", `${HERE}/visits`],
    ["Service visit cancelled · Farah AliWas Fri 20 Aug, 9 am · They are travelling5:10 pm", `${HERE}/visits`],
    ["Rs. 500 refunded · Farah AliThe technician came late1:15 pm", `${HERE}/payments`],
    ["Rs. 35,400 paid by card · RohitCU-00073:40 pm", `${HERE}/payments`],
    ["Custom order placed · Farah AliCU-0007 · Mane Man Essential 10×8 in3:40 pm", `${HERE}/pieces`],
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
    "Task closed: Address to confirm · SystemLapsed · Opened Mon 20 Sep, 11:30 am12 pm",
    "Task closed: UPI to record · RohitPayment recorded · Opened Mon 20 Sep, 11:30 am11 am",
    "Task closed: Address to confirm · NehaClosed by hand: Wrong number · Opened Mon 20 Sep, 11:30 am10 am",
    "Task closed: Address to confirmOpened Mon 20 Sep, 11:30 am4:05 pm",
  ]);
});

test("tells a lead’s calls, follow-ups, losses and how they reached us", async ({ page }) => {
  await openStory(page, { [READ_RECORD]: json(NEW_RECORD), [READ_TIMELINE]: json(LEAD_STORY) });
  await expect(lines(page)).toHaveCount(LEAD_STORY.lines.length);
  expect(await told(page)).toEqual([
    ["Call, no answer · Neha6:10 pm", `${HERE}/follow-up`],
    ["Follow-up set for today, 1 pm · Neha6:10 pm", `${HERE}/follow-up`],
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
    "Rs. 35,400 refunded · Farah AliCU-0007 · Supplier late past the grace1:15 pm",
    `Rs. 500 paid · Rohit${clients.payments.lateFee}12:15 pm`,
    "Rs. 1,23,45,678 paid · Rohit12:15 pm",
    "Custom order cancelled · Farah AliCU-0008 · Mane Man Essential 10×8 in11:15 am",
    "Service visit partly done · Imran Qureshi12:15 pm",
    "Service visit: not home · Imran Qureshi12:15 pm",
    "Service visit not done · Imran Qureshi12:15 pm",
  ]);
});

for (const { who, width, over } of [
  { who: "client", width: 1280, over: {} },
  { who: "lead", width: 1024, over: { [READ_RECORD]: json(NEW_RECORD) } },
])
  test(`keeps a ${who}'s tabs to one line in a window ${String(width)} wide, its scroll bar beside them`, async ({
    page,
  }) => {
    // The browser here draws no scroll bar, so the window is narrower by one.
    await page.setViewportSize({ width: width - 15, height: 800 });
    await openStory(page, over);
    const tabs = page.getByRole("navigation", { name: CLIENT.name }).getByRole("link");
    await expect(tabs.first()).toBeVisible();
    const tops = await tabs.evaluateAll((all) => all.map((each) => Math.round(each.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(1);
  });

test("narrows to one kind, offering only the kinds there are, on one row", async ({ page }) => {
  await openStory(page);
  await expect(filter(page, copy.kinds.all)).toHaveAttribute("aria-pressed", "true");
  await filter(page, copy.kinds.payment).click();
  await expect(lines(page)).toHaveCount(3);
  await expect(filter(page, copy.kinds.payment)).toHaveAttribute("aria-pressed", "true");
  for (const { width, height } of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize({ width, height });
    const tops = await story(page)
      .getByRole("group", { name: copy.show })
      .getByRole("button")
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
