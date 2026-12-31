// One client's page: finding them by part of their name or
// number, the ways to reach them, what waits on Tasks for them, their visits,
// pieces, payments and invite, their photographs, which are opened as one logged
// view, and their consents, which ops read and never change. The API is answered from e2e/ops/fixtures.ts,
// since no route seeds a client's pieces or photographs.

import { PATCH_NAMES } from "../../src/config/patch-kinds.ts";
import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import {
  answer,
  CLIENT,
  fails,
  json,
  NO_HAIR_PROFILE,
  PIECES,
  RECORD,
  TASKS,
  TASKS_READ_ON,
  TECHNICIANS,
  type OpsReply,
  LISTED_WHOLE,
} from "./fixtures.ts";
import {
  READ_RECORD,
  READ_PIECES,
  READ_HAIR_PROFILE,
  FIND,
  NAME,
  FOUND,
  openClient,
  glanceFigure,
  openTasks,
  clientTab,
  invitedBy,
  tabName,
} from "./clients-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { phoneWords } from "../../apps/ops/src/lib/phone.ts";

const MOBILE = "+91 98100 04417";

const STANDING = "Active · Next visit Sat 25 Sep 2027, 10:30 am";

/** What waits on Tasks for Rohit: a replacement to order, three days overdue, and a number change, due tomorrow. */
const OPEN_FOR_ROHIT = {
  overdue: 1,
  truncated: false,
  low_stock_places: 0,
  stock_to_send: 0,
  snoozed: [],
  lapsed: 0,
  staff: [],
  groups: [
    {
      group: "replacement_order",
      count: 1,
      ...LISTED_WHOLE,
      closable: false,
      snoozable: true,
      tasks: [
        {
          id: "91000000-0000-4000-8000-000000000002",
          person: { id: CLIENT.id, name: CLIENT.name },
          facts: { group: "replacement_order", piece_code: "MM-STD-4417-C", due_on: "2027-09-22", no_contact: false },
          detail: "MM-STD-4417-C 2027-09-22",
          since: "2027-09-16T18:30:00.000Z",
          due: "2027-09-18T18:30:00.000Z",
          owner: null,
        },
      ],
    },
    {
      group: "number_change",
      count: 1,
      ...LISTED_WHOLE,
      closable: false,
      snoozable: false,
      tasks: [
        {
          id: "94000000-0000-4000-8000-000000000009",
          person: { id: CLIENT.id, name: CLIENT.name },
          facts: { group: "number_change" },
          detail: null,
          since: "2027-09-21T06:00:00.000Z",
          due: "2027-09-23T06:00:00.000Z",
          owner: null,
        },
      ],
    },
  ],
} satisfies OpsReply<"/api/tasks">;

/** What a call from our assistant leaves Care, as the board answers it for Rohit. */
const leftByACall = (group: "asked_for_person" | "call_not_known", id: string) => ({
  group,
  count: 1,
  ...LISTED_WHOLE,
  closable: false,
  snoozable: true,
  tasks: [
    {
      id,
      person: { id: CLIENT.id, name: CLIENT.name, mobile: CLIENT.mobile },
      facts:
        group === "asked_for_person"
          ? { group, note: "Wants to ask about the price.", to_us: false }
          : { group, to_us: false },
      detail: null,
      since: "2027-09-21T04:43:00.000Z",
      due: "2027-09-23T04:43:00.000Z",
      owner: null,
    },
  ],
});

// A client could be found only by their whole number, typed exactly.
test("finds clients by part of a name, and sends it in the body, never in the URL", async ({ page }) => {
  await answer(page, {
    [FIND]: json({ clients: [FOUND], more: false }),
    [READ_RECORD]: json(RECORD),
    [READ_PIECES]: json(PIECES),
    [READ_HAIR_PROFILE]: json(NO_HAIR_PROFILE),
  });
  await page.goto("/clients");

  const sent = page.waitForRequest((request) => request.url().includes("/clients/find"));
  await page.getByRole("searchbox", { name: opsCopy.clients.find.label }).fill("malhotra");
  await page.getByRole("searchbox", { name: opsCopy.clients.find.label }).press("Enter");

  const request = await sent;
  expect(request.method()).toBe("POST");
  expect(request.postDataJSON()).toEqual({ text: "malhotra", clients_only: true });
  expect(new URL(request.url()).search).toBe("");

  const found = page.getByRole("region", { name: opsCopy.clients.find.found });
  await expect(found.getByRole("listitem")).toHaveText([`${CLIENT.name}${STANDING}${MOBILE}`]);
  await found.getByRole("link", { name: new RegExp(`^${CLIENT.name}`) }).click();
  await expect(page.getByRole("heading", NAME)).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(`/clients/${CLIENT.id}/timeline`);
});

