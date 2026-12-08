// Customer Care · Messages (docs/decisions/0129-the-care-inbox.md), which no board draws. Every name and number is
// made up.

import type { Page } from "@playwright/test";
import { indiaClock, indiaDate, shortDate } from "../../packages/web-kit/dates.ts";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, json, type OpsReply } from "./answer.ts";
import { care as copy } from "../../apps/ops/src/content/care.ts";
import { shell } from "../../apps/ops/src/content/shell.ts";
import { LEAVE_KINDS } from "../../apps/ops/src/content/common.ts";

type Conversation = OpsReply<"/api/conversations">["conversations"][number];

const ARJUN: Conversation = {
  id: "8c1d9f4b-5e6a-4b7c-9d8e-3f4a5b6c7d8e",
  person: { id: "11111111-1111-4111-8111-111111111111", name: "Arjun Mehta" },
  mobile: "+919810000001",
  state: "open",
  care_person: "asha@maneman.test",
  care_name: null,
  covered_by: null,
  technician: null,
  last_message_at: "2026-09-21T05:12:00.000Z",
  asked_for_person: false,
  last_line: "Can I move tomorrow’s visit to the evening?",
  waiting_since: "2026-09-21T05:12:00.000Z",
  reply_by: "2026-09-21T06:12:00.000Z",
};

/** What the head of a chat says while it waits on us, before how long it has waited. */
const WAITING = copy.thread.waiting("");

/** A chat in the list, by who it is with. */
const chatRow = (page: Page, who: string) =>
  page.getByRole("list", { name: copy.chats }).getByRole("button", { name: new RegExp(`^${who}`) });

/** The Care person among the facts beside the chat open. */
const carePerson = (page: import("@playwright/test").Page) =>
  page.getByRole("complementary", { name: copy.panel.title }).locator(`dt:text-is("${copy.carePerson.label}") + dd`);

test("lists the chats waiting on us, and opens one with our automatic messages in it", async ({ page }) => {
  await answer(page, {
    "GET /api/conversations": json({
      conversations: [ARJUN],
      next_cursor: null,
      counts: { open: 0, mine: 0, waiting: 0 },
    }),
    "GET /api/care-team": json({
      team: [
        {
          email: "asha@maneman.test",
          on_team: true,
          name: "Asha",
          clients: 12,
          weekly_off: [0],
          leave: [],
          off_today: false,
          covered_by: null,
          on_shift_since: "2026-09-21T03:30:00.000Z",
          day_off: false,
          open_chats: 1,
        },
      ],
      me: "asha@maneman.test",
    }),
    "GET /api/conversations/{id}": json({
      conversation: ARJUN,
      items: [
        {
          kind: "auto",
          at: "2026-09-20T04:00:01.000Z",
          message: "visit_reminder",
          state: "sent",
          delivered_at: "2026-09-20T04:00:05.000Z",
          read_at: "2026-09-20T05:00:00.000Z",
        },
        // Our replies as WhatsApp reported them: one refused, one delivered and read.
        {
          kind: "out",
          at: "2026-09-20T05:30:00.000Z",
          author: "asha@maneman.test",
          text: "Your visit is at 6 pm.",
          delivery: "failed",
          delivered_at: null,
          read_at: null,
          refusal: { code: "131047" },
        },
        {
          kind: "out",
          at: "2026-09-20T05:40:00.000Z",
          author: "asha@maneman.test",
          text: "See you at 6 pm.",
          delivery: "sent",
          delivered_at: "2026-09-20T05:40:04.000Z",
          read_at: "2026-09-20T05:41:00.000Z",
          refusal: null,
        },
        {
          kind: "in",
          at: ARJUN.last_message_at,
          author: "client",
          text: ARJUN.last_line,
          delivery: null,
          delivered_at: null,
          read_at: null,
          refusal: null,
        },
        // One WhatsApp refused after it was sent (docs/decisions/0276-a-message-whatsapp-refuses.md).
        {
          kind: "auto",
          at: "2026-09-21T06:00:01.000Z",
          message: "visit_cancelled",
          state: "failed",
          delivered_at: null,
          read_at: null,
        },
      ],
      close_reason: null,
      piece_report: null,
    }),
  });
  await page.goto("/messages");
  await expect(page.getByRole("heading", { level: 1, name: copy.title })).toBeVisible();
  const chat = chatRow(page, "Arjun Mehta");
  await expect(chat).toContainText(ARJUN.last_line ?? "");
  // At a desk the first chat opens beside the list, as the redesign draws it.
  await expect(chat).toHaveAttribute("aria-current", "true");
  await chat.click();
  await expect(chat).toHaveAttribute("aria-current", "true");
  // The chat's head says when our reply was due, the Care person is beside it with the client.
  const due = ARJUN.reply_by ?? "";
  await expect(page.getByRole("region", { name: copy.thread.title("Arjun Mehta") })).toContainText(
    copy.thread.replyBy(`${shortDate(indiaDate(due))}, ${indiaClock(due)}`),
  );
  // The client's name heads the chat and opens their page.
  await expect(
    page
      .getByRole("region", { name: copy.thread.title("Arjun Mehta") })
      .getByRole("heading")
      .getByRole("link", { name: "Arjun Mehta" }),
  ).toHaveAttribute("href", "/clients/11111111-1111-4111-8111-111111111111/visits");
  expect(await axeViolations(page)).toEqual([]);
  await expect(
    page.getByText(copy.thread.auto("Visit reminder", [copy.thread.delivered, copy.thread.read])),
  ).toBeVisible();
  const replies = page.getByRole("region", { name: copy.thread.title("Arjun Mehta") }).getByRole("listitem");
  await expect(replies.filter({ hasText: "Your visit is at 6 pm." })).toContainText(copy.thread.refused("131047"));
  await expect(replies.filter({ hasText: "See you at 6 pm." })).toContainText(
    ` · ${copy.thread.delivered} · ${copy.thread.read}`,
  );
  await expect(page.getByText(copy.thread.auto("Visit cancelled", [copy.thread.notDelivered]))).toBeVisible();
  await expect(page.getByRole("link", { name: copy.panel.links.visits })).toHaveAttribute(
    "href",
    `/clients/${ARJUN.person?.id ?? ""}/visits`,
  );
  await expect(carePerson(page)).toHaveText("asha@maneman.test");
});

