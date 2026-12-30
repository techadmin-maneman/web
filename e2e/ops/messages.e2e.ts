// Customer Care · Messages (docs/decisions/0129-the-care-inbox.md), which no board draws. Every name and number is
// made up.

import type { Page } from "@playwright/test";
import { clockOf, indiaDate, shortDate } from "../../packages/web-kit/dates.ts";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, fails, json } from "./answer.ts";
import { ARJUN, automatic, pressed, threadOf, wrote, type Conversation } from "./fixtures/chats.ts";
import { care as copy } from "../../apps/ops/src/content/care.ts";
import { shell } from "../../apps/ops/src/content/shell.ts";
import { LEAVE_KINDS } from "../../apps/ops/src/content/leave-kinds.ts";
import { states } from "../../apps/ops/src/content.ts";
import { chooseDays } from "./period.ts";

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
          name: "Kavya",
          clients: 12,
          weekly_off: [0],
          leave: [],
          off_today: false,
          covered_by: null,
          on_shift_since: "2026-09-21T03:30:00.000Z",
          day_off: false,
          open_chats: 1,
          alert_devices: 1,
        },
      ],
      me: "asha@maneman.test",
    }),
    "GET /api/conversations/{id}": json({
      conversation: ARJUN,
      items: [
        automatic("2026-09-20T04:00:01.000Z", "visit_reminder", "Hi Arjun, see you tomorrow.", ["I’ll be home"]),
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
          photo: null,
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
          photo: null,
        },
        wrote(ARJUN.last_message_at, ARJUN.last_line ?? ""),
        // One WhatsApp refused after it was sent (docs/decisions/0276-a-message-whatsapp-refuses.md).
        {
          ...automatic("2026-09-21T06:00:01.000Z", "visit_cancelled", "Your visit is cancelled."),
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
  // The open chat has the row's own look, one ground, with no second box drawn round it.
  await expect(chat).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  expect(await chat.evaluate((row) => getComputedStyle(row, "::before").backgroundColor)).toBe("rgb(221, 226, 234)");
  // The chat's head says when our reply was due, the Care person is beside it with the client.
  const due = ARJUN.reply_by ?? "";
  await expect(page.getByRole("region", { name: copy.thread.title("Arjun Mehta") })).toContainText(
    copy.thread.replyBy(`${shortDate(indiaDate(due))}, ${clockOf(due)}`),
  );
  // The client's name heads the chat and opens their page.
  await expect(
    page
      .getByRole("region", { name: copy.thread.title("Arjun Mehta") })
      .getByRole("heading")
      .getByRole("link", { name: "Arjun Mehta" }),
  ).toHaveAttribute("href", "/clients/11111111-1111-4111-8111-111111111111/timeline");
  expect(await axeViolations(page)).toEqual([]);
  const replies = page.getByRole("region", { name: copy.thread.title("Arjun Mehta") }).getByRole("listitem");
  await expect(replies.filter({ hasText: "Your visit is at 6 pm." })).toContainText(copy.thread.refused("131047"));
  await expect(replies.filter({ hasText: "See you at 6 pm." })).toContainText(
    ` · ${copy.thread.delivered} · ${copy.thread.read}`,
  );
  const ours = [copy.thread.automatic, "Visit reminder", "9:30 am", copy.thread.delivered, copy.thread.read];
  const reminder = replies.filter({ hasText: "Hi Arjun, see you tomorrow." });
  await expect(reminder).toContainText(ours.join(" · "));
  await expect(reminder).toContainText("I’ll be home");
  await expect(replies.filter({ hasText: "Your visit is cancelled." })).toContainText(copy.thread.notDelivered);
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
  const someone: Conversation = {
    ...ARJUN,
    person: { id: "11111111-1111-4111-8111-111111111112", name: "" },
    not_a_client: false,
    priority: "asked_for_person",
  };
  await answer(page, {
    "GET /api/conversations": json({
      conversations: [someone],
      next_cursor: null,
      counts: { open: 1, mine: 0, waiting: 0 },
    }),
    "GET /api/conversations/{id}": json({
      conversation: someone,
      items: [
        wrote("2026-09-21T05:00:00.000Z", "Hi"),
        automatic("2026-09-21T05:00:00.001Z", "language_buttons", "Which language?", ["English", "हिन्दी"]),
        pressed("2026-09-21T05:01:00.000Z", "english", "English"),
        automatic("2026-09-21T05:01:00.001Z", "menu", "How can we help?", ["Book demo", "Talk to us"]),
        pressed("2026-09-21T05:02:00.000Z", "talk", "Talk to us"),
        automatic("2026-09-21T05:02:00.001Z", "talk_to_us", "Someone will reply here."),
      ],
      close_reason: null,
      piece_report: null,
    }),
  });
  await page.goto("/messages");
  await page.getByRole("list", { name: copy.chats }).getByRole("button").click();
  const chat = page.getByRole("region", { name: copy.thread.title("+91 98100 00001") });
  await expect(chat.getByRole("heading")).toContainText(copy.why.asked_for_person);
  await expect(chat).toContainText(WAITING);
  const day = "Mon 21 Sep";
  const said = [day, "Hi", "Which language?", "English", "How can we help?", "Talk to us", "Someone will reply here."];
  for (const [at, line] of said.entries()) await expect(chat.getByRole("listitem").nth(at)).toContainText(line);
  await expect(chat.getByRole("listitem").nth(3)).toContainText(`${copy.thread.button} · 10:31 am`);
  expect(await axeViolations(page)).toEqual([]);
});

// docs/decisions/0385-the-questions-before-a-visit.md.
test("shows the questions before a visit, Answer here pressed, and what it was answered with", async ({ page }) => {
  await answer(page, {
    "GET /api/conversations": json({
      conversations: [ARJUN],
      next_cursor: null,
      counts: { open: 0, mine: 0, waiting: 0 },
    }),
    "GET /api/conversations/{id}": json({
      conversation: ARJUN,
      items: [
        automatic("2026-09-20T12:30:00.000Z", "hair_questions", "A few questions, so your technician can prepare.", [
          "Answer here",
        ]),
        pressed("2026-09-20T12:40:00.000Z", "questions", "Answer here"),
        automatic("2026-09-20T12:40:00.001Z", "questions_to_answer", "Tap to answer.", ["Answer"]),
        pressed("2026-09-20T12:50:00.000Z", "questions", "Answer here"),
        automatic("2026-09-20T12:50:00.001Z", "no_questions_left", "Nothing left to answer."),
      ],
      close_reason: null,
      piece_report: null,
    }),
  });
  await page.goto("/messages");
  await chatRow(page, "Arjun Mehta").click();
  const chat = page.getByRole("region", { name: copy.thread.title("Arjun Mehta") });
  const said = ["Hair questions", copy.thread.button, "Questions to answer", copy.thread.button, "No questions left"];
  // The first line is the day's.
  for (const [at, line] of said.entries()) await expect(chat.getByRole("listitem").nth(at + 1)).toContainText(line);
});

test("names a Care person by the name clients know them by, once a manager has set one", async ({ page }) => {
  const named = { ...ARJUN, care_name: "Kavya" };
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
  await expect(carePerson(page)).toHaveText("Kavya");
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
          name: "Kavya",
          clients: 12,
          weekly_off: [0],
          leave: [],
          off_today: false,
          covered_by: null,
          on_shift_since: null,
          day_off: false,
          open_chats: 1,
          alert_devices: 1,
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
    name: "Kavya",
    clients: 12,
    weekly_off: [0],
    leave: [],
    off_today: false,
    covered_by: null,
    on_shift_since: null,
    day_off: false,
    open_chats: 1,
    alert_devices: 1,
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
    await chooseDays(form, { from: "2027-10-12", to: "2027-10-13" });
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

/** Messages over this list as it stands at each read, two chats a page, with "Show more" pressed once. */
async function twoPagesOpen(
  page: Page,
  standing: () => readonly Conversation[],
  isDown: () => boolean = () => false,
): Promise<void> {
  await page.clock.install();
  await answer(page, {
    "GET /api/conversations": (route) => {
      const from = Number(new URL(route.request().url()).searchParams.get("cursor") ?? 0);
      if (from > 0 && isDown()) return fails(503, "unavailable")(route);
      const next_cursor = from + 2 < standing().length ? String(from + 2) : null;
      const counts = { open: standing().length, mine: 0, waiting: 0 };
      return json({ conversations: standing().slice(from, from + 2), next_cursor, counts })(route);
    },
    "GET /api/conversations/{id}": json(threadOf(ARJUN, [wrote(ARJUN.last_message_at, "Hello")])),
    "GET /api/care-team": json({ team: [], me: null }),
  });
  await page.goto("/messages");
  await expect(chatRows(page)).toHaveCount(2);
  await page.getByRole("button", { name: copy.more }).click();
}

const chatRows = (page: Page) => page.getByRole("list", { name: copy.chats }).getByRole("listitem");
const chatOf = (nth: number, name: string): Conversation => ({
  ...ARJUN,
  id: `c1000000-0000-4000-8000-00000000000${String(nth)}`,
  person: { id: `22000000-0000-4000-8000-00000000000${String(nth)}`, name },
});
const [NEHA, KABIR, ROHAN, VIKRAM] = [
  chatOf(1, "Neha Kapoor"),
  chatOf(2, "Kabir Suri"),
  chatOf(3, "Rohan Bhalla"),
  chatOf(4, "Vikram Sethi"),
] as const;

// The press did nothing, and said nothing.
test("says so where older chats could not be read, the latest kept, with a way to try again", async ({ page }) => {
  let down = true;
  await twoPagesOpen(
    page,
    () => [ARJUN, KABIR, ROHAN],
    () => down,
  );
  const failed = page.getByRole("alert").filter({ hasText: states.failed });
  await expect(failed).toBeVisible();
  await expect(chatRows(page)).toHaveText([/Arjun Mehta/, /Kabir Suri/]);
  await expect(page.getByRole("button", { name: copy.more })).toBeEnabled();
  expect(await axeViolations(page)).toEqual([]);
  down = false;
  await page.getByRole("button", { name: states.retry }).click();
  await expect(chatRows(page)).toHaveText([/Arjun Mehta/, /Kabir Suri/, /Rohan Bhalla/]);
  await expect(failed).toHaveCount(0);
});

// Pushed off the latest page by a newer one, a chat was in neither it nor the older pages beneath.
test("keeps a chat newer ones moved off the latest page, the older ones open beneath", async ({ page }) => {
  let chats = [ARJUN, KABIR, ROHAN];
  await twoPagesOpen(page, () => chats);
  await expect(chatRows(page)).toHaveText([/Arjun Mehta/, /Kabir Suri/, /Rohan Bhalla/]);
  chats = [NEHA, ...chats];
  await page.clock.runFor(21_000);
  await expect(chatRows(page)).toHaveText([/Neha Kapoor/, /Arjun Mehta/, /Kabir Suri/, /Rohan Bhalla/]);
});

// Drawn from the page read at the press, a chat erased or closed since came back beneath the latest ones.
test("lets a chat erased or closed since go from the older ones open beneath", async ({ page }) => {
  let chats = [ARJUN, KABIR, ROHAN, VIKRAM];
  await twoPagesOpen(page, () => chats);
  await expect(chatRows(page)).toHaveText([/Arjun Mehta/, /Kabir Suri/, /Rohan Bhalla/, /Vikram Sethi/]);
  // Kabir's record is erased as Neha writes, which would have moved it off the latest page, and Rohan's chat is closed.
  chats = [NEHA, ARJUN, VIKRAM];
  await page.clock.runFor(21_000);
  await expect(chatRows(page)).toHaveText([/Neha Kapoor/, /Arjun Mehta/, /Vikram Sethi/]);
});

// The head followed the chat as it stands, and their first name stayed beneath each message until the chat was left.
test("names nobody in an open chat, nor beside it, once its client is erased", async ({ page }) => {
  await page.clock.install();
  let erased = false;
  const GONE: Conversation = {
    ...ARJUN,
    person: ARJUN.person && { ...ARJUN.person, name: "Erased" },
    ...{ mobile: "erased:1", care_person: null, care_name: null },
  };
  await answer(page, {
    "GET /api/conversations": (route) =>
      json({ conversations: erased ? [] : [ARJUN], next_cursor: null, counts: { open: 0, mine: 0, waiting: 0 } })(
        route,
      ),
    "GET /api/care-team": json({ team: [], me: null }),
    "GET /api/conversations/{id}": (route) =>
      json({
        conversation: erased ? GONE : ARJUN,
        items: [{ ...wrote(ARJUN.last_message_at, ""), text: erased ? null : ARJUN.last_line }],
        close_reason: null,
        piece_report: null,
      })(route),
  });
  await page.goto("/messages");
  const chat = page.getByRole("region", { name: copy.thread.title("Arjun Mehta") });
  await expect(chat.getByRole("listitem").last()).toContainText("Arjun ·");
  await expect(carePerson(page)).not.toHaveText(copy.carePerson.none);
  erased = true;
  await page.clock.runFor(21_000);
  const open = page.getByRole("region", { name: copy.thread.title("Erased") });
  await expect(open).toBeVisible();
  await expect(open).not.toContainText("Arjun");
  await expect(chat).toHaveCount(0);
  // The list no longer holds the chat, so the column beside hears of it from the chat itself.
  await expect(carePerson(page)).toHaveText(copy.carePerson.none);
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
      items: [wrote(ARJUN.last_message_at, ARJUN.last_line ?? "")],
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
  const waits: Conversation = { ...ARJUN, person: null, care_person: null, priority: "asked_for_person" };
  const answered: Conversation = {
    ...waits,
    state: "waiting",
    waiting_since: null,
    reply_by: null,
    priority: null,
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
  const asked = copy.why.asked_for_person;
  await expect(opened).toContainText(asked);
  await expect(opened).toContainText(WAITING);

  await opened.getByRole("textbox").fill("Yes, we do.");
  await opened.getByRole("button", { name: copy.compose.send, exact: true }).click();
  await expect(opened).not.toContainText(WAITING);
  await expect(opened).not.toContainText(asked);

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
      items: [wrote(ARJUN.last_message_at, ARJUN.last_line ?? "")],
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