// Search lived on Clients alone, and a search's words went into the URL.
test("finds a client from any page through the header's search, and keeps the words out of the URL", async ({
  page,
}) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/clients/find")) asked.push((request.postDataJSON() as { text: string }).text);
  });
  await answer(page, {
    "GET /api/tasks": json(TASKS),
    // Typed words look for technicians too.
    "GET /api/technicians": json(TECHNICIANS),
    [FIND]: json({ clients: [FOUND], more: false }),
    [READ_RECORD]: json(RECORD),
    [READ_PIECES]: json(PIECES),
    [READ_HAIR_PROFILE]: json(NO_HAIR_PROFILE),
  });
  await page.goto("/tasks");
  await page.getByRole("combobox", { name: opsCopy.shell.palette.label }).fill("98100 0441");
  await page.getByRole("option", { name: `${FOUND.name} ${phoneWords(FOUND.mobile)}` }).click();

  await expect(page.getByRole("heading", NAME)).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(`/clients/${CLIENT.id}/timeline`);
  expect(new URL(page.url()).search).toBe("");
  expect(asked).toEqual(["98100 0441"]);
});

// A merge leaves the client a second number (docs/decisions/0397-merging-two-clients.md).
test("says the number typed of a client found by their second one, on the page and in the header", async ({ page }) => {
  const second = "+919810005521";
  await answer(page, { [FIND]: json({ clients: [{ ...FOUND, second_number: second }], more: false }) });
  await page.goto("/clients");
  await page.getByRole("searchbox", { name: opsCopy.clients.find.label }).fill("98100 05521");
  await page.getByRole("searchbox", { name: opsCopy.clients.find.label }).press("Enter");
  const found = page.getByRole("region", { name: opsCopy.clients.find.found });
  await expect(found.getByRole("listitem")).toHaveText([`${CLIENT.name}${STANDING}${phoneWords(second)}`]);
  await page.getByRole("combobox", { name: opsCopy.shell.palette.label }).fill("98100 05521");
  await expect(page.getByRole("option", { name: `${CLIENT.name} ${phoneWords(second)}` })).toBeVisible();
});

test("offers the clients opened this session, and forgets them on sign-out", async ({ page }) => {
  await answer(page, {
    "GET /api/whoami": json({
      signed_in_as: "ops@maneman.in",
      sign_out: "/cdn-cgi/access/logout",
      staff: {
        enforced: false,
        listed: true,
        roles: [],
        may_call: ["GET /api/clients/{id}", "POST /api/clients/find", "GET /api/clients/{id}/hair-profile"],
      },
      cities: [],
      every_city: true,
    }),
    [READ_RECORD]: json(RECORD),
    [READ_PIECES]: json(PIECES),
    [READ_HAIR_PROFILE]: json(NO_HAIR_PROFILE),
  });
  await page.goto(`/clients/${CLIENT.id}/timeline`);
  await expect(page.getByRole("heading", NAME)).toBeVisible();
  await page.goto("/clients");
  const recent = page.getByRole("region", { name: opsCopy.clients.find.recent });
  // A card each: their name, and their stage when opened.
  const card = recent.getByRole("link", { name: new RegExp(`^${CLIENT.name}`) });
  await expect(card).toHaveAttribute("href", `/clients/${CLIENT.id}/timeline`);
  await expect(card).toContainText(opsCopy.clients.stages[RECORD.stage]);

  await page.route("**/cdn-cgi/access/logout", (route) => route.fulfill({ contentType: "text/html", body: "" }));
  await page.getByRole("button", { name: opsCopy.shell.account.named("") }).click();
  await page.getByRole("link", { name: opsCopy.shell.account.signOut }).click();
  await page.waitForURL("**/cdn-cgi/access/logout");
  expect(await page.evaluate(() => sessionStorage.getItem("ops.recent-clients"))).toBeNull();
});

