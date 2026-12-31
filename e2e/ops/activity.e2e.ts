// Activity as the redesign draws it: each entry a sentence under its day, the client a link, the days beside the
// title, the file of what is shown, a row's time opening what the log kept, and the lists that narrow it, here and on a
// client's History tab.

import { readFile } from "node:fs/promises";
import type { Page, Route } from "@playwright/test";
import { calendarHolds, WINDOWS } from "../calendars.ts";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, CLIENT, fails, json } from "./fixtures.ts";
import { openClient } from "./clients-fixtures.ts";
import { clients, shell, states } from "../../apps/ops/src/content.ts";
import { activity } from "../../apps/ops/src/content/activity.ts";
import { CONSOLE_CALLS, DONE } from "../../apps/ops/src/content/activity-sentences.ts";
import { staffName } from "../../apps/ops/src/lib/who.ts";
import { DATES } from "../../packages/ui/date-words.ts";
import { tables } from "../../packages/ui/words.ts";
import { daysButton } from "./period.ts";

const NOW = new Date("2026-11-24T06:30:00.000Z");

const ENTRIES = [
  {
    id: 3,
    at: "2026-11-24T05:44:00.000Z",
    surface: "ops",
    actor: { kind: "staff", id: "ops.lead@maneman.in", name: null },
    action: "ops.call",
    subject: { kind: "person", id: "p-neha", label: "Neha Kapoor" },
    detail: { method: "POST", route: "/api/clients/:id/notes", path: "/api/clients/p-neha/notes" },
  },
  {
    id: 2,
    at: "2026-11-24T04:00:00.000Z",
    surface: "ops",
    actor: { kind: "staff", id: "growth@maneman.in", name: null },
    action: "discount_code.delete",
    subject: { kind: "discount_code", id: "dc-1", label: "TEST1" },
    detail: { code: "TEST1" },
  },
  {
    id: 1,
    at: "2026-11-23T10:00:00.000Z",
    surface: "ops",
    actor: { kind: "staff", id: "ops.lead@maneman.in", name: null },
    action: "ops.call",
    subject: { kind: "appointment", id: "a-rohit", label: "Rohit Malhotra" },
    detail: {
      method: "POST",
      route: "/api/visits/:id/cancel",
      path: "/api/visits/a-rohit/cancel",
      refused: { status: "409", code: "changed" },
    },
  },
] as const;

/** A console sentence as the page writes it: who, then what, the record's name in its place. */
const said = (who: string, phrase: string | undefined, name = "") => `${who} ${(phrase ?? "").replace("{name}", name)}`;

const READ = "GET /api/activity";
const STAFF = { "GET /api/activity/staff": json({ staff: ["growth@maneman.in", "ops.lead@maneman.in"] }) };

/** The entries an address's filters leave, as the API narrows them: the deleted code alone for Deleted. */
const narrowed = (route: Route) => {
  const asked = new URL(route.request().url()).searchParams;
  const left = asked.get("kind") === "deleted" ? ENTRIES.slice(1, 2) : ENTRIES;
  return json({ entries: asked.get("area") === "stock" ? [] : left, next_cursor: null })(route);
};

async function open(page: Page) {
  await page.clock.setFixedTime(NOW);
  await answer(page, { ...STAFF, [READ]: narrowed });
  await page.goto("/activity");
  await expect(page.getByRole("heading", { level: 1, name: shell.sections.activity })).toBeVisible();
}

test("writes each entry as a sentence under its day, the client a link, the days beside the title", async ({
  page,
}) => {
  await open(page);
  const today = page.getByRole("region", { name: activity.today });
  const note = today.getByRole("listitem").filter({ hasText: "Neha Kapoor" });
  await expect(note).toContainText(
    said(staffName("ops.lead@maneman.in"), CONSOLE_CALLS["POST /api/clients/{id}/notes"], "Neha Kapoor"),
  );
  await expect(note.getByRole("link", { name: "Neha Kapoor" })).toHaveAttribute("href", /\/clients\/p-neha/);
  await expect(today.getByRole("listitem").nth(1)).toContainText(
    said(staffName("growth@maneman.in"), DONE["discount_code.delete"], "TEST1"),
  );

  const yesterday = page.getByRole("region", { name: activity.yesterday });
  await expect(yesterday.getByRole("listitem")).toContainText(activity.columns.refused);
  await expect(yesterday.getByRole("link", { name: "Rohit Malhotra" })).toBeVisible();

  await expect(page.getByRole("main").getByText(activity.untilToday("23 Nov"), { exact: true })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

test("opens what the log kept from a row's time", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: activity.details("11:14 am") }).click();
  const details = page.getByRole("dialog", { name: activity.detailsTitle });
  await expect(details).toContainText("ops.lead@maneman.in");
  await expect(details).toContainText("POST /api/clients/{id}/notes");
  await expect(details).toContainText("/api/clients/p-neha/notes");
  await expect(details.getByRole("link", { name: "Neha Kapoor" })).toHaveAttribute("href", /\/clients\/p-neha/);
  expect(await axeViolations(page)).toEqual([]);
});