// docs/decisions/0375-the-whatsapp-menu.md.
test("shows what the WhatsApp menu said to someone new, what they pressed, and that they asked for a person", async ({
  page,
}) => {
  const menu = (at: string, message: string) =>
    ({ kind: "auto", at, message, state: "sent", delivered_at: at, read_at: at }) as const;
  const stranger: Conversation = { ...ARJUN, person: null, care_person: null, asked_for_person: true };
  await answer(page, {
    "GET /api/conversations": json({
      conversations: [stranger],
      next_cursor: null,
      counts: { open: 1, mine: 0, waiting: 0 },
    }),
    "GET /api/conversations/{id}": json({
      conversation: stranger,
      items: [
        {
          kind: "in",
          at: "2026-09-21T05:00:00.000Z",
          author: "client",
          text: "Hi",
          delivery: null,
          delivered_at: null,
          read_at: null,
          refusal: null,
        },
        menu("2026-09-21T05:00:00.001Z", "language_buttons"),
        { kind: "press", at: "2026-09-21T05:01:00.000Z", button: "english" },
        menu("2026-09-21T05:01:00.001Z", "menu"),
        { kind: "press", at: "2026-09-21T05:02:00.000Z", button: "talk" },
        menu("2026-09-21T05:02:00.001Z", "talk_to_us"),
      ],
      close_reason: null,
      piece_report: null,
    }),
  });
  await page.goto("/messages");
  await page.getByRole("list", { name: copy.chats }).getByRole("button").click();
  const chat = page.getByRole("region", { name: copy.thread.title("+91 98100 00001") });
  await expect(chat).toContainText(`${copy.thread.askedForPerson} · ${WAITING}`);
  const seen = [copy.thread.delivered, copy.thread.read];
  for (const [at, line] of [
    copy.thread.auto("Language buttons", seen),
    copy.thread.presses.english,
    copy.thread.auto("Menu", seen),
    copy.thread.presses.talk,
    copy.thread.auto("Talk to us", seen),
  ].entries())
    await expect(chat.getByRole("listitem").nth(at + 1)).toContainText(line);
  expect(await axeViolations(page)).toEqual([]);
});

