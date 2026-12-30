// A change made on a client's page shows at once, and gives way to the page as it is next read: a colleague's change
// since would otherwise stay hidden until the page was left (packages/ui/useLoad.ts, useLoad's third).

import type { Locator, Page, Route } from "@playwright/test";
import { clients, tasks } from "../../apps/ops/src/content.ts";
import { clientAlerts, staffNotes } from "../../apps/ops/src/content/client-notes.ts";
import { states } from "../../packages/ui/words.ts";
import { expect, test } from "../support.ts";
import { glanceFigure, openClient, READ_RECORD, RECORD_PATH, visitRow } from "./clients-fixtures.ts";
import {
  changedBy,
  CLIENT,
  fails,
  json,
  keeping,
  RECORD,
  signedInLocally,
  TASKS_READ_ON,
  type OpsReply,
} from "./fixtures.ts";
import { yesTo } from "./question.ts";
import { PLAIN } from "./tasks-fixtures.ts";

const strip = (page: Page, title: string) => page.getByRole("region", { name: title });

test("shows the free visits as next read, after credits were put right here", async ({ page }) => {
  const ours = { visits: 1, earliest_expiry: null, from: [] };
  const theirs = { ...RECORD, credits: { ...ours, visits: 4 } };
  const record = changedBy(RECORD, theirs, json(ours));
  await openClient(page, `/clients/${CLIENT.id}/payments`, {
    [READ_RECORD]: record.read,
    [`POST ${RECORD_PATH}/credits`]: record.write,
  });
  const { title, adjust, adjusts, change, save } = clients.credits;
  await strip(page, title).getByRole("button", { name: adjust }).click();
  const form = page.getByRole("dialog", { name: title });
  await form.getByLabel(change).fill("-1");
  await form.getByRole("radio", { name: "Correction" }).check();
  await form.getByRole("button", { name: save }).click();
  await yesTo(page, { title: `${adjusts(-1)}?`, yes: adjusts(-1) }).click();
  await expect(glanceFigure(page, clients.glance.freeVisits)).toHaveText("4");
});

test("shows the alerts as next read, after one was taken off here", async ({ page }) => {
  const alert = (nth: number, body: string) => ({
    id: `5b000000-0000-4000-8000-00000000000${String(nth)}`,
    body,
    written_at: "2027-09-18T05:00:00.000Z",
    raised_by: { kind: "technician" as const, name: "Imran" },
  });
  type Alerts = OpsReply<"/api/clients/{id}/alerts">;
  const before: Alerts = { alerts: [alert(1, "Dog at the gate.")] };
  const alerts = changedBy(before, { alerts: [alert(2, "Allergic to latex.")] }, json({ alerts: [] }));
  await openClient(page, `/clients/${CLIENT.id}`, {
    "GET /api/clients/{id}/alerts": alerts.read,
    "POST /api/clients/{id}/alerts/{alert_id}/take-off": alerts.write,
  });
  const listed = strip(page, clientAlerts.title);
  await listed.getByRole("button", { name: clientAlerts.takeOff }).click();
  await expect(listed.getByRole("listitem")).toHaveText([/^Allergic to latex\./]);
});

test("shows the notes as next read, after one was taken off here", async ({ page }) => {
  const note = (nth: number, body: string) => ({
    id: `5a000000-0000-4000-8000-00000000000${String(nth)}`,
    body,
    written_by: "priya@maneman.in",
    written_at: "2027-09-20T05:00:00.000Z",
  });
  const before = { notes: [note(1, "Prefers mornings.")] };
  const notes = changedBy(before, { notes: [note(2, "Call before coming.")] }, json({ notes: [] }));
  await openClient(page, `/clients/${CLIENT.id}`, {
    "GET /api/clients/{id}/notes": notes.read,
    "POST /api/clients/{id}/notes/{note_id}/take-off": notes.write,
  });
  const listed = strip(page, staffNotes.title);
  await listed.getByRole("button", { name: staffNotes.takeOff }).click();
  await expect(listed.getByRole("listitem")).toHaveText([/^Call before coming\./]);
});

// Read again while a note was being written over, the list lost the note and the box what was typed in it.
test("keeps the box a note is being changed in, as typed, once a colleague has changed the note", async ({ page }) => {
  const note = (nth: number, body: string) => ({
    id: `5a000000-0000-4000-8000-00000000000${String(nth)}`,
    body,
    written_by: "priya@maneman.in",
    written_at: "2027-09-20T05:00:00.000Z",
  });
  const [ours, other] = [note(1, "Prefers mornings."), note(2, "Call before coming.")];
  const theirs = note(3, "Prefers mornings, after ten.");
  const notes = changedBy({ notes: [ours, other] }, { notes: [theirs] }, json({ notes: [ours] }));
  const { label, change, takeOff, save, errors } = staffNotes;
  await openClient(page, `/clients/${CLIENT.id}`, {
    "GET /api/clients/{id}/notes": notes.read,
    "POST /api/clients/{id}/notes/{note_id}/take-off": notes.write,
    "POST /api/clients/{id}/notes": fails(409, "superseded"),
  });
  const listed = strip(page, staffNotes.title);
  const row = (body: string) => listed.getByRole("listitem").filter({ hasText: body });
  await row(ours.body).getByRole("button", { name: change }).click();
  const box = listed.getByLabel(label, { exact: true });
  await box.fill("Prefers evenings now.");
  await row(other.body).getByRole("button", { name: takeOff }).click();
  await expect(row(theirs.body)).toBeVisible();
  await expect(box).toHaveValue("Prefers evenings now.");
  // Saved, it says why it did not go, and shows the note as it stands.
  await listed.getByRole("button", { name: save }).click();
  await expect(page.getByText(errors.superseded)).toBeVisible();
  await expect(box).toHaveCount(0);
});

