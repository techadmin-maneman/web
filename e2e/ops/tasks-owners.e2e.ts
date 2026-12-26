import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import {
  answer,
  changedBy,
  empty,
  fails,
  json,
  keeping,
  TASKS,
  TASKS_READ_ON,
  type OpsReply,
  LISTED_WHOLE,
} from "./fixtures.ts";
import { rolesOf } from "./fixtures/whoami.ts";
import { assigning, CLOSABLE, closing, detail, keptBoard, NO_ALERTS, open, list, row, rows } from "./tasks-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { ALERT_WORDS } from "../../src/config/alert-words.ts";

// The counts were cut at 200 tasks across every group, and said nothing of it.
test("counts the board whole when it lists only its longest waits, and says when it could not count", async ({
  page,
}) => {
  const [first] = TASKS.groups;
  if (first === undefined) throw new Error("the board’s tasks have no group");
  await open(page, {
    ...TASKS,
    truncated: true,
    groups: [{ ...first, count: 73 }],
  });
  await expect(page.getByText(opsCopy.tasks.openWithAlerts(73, 0, 0), { exact: true })).toBeVisible();
  await expect(rows(page)).toHaveCount(first.tasks.length);
  await expect(page.getByText(opsCopy.tasks.truncated)).toBeVisible();
});

test("offers no close on the board’s own groups: only a visit left partly done closes here", async ({ page }) => {
  await open(page);
  // Nothing in the board's own groups closes here.
  const kunal = await detail(page, "Kunal Mehta");
  await expect(kunal).toBeVisible();
  await expect(kunal.getByRole("button", { name: /^Close without follow-up/ })).toHaveCount(0);
});

// Whose each task is (docs/decisions/0092-task-owners.md): the design's own column, by first name.
test("writes each task’s owner in the board’s column, by first name, and none where nobody has it", async ({
  page,
}) => {
  await open(page);
  await expect(row(page, "Kunal Mehta")).toContainText("Priya");
  await expect(row(page, "Karan Bose")).toContainText("Anil");
  await expect(row(page, "Deepak Rao")).not.toContainText("Priya");
  // After its box to choose it, whom it is about and when it is due.
  await expect(row(page, "Deepak Rao").getByRole("cell").nth(3)).toHaveText(/^—/);
});

test("takes a task, and hands it back, from its drawer", async ({ page }) => {
  const sent: unknown[] = [];
  await open(page);
  await answer(page, {
    "GET /api/tasks": json(TASKS),
    "PUT /api/tasks/{group}/{id}/owner": async (route) => {
      const body = route.request().postDataJSON() as { owner: string | null };
      sent.push(body);
      await json({ owner: body.owner })(route);
    },
  });
  const deepak = await detail(page, "Deepak Rao");
  await deepak.getByRole("button", { name: "Take · Deepak Rao" }).click();
  // Its owner by first name: ops@localhost reads "Ops", a name, not the console's own word.
  await expect(deepak).toContainText(new RegExp(`${opsCopy.tasks.columns.owner}\\s*Ops`));
  await deepak.getByRole("button", { name: "Hand back · Deepak Rao" }).click();
  await expect(deepak.getByRole("button", { name: "Take · Deepak Rao" })).toBeVisible();
  expect(sent).toEqual([{ owner: "ops@localhost" }, { owner: null }]);
});

