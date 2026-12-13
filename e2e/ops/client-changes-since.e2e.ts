// A change made on a client's page shows at once, and gives way to the page as it is next read: a colleague's change
// since would otherwise stay hidden until the page was left (packages/ui/useLoad.ts, useLoad's third;
// apps/ops/src/lib/useLatest.ts).

import type { Page } from "@playwright/test";
import { clients, tasks } from "../../apps/ops/src/content.ts";
import { expect, test } from "../support.ts";
import { glanceFigure, openClient, READ_RECORD, RECORD_PATH, visitRow } from "./clients-fixtures.ts";
import { changedBy, CLIENT, empty, json, RECORD, signedInLocally, TASKS_READ_ON, type OpsReply } from "./fixtures.ts";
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
  const { title, adjust, change, save } = clients.credits;
  await strip(page, title).getByRole("button", { name: adjust }).click();
  const form = page.getByRole("dialog", { name: title });
  await form.getByLabel(change).fill("-1");
  await form.getByRole("radio", { name: "Correction" }).check();
  await form.getByRole("button", { name: save }).click();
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
  const listed = strip(page, clients.alerts.title);
  await listed.getByRole("button", { name: clients.alerts.takeOff }).click();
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
  const listed = strip(page, clients.notes.title);
  await listed.getByRole("button", { name: clients.notes.takeOff }).click();
  await expect(listed.getByRole("listitem")).toHaveText([/^Call before coming\./]);
});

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
  const record = changedBy(withCode("WEDDNG25"), withCode("DIWALI26"), empty());
  await openClient(page, `/clients/${CLIENT.id}/visits`, {
    [READ_RECORD]: record.read,
    [`POST /api/visits/${coming.id}/discount-code/remove`]: record.write,
  });
  const row = visitRow(page, "25 Sep");
  await expect(row).toContainText("WEDDNG25");
  await row.getByRole("button", { name: "Take the discount code off the visit of 25 Sep 2027" }).click();
  await expect(row).toContainText("DIWALI26");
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
    lapsed: 0,
    staff: ["ops@localhost", "anil@maneman.in"],
    groups: [
      {
        group: "replacement_order",
        count: 1,
        ...PLAIN,
        tasks: [
          { ...task(1, replacement), facts: { group: "replacement_order", piece_code: "MM-1", due_on: "2027-09-23" } },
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