test("keeps the box a note is being changed in, as typed, where the notes could not be read again", async ({
  page,
}) => {
  const note = {
    id: "5a000000-0000-4000-8000-000000000001",
    body: "Prefers mornings.",
    written_by: "priya@maneman.in",
    written_at: "2027-09-20T05:00:00.000Z",
  };
  const alert = {
    id: "5b000000-0000-4000-8000-000000000001",
    body: "Dog at the gate.",
    written_at: "2027-09-18T05:00:00.000Z",
    raised_by: { kind: "technician" as const, name: "Imran" },
  };
  const { label, change, save, title } = staffNotes;
  let down = false;
  await openClient(page, `/clients/${CLIENT.id}`, {
    "GET /api/clients/{id}/notes": (route) => (down ? fails(503, "unavailable") : json({ notes: [note] }))(route),
    "GET /api/clients/{id}/alerts": (route) => json({ alerts: down ? [] : [alert] })(route),
    "POST /api/clients/{id}/alerts/{alert_id}/take-off": (route) => {
      down = true;
      return json({ alerts: [] })(route);
    },
    "POST /api/clients/{id}/notes": json({ notes: [{ ...note, body: "Prefers evenings now." }] }, 201),
  });
  const listed = strip(page, title);
  await listed.getByRole("button", { name: change }).click();
  const box = listed.getByLabel(label, { exact: true });
  await box.fill("Prefers evenings now.");
  await strip(page, clientAlerts.title).getByRole("button", { name: clientAlerts.takeOff }).click();
  await expect(listed.getByRole("alert")).toContainText(states.failed);
  await expect(box).toHaveValue("Prefers evenings now.");
  await listed.getByRole("button", { name: save }).click();
  await expect(box).toHaveCount(0);
  await expect(listed.getByRole("listitem")).toHaveText([/^Prefers evenings now\./]);
});

/** Refused before the API was reached, as Cloudflare in front of it does: a page of its own, with none of our IDs. */
const stopped = (route: Route) => route.fulfill({ status: 403, contentType: "text/html", body: "<h1>Blocked</h1>" });

for (const { by, refusal, boxes } of [
  { by: "the API", refusal: fails(403, "not_permitted"), boxes: 0 },
  { by: "what stands before it", refusal: stopped, boxes: 1 },
]) {
  test(`${boxes === 0 ? "lets a note being changed go with the rest" : "keeps a note being changed"}, the notes refused by ${by}`, async ({
    page,
  }) => {
    const note = {
      id: "5a000000-0000-4000-8000-000000000001",
      body: "Prefers mornings.",
      written_by: "priya@maneman.in",
      written_at: "2027-09-20T05:00:00.000Z",
    };
    const alert = {
      id: "5b000000-0000-4000-8000-000000000001",
      body: "Dog at the gate.",
      written_at: "2027-09-18T05:00:00.000Z",
      raised_by: { kind: "technician" as const, name: "Imran" },
    };
    let refused = false;
    await openClient(page, `/clients/${CLIENT.id}`, {
      "GET /api/clients/{id}/notes": (route) => (refused ? refusal : json({ notes: [note] }))(route),
      "GET /api/clients/{id}/alerts": (route) => json({ alerts: refused ? [] : [alert] })(route),
      "POST /api/clients/{id}/alerts/{alert_id}/take-off": (route) => {
        refused = true;
        return json({ alerts: [] })(route);
      },
    });
    const listed = strip(page, staffNotes.title);
    await listed.getByRole("button", { name: staffNotes.change }).click();
    await listed.getByLabel(staffNotes.label, { exact: true }).fill("Prefers evenings now.");
    await strip(page, clientAlerts.title).getByRole("button", { name: clientAlerts.takeOff }).click();
    await expect(listed.getByRole("alert")).toContainText(states.failed);
    await expect(listed.getByLabel(staffNotes.label, { exact: true })).toHaveCount(boxes);
    await expect(listed.getByText(note.body)).toHaveCount(0);
  });
}