for (const [place, words] of [
  ["its page", activity.today],
  ["a client's thread", clients.history.activity],
] as const)
  test(`opens an entry pressed on its words on ${place}, and a name in it on its own page`, async ({ page }) => {
    if (words === activity.today) await open(page);
    else {
      await page.clock.setFixedTime(NOW);
      await openClient(page, `/clients/${CLIENT.id}/history`, { ...STAFF, [READ]: narrowed });
    }
    const line = page.getByRole("region", { name: words }).getByRole("listitem").filter({ hasText: "Neha Kapoor" });
    const opener = line.getByRole("button");
    expect(await opener.evaluate((each) => getComputedStyle(each).textDecorationLine)).toBe("none");
    await line
      .getByText((CONSOLE_CALLS["POST /api/clients/{id}/notes"] ?? "").split("{name}")[0]?.trim() ?? "")
      .click();
    const details = page.getByRole("dialog", { name: activity.detailsTitle });
    await expect(details).toContainText("ops.lead@maneman.in");
    await page.keyboard.press("Escape");
    await expect(details).toBeHidden();
    await expect(opener).toBeFocused();
    // Her ID here is no client's, so her page gives way to Today: the way there is what is read.
    const went: string[] = [];
    page.on("framenavigated", (frame) => went.push(new URL(frame.url()).pathname));
    await line.getByRole("link", { name: "Neha Kapoor" }).click();
    await expect.poll(() => went.some((path) => path.startsWith("/clients/p-neha/"))).toBe(true);
    await expect(details).toBeHidden();
  });

test("downloads the entries shown as a file, a row each beneath its columns", async ({ page }) => {
  await open(page);
  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: activity.export }).click();
  const file = await saving;
  expect(file.suggestedFilename()).toBe(activity.fileName("2026-11-23", "2026-11-24"));
  const text = await readFile(await file.path(), "utf8");
  expect(text.split("\n")).toHaveLength(ENTRIES.length + 1);
});

test("asks for the pages opened too only when its box is ticked", async ({ page }) => {
  await open(page);
  const asked = page.waitForRequest((request) => request.url().includes("reads=include"));
  await page.getByRole("checkbox", { name: activity.filters.reads }).check();
  await asked;
  await expect(page).toHaveURL(/reads=include/);
});

test("says so when the log cannot be read, and reads it on Try again", async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await answer(page, { ...STAFF, [READ]: fails(503, "unavailable") });
  await page.goto("/activity");
  await expect(page.getByRole("alert")).toContainText(states.failed);

  await answer(page, { ...STAFF, [READ]: json({ entries: ENTRIES, next_cursor: null }) });
  await page.getByRole("button", { name: states.retry }).click();
  await expect(page.getByRole("region", { name: activity.today }).getByRole("listitem")).toHaveCount(2);

  // The days beside the title go with the entries they were of.
  const days = page.getByRole("main").getByText(activity.untilToday("23 Nov"), { exact: true });
  await expect(days).toBeVisible();
  await answer(page, { ...STAFF, [READ]: fails(503, "unavailable") });
  await page.getByLabel(activity.filters.area).selectOption({ index: 1 });
  await expect(page.getByRole("alert")).toContainText(states.failed);
  await expect(days).toHaveCount(0);
});

/** The first page, then on Show older the page after it, or a refusal where `older` is a failure. */
const pages = (older: (route: Route) => Promise<void>) => (route: Route) =>
  route.request().url().includes("cursor=")
    ? older(route)
    : json({ entries: ENTRIES.slice(0, 1), next_cursor: "MQ" })(route);

