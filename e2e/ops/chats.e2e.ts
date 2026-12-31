// Messages as a screen (docs/decisions/0388-every-message-in-the-chat.md): the priority chats first, a chat in the
// list's place on a phone, its newest message and its reply box in view whatever stands over the page, and a client who
// never wrote. Every name and number is made up.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, changedBy, json, type OpsReply } from "./answer.ts";
import { ARJUN, automatic, calledUs, chats, threadOf, wrote, type Conversation } from "./fixtures/chats.ts";
import { signedInLocally } from "./fixtures/whoami.ts";
import { care as copy } from "../../apps/ops/src/content/care.ts";
import { clients } from "../../apps/ops/src/content/clients.ts";
import { ASKED_NOT, NO_NUMBER } from "../../apps/ops/src/content/common.ts";
import { shell } from "../../apps/ops/src/content/shell.ts";
import { phoneWords } from "../../apps/ops/src/lib/phone.ts";
import { clockOf } from "../../packages/web-kit/dates.ts";

const NOW = new Date("2026-09-21T05:40:00.000Z");
const DESK = { width: 1440, height: 900 };
/** Short of a laptop's width: the chats, then the chat, one beneath another. */
const TABLET = { width: 768, height: 1024 };
const PHONE = { width: 390, height: 844 };

const chatWith = (n: number, name: string, over: Partial<Conversation> = {}): Conversation => ({
  ...ARJUN,
  id: `c0000000-0000-4000-8000-0000000000${String(n)}`,
  person: { id: `d0000000-0000-4000-8000-0000000000${String(n)}`, name },
  mobile: `+9198100000${String(n)}`,
  ...over,
});

const URGENT = chatWith(10, "Nikhil Rao", {
  priority: "visit_tomorrow",
  last_line: "The edge has lifted. ".repeat(30),
});
const LONG_NAME = chatWith(11, "Venkataraghavan Subramaniam-Krishnamurthy", { priority: "asked_for_person" });
const OTHERS = Array.from({ length: 14 }, (_, at) => chatWith(20 + at, `Client ${String(at + 1)}`));
const LAST = chatWith(40, "Vivek Nair");
const LIST = [URGENT, LONG_NAME, ...OTHERS, LAST];

/** Enough said that the chat runs past its own room, the newest last. */
const NEWEST = "Can you come at four instead?";
const SAID = [
  ...Array.from({ length: 12 }, (_, at) =>
    automatic(`2026-09-${String(at + 2).padStart(2, "0")}T04:00:00.000Z`, "visit_reminder", "Hi, see you tomorrow."),
  ),
  wrote("2026-09-21T05:12:00.000Z", NEWEST),
];

/** What makes a message of ours one WhatsApp would not deliver. */
const REFUSED_REPLY = {
  kind: "out",
  author: "asha@maneman.test",
  delivery: "failed",
  refusal: { code: "131047" },
} as const;

const ALERTS = {
  rings: true,
  priority: [
    {
      conversation_id: URGENT.id,
      name: "Nikhil Rao",
      mobile: URGENT.mobile,
      reason: "visit_tomorrow",
      since: "2026-09-21T05:12:00.000Z",
    },
  ],
  waiting: LIST.length,
  urgent: true,
  push_key: null,
} satisfies OpsReply<"/api/message-alerts">;

async function openMessages(
  page: Page,
  size: { width: number; height: number },
  list: readonly Conversation[] = LIST,
  routes: Parameters<typeof answer>[1] = {},
) {
  await page.clock.install({ time: NOW });
  await page.setViewportSize(size);
  await answer(page, {
    "GET /api/whoami": signedInLocally(["Gurgaon"]),
    "GET /api/message-alerts": json(ALERTS),
    "GET /api/conversations": json(chats(list, { open: list.length, mine: 0, waiting: 0 })),
    "GET /api/conversations/{id}": (route) => {
      const id = new URL(route.request().url()).pathname.split("/").at(-1);
      const chat = list.find((each) => each.id === id) ?? ARJUN;
      return json(threadOf(chat, SAID))(route);
    },
    "GET /api/care-team": json({ team: [], me: "asha@maneman.test" }),
    "GET /api/quick-replies": json({ replies: [] }),
    ...routes,
  });
  await page.goto("/messages");
}

const row = (page: Page, name: string) => page.getByRole("button", { name: new RegExp(`^${name}`) });
const replyBox = (page: Page) => page.getByRole("textbox", { name: copy.compose.label });

/** Drawn whole inside the window, above the tab bar on a phone. */
async function inView(page: Page, what: Locator) {
  await expect(what).toBeVisible();
  const foot = await page.locator("#content").evaluate((main) => main.getBoundingClientRect().bottom);
  const box = await what.boundingBox();
  expect(box?.y).toBeGreaterThanOrEqual(0);
  expect((box?.y ?? Infinity) + (box?.height ?? 0)).toBeLessThanOrEqual(foot);
}

