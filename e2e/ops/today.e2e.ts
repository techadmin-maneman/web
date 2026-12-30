// Today: the one home a person's grants give them (ADR 0227, ADR 0238): the home's figures, what needs the person from
// their board, and the home's own list beside it.

import { expect, test } from "../support.ts";
import { answer, BOARD, chooseCity, fails, json, TASKS, type OpsReply } from "./fixtures.ts";
import { ROUTE_NEEDS } from "../../src/policy/console-routes.ts";
import { care } from "../../apps/ops/src/content/care.ts";
import { shell } from "../../apps/ops/src/content.ts";
import { tasks } from "../../apps/ops/src/content/tasks.ts";
import { today as copy } from "../../apps/ops/src/content/today.ts";
import { states } from "../../packages/ui/words.ts";
import { rolesOf } from "./fixtures/whoami.ts";

// Friday 19 September 2025, 12:00 pm in India: the board's first day, its morning visits begun at 9 and nobody there.
const NOON = new Date("2025-09-19T06:30:00.000Z");

const CARE = {
  from: "2025-09-12",
  to: "2025-09-19",
  replies: { chats: 12, median_minutes: 42, within_target: 0.75 },
  same_day: 50,
  backlog: { waiting_on_us: 3, overdue: 1, waiting_on_client: 2 },
  reasons: [],
  remedies: [],
  by_person: [],
} satisfies OpsReply<"/api/care-numbers">;

const KUNAL = {
  id: "7c000000-0000-4000-8000-000000000001",
  person: { id: "22000000-0000-4000-8000-000000000002", name: "Kunal Mehta" },
  mobile: "+919812345678",
  state: "open",
  care_person: null,
  care_name: null,
  instagram: null,
  lead: false,
  technician: null,
  covered_by: null,
  last_message_at: "2025-09-19T05:30:00.000Z",
  priority: null,
  never_wrote: false,
  no_contact: false,
  second_number: false,
  not_a_client: null,
  last_line: "The front is lifting",
  last_message: null,
  waiting_since: "2025-09-19T05:30:00.000Z",
  reply_by: "2025-09-19T06:00:00.000Z",
} satisfies OpsReply<"/api/conversations">["conversations"][number];

/** A client's chat, and one from a number we don't know. */
const WAITING = {
  conversations: [
    KUNAL,
    {
      ...KUNAL,
      id: "7c000000-0000-4000-8000-000000000003",
      person: null,
      mobile: "+919811122333",
      last_line: "Do you come to Noida?",
      waiting_since: "2025-09-19T06:20:00.000Z",
      reply_by: "2025-09-19T07:20:00.000Z",
    },
    // On Instagram, from an account with no name.
    {
      ...KUNAL,
      id: "7c000000-0000-4000-8000-000000000004",
      ...{ person: null, mobile: "instagram:901000000000001", instagram: "" },
      ...{ last_line: "Can I swim with it?", reply_by: "2025-09-19T07:50:00.000Z" },
      waiting_since: "2025-09-19T06:25:00.000Z",
    },
  ],
  next_cursor: null,
  counts: { open: 3, mine: 0, waiting: 0 },
} satisfies OpsReply<"/api/conversations">;

/** Who is signed in, with one grant across the country, or in one city. */
const signedIn = (department: "operations" | "customer_care", place: string | null = null) =>
  json({
    signed_in_as: "meera@maneman.in",
    sign_out: null,
    staff: {
      enforced: true,
      listed: true,
      roles: rolesOf([{ department, level: "act", geography: place === null ? "national" : "city", place }]),
      may_call: Object.keys(ROUTE_NEEDS),
    },
    cities: place === null ? ["Gurgaon", "Delhi"] : [place],
    every_city: place === null,
  } satisfies OpsReply<"/api/whoami">);

test("opens on Dispatch's home: today's visits, those running late, and the visits still to come beside", async ({
  page,
}) => {
  await page.clock.setFixedTime(NOON);
  await answer(page, { "GET /api/tasks": json(TASKS), "GET /api/dispatch": json(BOARD) });
  await page.goto("/today");
  await expect(page.getByText("Friday 19 September · All cities", { exact: true })).toBeVisible();
  // While the Staff list is not enforced, everyone opens on Dispatch's home, with no choice of another.
  await expect(page.getByRole("radiogroup")).toHaveCount(0);

  // A tile is named by its label, then its figure; a row beside it by its time first.
  const tile = (label: string) => page.getByRole("main").getByRole("link", { name: new RegExp(`^${label}`) });
  await expect(tile(copy.tiles.visits)).toContainText("4");
  await expect(tile(copy.road.late)).toContainText("3");
  // The longest late of the three begun at 9, three hours ago, and the day's sentence: no visit today is unassigned.
  await expect(tile(copy.road.late)).toContainText(copy.notes.late("Imran Qureshi", 180));
  await expect(tile(copy.tiles.visits)).toContainText(copy.notes.road(0, 0));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(copy.greeting.dispatch(0));
  const road = page.getByRole("region", { name: copy.road.title });
  await expect(road.getByRole("listitem")).toHaveCount(4);
  await expect(road.getByRole("listitem").first()).toContainText(copy.road.late);
  // Every visit on its pill: one running late, the rest booked.
  await expect(road.getByRole("listitem").last()).toContainText(copy.road.booked);
  // Needs you lists the person's whole board: stock's replacements too, as no other home takes them.
  await expect(page.getByRole("region", { name: copy.needs })).toContainText(tasks.groups.replacement_order);
});