test("says so when nobody matches, and when more match than are listed", async ({ page }) => {
  await answer(page, { [FIND]: json({ clients: [], more: false }) });
  await page.goto("/clients");
  await page.getByRole("searchbox", { name: opsCopy.clients.find.label }).fill("98100 0441");
  await page.getByRole("searchbox", { name: opsCopy.clients.find.label }).press("Enter");
  const list = page.getByRole("region", { name: opsCopy.clients.title, exact: true });
  await expect(list.getByRole("status")).toContainText("No match for “98100 0441”.");
  // The line that reads out how many were found has nothing to add: none is said once.
  await expect(page.getByRole("status").filter({ hasText: /\S/ })).toHaveCount(1);

  await answer(page, { [FIND]: json({ clients: [FOUND], more: true }) });
  await page.getByRole("searchbox", { name: opsCopy.clients.find.label }).press("Enter");
  await expect(list.getByText("Too many matches.")).toBeVisible();
});

test("asks for two letters or four digits when given fewer", async ({ page }) => {
  await answer(page, { [FIND]: fails(400, "invalid_request") });
  await page.goto("/clients");
  await page.getByRole("searchbox", { name: opsCopy.clients.find.label }).fill("r");
  await page.getByRole("searchbox", { name: opsCopy.clients.find.label }).press("Enter");
  await expect(page.getByRole("alert")).toContainText(opsCopy.clients.find.errors.invalid_request);
});

/** The head's line beneath the client's name. */
const headLine = (page: Page) => page.getByRole("heading", NAME).locator("xpath=..");

test("heads the page with the client’s stage and the number to reach them on, their figures at the right", async ({
  page,
}) => {
  await openClient(page, `/clients/${CLIENT.id}`);
  await expect(page.getByRole("heading", NAME)).toBeVisible();
  await expect(headLine(page)).toContainText(
    [
      opsCopy.clients.stages.active,
      MOBILE,
      "Gurgaon",
      opsCopy.clients.head.since("3 Nov 2026"),
      "Mane Man Essential",
    ].join(""),
  );
  await expect(glanceFigure(page, opsCopy.clients.glance.paid)).toHaveText("Rs. 2,360");
  await expect(glanceFigure(page, opsCopy.clients.glance.visits)).toHaveText("6");
  await expect(glanceFigure(page, opsCopy.clients.glance.freeVisits)).toHaveText("2");
  await expect(page.getByRole("link", { name: `Call ${CLIENT.name} on ${MOBILE}` })).toHaveAttribute(
    "href",
    `tel:${CLIENT.mobile}`,
  );
});

// Who invited a client was shown only under Payments, below the credits form; then in the head, which now carries
// only the client's own facts.
test("keeps a long name clear of the search on a phone, its words whole wherever they fit", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  const name = "Venkatanarasimha Rajuvaripeta Subramaniam Iyer";
  await openClient(page, `/clients/${CLIENT.id}`, { [READ_RECORD]: json({ ...RECORD, name }) });
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toHaveText(name);
  /** How many lines its first word is drawn on, and whether any of the name's stands under the search or past the side. */
  const drawn = async () => {
    const search = await page.getByRole("button", { name: opsCopy.shell.search, exact: true }).boundingBox();
    if (search === null) throw new Error("the search is not drawn");
    return title.evaluate((heading, { x, y, width, height }) => {
      const range = document.createRange();
      range.selectNodeContents(heading);
      const clear = [...range.getClientRects()].every(
        (line) =>
          line.right <= innerWidth &&
          (line.right <= x || line.left >= x + width || line.top >= y + height || line.bottom <= y),
      );
      const words = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT).nextNode();
      if (words === null) return { lines: 0, clear };
      range.setStart(words, 0);
      range.setEnd(words, (words.textContent ?? "").indexOf(" "));
      return { lines: range.getClientRects().length, clear };
    }, search);
  };
  // Where its longest word has no room beside the search, the name takes the row beneath it, so the word stays whole.
  for (const text of [100, 130])
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 664 });
      await page.evaluate((size) => {
        document.documentElement.style.fontSize = `${String(size)}%`;
      }, text);
      expect(await drawn(), `${String(width)} px, text at ${String(text)}%`).toEqual({ lines: 1, clear: true });
    }
});