test("gives a task to another member of staff who has signed in, and says so when it cannot", async ({ page }) => {
  const board = keptBoard(TASKS);
  await open(page);
  await answer(page, { "GET /api/tasks": board.read, "PUT /api/tasks/{group}/{id}/owner": board.owned });
  const deepak = await detail(page, "Deepak Rao");
  await deepak.getByRole("button", { name: "Assign… · Deepak Rao" }).click();
  const whom = assigning(page).getByLabel(opsCopy.tasks.owner.giveTo);
  // Staff by name, not by e-mail.
  await expect(whom.getByRole("option", { name: "Anil", exact: true })).toHaveCount(1);
  await whom.selectOption("anil@maneman.in");
  expect(await axeViolations(page)).toEqual([]);
  await assigning(page).getByRole("button", { name: opsCopy.tasks.owner.save, exact: true }).click();
  await expect(assigning(page)).toHaveCount(0);
  await expect(deepak).toContainText("Anil");
  await expect(deepak.getByRole("button", { name: "Assign… · Deepak Rao" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(row(page, "Deepak Rao")).toContainText("Anil");

  // The board is answered again: a later answer's unmatched calls reach the local mm-api, whose staff list lacks
  // whoever is signed in, and a re-read of the board there took Take away.
  await answer(page, {
    "GET /api/tasks": json(TASKS),
    "PUT /api/tasks/{group}/{id}/owner": fails(404, "not_found"),
  });
  await (await detail(page, "Sanjay Bhatia")).getByRole("button", { name: "Take · Sanjay Bhatia" }).click();
  await expect(page.getByText(opsCopy.tasks.owner.errors.not_found)).toBeVisible();
});

// Whose a task is was kept as it was last changed here, so a colleague given it since was not shown.
test("shows whose a task is as next read, after it was taken here", async ({ page }) => {
  const given = TASKS.groups.map((group) => ({
    ...group,
    tasks: group.tasks.map((task) =>
      task.person.name === "Deepak Rao" ? { ...task, owner: "anil@maneman.in" } : task,
    ),
  }));
  const board = changedBy(TASKS, { ...TASKS, groups: given }, json({ owner: "ops@localhost" }));
  await open(page, TASKS, undefined, {
    "GET /api/tasks": board.read,
    "PUT /api/tasks/{group}/{id}/owner": board.write,
  });
  const deepak = await detail(page, "Deepak Rao");
  await deepak.getByRole("button", { name: "Take · Deepak Rao" }).click();
  await expect(deepak).toContainText(new RegExp(`${opsCopy.tasks.columns.owner}\\s*Ops`));
  await page.keyboard.press("Escape");
  await expect(row(page, "Deepak Rao")).toContainText("Anil");
});

// A visit left partly done may be closed without a follow-up, with why.
test("closes a visit left partly done with a reason, and it leaves the list", async ({ page }) => {
  const partlyDone: OpsReply<"/api/tasks"> = {
    overdue: 1,
    truncated: false,
    low_stock_places: 0,
    stock_to_send: 0,
    snoozed: [],
    lapsed: 0,
    staff: ["ops@localhost"],
    groups: [
      {
        group: "partial_visit",
        count: 2,
        ...CLOSABLE,
        tasks: [
          {
            id: "98000000-0000-4000-8000-000000000001",
            person: { id: "22000000-0000-4000-8000-000000000014", name: "Manish Tandon" },
            facts: {
              group: "partial_visit",
              kind: "service",
              reason_code: "client_unwell",
              reason: "Client unwell",
              not_fitted: null,
              ask: null,
              no_contact: false,
            },
            detail: "service Client unwell",
            since: "2027-09-18T06:00:00.000Z",
            due: "2027-09-20T06:00:00.000Z",
            owner: null,
          },
          {
            id: "98000000-0000-4000-8000-000000000002",
            person: { id: "22000000-0000-4000-8000-000000000015", name: "Arjun Sood" },
            facts: {
              group: "partial_visit",
              kind: "service",
              reason_code: "piece_not_ready",
              reason: "The piece was not ready",
              not_fitted: null,
              ask: null,
              no_contact: false,
            },
            detail: "The piece was not ready",
            since: "2027-09-21T06:00:00.000Z",
            due: "2027-09-23T06:00:00.000Z",
            owner: null,
          },
        ],
      },
    ],
  };
  const reasons: unknown[] = [];
  const left = partlyDone.groups.map((group) => ({ ...group, count: 1, tasks: group.tasks.slice(1) }));
  const board = changedBy(partlyDone, { ...partlyDone, groups: left }, empty());
  await open(page, partlyDone, undefined, {
    "GET /api/tasks": board.read,
    "POST /api/tasks/{group}/{id}/close": async (route) => {
      reasons.push(route.request().postDataJSON());
      await board.write(route);
    },
  });
  const manish = await detail(page, "Manish Tandon");
  await manish.getByRole("button", { name: "Close without follow-up · Manish Tandon" }).click();
  const why = closing(page).getByLabel(opsCopy.tasks.close.label);
  const closeIt = closing(page).getByRole("button", { name: opsCopy.tasks.close.confirm });
  await closeIt.click();
  await expect(why).toBeFocused();
  expect(reasons).toEqual([]);
  expect(await axeViolations(page)).toEqual([]);

  await why.fill("Moving to Pune; wants no more visits.");
  await closeIt.click();
  await expect(rows(page)).toHaveCount(1);
  await expect(list(page).getByRole("heading", { name: opsCopy.tasks.title })).toBeFocused();
  expect(reasons).toEqual([{ reason: "Moving to Pune; wants no more visits." }]);
});

// A fit closed with "Can't fit today" said "No piece to fit", never why (docs/decisions/0270-the-design-checks-api-side.md).
test("says why a fit closed with Can’t fit today was not fitted", async ({ page }) => {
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
        group: "partial_visit",
        count: 1,
        ...CLOSABLE,
        tasks: [
          {
            id: "98000000-0000-4000-8000-000000000003",
            person: { id: "22000000-0000-4000-8000-000000000016", name: "Sameer Jain" },
            facts: {
              group: "partial_visit",
              kind: "first_fit",
              reason_code: "no_piece",
              reason: null,
              not_fitted: "Hair patch damaged",
              ask: null,
              no_contact: false,
            },
            detail: "first_fit Hair patch damaged",
            since: "2027-09-21T06:00:00.000Z",
            due: "2027-09-23T06:00:00.000Z",
            owner: null,
          },
        ],
      },
    ],
  };
  await open(page, board);
  await expect(rows(page).first()).toContainText(opsCopy.tasks.subs.notFitted("Hair patch damaged"));
});