test("adds older entries beneath, a day's joining the same day", async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await answer(page, { ...STAFF, [READ]: pages(json({ entries: ENTRIES.slice(1), next_cursor: null })) });
  await page.goto("/activity");
  const today = page.getByRole("region", { name: activity.today });
  await expect(today.getByRole("listitem")).toHaveCount(1);

  // By the keyboard, which goes to the first entry added once the button has gone.
  await page.getByRole("button", { name: activity.older }).press("Enter");
  await expect(today.getByRole("listitem")).toHaveCount(2);
  await expect(page.getByRole("region", { name: activity.yesterday }).getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("button", { name: activity.older })).toBeHidden();
  await expect(today.getByRole("listitem").nth(1).locator(":focus")).toHaveCount(1);
});

test("says so when older entries cannot be read, keeping those shown and the way to ask again", async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await answer(page, { ...STAFF, [READ]: pages(fails(503, "unavailable")) });
  await page.goto("/activity");
  await page.getByRole("button", { name: activity.older }).click();
  await expect(page.getByRole("alert")).toContainText(states.failed);
  await expect(page.getByRole("region", { name: activity.today }).getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("button", { name: activity.older })).toBeVisible();
});

test("applies each choice as it is made, into the address, with the bar and the list where they were", async ({
  page,
}) => {
  await open(page);
  const bar = page.getByRole("search", { name: activity.filters.label });
  const first = page.getByRole("region", { name: activity.today });
  const [barAt, listAt] = [await bar.boundingBox(), await first.boundingBox()];
  const done = bar.getByLabel(activity.filters.action);
  await done.selectOption({ label: activity.filters.done.deleted });
  await expect(page).toHaveURL(/\/activity\?kind=deleted$/);
  await expect(first.getByRole("listitem")).toHaveCount(1);
  await expect(first).toContainText(said(staffName("growth@maneman.in"), DONE["discount_code.delete"], "TEST1"));
  expect((await bar.boundingBox())?.y).toBe(barAt?.y);
  // A desk's row has room for the way to clear it; a phone's may take a line for it.
  if ((page.viewportSize()?.width ?? 0) > 1000) expect((await first.boundingBox())?.y).toBe(listAt?.y);

  await bar.getByLabel(activity.filters.area).selectOption({ label: activity.filters.areas.stock });
  await expect(page.getByText(activity.empty)).toBeVisible();
  expect((await bar.boundingBox())?.y).toBe(barAt?.y);
  expect(await axeViolations(page)).toEqual([]);

  await page.reload();
  await expect(page.getByText(activity.empty)).toBeVisible();
  await expect(done.locator("option:checked")).toHaveText(activity.filters.done.deleted);
  await bar.getByRole("button", { name: tables.clear, exact: true }).click();
  await expect(page).toHaveURL(/\/activity$/);
  await expect(first.getByRole("listitem")).toHaveCount(2);
});

test("keeps the days chosen in a phone's sheet in the address, once the sheet has gone and after a reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const bar = page.getByRole("search", { name: activity.filters.label });
  await daysButton(bar, tables.period).click();
  const sheet = page.getByRole("dialog", { name: tables.period, exact: true });
  await sheet.getByRole("button", { name: DATES.presets.yesterday }).click();
  await expect(sheet).toHaveCount(0);
  const asked = page.url();
  await page.waitForFunction(() => history.state === null || !("sheet" in (history.state as object)));
  expect(page.url()).toContain("?");
  await page.reload();
  expect(page.url()).toBe(asked);
  await expect(daysButton(bar, tables.period)).toHaveAccessibleName(new RegExp(DATES.presets.yesterday));
});

test("narrows to a member of staff by name, and to a client found by name", async ({ page }) => {
  const found = { id: "0d1e2f30-0000-4000-8000-000000000001", name: "Neha Kapoor", mobile: "+919810000001" };
  await open(page);
  await answer(page, {
    ...STAFF,
    [READ]: narrowed,
    "POST /api/clients/find": json({
      clients: [
        {
          ...found,
          stage: "active",
          in_clients: true,
          next_visit: null,
          under_way: false,
          not_a_client: false,
          second_number: null,
          city: "Gurgaon",
          same_address: false,
        },
      ],
      more: false,
    }),
  });
  const bar = page.getByRole("search", { name: activity.filters.label });
  await bar.getByLabel(activity.filters.who).selectOption({ label: staffName("ops.lead@maneman.in") });
  await expect(page).toHaveURL(/actor=ops.lead%40maneman.in/);

  await bar.getByRole("combobox", { name: activity.filters.findClient }).fill("neha");
  await page.getByRole("option", { name: /Neha Kapoor/ }).click();
  await expect(page).toHaveURL(new RegExp(`person=${found.id}`));
  expect(page.url()).not.toContain("Neha");
  const chip = bar.getByRole("button", { name: activity.filters.remove("Neha Kapoor") });
  await expect(chip).toBeVisible();
  // Its name stays with the entry in the browser's history, so a reload still says it.
  await page.reload();
  await expect(chip).toBeVisible();
  await chip.click();
  await expect(page).not.toHaveURL(/person=/);
});