for (const size of [DESK, TABLET, PHONE])
  test(`puts the priority chats first, and opens at the newest message, at ${String(size.width)}`, async ({ page }) => {
    await openMessages(page, size);
    await expect(
      page.getByText(shell.messages.title(1, clockOf("2026-09-21T05:12:00.000Z").replace(" ", "\u00a0"))),
    ).toBeVisible();
    await expect(page.getByRole("list", { name: copy.parts.priority }).getByRole("listitem")).toHaveCount(2);
    await expect(page.getByText(copy.part(copy.parts.others, OTHERS.length + 1))).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    await row(page, "Nikhil Rao").click();
    await inView(page, page.getByRole("region", { name: copy.thread.title("Nikhil Rao") }).getByText(NEWEST));
    await inView(page, replyBox(page));
    expect(await axeViolations(page)).toEqual([]);
  });

test("draws a chat in the list's place on a phone, and Back returns to the list where it was left", async ({
  page,
}) => {
  await openMessages(page, PHONE);
  await row(page, "Vivek Nair").scrollIntoViewIfNeeded();
  const left = await page.locator("#content").evaluate((main) => main.scrollTop);
  expect(left).toBeGreaterThan(0);
  await row(page, "Vivek Nair").click();
  await expect(row(page, "Client 1 ")).toBeHidden();
  await inView(page, replyBox(page));
  await page.getByRole("button", { name: copy.chats, exact: true }).click();
  await expect(row(page, "Vivek Nair")).toBeFocused();
  expect(await page.locator("#content").evaluate((main) => main.scrollTop)).toBe(left);
});

test("cuts what was last said to two lines on a phone, and a long name with an ellipsis at a desk", async ({
  page,
}) => {
  await openMessages(page, PHONE);
  const said = row(page, "Nikhil Rao").getByText("The edge has lifted.");
  expect((await said.boundingBox())?.height).toBeLessThan(45);
  await page.setViewportSize(DESK);
  const name = row(page, "Venkataraghavan").getByText("Venkataraghavan Subramaniam-Krishnamurthy");
  expect(await name.evaluate((words) => words.scrollWidth > words.clientWidth)).toBe(true);
  await expect(name).toHaveCSS("text-overflow", "ellipsis");
});

test("offers a call to a client who has never written, in the reply box's place", async ({ page }) => {
  const never = chatWith(50, "Vivek Nair", {
    state: "closed",
    never_wrote: true,
    no_contact: false,
    waiting_since: null,
    reply_by: null,
    last_line: "Hi Vivek, you’re booked.",
  });
  await openMessages(page, PHONE, [never]);
  await row(page, "Vivek Nair").click();
  await expect(page.getByText(copy.thread.notWritten)).toBeVisible();
  await expect(replyBox(page)).toHaveCount(0);
  const call = page.getByRole("link", { name: clients.callLabel("Vivek Nair", phoneWords(never.mobile)) });
  await expect(call).toHaveAttribute("href", `tel:${never.mobile}`);
  await inView(page, call);
});

test("asks for no call to one who asked us not to contact them, where they never wrote or a reply cannot go", async ({
  page,
}) => {
  const asked = { no_contact: true, waiting_since: null, reply_by: null };
  const never = chatWith(50, "Vivek Nair", { ...asked, never_wrote: true, last_line: "Hi Vivek, you’re booked." });
  const wroteOnce = chatWith(51, "Nikhil Rao", asked);
  await openMessages(page, PHONE, [never, wroteOnce], {
    "POST /api/conversations/{id}/replies": json({ error: { code: "window_closed", request_id: "r-1" } }, 409),
  });
  await row(page, "Vivek Nair").click();
  await expect(page.getByText(ASKED_NOT, { exact: true })).toBeVisible();
  await expect(page.locator('a[href^="tel:"]')).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);
  await page.getByRole("button", { name: copy.chats, exact: true }).click();
  await row(page, "Nikhil Rao").click();
  await replyBox(page).fill("Is Sunday free?");
  await page.getByRole("button", { name: copy.compose.send, exact: true }).click();
  await expect(page.getByText(copy.windowClosedNoCall, { exact: true })).toBeVisible();
});

test("says a reply never reached them, and to call only one who never asked us not to contact them", async ({
  page,
}) => {
  const asked = chatWith(52, "Manish Tandon", { no_contact: true });
  const notAsked = chatWith(53, "Arjun Sood");
  const unsent = { ...wrote("2026-09-21T05:39:00.000Z", "Is Sunday free?"), ...REFUSED_REPLY };
  await openMessages(page, PHONE, [asked, notAsked], {
    "POST /api/conversations/{id}/replies": (route) => {
      const chat = new URL(route.request().url()).pathname.includes(asked.id) ? asked : notAsked;
      return json(threadOf(chat, [...SAID, unsent]))(route);
    },
  });
  const replyTo = async (name: string) => {
    await row(page, name).click();
    await replyBox(page).fill("Is Sunday free?");
    await page.getByRole("button", { name: copy.compose.send, exact: true }).click();
  };
  await replyTo("Manish Tandon");
  await expect(page.getByText(copy.compose.failedNoCall, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: copy.chats, exact: true }).click();
  await replyTo("Arjun Sood");
  await expect(page.getByText(copy.compose.failed, { exact: true })).toBeVisible();
});