// The call about a move was recorded only from a block ops had to find on the board, and both of the
// board's tasks opened this week's bare board.
test("records a call about a move from its drawer, and opens each of the board’s tasks on its visit", async ({
  page,
}) => {
  const MOVE = "99000000-0000-4000-8000-000000000001";
  const MOVED_VISIT = "77000000-0000-4000-8000-000000000101";
  const ON_LEAVE = "77000000-0000-4000-8000-000000000102";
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
        group: "untold_move",
        count: 1,
        ...LISTED_WHOLE,
        closable: false,
        snoozable: true,
        tasks: [
          {
            id: MOVE,
            person: { id: "22000000-0000-4000-8000-000000000016", name: "Vikram Sethi", mobile: "+919810004418" },
            visit: { id: MOVED_VISIT, starts_at: "2027-09-24T06:30:00.000Z" },
            facts: { group: "untold_move", starts_at: "2027-09-24T06:30:00.000Z", reason: "no_consent" },
            detail: "2027-09-24T06:30:00.000Z no_consent",
            since: "2027-09-22T04:00:00.000Z",
            due: "2027-09-22T08:00:00.000Z",
            owner: null,
          },
        ],
      },
      {
        group: "leave_conflict",
        count: 1,
        ...LISTED_WHOLE,
        closable: false,
        snoozable: true,
        tasks: [
          {
            id: ON_LEAVE,
            person: { id: "22000000-0000-4000-8000-000000000017", name: "Kunal Mehta" },
            visit: { id: ON_LEAVE, starts_at: "2027-09-30T03:30:00.000Z" },
            facts: { group: "leave_conflict", starts_at: "2027-09-30T03:30:00.000Z", technician: "Imran Qureshi" },
            detail: "2027-09-30T03:30:00.000Z Imran Qureshi",
            since: "2027-09-21T06:00:00.000Z",
            due: "2027-09-23T06:00:00.000Z",
            owner: null,
          },
        ],
      },
    ],
  };
  const told: string[] = [];
  await open(page, board);
  await answer(page, {
    "POST /api/dispatch/moves/{id}/told": async (route) => {
      told.push(new URL(route.request().url()).pathname);
      await json({ told: true })(route);
    },
  });

  const vikram = row(page, "Vikram Sethi");
  // The row says why they were not told, so the call starts from the right place.
  await expect(vikram).toContainText(" · not opted in to WhatsApp");
  await expect(vikram.getByRole("link", { name: "Open in Dispatch · Vikram Sethi" })).toHaveAttribute(
    "href",
    `/dispatch?from=2027-09-24&visit=${MOVED_VISIT}`,
  );
  await expect(row(page, "Kunal Mehta").getByRole("link", { name: "Move in Dispatch · Kunal Mehta" })).toHaveAttribute(
    "href",
    `/dispatch?from=2027-09-30&visit=${ON_LEAVE}`,
  );
  expect(await axeViolations(page)).toEqual([]);

  const call = await detail(page, "Vikram Sethi");
  await expect(call.getByRole("link", { name: "Call +91 98100 04418 · Vikram Sethi" })).toHaveAttribute(
    "href",
    "tel:+919810004418",
  );
  await call.getByRole("button", { name: `${opsCopy.tasks.call.told} · Vikram Sethi` }).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(list(page).getByRole("heading", { name: opsCopy.tasks.title })).toBeFocused();
  expect(told).toEqual([`/api/dispatch/moves/${MOVE}/told`]);
});