/** Long names whose longest word fits beside the search at the smallest a title is set, on the narrowest phone it does. */
const FITS = [
  { name: "Venkatanarasimha Raghunathan Iyer", width: 375 },
  { name: "Raghunandan Venkataraghavan", width: 360 },
  { name: "RAGHUNANDAN RAO", width: 375 },
  { name: "RAGHUNANDAN VENKATESH", width: 360 },
  { name: "MILLICENT FITZWILLIAM", width: 360 },
];

for (const { name, width } of FITS)
  test(`keeps ${name} beside the search at ${String(width)} px, its words whole`, async ({ page }) => {
    await page.setViewportSize({ width, height: 664 });
    await openClient(page, `/clients/${CLIENT.id}`, { [READ_RECORD]: json({ ...RECORD, name }) });
    const title = page.getByRole("heading", { level: 1 });
    await expect(title).toHaveText(name);
    await page.evaluate(() => document.fonts.ready);
    const search = await page.getByRole("button", { name: opsCopy.shell.search, exact: true }).boundingBox();
    const lines = await title.locator("> span").evaluate((words) => {
      const range = document.createRange();
      range.selectNodeContents(words);
      return [...range.getClientRects()].map(({ top, right }) => ({ top, right }));
    });
    if (search === null) throw new Error("the search is not drawn");
    expect(lines).toHaveLength(2);
    expect(lines[0]?.top).toBeLessThan(search.y + search.height / 2);
    expect(Math.max(...lines.map(({ right }) => right))).toBeLessThanOrEqual(search.x);
  });

test("says on How they found us who invited the client, a way to their page, and the invite’s code", async ({
  page,
}) => {
  await openClient(page, `/clients/${CLIENT.id}/referrals`);
  await expect(invitedBy(page)).toHaveText("Vikram Sethi (VSAB23)");
  await expect(invitedBy(page).getByRole("link", { name: "Vikram Sethi" })).toHaveAttribute(
    "href",
    "/clients/22000000-0000-4000-8000-000000000009/timeline",
  );
});

// A client's page showed nothing open for them while a task about them waited.
test("lists what waits on Tasks for the client under the head, each with how long it has left and its step", async ({
  page,
}) => {
  await page.clock.setFixedTime(TASKS_READ_ON);
  const asked = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return url.pathname === "/api/tasks" && url.searchParams.get("person") === CLIENT.id;
  });
  await openClient(page, `/clients/${CLIENT.id}`, { "GET /api/tasks": json(OPEN_FOR_ROHIT) });
  await asked;

  const rows = openTasks(page).getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText(opsCopy.tasks.groups.replacement_order);
  await expect(rows.nth(0)).toContainText("3 days overdue");
  await expect(rows.nth(1)).toContainText(opsCopy.tasks.groups.number_change);
  await expect(rows.nth(1)).toContainText("1 day left");
  await expect(
    openTasks(page).getByRole("link", { name: `Decide in Number changes · ${CLIENT.name}` }),
  ).toHaveAttribute("href", "/number-changes#change-94000000-0000-4000-8000-000000000009");
  expect(await axeViolations(page)).toEqual([]);
});

// Both tasks led to the Timeline, the page already shown, so a press did nothing.
for (const width of [1440, 390]) {
  test(`offers the call, and no link to the page already shown, on what our assistant’s calls leave, at ${String(width)}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.clock.setFixedTime(TASKS_READ_ON);
    const groups = [
      leftByACall("asked_for_person", "91000000-0000-4000-8000-000000000301"),
      leftByACall("call_not_known", "91000000-0000-4000-8000-000000000302"),
    ];
    const board = { ...OPEN_FOR_ROHIT, overdue: 0, groups } satisfies OpsReply<"/api/tasks">;
    await openClient(page, `/clients/${CLIENT.id}`, { "GET /api/tasks": json(board) });

    const rows = openTasks(page).getByRole("listitem");
    await expect(rows).toHaveCount(2);
    for (const [nth, { group }] of groups.entries()) {
      const row = rows.nth(nth);
      await expect(row).toContainText(opsCopy.tasks.groups[group]);
      await expect(row.getByRole("link")).toHaveCount(1);
      await expect(row.getByRole("link", { name: `Call ${CLIENT.name} on ${MOBILE}` })).toHaveAttribute(
        "href",
        `tel:${CLIENT.mobile}`,
      );
    }
    expect(await axeViolations(page)).toEqual([]);
  });
}

// A panel said only that nothing was open.
test("draws nothing under the head while nothing waits on Tasks for the client", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}`, {
    "GET /api/tasks": json({
      overdue: 0,
      truncated: false,
      low_stock_places: 0,
      stock_to_send: 0,
      snoozed: [],
      lapsed: 0,
      staff: [],
      groups: [],
    }),
  });
  await expect(page.getByRole("heading", NAME)).toBeVisible();
  await expect(openTasks(page)).toHaveCount(0);
});