test("shows a visit's discount code as next read, after one was taken off here", async ({ page }) => {
  const [coming] = RECORD.visits.upcoming;
  if (coming === undefined) throw new Error("the record has no visit to come");
  const withCode = (code: string) =>
    ({
      ...RECORD,
      visits: {
        ...RECORD.visits,
        upcoming: [
          {
            ...coming,
            prepaid: false,
            price_open: true,
            discount_code: { code, amount_off: 50_000, given_by: "ops" },
          },
        ],
      },
    }) satisfies OpsReply<"/api/clients/{id}">;
  const record = changedBy(
    withCode("WEDDNG25"),
    withCode("DIWALI26"),
    json({ use: "5c000000-0000-4000-8000-000000000001" }),
  );
  await openClient(page, `/clients/${CLIENT.id}/visits`, {
    [READ_RECORD]: record.read,
    [`POST /api/visits/${coming.id}/discount-code/remove`]: record.write,
  });
  const row = visitRow(page, "25 Sep");
  await expect(row).toContainText("WEDDNG25");
  await row.getByRole("button", { name: "Take the discount code off the visit of 25 Sep 2027" }).click();
  await expect(row).toContainText("DIWALI26");
});

// A code taken off was laid over the record as it was read when the press was made, and went with the next read.
test("shows each of two codes taken off, the record read again between the two answers", async ({ page }) => {
  const [coming] = RECORD.visits.upcoming;
  if (coming === undefined) throw new Error("the record has no visit to come");
  const visit = (nth: number, code: string | null) => ({
    ...coming,
    id: `4f00000${String(nth)}-0000-4000-8000-000000000001`,
    date: `2027-09-2${String(nth)}`,
    prepaid: false,
    price_open: true,
    discount_code: code === null ? null : { code, amount_off: 50_000, given_by: "ops" as const },
  });
  const withCodes = (first: string | null, second: string | null) => ({
    ...RECORD,
    visits: { ...RECORD.visits, upcoming: [visit(5, first), visit(6, second)] },
  });
  const record = keeping(withCodes("WEDDNG25", "DIWALI26"));
  let reads = 0;
  await openClient(page, `/clients/${CLIENT.id}/visits`, {
    // Not read again after the last, so what the page made of the writes stays on it.
    [READ_RECORD]: (route) => ((reads += 1) > 2 ? fails(503, "unavailable") : record.read)(route),
    [`POST /api/visits/${visit(5, null).id}/discount-code/remove`]: async (route: Route) => {
      await expect.poll(() => reads).toBe(2);
      await record.to(withCodes(null, null), json({ use: "5c000000-0000-4000-8000-000000000001" }))(route);
    },
    [`POST /api/visits/${visit(6, null).id}/discount-code/remove`]: record.to(
      withCodes("WEDDNG25", null),
      json({ use: "5c000000-0000-4000-8000-000000000001" }),
    ),
  });
  const takeOff = (row: Locator) => row.getByRole("button", { name: /^Take the discount code off/ }).click();
  const [first, second] = [visitRow(page, "25 Sep"), visitRow(page, "26 Sep")];
  await takeOff(first);
  await takeOff(second);
  await expect(second).not.toContainText("DIWALI26");
  await expect(first).not.toContainText("WEDDNG25");
  await expect(second).not.toContainText("DIWALI26");
});

test("shows whose their tasks are as next read, after one was taken here", async ({ page }) => {
  type Board = OpsReply<"/api/tasks">;
  const task = (nth: number, owner: string | null) => ({
    id: `9100000${String(nth)}-0000-4000-8000-000000000001`,
    person: { id: CLIENT.id, name: CLIENT.name },
    detail: null,
    since: "2027-09-21T06:00:00.000Z",
    due: "2027-09-23T06:00:00.000Z",
    owner,
  });
  const board = (replacement: string | null, number: string | null): Board => ({
    overdue: 0,
    truncated: false,
    low_stock_places: 0,
    stock_to_send: 0,
    snoozed: [],
    lapsed: 0,
    staff: ["ops@localhost", "anil@maneman.in"],
    groups: [
      {
        group: "replacement_order",
        count: 1,
        ...PLAIN,
        tasks: [
          {
            ...task(1, replacement),
            facts: { group: "replacement_order", piece_code: "MM-1", due_on: "2027-09-23", no_contact: false },
          },
        ],
      },
      {
        group: "number_change",
        count: 1,
        ...PLAIN,
        tasks: [{ ...task(2, number), facts: { group: "number_change" } }],
      },
    ],
  });
  // Handed back by a colleague since, who took the other.
  const waiting = changedBy(board(null, null), board(null, "anil@maneman.in"), json({ owner: "ops@localhost" }));
  await page.clock.setFixedTime(TASKS_READ_ON);
  await openClient(page, `/clients/${CLIENT.id}`, {
    "GET /api/whoami": signedInLocally([]),
    "GET /api/tasks": waiting.read,
    "PUT /api/tasks/{group}/{id}/owner": waiting.write,
  });
  const rows = page.getByRole("list", { name: clients.openTasks.title }).getByRole("listitem");
  const take = (nth: number) => rows.nth(nth).getByRole("button", { name: new RegExp(`^${tasks.owner.take}`) });
  await take(0).click();
  await expect(take(1)).toHaveCount(0);
  await expect(take(0)).toBeVisible();
});
