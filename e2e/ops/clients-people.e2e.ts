// A client's page as the People screens draw it (docs/decisions/0306-the-people-screens-to-the-22-november-redesign.md):
// the Care person in its head, their stage on the journey beneath it (docs/decisions/0307-the-people-rulings.md), alerts
// and notes added from their cards' heads, and the clients recently opened.
// Every name and number here is made up.

import type { Page, Route } from "@playwright/test";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { CLIENT, fails, json, NEW_RECORD, RECORD, type Answers, type OpsReply } from "./fixtures.ts";
import { NAME, openClient, READ_RECORD } from "./clients-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { care } from "../../apps/ops/src/content/care.ts";
import { clientAlerts, staffNotes } from "../../apps/ops/src/content/client-notes.ts";
import { NO_NUMBER } from "../../apps/ops/src/content/common.ts";
import { phoneWords } from "../../apps/ops/src/lib/phone.ts";
import { dotted } from "../../packages/web-kit/kept-whole.ts";
import { chats, threadOf, wrote } from "./fixtures/chats.ts";
import { rolesOf } from "./fixtures/whoami.ts";

const words = opsCopy.clients;

type Chat = OpsReply<"/api/conversations">["conversations"][number];

/** Their chat with Care, which Priya looks after. */
const CHAT: Chat = {
  id: "8c1d9f4b-5e6a-4b7c-9d8e-3f4a5b6c7d8e",
  person: { id: CLIENT.id, name: CLIENT.name },
  mobile: "+919810004417",
  state: "open",
  care_person: "priya@maneman.in",
  care_name: "Priya",
  instagram: null,
  lead: false,
  covered_by: null,
  technician: null,
  last_message_at: "2027-09-21T05:12:00.000Z",
  priority: null,
  never_wrote: false,
  no_contact: false,
  second_number: false,
  not_a_client: null,
  last_line: "Can I move my visit?",
  last_message: null,
  waiting_since: "2027-09-21T05:12:00.000Z",
  reply_by: "2027-09-21T06:12:00.000Z",
};

/** Someone who may read a client's page, its alerts and its notes, and change none of them nor read the chats. */
const READING_ONLY = json({
  signed_in_as: "view@maneman.in",
  sign_out: "/cdn-cgi/access/logout",
  cities: [],
  every_city: true,
  staff: {
    enforced: true,
    listed: true,
    roles: rolesOf([{ department: "operations", level: "view", geography: "national", place: null }]),
    may_call: [
      "GET /api/health",
      "GET /api/whoami",
      "POST /api/clients/find",
      "GET /api/clients/{id}",
      "GET /api/clients/{id}/alerts",
      "GET /api/clients/{id}/notes",
    ],
  },
} satisfies OpsReply<"/api/whoami">);

const card = (page: Page, title: string) => page.getByRole("region", { name: title });