// The design draws WhatsApp beside the name; the page once gave no way to reach the client.
test("opens a WhatsApp chat with the client from beside their name, as the board draws it", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}`);
  await expect(page.getByRole("link", { name: `WhatsApp ${CLIENT.name}` })).toHaveAttribute(
    "href",
    "https://wa.me/919810004417",
  );
});

test("opens on the Timeline, first, with Book a visit on every tab", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}`);
  // Follow-up is a lead's alone.
  const tabs = opsCopy.clients.tabs.filter((each) => each.tab !== "follow-up").map((each) => each.label);
  // Visits says how many it lists after its name.
  const visits = RECORD.visits.upcoming.length + RECORD.visits.past.length;
  await expect(page.getByRole("navigation", { name: CLIENT.name }).getByRole("link")).toHaveText(
    tabs.map((label) => (label === tabName("visits") ? `${label}${String(visits)}` : label)),
  );
  expect(tabs[0]).toBe(tabName("timeline"));
  await expect(clientTab(page, tabName("timeline"))).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("button", { name: opsCopy.clients.visits.book.open })).toBeVisible();
  await clientTab(page, tabName("payments")).click();
  await expect(page.getByRole("button", { name: opsCopy.clients.visits.book.open })).toBeVisible();
});

test("lists the pieces in the board’s columns", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/pieces`);
  const piece = page.getByRole("row").filter({ hasText: "MM-STD-4417-B" });
  // Its type, as the range names one with a mono base.
  await expect(piece.getByRole("cell", { name: PATCH_NAMES.mono, exact: true })).toBeVisible();
  await expect(piece).toContainText("14 Nov 2026");
  await expect(piece).toContainText("L-1109");
  await expect(piece).toContainText("1 Jun 2027");
  // When it came off and why, a column each.
  await expect(piece.getByRole("cell", { name: "24 Jun 2027", exact: true })).toBeVisible();
  await expect(piece.getByRole("cell", { name: "Base split at crown", exact: true })).toBeVisible();
});

test("writes a gap where a piece has no supplier lot or replacement date, and offers Mark failed for one in wear", async ({
  page,
}) => {
  await openClient(page, `/clients/${CLIENT.id}/pieces`);
  const live = page.getByRole("row").filter({ hasText: "MM-STD-4417-C" });
  // The piece still in wear has no failure, and offers to mark one in its place
  // (docs/decisions/0273-why-a-hair-system-failed.md); the one rejected at the fit has no lot and no replacement due.
  await expect(live.getByRole("cell").last()).toHaveText(opsCopy.clients.pieces.failure.mark);
  await expect(page.getByRole("row").filter({ hasText: "MM-STD-4417-A" })).toContainText("—");
});

test("marks a piece fitted with no label, under the label made for it", async ({ page }) => {
  const [inWear, ...before] = PIECES.pieces;
  const made = { ...inWear, piece_code: "MM-NL-0004417-K" };
  await openClient(page, `/clients/${CLIENT.id}/pieces`, {
    [READ_PIECES]: json({ ...PIECES, pieces: [made, ...before] }),
  });
  await expect(page.getByRole("rowheader", { name: made.piece_code })).toContainText(opsCopy.clients.pieces.noLabel);
  await expect(page.getByRole("rowheader", { name: "MM-STD-4417-B" })).not.toContainText(
    opsCopy.clients.pieces.noLabel,
  );
});

test("says so when the client has no piece yet", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/pieces`, {
    [READ_PIECES]: json({ pieces: [], theirs: [], failure_reasons: [] }),
  });
  await expect(page.getByText(opsCopy.clients.pieces.empty)).toBeVisible();
});