test("tells a client's two chats apart by the number of the second, in the list and in its head", async ({ page }) => {
  const person = { id: "d0000000-0000-4000-8000-000000000041", name: "Rohit Malhotra" };
  const first = chatWith(41, person.name, { person });
  const second = chatWith(42, person.name, { person, second_number: true, priority: "asked_for_person" });
  // Someone with no name is called by the number the chat is on, once.
  const unnamed = chatWith(43, "", { second_number: true });
  // One taken off them since has no number to be told by.
  const gone = chatWith(44, person.name, { person, mobile: "released:44", state: "closed", waiting_since: null });
  await openMessages(page, DESK, [first, second, unnamed, gone]);
  const shown = page.getByText(phoneWords(second.mobile), { exact: true });
  await expect(page.getByText(phoneWords(first.mobile))).toHaveCount(0);
  await expect(page.getByText(phoneWords(unnamed.mobile), { exact: true })).toHaveCount(1);
  await expect(shown).toHaveCount(1);
  await page.getByRole("button", { name: new RegExp(`^${person.name} .*${second.mobile.slice(-5)}`) }).click();
  const head = page.getByRole("region", { name: copy.thread.title(person.name) }).getByRole("heading", { level: 3 });
  await expect(head).toContainText(phoneWords(second.mobile));
  expect(await axeViolations(page)).toEqual([]);
  await page.getByRole("button", { name: new RegExp(`^${person.name} ${NO_NUMBER}`) }).click();
  await expect(head).toContainText(NO_NUMBER);
});

for (const size of [DESK, PHONE])
  test(`tells of their calls to us where they fall in the chat, at ${String(size.width)}`, async ({ page }) => {
    const chat = chatWith(12, "Rohit Malhotra");
    const said = [
      wrote("2026-09-20T08:15:00.000Z", "Thanks for yesterday, all good."),
      calledUs("2026-09-21T04:40:00.000Z"),
      calledUs("2026-09-21T04:50:00.000Z", {
        ...{ id: "55555555-5555-4555-8555-555555555502", result: "hung_up", told_problem: false },
        ...{ seconds: 0, text: null },
      }),
      wrote("2026-09-21T05:12:00.000Z", "Any news? I have a function on Sunday."),
    ];
    await openMessages(page, size, [chat], { "GET /api/conversations/{id}": json(threadOf(chat, said)) });
    await row(page, "Rohit Malhotra").click();
    const thread = page.getByRole("region", { name: copy.thread.title("Rohit Malhotra") });
    await expect(thread.getByText("Any news? I have a function on Sunday.")).toBeVisible();
    const drawn = await thread.getByRole("listitem").allInnerTexts();
    // The time and the length are each on one line, however the words about them wrap.
    expect(drawn.join("\n")).toContain("\u00a0· 10:10\u00a0am\u00a0· 2\u00a0min\u00a010\u00a0sec");
    const lines = drawn.map((each) => each.replaceAll("\u00a0", " "));
    const calls = lines.filter((each) => each.startsWith("Called us"));
    expect(calls).toEqual([
      "Called us, told us of a problem · 10:10 am · 2 min 10 sec\nThe front edge lifts at the left since the gym. Wants it seen to this week.",
      "Called us, hung up · 10:20 am",
    ]);
    expect(await axeViolations(page)).toEqual([]);
    await expect(thread.getByRole("link", { name: "Called us, told us of a problem" })).toHaveAttribute(
      "href",
      `/clients/${chat.person?.id ?? ""}/timeline`,
    );
  });

test("sends a reply that did not go again from beneath it, by a button lighter than the chat, and keeps the keyboard there", async ({
  page,
}) => {
  const failed = { ...wrote("2026-09-21T05:20:00.000Z", "Yes, 4 pm is free."), ...REFUSED_REPLY };
  const went = { ...failed, at: "2026-09-21T05:31:00.000Z", delivery: "sent", refusal: null } as const;
  const chat = changedBy(threadOf(ARJUN, [failed]), threadOf(ARJUN, [failed, went]));
  await answer(page, {
    "GET /api/conversations": json(chats([ARJUN])),
    "GET /api/conversations/{id}": chat.read,
    "POST /api/conversations/{id}/replies": chat.write,
  });
  await page.goto(`/messages#chat-${ARJUN.id}`);
  const box = page.getByRole("group", { name: copy.thread.title("Arjun Mehta") });
  const again = box.getByRole("button", { name: copy.thread.sendAgain });
  const ground = (at: Locator) => at.evaluate((each) => getComputedStyle(each).backgroundColor);
  await expect(again).toBeVisible();
  expect(await ground(again)).not.toBe(await ground(box));
  await again.press("Enter");
  await expect(page.getByText(copy.compose.sent)).toBeVisible();
  await expect(again).toHaveCount(0);
  await expect(box).toBeFocused();
});