test("lists Needs you by kind, how many wait and when it is due, each opening Tasks on that kind", async ({ page }) => {
  await page.clock.setFixedTime(NOON);
  await answer(page, { "GET /api/tasks": json(TASKS), "GET /api/dispatch": json(BOARD) });
  await page.goto("/today");
  const needs = page.getByRole("region", { name: copy.needs });
  await expect(needs.getByRole("link", { name: copy.allTasks })).toBeVisible();
  const kind = needs.getByRole("listitem").filter({ hasText: tasks.groups.replacement_order });
  await expect(kind).toContainText(
    new RegExp(`${tasks.due.overdue}|${tasks.due.today}|${tasks.due.week}|${tasks.due.later}`),
  );
  await kind.getByRole("link").click();
  await expect(page).toHaveURL(/\/tasks\?kind=replacement_order$/);
  const filters = page.getByRole("search", { name: tasks.filters.label });
  await expect(filters.getByLabel(tasks.filters.kind)).toHaveValue("replacement_order");
});

// The figures were drawn only once read, and the visits' line beneath grew every tile when it came: the page moved.
test("holds each figure's tile, and the line beneath it, while the board is read, then fills it", async ({ page }) => {
  await page.clock.setFixedTime(NOON);
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await answer(page, {
    "GET /api/tasks": json(TASKS),
    "GET /api/dispatch": async (route) => {
      await held;
      await json(BOARD)(route);
    },
  });
  await page.goto("/today");
  const tile = (label: string) => page.getByRole("main").getByRole("link", { name: new RegExp(`^${label}`) });
  await expect(tile(copy.tiles.visits)).toContainText(states.loading);
  await expect(tile(copy.tiles.lowStock)).toHaveAttribute("href", "/stock/on-hand");
  const before = await tile(copy.tiles.lowStock).boundingBox();
  release();
  await expect(tile(copy.tiles.visits)).toContainText(copy.notes.road(0, 0));
  await expect(tile(copy.tiles.visits)).not.toContainText(states.loading);
  // The tile beside it stood where it stands now: nothing below moved.
  expect(await tile(copy.tiles.lowStock).boundingBox()).toEqual(before);
});

// It stayed on its loading shape until the window was looked at again.
test("says so when the board cannot be read, and reads it on Try again", async ({ page }) => {
  await page.clock.setFixedTime(NOON);
  let up = false;
  await answer(page, {
    "GET /api/tasks": (route) => (up ? json(TASKS) : fails(503, "unavailable"))(route),
    "GET /api/dispatch": json(BOARD),
  });
  await page.goto("/today");
  // Said where its rows would stand; the figures of the other reads are drawn all the same.
  await expect(page.getByRole("region", { name: copy.needs }).getByRole("alert")).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: new RegExp(`^${copy.tiles.visits}`) })).toBeVisible();
  up = true;
  await page.getByRole("button", { name: states.retry }).click();
  await expect(page.getByRole("region", { name: copy.needs })).toContainText(tasks.groups.replacement_order);
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  // Its button gone, the keyboard goes on from the page, not from the top of the document.
  await expect(page.getByRole("main")).toBeFocused();
});

// A phone's header kept neither their initials nor their cities until the next page.
test("says so when who is signed in cannot be read, and on Try again reads it, the header's part of it too", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(NOON);
  let up = false;
  await answer(page, {
    "GET /api/whoami": (route) => (up ? signedIn("operations") : fails(503, "unavailable"))(route),
    "GET /api/tasks": json(TASKS),
    "GET /api/dispatch": json(BOARD),
  });
  await page.goto("/today");
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  const account = page.getByRole("button", { name: shell.account.label("ME") });
  await expect(account).toHaveCount(0);
  up = true;
  await page.getByRole("button", { name: states.retry }).click();
  await expect(page.getByRole("region", { name: copy.needs })).toContainText(tasks.groups.replacement_order);
  await expect(account).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: shell.city.name }).getByRole("radio")).toHaveCount(3);
});