// Beside the numbers, two who share a first name were cut to it on a phone: "Neha K…" and "Neha K…".
test("gives each client found their whole name, whatever the box's width", async ({ page }) => {
  const found = (id: string, name: string) => ({
    ...{ id: `0d1e2f30-0000-4000-8000-00000000000${id}`, name, mobile: `+91981000000${id}` },
    ...{
      stage: "active" as const,
      in_clients: true,
      next_visit: null,
      under_way: false,
      not_a_client: false,
      second_number: null,
      city: "Gurgaon",
      same_address: false,
    },
  });
  const clients = [
    found("1", "Neha Krishnamurthy"),
    found("2", "Neha Krishnamoorthy"),
    found("3", "Neha Venkatanarasimha Subramaniam"),
  ];
  await open(page);
  await answer(page, { "POST /api/clients/find": json({ clients, more: false }) });
  const finder = page
    .getByRole("search", { name: activity.filters.label })
    .getByRole("combobox", { name: activity.filters.findClient });
  for (const width of [1440, 1280, 1024, 768, 600, 445, 430, 418, 390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await finder.fill("neha");
    const options = page.getByRole("listbox", { name: activity.filters.findClient }).getByRole("option");
    await expect(options).toHaveCount(clients.length);
    for (const { name } of clients) {
      const words = options.getByText(name, { exact: true });
      expect(
        await words.evaluate((drawn) => drawn.scrollWidth - drawn.clientWidth),
        `${name} at ${String(width)}`,
      ).toBe(0);
    }
    await finder.fill("");
  }
});

test("narrows a client's own record on their History tab", async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await openClient(page, `/clients/${CLIENT.id}/history`, { ...STAFF, [READ]: narrowed });
  const card = page.getByRole("region", { name: clients.history.activity });
  await expect(card.getByRole("listitem")).toHaveCount(ENTRIES.length);
  const asked = page.waitForRequest((request) => request.url().includes("kind=deleted"));
  await card.getByLabel(activity.filters.action).selectOption({ label: activity.filters.done.deleted });
  expect((await asked).url()).toContain(`person=${CLIENT.id}`);
  await expect(card.getByRole("listitem")).toHaveCount(1);
  await card.getByLabel(activity.filters.area).selectOption({ label: activity.filters.areas.stock });
  await expect(card.getByText(activity.empty)).toBeVisible();
  await card.getByRole("button", { name: tables.clear, exact: true }).click();
  await expect(card.getByRole("listitem")).toHaveCount(ENTRIES.length);
  expect(new URL(page.url()).search).toBe("");
});

// A client's History tab lists the same sentences in its Activity card, on a thread of dots, as the redesign draws it.
test("lists a client's record on a thread on their History tab, each line's time opening what was kept", async ({
  page,
}) => {
  await page.clock.setFixedTime(NOW);
  await openClient(page, `/clients/${CLIENT.id}/history`, {
    ...STAFF,
    [READ]: narrowed,
  });
  const card = page.getByRole("region", { name: clients.history.activity });
  await expect(card.getByRole("listitem")).toHaveCount(ENTRIES.length);
  await expect(card).toContainText(activity.when(activity.today, "11:14 am"));
  await expect(card).toContainText(activity.yesterday);
  // Its name says the day as it shows it, so two at the same time on different days are told apart.
  await card.getByRole("button", { name: activity.details(activity.when(activity.today, "11:14 am")) }).click();
  await expect(page.getByRole("dialog", { name: activity.detailsTitle })).toContainText("ops.lead@maneman.in");
  expect(await axeViolations(page)).toEqual([]);
});

for (const [sized, windows] of Object.entries(WINDOWS))
  test(`the days of the activity hold their calendar, ${sized}`, async ({ page }) => {
    await calendarHolds(page, windows, tables.period, async () => {
      await open(page);
      return daysButton(page.getByRole("main"), tables.period);
    });
  });