test("says so when no queue holds anything", async ({ page }) => {
  await open(page, {
    overdue: 0,
    truncated: false,
    low_stock_places: 0,
    stock_to_send: 0,
    snoozed: [],
    lapsed: 0,
    staff: [],
    groups: [],
  });
  await expect(page.getByText(opsCopy.tasks.empty)).toBeVisible();
});

test("says so when the list cannot be loaded, and loads it on Try again", async ({ page }) => {
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, { "GET /api/tasks": fails(503, "unavailable"), "GET /api/alerts": json(NO_ALERTS) });
  await page.goto("/tasks");
  await expect(page.getByRole("alert")).toContainText(opsCopy.states.failed);

  await answer(page, { "GET /api/tasks": json(TASKS) });
  await page.getByRole("button", { name: opsCopy.states.retry }).click();
  await expect(page.getByRole("link", { name: "Kunal Mehta", exact: true })).toBeVisible();
});

// ADR 0067, "Alerts on Tasks": what ops were told of in the alert space waits here until it is put right. Its 23 cards
// once stood above the 8 tasks; they are a tab of their own, a kind's together, each saying whose visit.
test("keeps the alerts in a tab of their own, a kind's together, and sends a failed message again", async ({
  page,
}) => {
  const alerts: OpsReply<"/api/alerts"> = {
    count: 2,
    alerts: [
      {
        id: "97000000-0000-4000-8000-000000000001",
        kind: "message_failed",
        message: "Message 98000000-0000-4000-8000-000000000001 (visit_confirmed) failed after 4 attempts: HTTP 503",
        link: "/clients/22000000-0000-4000-8000-000000000007",
        about: "Rohit Malhotra's visit on 20 Sep 2027",
        count: 1,
        told_at: "2027-09-20T06:00:00.000Z",
        last_seen_at: "2027-09-20T06:00:00.000Z",
        send_again: true,
        unanswered: false,
      },
      {
        id: "97000000-0000-4000-8000-000000000002",
        kind: "low_stock",
        message: "Stock is low in the central store: 2 of base tape.",
        link: "/stock/on-hand",
        about: null,
        count: 3,
        told_at: "2027-09-21T06:00:00.000Z",
        last_seen_at: "2027-09-21T09:00:00.000Z",
        send_again: false,
        unanswered: false,
      },
    ],
  };
  const sentAgain: string[] = [];
  // Told of once more by the time the alerts are read again.
  const left = alerts.alerts.slice(1).map((alert) => ({ ...alert, count: 4 }));
  const waiting = changedBy(alerts, { count: 1, alerts: left }, empty());
  await open(page, TASKS, alerts, {
    "GET /api/alerts": waiting.read,
    "POST /api/alerts/{id}/send-again": (route) => {
      sentAgain.push(new URL(route.request().url()).pathname);
      return waiting.write(route);
    },
  });

  const needsAHand = page.getByRole("region", { name: opsCopy.needsAHand.title });
  const listed = TASKS.groups.reduce((sum, group) => sum + group.count, 0);
  // Past their day in India on the board's clock: due before its midnight, 18:30 the day before in UTC.
  const midnight = new Date(TASKS_READ_ON);
  midnight.setUTCHours(18, 30, 0, 0);
  if (midnight > TASKS_READ_ON) midnight.setUTCDate(midnight.getUTCDate() - 1);
  const dues: string[] = TASKS.groups.flatMap((group) => group.tasks.map((task: { due: string }) => task.due));
  const overdue = dues.filter((due) => new Date(due) < midnight).length;
  await expect(needsAHand).toBeHidden();
  await page.getByRole("button", { name: opsCopy.needsAHand.views.alerts(2) }).click();
  await expect(page.getByRole("button", { name: opsCopy.needsAHand.views.tasks(listed) })).toBeVisible();
  await expect(needsAHand.getByRole("listitem")).toHaveCount(2);
  await expect(needsAHand.getByRole("heading", { level: 3 })).toHaveText(["WhatsApp message failed", "Stock low"]);
  await expect(needsAHand.getByRole("listitem").first()).toContainText("Rohit Malhotra's visit on 20 Sep 2027");
  // The head counts them beside the tasks, which it once left out.
  await expect(page.getByText(opsCopy.tasks.openWithAlerts(listed, overdue, 2), { exact: true })).toBeVisible();
  await expect(needsAHand.getByRole("listitem").first()).toContainText("WhatsApp message failed");
  await expect(needsAHand.getByRole("listitem").nth(1)).toContainText("3 times since Tue 21 Sep");
  await expect(needsAHand.getByRole("link", { name: "Open · Stock low" })).toHaveAttribute("href", "/stock/on-hand");
  expect(await axeViolations(page)).toEqual([]);

  await needsAHand.getByRole("button", { name: "Send again · WhatsApp message failed" }).click();
  await expect(needsAHand.getByRole("listitem")).toHaveCount(1);
  // The read after it has one fewer too, so the one sent is not taken off twice: the other still waits, and counts.
  await expect(needsAHand.getByRole("listitem")).toContainText("4 times since Tue 21 Sep");
  await expect(page.getByText(opsCopy.tasks.openWithAlerts(listed, overdue, 1), { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: opsCopy.needsAHand.title })).toBeFocused();
  expect(sentAgain).toEqual(["/api/alerts/97000000-0000-4000-8000-000000000001/send-again"]);
});