for (const [answered, late] of [
  ["answered", json({ ...TASKS, groups: [] })],
  ["refused", fails(503, "unavailable")],
] as const) {
  test(`shows the board of the city chosen last, though another's is ${answered} after it`, async ({ page }) => {
    await page.clock.setFixedTime(NOON);
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await answer(page, {
      "GET /api/whoami": signedIn("operations"),
      "GET /api/tasks": async (route) => {
        const delhi = new URL(route.request().url()).searchParams.get("city") === "Delhi";
        if (delhi) await held;
        await (delhi ? late : json(TASKS))(route);
      },
      "GET /api/dispatch": json(BOARD),
    });
    await page.goto("/today");
    const needs = page.getByRole("region", { name: copy.needs });
    await expect(needs).toContainText(tasks.groups.replacement_order);
    await chooseCity(page, "Delhi");
    await chooseCity(page, "Gurgaon");
    await expect(needs).toContainText(tasks.groups.replacement_order);
    const finished = page.waitForEvent("requestfinished", (request) => request.url().includes("city=Delhi"));
    release();
    await finished;
    // Two frames on, whatever the late answer changed is drawn.
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(needs).toContainText(tasks.groups.replacement_order);
    await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  });
}

// A read the person may not make draws no tile, while or after.
test("draws no tile for a figure whose read is refused", async ({ page }) => {
  await page.clock.setFixedTime(NOON);
  await answer(page, {
    "GET /api/whoami": json({
      signed_in_as: "ops@localhost",
      sign_out: null,
      staff: {
        enforced: true,
        listed: true,
        roles: [],
        may_call: ["GET /api/whoami", "GET /api/tasks"],
      },
      cities: [],
      every_city: true,
    }),
    "GET /api/tasks": json(TASKS),
  });
  await page.goto("/today");
  await expect(page.getByRole("region", { name: copy.needs })).toBeVisible();
  await expect(page.getByRole("main").getByText(copy.tiles.visits)).toHaveCount(0);
  await expect(page.getByRole("main").getByText(states.loading)).toHaveCount(0);
});

test("opens Customer Care on Care's home: their board under Needs you, and the chats waiting on us", async ({
  page,
}) => {
  await page.clock.setFixedTime(NOON);
  await answer(page, {
    "GET /api/whoami": signedIn("customer_care"),
    "GET /api/tasks": json(TASKS),
    "GET /api/dispatch": json(BOARD),
    "GET /api/care-numbers": json(CARE),
    "GET /api/conversations": json(WAITING),
  });
  await page.goto("/today");
  const needs = page.getByRole("region", { name: copy.needs });
  await expect(needs).toContainText(tasks.groups.number_change);
  await expect(page.getByRole("main").getByRole("link", { name: new RegExp(`^${copy.care.median}`) })).toContainText(
    copy.care.minutes(42),
  );
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(copy.greeting.care(0));
  await expect(page.getByRole("main").getByRole("link", { name: new RegExp(`^${copy.tiles.chats}`) })).toContainText(
    copy.notes.oldest(60),
  );
  const chats = page.getByRole("region", { name: care.views.open });
  await expect(chats.getByRole("listitem")).toHaveCount(3);
  await expect(chats).toContainText(care.instagram.unnamed);
  await expect(chats).toContainText(care.overdue("11:30 am"));
  await expect(chats).toContainText("+91 98111 22333");
  // A remedy past the limit is decided on its task, so its tile opens Tasks, not Messages.
  await expect(
    page.getByRole("main").getByRole("link", { name: new RegExp(`^${tasks.groups.remedy_approval}`) }),
  ).toHaveAttribute("href", /^\/tasks/);
});

test("opens a person whose grants are in one city on the City head's home", async ({ page }) => {
  await page.clock.setFixedTime(NOON);
  await answer(page, {
    "GET /api/whoami": signedIn("operations", "Gurgaon"),
    "GET /api/tasks": json(TASKS),
    "GET /api/dispatch": json(BOARD),
  });
  await page.goto("/today");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/booked today\.$/);
  await expect(page.getByRole("radiogroup")).toHaveCount(0);
});

test("offers a city head their one city in the header, and reads the board for it", async ({ page }) => {
  await page.clock.setFixedTime(NOON);
  const asked: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/tasks") asked.push(new URL(request.url()).search);
  });
  await answer(page, {
    "GET /api/whoami": json({
      signed_in_as: "meera@maneman.in",
      sign_out: null,
      staff: {
        enforced: true,
        listed: true,
        roles: rolesOf([{ department: "operations", level: "manage", geography: "city", place: "Gurgaon" }]),
        may_call: Object.keys(ROUTE_NEEDS),
      },
      cities: ["Gurgaon"],
      every_city: false,
    } satisfies OpsReply<"/api/whoami">),
    "GET /api/tasks": json(TASKS),
    "GET /api/dispatch": json(BOARD),
  });
  await page.goto("/today");
  const picker = page.getByRole("banner").getByRole("button", { name: shell.city.label("Gurgaon") });
  await picker.click();
  await expect(page.getByRole("banner").getByRole("option")).toHaveText(["Gurgaon"]);
  await expect(page.getByText("Friday 19 September · Gurgaon", { exact: true })).toBeVisible();
  await expect.poll(() => asked.at(-1)).toBe("?city=Gurgaon");
});