test("names the client's Care person in the head, and reads no chats for someone who may not", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/visits`, {
    "GET /api/conversations": json({
      conversations: [CHAT],
      next_cursor: null,
      counts: { open: 0, mine: 0, waiting: 0 },
    }),
  });
  await expect(page.getByText(words.head.care("Priya"))).toBeVisible();
});

test("draws a name with a long word smaller on a phone, for the word to stand on one line", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const sizes: number[] = [];
  for (const name of ["Rohit Mehta", "Ramachandran Iyer", "Ramakrishnaiah Iyer", "Venkatanarasimha Iyer"]) {
    await openClient(page, `/clients/${CLIENT.id}/visits`, { [READ_RECORD]: json({ ...RECORD, name }) });
    const title = page.getByRole("heading", { level: 1, name });
    await expect(title).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const drawn = await title.evaluate((heading) => {
      const words = heading.querySelector("span") ?? heading;
      const range = document.createRange();
      range.selectNodeContents(words);
      const lines = new Set([...range.getClientRects()].map(({ top }) => Math.round(top / 8))).size;
      return { size: parseFloat(getComputedStyle(words).fontSize), lines };
    });
    expect(drawn.lines, `${name}: a word is broken`).toBeLessThanOrEqual(2);
    sizes.push(drawn.size);
  }
  const [short = 0, long = 0, longer = 0, longest = 0] = sizes;
  expect(short).toBe(24);
  expect(long).toBeLessThan(short);
  expect(longer).toBeLessThan(long);
  expect(longer).toBeGreaterThanOrEqual(18);
  // A word no size stands whole beside the search takes the line beneath it, at the full size.
  expect(longest).toBe(short);
});

/** The chats of the client asked for, as the API finds them by their ID. */
const askedOf = (held: readonly Chat[], route: Route) =>
  held.filter((chat) => chat.person?.id === new URL(route.request().url()).searchParams.get("person"));

test.describe("a client who writes from two numbers", () => {
  const SECOND = "+919810005521";
  const THEIRS: Chat = {
    ...CHAT,
    id: "8c1d9f4b-5e6a-4b7c-9d8e-3f4a5b6c7d8f",
    mobile: SECOND,
    second_number: true,
    care_name: "Asha",
    last_message_at: "2027-09-22T05:12:00.000Z",
    last_line: "It’s me, from my other phone",
  };
  /** The client's page at their chats, asked for as theirs. */
  const chatsOf = (page: Page, held: readonly Chat[], over: Answers = {}) =>
    openClient(page, `/clients/${CLIENT.id}/messages`, {
      [READ_RECORD]: json({ ...RECORD, second_numbers: [SECOND] }),
      "GET /api/conversations": (route) => json(chats(askedOf(held, route)))(route),
      "GET /api/conversations/{id}": (route) => {
        const chat = held.find((each) => route.request().url().includes(each.id)) ?? CHAT;
        return json(threadOf(chat, [wrote(chat.last_message_at, chat.last_line ?? "")]))(route);
      },
      ...over,
    });

  // Their chats are read again after a reply, as after any write: the last written in may by then be the other.
  test("keeps the chat shown as a reply is sent in it, its toast with it, whichever is the last written in", async ({
    page,
  }) => {
    const held = [CHAT, THEIRS];
    let reads = 0;
    const { promise: waits, resolve: answerRead } = Promise.withResolvers<undefined>();
    await chatsOf(page, held, {
      "GET /api/conversations": async (route) => {
        if (held[0] !== CHAT) {
          reads += 1;
          await waits;
        }
        await json(chats(askedOf(held, route)))(route);
      },
      "POST /api/conversations/{id}/replies": async (route) => {
        held[0] = { ...CHAT, last_message_at: "2027-09-23T05:12:00.000Z" };
        await json(threadOf(THEIRS, [wrote(THEIRS.last_message_at, THEIRS.last_line ?? "")]))(route);
      },
    });
    const reply = page.getByRole("textbox", { name: care.compose.label });
    await reply.fill("Four is free.");
    await page.getByRole("button", { name: care.compose.send, exact: true }).click();
    await expect.poll(() => reads).toBeGreaterThan(0);
    // While they are read again, and once they are.
    for (const read of [false, true]) {
      if (read) answerRead(undefined);
      const numbers = page.getByRole("radiogroup", { name: care.clientChat.numbers });
      if (read) await expect(numbers.getByRole("radio").first()).toHaveText(phoneWords(CHAT.mobile));
      await expect(numbers.getByRole("radio", { name: phoneWords(SECOND) })).toBeChecked();
      await expect(page.getByText("It’s me, from my other phone")).toBeVisible();
      await expect(page.getByText(care.compose.sent)).toBeVisible();
    }
  });

  test("has each chat a press away, the last written in first", async ({ page }) => {
    await chatsOf(page, [CHAT, THEIRS]);
    const numbers = page.getByRole("radiogroup", { name: care.clientChat.numbers });
    await expect(numbers.getByRole("radio")).toHaveText([phoneWords(SECOND), phoneWords(CHAT.mobile)]);
    await expect(page.getByText("It’s me, from my other phone")).toBeVisible();
    await expect(page.getByText(words.head.care("Asha"))).toBeVisible();
    await expect(page.getByText(words.head.second(phoneWords(SECOND)))).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    await numbers.getByRole("radio", { name: phoneWords(CHAT.mobile) }).click();
    await expect(page.getByText("Can I move my visit?")).toBeVisible();
    await expect(page.getByText("It’s me, from my other phone")).toHaveCount(0);
  });

  test("keeps the chat on a number taken off them, with no reply to send there nor anything to close", async ({
    page,
  }) => {
    const gone: Chat = { ...THEIRS, mobile: `released:${THEIRS.id}`, state: "closed", second_number: false };
    await chatsOf(page, [CHAT, gone], { [READ_RECORD]: json(RECORD) });
    const numbers = page.getByRole("radiogroup", { name: care.clientChat.numbers });
    // The last written in, and yet after the one that can be answered, which is shown first.
    await expect(numbers.getByRole("radio")).toHaveText([
      phoneWords(CHAT.mobile),
      dotted(NO_NUMBER, "Wed 22 Sep 2027"),
    ]);
    await expect(page.getByRole("textbox", { name: care.compose.label })).toBeVisible();
    await expect(page.getByRole("button", { name: care.compose.closeChat })).toBeVisible();
    await numbers.getByRole("radio").last().click();
    await expect(page.getByText("It’s me, from my other phone")).toBeVisible();
    await expect(page.getByText(care.thread.unreachable)).toBeVisible();
    await expect(page.getByRole("textbox", { name: care.compose.label })).toHaveCount(0);
    await expect(page.getByRole("button", { name: care.compose.closeChat })).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
  });

  for (const [earlier, when] of [
    ["2027-09-21T05:12:00.000Z", ["Wed 22 Sep 2027", "Tue 21 Sep 2027"]],
    ["2027-09-22T04:00:00.000Z", ["Wed 22 Sep 2027, 10:42 am", "Wed 22 Sep 2027, 9:30 am"]],
  ] as const)
    test(`tells two numbers taken off them apart by when each was last written in: ${when[1]}`, async ({ page }) => {
      const gone = (id: string, at: string): Chat => ({
        ...THEIRS,
        id,
        mobile: `released:${id}`,
        state: "closed",
        second_number: false,
        last_message_at: at,
      });
      const held = [gone("8c1d9f4b-5e6a-4b7c-9d8e-3f4a5b6c7d90", earlier), gone(THEIRS.id, THEIRS.last_message_at)];
      await chatsOf(page, held, { [READ_RECORD]: json(RECORD) });
      const numbers = page.getByRole("radiogroup", { name: care.clientChat.numbers });
      await expect(numbers.getByRole("radio")).toHaveText(when.map((each) => dotted(NO_NUMBER, each)));
    });

  test("has the one chat there is, though it is on their second number", async ({ page }) => {
    await chatsOf(page, [THEIRS]);
    await expect(page.getByText("It’s me, from my other phone")).toBeVisible();
    await expect(page.getByRole("radiogroup", { name: care.clientChat.numbers })).toHaveCount(0);
    await expect(page.getByText(care.clientChat.none)).toHaveCount(0);
  });
});

test("says nothing of a Care person, and asks for no chats, where the person's access does not reach them", async ({
  page,
}) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/conversations") asked.push(request.url());
  });
  await openClient(page, `/clients/${CLIENT.id}/visits`, { "GET /api/whoami": READING_ONLY });
  await expect(page.getByRole("heading", NAME)).toBeVisible();
  await expect(card(page, staffNotes.title)).toBeVisible();
  await expect(page.getByText(/^Care: /)).toHaveCount(0);
  expect(asked).toEqual([]);
});

test("offers Add on alerts and notes only to those who may write them", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/visits`, { "GET /api/whoami": READING_ONLY });
  await expect(card(page, clientAlerts.title)).toContainText(clientAlerts.none);
  await expect(card(page, staffNotes.title)).toContainText(staffNotes.none);
  await expect(page.getByRole("button", { name: clientAlerts.add })).toHaveCount(0);
  await expect(page.getByRole("button", { name: staffNotes.add })).toHaveCount(0);
});