/** One alert waiting, the `nth` of its kind. */
const oneAlert = (nth: number): OpsReply<"/api/alerts"> => ({
  count: 1,
  alerts: [
    {
      id: `97000000-0000-4000-8000-00000000000${String(nth)}`,
      kind: "low_stock",
      message: "Stock is low in the central store: 2 of base tape.",
      link: "/stock/on-hand",
      about: null,
      count: 1,
      told_at: "2027-09-21T06:00:00.000Z",
      last_seen_at: "2027-09-21T09:00:00.000Z",
      send_again: false,
      unanswered: false,
    },
  ],
});

test("leaves no empty row beneath an alert with no link, for one who may only view", async ({ page }) => {
  const { alerts, ...rest } = oneAlert(1);
  await open(page, TASKS, undefined, {
    "GET /api/whoami": json({
      signed_in_as: "ops@localhost",
      sign_out: null,
      staff: {
        enforced: true,
        listed: true,
        roles: rolesOf([{ department: "operations", level: "view", geography: "national", place: null }]),
        may_call: ["GET /api/tasks", "GET /api/alerts"],
      },
      cities: ["Gurgaon"],
      every_city: true,
    }),
    "GET /api/alerts": json({ ...rest, alerts: alerts.map((each) => ({ ...each, link: null })) }),
  });
  await page.getByRole("button", { name: opsCopy.needsAHand.views.alerts(1) }).click();
  const alert = page.getByRole("region", { name: opsCopy.needsAHand.title }).getByRole("listitem");
  await expect(alert).toHaveCount(1);
  await expect(alert.getByRole("button")).toHaveCount(0);
  expect(await alert.evaluate((row) => [...row.children].filter((each) => each.textContent === "").length)).toBe(0);
});

// The page kept Alerts as the one open once none was left, so one raised later took the tasks off the screen.
test("opens the tasks once the last alert is done, and leaves them open when another is raised", async ({ page }) => {
  const waiting = keeping(oneAlert(1));
  const board = keptBoard(TASKS);
  await open(page, TASKS, undefined, {
    "GET /api/alerts": waiting.read,
    "POST /api/alerts/{id}/resolve": waiting.to(NO_ALERTS, empty()),
    "GET /api/tasks": board.read,
    "PUT /api/tasks/{group}/{id}/owner": (route) => waiting.to(oneAlert(2), board.owned)(route),
  });
  await page.getByRole("button", { name: opsCopy.needsAHand.views.alerts(1) }).click();
  await expect(list(page)).toBeHidden();
  await page.getByRole("button", { name: `${opsCopy.needsAHand.done} · Stock low` }).click();
  await expect(page.getByRole("heading", { level: 2, name: opsCopy.tasks.title })).toBeFocused();

  const deepak = await detail(page, "Deepak Rao");
  await deepak.getByRole("button", { name: "Take · Deepak Rao" }).click();
  await expect(deepak).toContainText(new RegExp(`${opsCopy.tasks.columns.owner}\\s*Ops`));
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: opsCopy.needsAHand.views.alerts(1) })).toBeVisible();
  await expect(list(page)).toBeVisible();
});