// docs/decisions/0385-the-questions-before-a-visit.md.
test("shows the questions before a visit, Answer here pressed, and what it was answered with", async ({ page }) => {
  const ours = (at: string, message: string) =>
    ({ kind: "auto", at, message, state: "sent", delivered_at: at, read_at: at }) as const;
  await answer(page, {
    "GET /api/conversations": json({
      conversations: [ARJUN],
      next_cursor: null,
      counts: { open: 0, mine: 0, waiting: 0 },
    }),
    "GET /api/conversations/{id}": json({
      conversation: ARJUN,
      items: [
        ours("2026-09-20T12:30:00.000Z", "hair_questions"),
        { kind: "press", at: "2026-09-20T12:40:00.000Z", button: "questions" },
        ours("2026-09-20T12:40:00.001Z", "questions_to_answer"),
        { kind: "press", at: "2026-09-20T12:50:00.000Z", button: "questions" },
        ours("2026-09-20T12:50:00.001Z", "no_questions_left"),
      ],
      close_reason: null,
      piece_report: null,
    }),
  });
  await page.goto("/messages");
  await chatRow(page, "Arjun Mehta").click();
  const chat = page.getByRole("region", { name: copy.thread.title("Arjun Mehta") });
  const seen = [copy.thread.delivered, copy.thread.read];
  for (const [at, line] of [
    copy.thread.auto("Hair questions", seen),
    copy.thread.presses.questions,
    copy.thread.auto("Questions to answer", seen),
    copy.thread.presses.questions,
    copy.thread.auto("No questions left", seen),
  ].entries())
    await expect(chat.getByRole("listitem").nth(at)).toContainText(line);
});

test("names a Care person by the name clients know them by, once a manager has set one", async ({ page }) => {
  const named = { ...ARJUN, care_name: "Asha" };
  await answer(page, {
    "GET /api/conversations": json({
      conversations: [named],
      next_cursor: null,
      counts: { open: 0, mine: 0, waiting: 0 },
    }),
    "GET /api/conversations/{id}": json({ conversation: named, items: [], close_reason: null, piece_report: null }),
  });
  await page.goto("/messages");
  await chatRow(page, "Arjun Mehta").click();
  await expect(carePerson(page)).toHaveText("Asha");
});

// The panel beside a chat is a narrow column; every action in it is drawn as its icon, and stays a square in it.
test("keeps each of the client panel's icons a square, at a desk and on a phone", async ({ page }) => {
  await answer(page, {
    "GET /api/conversations": json({
      conversations: [ARJUN],
      next_cursor: null,
      counts: { open: 0, mine: 0, waiting: 0 },
    }),
    "GET /api/conversations/{id}": json({ conversation: ARJUN, items: [], close_reason: null, piece_report: null }),
    "GET /api/conversations/{id}/report-photos": json({
      photos: [
        {
          report_id: "9a1d9f4b-5e6a-4b7c-9d8e-3f4a5b6c7d8e",
          reference: "MM-ISS-0032",
          n: 1,
          at: "2026-09-20T04:00:00.000Z",
        },
      ],
    }),
  });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/messages");
    await chatRow(page, "Arjun Mehta").click();
    const panel = page.getByRole("complementary", { name: copy.panel.title });
    await expect(panel.getByRole("button", { name: copy.reportPhotos.show(1) })).toBeVisible();
    // The page links, free visits, a matter for the city, and the report's photographs.
    const icons = await panel
      .locator("[data-tip]")
      .evaluateAll((all) =>
        all.map((each) => each.getBoundingClientRect()).map(({ width, height }) => ({ width, height })),
      );
    expect(icons.length).toBeGreaterThanOrEqual(7);
    for (const icon of icons) expect(Math.abs(icon.width - icon.height)).toBeLessThanOrEqual(1);
  }
});

// Going on shift is a Care member's first act of the day, so it is under Messages, not only in Settings.
test("opens the Care team beside the chats, where a member goes on shift without Settings", async ({ page }) => {
  let sent: unknown = null;
  await answer(page, {
    "GET /api/conversations": json({
      conversations: [ARJUN],
      next_cursor: null,
      counts: { open: 0, mine: 0, waiting: 0 },
    }),
    "GET /api/care-team": json({
      team: [
        {
          email: "asha@maneman.test",
          on_team: true,
          name: "Asha",
          clients: 12,
          weekly_off: [0],
          leave: [],
          off_today: false,
          covered_by: null,
          on_shift_since: null,
          day_off: false,
          open_chats: 1,
        },
      ],
      me: "asha@maneman.test",
    }),
    "POST /api/care-team/shift": (route) => {
      sent = route.request().postDataJSON();
      return json({ ok: true })(route);
    },
  });
  await page.goto("/messages");
  // The trail names the chats page once, Chats, with nothing to follow back to the page it is on.
  const trail = page.getByRole("navigation", { name: shell.crumbs });
  await expect(trail).toHaveText(shell.sections.messages);
  await expect(trail.getByRole("link")).toHaveCount(0);
  await page.getByRole("link", { name: copy.team.title, exact: true }).click();
  await expect(page).toHaveURL(/\/care-team$/);
  await expect(trail.getByRole("link", { name: shell.nav.messages })).toHaveAttribute("href", "/messages");
  await expect(page.getByRole("heading", { level: 1, name: copy.team.title })).toBeVisible();
  await page.getByRole("button", { name: copy.team.goOn }).click();
  await expect.poll(() => sent).toEqual({ on: true });
});

