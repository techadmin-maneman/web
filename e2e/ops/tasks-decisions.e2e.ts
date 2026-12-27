// Tasks decided in their own drawer (apps/ops/src/tasks/TaskDetail.tsx): a technician's ask for leave, and a remedy
// past Care's limit, each approved there by one who may, never only in Settings. Every name is made up.

import type { Locator } from "@playwright/test";
import { expect, test } from "../support.ts";
import { json, type OpsReply } from "./fixtures.ts";
import { detail, keptBoard, kindsListed, NO_ALERTS, open, PLAIN, row } from "./tasks-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { care } from "../../apps/ops/src/content/care.ts";

/** The yes in its words and the no as its icon stand level with each other. */
async function standLevel(...answers: readonly Locator[]): Promise<void> {
  const middles = await Promise.all(
    answers.map(async (answer) => {
      const box = await answer.boundingBox();
      if (box === null) throw new Error("an answer is not drawn");
      return box.y + box.height / 2;
    }),
  );
  expect(Math.max(...middles) - Math.min(...middles)).toBeLessThanOrEqual(0.5);
}

// A technician's ask for leave from their phone, decided from its drawer: Approve records the leave.
test("approves a technician’s ask for leave from its drawer", async ({ page }) => {
  const id = "97000000-0000-4000-8000-000000000001";
  const board: OpsReply<"/api/tasks"> = {
    overdue: 0,
    truncated: false,
    low_stock_places: 0,
    stock_to_send: 0,
    snoozed: [],
    lapsed: 0,
    staff: [],
    groups: [
      {
        group: "leave_request",
        count: 1,
        ...PLAIN,
        tasks: [
          {
            id,
            person: null,
            facts: {
              group: "leave_request",
              technician: "Imran Qureshi",
              from: "2027-09-26",
              to: "2027-09-28",
              leave_type: "casual",
              note: "Sister’s wedding",
            },
            detail: "2027-09-26 Imran Qureshi",
            since: "2027-09-21T06:00:00.000Z",
            due: "2027-09-22T06:00:00.000Z",
            owner: null,
          },
        ],
      },
    ],
  };
  const decided: unknown[] = [];
  const kept = keptBoard(board);
  await open(page, board, NO_ALERTS, {
    "GET /api/tasks": kept.read,
    "POST /api/leave-requests/{id}/decision": async (route) => {
      decided.push(route.request().postDataJSON());
      await kept.gone()(route);
    },
  });
  await expect.poll(() => kindsListed(page)).toEqual([opsCopy.tasks.groups.leave_request].sort());
  await expect(row(page, "Imran Qureshi")).toContainText("Sister’s wedding");
  const drawer = await detail(page, "Imran Qureshi");
  // The kind asked for is chosen already; ops may record another.
  const kind = drawer.getByLabel(opsCopy.LEAVE_KINDS.label);
  await expect(kind).toHaveValue("casual");
  await kind.selectOption("sick");
  const shots = process.env.LEAVE_SHOTS_DIR;
  if (shots !== undefined) {
    for (const width of [360, 390, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await kind.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${shots}/ops-leave-approval-${String(width)}.png` });
    }
  }
  const yes = drawer.getByRole("button", { name: opsCopy.tasks.leave.approve });
  await standLevel(yes, drawer.getByRole("button", { name: opsCopy.tasks.leave.decline }));
  await yes.click();
  await expect.poll(() => decided).toEqual([{ decision: "approved", leave_type: "sick" }]);
});

// A remedy past Care's limit, decided from its drawer by one who may approve it, never only in Settings
// (docs/decisions/0315-a-remedy-past-the-limit-given-by-one-who-may-approve-it.md).
test("approves a remedy past the limit from its drawer, with no way to Settings", async ({ page }) => {
  const id = "97000000-0000-4000-8000-000000000021";
  const board: OpsReply<"/api/tasks"> = {
    overdue: 0,
    truncated: false,
    low_stock_places: 0,
    stock_to_send: 0,
    snoozed: [],
    lapsed: 0,
    staff: [],
    groups: [
      {
        group: "remedy_approval",
        count: 1,
        ...PLAIN,
        tasks: [
          {
            id,
            person: { id: "11000000-0000-4000-8000-000000000031", name: "Kabir Sethi" },
            facts: { group: "remedy_approval", visits: 2, reason: "technician_late" },
            detail: "2 Kabir Sethi",
            since: "2027-09-21T06:00:00.000Z",
            due: "2027-09-22T06:00:00.000Z",
            owner: null,
          },
        ],
      },
    ],
  };
  const approved: string[] = [];
  const kept = keptBoard(board);
  await open(page, board, NO_ALERTS, {
    "GET /api/tasks": kept.read,
    "POST /api/remedies/{id}/approve": async (route) => {
      approved.push(route.request().url());
      await kept.gone(json({ ok: true }))(route);
    },
  });
  // What the approver decides on: the visits, and why Care gave them.
  await expect(row(page, "Kabir Sethi")).toContainText(
    opsCopy.tasks.subs.remedy_approval(2, care.remedy.reasons.technician_late),
  );
  const drawer = await detail(page, "Kabir Sethi");
  await expect(drawer.getByRole("link", { name: /Remedies/ })).toHaveCount(0);
  const yes = drawer.getByRole("button", { name: opsCopy.tasks.remedy.approve });
  await standLevel(yes, drawer.getByRole("button", { name: opsCopy.tasks.remedy.decline }));
  await yes.click();
  await expect.poll(() => approved).toEqual([expect.stringContaining(`/api/remedies/${id}/approve`)]);
});

test("books nothing from a hair patch to order or a custom piece of someone who asked us not to contact them", async ({
  page,
}) => {
  const asked = { id: "22000000-0000-4000-8000-000000000015", name: "Arjun Sood" };
  const task = { person: asked, owner: null, since: "2027-09-19T06:00:00.000Z", due: "2027-09-21T06:00:00.000Z" };
  const order = { group: "replacement_order", piece_code: "MM-1", due_on: "2027-10-17", no_contact: true } as const;
  const held = { order: 42, piece_code: "MM-0042", held_at: "Sandeep Yadav" };
  const fit = { group: "custom_piece_to_fit", ...held, fit: "replacement", no_contact: true } as const;
  const board: OpsReply<"/api/tasks"> = {
    ...{ overdue: 0, truncated: false, low_stock_places: 0, stock_to_send: 0, snoozed: [], lapsed: 0, staff: [] },
    groups: [order, fit].map((facts, at) => ({
      ...{ group: facts.group, count: 1, ...PLAIN },
      tasks: [{ ...task, id: `98000000-0000-4000-8000-00000000001${String(at)}`, facts, detail: facts.piece_code }],
    })),
  };
  await open(page, board, NO_ALERTS);
  await expect(page.getByText(opsCopy.tasks.subs.askedNot)).toHaveCount(2);
  await expect(page.getByText(opsCopy.tasks.subs.custom_piece_to_fit("CU-0042", "Sandeep Yadav"))).toBeVisible();
  await expect(page.getByRole("button", { name: new RegExp(`^${opsCopy.tasks.book} · `) })).toHaveCount(0);
});

test("goes by a custom order's number where the login may not see its client", async ({ page }) => {
  const task = { person: null, detail: null, owner: null };
  const waits = { since: "2027-09-20T06:00:00.000Z", due: "2027-09-22T06:00:00.000Z" };
  const purchase = { purchase_order: 8, purchase_order_id: "7b000000-0000-4000-8000-000000000002", approved: false };
  const toSend = { group: "custom_order_to_send", order: 42, ...purchase } as const;
  const held = { piece_code: "MM-0039", held_at: "Gurgaon stockroom", fit: "replacement", no_contact: false } as const;
  const toFit = { group: "custom_piece_to_fit", order: 39, ...held } as const;
  const board: OpsReply<"/api/tasks"> = {
    ...{ overdue: 0, truncated: false, low_stock_places: 0, stock_to_send: 0, snoozed: [], lapsed: 0, staff: [] },
    groups: [toSend, toFit].map((facts, at) => ({
      ...{ group: facts.group, count: 1, ...PLAIN },
      tasks: [{ ...task, ...waits, id: `98000000-0000-4000-8000-00000000002${String(at)}`, facts }],
    })),
  };
  await open(page, board, NO_ALERTS);
  await expect(row(page, "CU-0039")).toContainText(opsCopy.tasks.subs.custom_piece_to_fit(null, "Gurgaon stockroom"));
  // Its fit is booked by one who may see whom it is for.
  await expect(page.getByRole("button", { name: new RegExp(`^${opsCopy.tasks.book} · `) })).toHaveCount(0);
  const drawer = await detail(page, "CU-0042");
  await expect(drawer.getByText(opsCopy.tasks.about.customOrder, { exact: true })).toBeVisible();
  await expect(drawer.getByText(opsCopy.tasks.about.client, { exact: true })).toHaveCount(0);
  await expect(drawer.locator('a[href*="/clients/"]')).toHaveCount(0);
});

test("books nothing from a first fit left partly done of someone who asked us not to contact them", async ({
  page,
}) => {
  const board: OpsReply<"/api/tasks"> = {
    ...{ overdue: 0, truncated: false, low_stock_places: 0, stock_to_send: 0, snoozed: [], lapsed: 0, staff: [] },
    groups: [
      {
        ...{ group: "partial_visit", count: 1, ...PLAIN },
        tasks: [
          {
            id: "98000000-0000-4000-8000-000000000009",
            person: { id: "22000000-0000-4000-8000-000000000014", name: "Manish Tandon" },
            facts: {
              ...{ group: "partial_visit", kind: "first_fit", reason_code: "client_unwell", reason: "Client unwell" },
              ...{ not_fitted: null, ask: "ops_call", no_contact: true },
            },
            ...{ detail: "first_fit Client unwell", owner: null },
            ...{ since: "2027-09-19T06:00:00.000Z", due: "2027-09-21T06:00:00.000Z" },
          },
        ],
      },
    ],
  };
  await open(page, board, NO_ALERTS);
  const fit = row(page, "Manish Tandon");
  await expect(fit).toContainText(opsCopy.tasks.subs.askedNot);
  // Nor how the technician suggested finishing it, which was to call them.
  await expect(fit).not.toContainText(opsCopy.tasks.subs.finishAsks.ops_call);
  const drawer = await detail(page, "Manish Tandon");
  await expect(drawer).toContainText(opsCopy.tasks.subs.askedNot);
  await expect(page.getByRole("button", { name: new RegExp(`^${opsCopy.tasks.bookFree}`) })).toHaveCount(0);
});