// Read as none, they took their tab with them, and whoever was working through them to the tasks.
test("keeps Alerts where they could not be read again, saying so there, with a way to try", async ({ page }) => {
  const board = keptBoard(TASKS);
  const { promise: held, resolve: letGo } = Promise.withResolvers<undefined>();
  let down = false;
  let failures = 0;
  await open(page, TASKS, undefined, {
    "GET /api/alerts": async (route) => {
      if (down) failures += 1;
      else if (failures > 0) await held;
      await (down ? fails(503, "unavailable") : json(oneAlert(1)))(route);
    },
    "GET /api/tasks": board.read,
    "PUT /api/tasks/{group}/{id}/owner": (route) => {
      down = true;
      return board.owned(route);
    },
  });
  const deepak = await detail(page, "Deepak Rao");
  await deepak.getByRole("button", { name: "Take · Deepak Rao" }).click();
  await expect(deepak).toContainText(new RegExp(`${opsCopy.tasks.columns.owner}\\s*Ops`));
  const failed = page.waitForResponse((reply) => reply.url().includes("/api/alerts") && reply.status() === 503);
  await page.keyboard.press("Escape");
  await failed;
  await page.getByRole("button", { name: opsCopy.needsAHand.views.alerts(1) }).click();
  await expect(page.getByRole("alert").filter({ hasText: opsCopy.states.failed })).toBeVisible();
  down = false;
  // Nothing stood there while they were read again.
  await page.getByRole("button", { name: opsCopy.states.retry }).click();
  await expect(page.getByText(opsCopy.states.loading).filter({ visible: true })).toBeAttached();
  letGo(undefined);
  await expect(page.getByRole("button", { name: `${opsCopy.needsAHand.done} · Stock low` })).toBeVisible();
});