// Leave for a Care member is of a kind, as Frappe HR counts balances (docs/hr/frappe-hr-design.md).
test("adds leave for a Care member of the kind chosen", async ({ page }) => {
  let added: unknown = null;
  const asha = {
    email: "asha@maneman.test",
    on_team: true,
    name: "Asha",
    clients: 12,
    weekly_off: [0],
    leave: [],
    off_today: false,
    covered_by: null,
    on_shift_since: null,
    day_off: false,
    open_chats: 1,
  };
  await answer(page, {
    "GET /api/care-team": json({ team: [asha], me: "ops@maneman.test" }),
    "POST /api/care-team/leave": (route) => {
      added = route.request().postDataJSON();
      return json({ id: "3f0a1a7e-6c1b-4a3a-9a54-6a2f0a8d1c11" })(route);
    },
  });
  for (const width of [360, 390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/care-team");
    await page.getByRole("button", { name: copy.team.open(asha.email) }).click();
    await page.getByRole("button", { name: copy.team.addLeaveLabel(asha.email) }).click();
    const form = page.getByRole("group", { name: copy.team.addLeaveLabel(asha.email) });
    await form.getByLabel(copy.team.from).fill("2027-10-12");
    await form.getByLabel(copy.team.to).fill("2027-10-13");
    await form.getByLabel(LEAVE_KINDS.label).selectOption("sick");
    const shots = process.env.LEAVE_SHOTS_DIR;
    if (shots !== undefined) await page.screenshot({ path: `${shots}/ops-care-leave-${String(width)}.png` });
  }
  await page.getByRole("button", { name: copy.team.add, exact: true }).click();
  await expect
    .poll(() => added)
    .toEqual({
      email: asha.email,
      from: "2027-10-12",
      to: "2027-10-13",
      leave_type: "sick",
    });
});

// Four ways to search: Messages took a box and a Find; it now finds as it is typed.
test("finds a chat by the client's name as it is typed, with no Find to press", async ({ page }) => {
  await answer(page, {
    "GET /api/conversations": json({
      conversations: [ARJUN],
      next_cursor: null,
      counts: { open: 0, mine: 0, waiting: 0 },
    }),
    "GET /api/care-team": json({ team: [], me: null }),
  });
  await page.goto("/messages");
  const asked = page.waitForRequest(
    (request) => request.url().includes("/api/conversations?") && request.url().includes("search=Arjun"),
  );
  await page.getByRole("searchbox", { name: copy.search }).fill("Arjun");
  await asked;
  await expect(page.getByRole("button", { name: copy.find, exact: true })).toHaveCount(0);
});

// A new chat came in silently: the list changed under ops' eyes with nothing to say so.
test("says so when a chat new to the list comes in as it reads itself again", async ({ page }) => {
  await page.clock.install();
  let conversations = [ARJUN];
  await answer(page, {
    "GET /api/conversations": (route) =>
      json({ conversations, next_cursor: null, counts: { open: 0, mine: 0, waiting: 0 } })(route),
    "GET /api/care-team": json({ team: [], me: null }),
  });
  await page.goto("/messages");
  await expect(chatRow(page, "Arjun Mehta")).toBeVisible();
  const neha: Conversation = {
    ...ARJUN,
    id: "c1000000-0000-4000-8000-000000000002",
    person: { id: "22000000-0000-4000-8000-000000000099", name: "Neha Kapoor" },
  };
  conversations = [neha, ARJUN];
  await page.clock.runFor(21_000);
  await expect(page.getByRole("status").filter({ hasText: copy.newChat("Neha Kapoor") })).toBeVisible();
});

// The first chat opened by itself at a desk is held as one chosen: a read that puts another client first must never
// swap the thread, or the reply being written, to them.
test("holds the first chat it opened when a later read puts another chat first", async ({ page }) => {
  await page.clock.install();
  const newer = {
    ...ARJUN,
    id: "c0000000-0000-4000-8000-000000000077",
    person: { id: "22000000-0000-4000-8000-000000000077", name: "Kabir Suri" },
  };
  let conversations = [ARJUN];
  await answer(page, {
    "GET /api/conversations": (route) =>
      json({ conversations, next_cursor: null, counts: { open: 0, mine: 0, waiting: 0 } })(route),
    "GET /api/care-team": json({ team: [], me: null }),
    "GET /api/conversations/{id}": json({
      conversation: ARJUN,
      items: [
        {
          kind: "in",
          at: ARJUN.last_message_at,
          author: "client",
          text: ARJUN.last_line,
          delivery: null,
          delivered_at: null,
          read_at: null,
          refusal: null,
        },
      ],
      close_reason: null,
      piece_report: null,
    }),
  });
  await page.goto("/messages");
  const chat = page.getByRole("region", { name: copy.thread.title("Arjun Mehta") });
  await expect(chat).toBeVisible();

  conversations = [newer, ARJUN];
  await page.clock.runFor(21_000);
  await expect(chatRow(page, "Kabir Suri")).toBeVisible();
  await expect(chat).toBeVisible();
  await expect(chatRow(page, "Arjun Mehta")).toHaveAttribute("aria-current", "true");
});

// The head went on saying the chat waited on us, from the list it was opened in, once a reply had moved it out of that
// list.
test("says in the open chat's head whether it waits on us now, whatever list it is in", async ({ page }) => {
  await page.clock.install();
  const waits: Conversation = { ...ARJUN, person: null, care_person: null, asked_for_person: true };
  const answered: Conversation = {
    ...waits,
    state: "waiting",
    waiting_since: null,
    reply_by: null,
    asked_for_person: false,
  };
  let chat = waits;
  const thread = () => ({ conversation: chat, items: [], close_reason: null, piece_report: null });
  await answer(page, {
    "GET /api/conversations": (route) =>
      json({
        conversations: chat.state === "open" ? [chat] : [],
        next_cursor: null,
        counts: { open: 1, mine: 0, waiting: 0 },
      })(route),
    "GET /api/care-team": json({ team: [], me: null }),
    "GET /api/conversations/{id}": (route) => json(thread())(route),
    "POST /api/conversations/{id}/replies": (route) => {
      chat = answered;
      return json(thread())(route);
    },
  });
  await page.goto("/messages");
  await page.getByRole("list", { name: copy.chats }).getByRole("button").click();
  const opened = page.getByRole("region", { name: copy.thread.title("+91 98100 00001") });
  const asked = `${copy.thread.askedForPerson} · ${WAITING}`;
  await expect(opened).toContainText(asked);

  await opened.getByRole("textbox").fill("Yes, we do.");
  await opened.getByRole("button", { name: copy.compose.send, exact: true }).click();
  await expect(opened).not.toContainText(WAITING);

  // They write again, and someone else in Care replies.
  for (const pressed of [waits, answered]) {
    chat = pressed;
    await page.clock.runFor(11_000);
    if (pressed === waits) await expect(opened).toContainText(asked);
    else await expect(opened).not.toContainText(WAITING);
  }
});

// A reply left the chat waiting on the client, so the list of those waiting on us, read again, no longer held it:
// the chat closed under Care's hands.
test("keeps a chat open when, read again, the list it was opened from no longer holds it", async ({ page }) => {
  await page.clock.install();
  let conversations = [ARJUN];
  await answer(page, {
    "GET /api/conversations": (route) =>
      json({ conversations, next_cursor: null, counts: { open: 0, mine: 0, waiting: 0 } })(route),
    "GET /api/care-team": json({ team: [], me: null }),
    "GET /api/conversations/{id}": json({
      conversation: ARJUN,
      items: [
        {
          kind: "in",
          at: ARJUN.last_message_at,
          author: "client",
          text: ARJUN.last_line,
          delivery: null,
          delivered_at: null,
          read_at: null,
          refusal: null,
        },
      ],
      close_reason: null,
      piece_report: null,
    }),
  });
  await page.goto("/messages");
  await chatRow(page, "Arjun Mehta").click();
  const chat = page.getByRole("region", { name: copy.thread.title("Arjun Mehta") });
  const line = ARJUN.last_line ?? "";
  await expect(chat.getByText(line)).toBeVisible();

  conversations = [];
  await page.clock.runFor(21_000);
  await expect(page.getByText(copy.none)).toBeVisible();
  await expect(chat.getByText(line)).toBeVisible();
});