test("keeps an alert's drawer open with the reason when it is refused, and says nothing was added", async ({
  page,
}) => {
  await openClient(page, `/clients/${CLIENT.id}/visits`, {
    "POST /api/clients/{id}/alerts": fails(400, "invalid_request", ["body"]),
  });
  await page.getByRole("button", { name: clientAlerts.add }).click();
  const drawer = page.getByRole("dialog", { name: clientAlerts.formTitle });
  await drawer.getByRole("button", { name: clientAlerts.save }).click();
  await expect(drawer.getByText(clientAlerts.errors.invalid_request).first()).toBeVisible();
  await expect(drawer).toBeVisible();
  await expect(page.getByText(clientAlerts.added)).toHaveCount(0);
});

test("keeps a note's drawer open with the reason when it is refused, and says nothing was added", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/visits`, {
    "POST /api/clients/{id}/notes": fails(400, "invalid_request", ["body"]),
  });
  await page.getByRole("button", { name: staffNotes.add }).click();
  const drawer = page.getByRole("dialog", { name: staffNotes.formTitle });
  await drawer.getByRole("button", { name: staffNotes.addNote }).click();
  await expect(drawer.getByText(staffNotes.errors.invalid_request).first()).toBeVisible();
  await expect(drawer).toBeVisible();
  await expect(page.getByText(staffNotes.added)).toHaveCount(0);
});

// A client kept with a stage the page does not know is left out of the strip, not drawn with a blank pill.
test("leaves out of the recently opened a client kept with a stage it does not know", async ({ page }) => {
  await page.addInitScript(
    ([kept]) => {
      sessionStorage.setItem("ops.recent-clients", kept);
    },
    [
      JSON.stringify([
        { id: "22000000-0000-4000-8000-000000000099", name: "Kabir Anand", stage: "unheard_of", inClients: true },
        { id: CLIENT.id, name: CLIENT.name, stage: "active", inClients: true },
      ]),
    ] as const,
  );
  await page.goto("/clients");
  const recent = page.getByRole("region", { name: words.find.recent });
  await expect(recent.getByRole("link")).toHaveCount(1);
  await expect(recent.getByRole("link")).toContainText(CLIENT.name);
});

test("says why a note changed to nothing is refused, its drawer kept open", async ({ page }) => {
  const note = {
    id: "5c000000-0000-4000-8000-000000000001",
    body: "Prefers early mornings.",
    written_by: "priya@maneman.in",
    written_at: "2027-09-19T05:00:00.000Z",
  };
  await openClient(page, `/clients/${CLIENT.id}/visits`, {
    "GET /api/clients/{id}/notes": json({ notes: [note] }),
    "POST /api/clients/{id}/notes": fails(400, "invalid_request", ["body"]),
  });
  await card(page, staffNotes.title).getByRole("button", { name: staffNotes.change }).click();
  const notes = page.getByRole("dialog", { name: staffNotes.label, exact: true });
  await notes.getByLabel(staffNotes.label, { exact: true }).fill("");
  await notes.getByRole("button", { name: staffNotes.save }).click();
  await expect(notes.getByText(staffNotes.errors.body)).toBeVisible();
  await expect(notes.getByLabel(staffNotes.label, { exact: true })).toBeVisible();
});

test("marks the client's stage on the journey beneath the head, from lead to active", async ({ page }) => {
  const journey = page.getByRole("list", { name: words.journey.label });
  await openClient(page, `/clients/${CLIENT.id}/visits`, { [READ_RECORD]: json({ ...RECORD, stage: "consulted" }) });
  await expect(journey.getByRole("listitem")).toHaveText(Object.values(words.journey.steps));
  await expect(journey.locator("[aria-current=step]")).toHaveText(words.journey.steps.consulted);

  await openClient(page, `/clients/${CLIENT.id}/visits`, { [READ_RECORD]: json(NEW_RECORD) });
  await expect(journey.locator("[aria-current=step]")).toHaveText(words.journey.steps.lead);
});