// With no tab, nobody knew there were alerts they could not see.
test("keeps the Alerts tab where they were never read, with no count, until they are", async ({ page }) => {
  let down = true;
  await open(page, TASKS, undefined, {
    "GET /api/alerts": (route) => (down ? fails(503, "unavailable") : json(oneAlert(1)))(route),
  });
  const views = opsCopy.needsAHand.views;
  const tab = page.getByRole("button", { name: views.alerts(null), exact: true });
  await tab.click();
  await expect(page.getByRole("alert").filter({ hasText: opsCopy.states.failed })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  down = false;
  await page.getByRole("button", { name: opsCopy.states.retry }).click();
  await expect(page.getByRole("button", { name: views.alerts(1) })).toBeVisible();
  await expect(page.getByRole("button", { name: `${opsCopy.needsAHand.done} · Stock low` })).toBeVisible();
});

/** The board with this many open in one kind, its rows as the fixture's. */
const boardOf = (count: number) => {
  const [first] = TASKS.groups;
  return { ...TASKS, groups: first === undefined ? [] : [{ ...first, count }] };
};

for (const count of [8, 21]) {
  test(`counts no tasks on their tab until they are read, and moves nothing as ${String(count)} come`, async ({
    page,
  }) => {
    const { promise: held, resolve: letGo } = Promise.withResolvers<undefined>();
    let reads = 0;
    await page.clock.setFixedTime(TASKS_READ_ON);
    await answer(page, {
      "GET /api/alerts": json(oneAlert(1)),
      "GET /api/tasks": async (route) => {
        reads += 1;
        await held;
        await (reads === 1 ? fails(503, "unavailable") : json(boardOf(count)))(route);
      },
    });
    await page.goto("/tasks");
    const { views } = opsCopy.needsAHand;
    const title = page.getByRole("heading", { level: 1, name: opsCopy.tasks.title });
    const uncounted = page.getByRole("button", { name: views.tasks(null), exact: true });
    await expect(uncounted).toBeVisible();
    const before = await title.boundingBox();
    // The tab beside it, too, stays where it was.
    const beside = page.getByRole("button", { name: views.alerts(1) });
    const left = (await beside.boundingBox())?.x ?? 0;
    letGo(undefined);
    const retry = page.getByRole("button", { name: opsCopy.states.retry }).filter({ visible: true });
    await expect(retry).toBeVisible();
    await expect(uncounted).toBeVisible();
    await retry.click();
    await expect(page.getByRole("button", { name: views.tasks(count), exact: true })).toBeVisible();
    expect(await title.boundingBox()).toEqual(before);
    expect((await beside.boundingBox())?.x).toBeCloseTo(left, 0);
  });
}

// "It is not / invoiced" reads as invoiced to an eye that has the second line first.
test("ends no line of an alert on no or not, at a phone's width or a laptop's", async ({ page }) => {
  const visit = "b1f78e74-4c55-4fac-b8b1-eff9ebbb6af6";
  const alerts = [
    ALERT_WORDS.invoice_undecided({ visit }),
    ALERT_WORDS.fit_undone({ visit }),
    ALERT_WORDS.payout_fee_unread({ payout: "setl_TnFaWt08eJm3cD", amount: 450_000, why: "no report" }),
    ALERT_WORDS.payment_link_failed({ visit, times: 3, reason: "Razorpay did not answer" }),
  ].map((message, index) => ({
    id: `97000000-0000-4000-8000-00000000001${String(index)}`,
    kind: "fit_undone",
    message,
    link: null,
    about: null,
    count: 1,
    told_at: "2027-09-20T06:00:00.000Z",
    last_seen_at: "2027-09-20T06:00:00.000Z",
    send_again: false,
    unanswered: false,
  }));
  await open(page, TASKS, { count: alerts.length, alerts });
  await page.getByRole("button", { name: opsCopy.needsAHand.views.alerts(alerts.length) }).click();
  const list = page.getByRole("region", { name: opsCopy.needsAHand.title });
  await expect(list.getByRole("listitem")).toHaveCount(alerts.length);
  for (const details of await list.getByText(opsCopy.needsAHand.details, { exact: true }).all()) await details.click();

  for (const width of [360, 390, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const parted = await list.evaluate((region) => {
      const found: string[] = [];
      const texts = document.createTreeWalker(region, NodeFilter.SHOW_TEXT);
      const topAt = (node: Node, at: number) => {
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + 1);
        return Math.round(range.getBoundingClientRect().top);
      };
      while (texts.nextNode()) {
        const node = texts.currentNode;
        const words = node.textContent ?? "";
        for (const { index, 0: said } of words.matchAll(/\b(?:no|not)\s\S+/gi)) {
          if (topAt(node, index) !== topAt(node, index + said.search(/\s/) + 1)) found.push(said);
        }
      }
      return found;
    });
    expect(parted, `at ${String(width)} px`).toEqual([]);
  }
});

test("meets WCAG 2.2 AA with a list, and with none", async ({ page }) => {
  await open(page);
  expect(await axeViolations(page)).toEqual([]);

  await open(page, {
    overdue: 0,
    truncated: false,
    low_stock_places: 0,
    stock_to_send: 0,
    snoozed: [],
    lapsed: 0,
    staff: [],
    groups: [],
  });
  expect(await axeViolations(page)).toEqual([]);
});

// Five months on, the board held 168 tasks, every one overdue, the oldest from months before.
test("says how many tasks lapsed off the board, and shows them when asked", async ({ page }) => {
  await open(page, {
    overdue: 0,
    truncated: false,
    low_stock_places: 0,
    stock_to_send: 0,
    snoozed: [],
    lapsed: 3,
    staff: [],
    groups: [],
  });
  await expect(page.getByText(opsCopy.tasks.lapsed(3))).toBeVisible();
  const asked = page.waitForRequest((request) => request.url().includes("/api/tasks?lapsed=include"));
  await page.getByRole("button", { name: opsCopy.tasks.showLapsed }).click();
  await asked;
  await expect(page.getByRole("button", { name: opsCopy.tasks.hideLapsed })).toBeVisible();
});
