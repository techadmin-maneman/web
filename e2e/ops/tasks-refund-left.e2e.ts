// A refund that failed, some of it sent since: its task says what is left, and Finance close it with why
// (docs/decisions/0434-task-exits.md). Every name and amount here is made up.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { empty, fails, json, type OpsReply, TASKS } from "./fixtures.ts";
import { rolesOf } from "./fixtures/whoami.ts";
import { CLOSABLE, closing, keptBoard, kindsListed, list, open, row } from "./tasks-fixtures.ts";
import { yesTo } from "./question.ts";
import { needsAHand, tasks } from "../../apps/ops/src/content.ts";
import { tables } from "../../packages/ui/words.ts";
import { rupees } from "../../packages/web-kit/money.ts";

type Board = OpsReply<"/api/tasks">;
type Task = Board["groups"][number]["tasks"][number];

const ID = "96000000-0000-4000-8000-000000000041";
const CLOSE = `POST /api/tasks/payment_to_refund/${ID}/close` as const;
const SUBJECT = "Manoj Iyer";
const copy = tasks.close.refundLeft;
const LINE = tasks.subs.refundLeft(rupees(200_000), rupees(500_000), "pay_Q2fail");

const LEFT = {
  group: "payment_to_refund",
  why: "refund_failed",
  amount: 200_000,
  payment: "pay_Q2fail",
  failed: { amount: 500_000, at: "2027-09-16T07:30:00.000Z" },
  sent: { amount: 300_000, at: "2027-09-20T07:30:00.000Z" },
} as const satisfies Task["facts"];

/** The board with the refund's task before its others. */
const boardOf = (facts: Task["facts"]): Board => ({
  ...TASKS,
  overdue: TASKS.overdue + 1,
  groups: [
    {
      group: "payment_to_refund",
      count: 1,
      ...CLOSABLE,
      tasks: [
        {
          id: ID,
          person: { id: "22000000-0000-4000-8000-000000000030", name: SUBJECT },
          facts,
          detail: null,
          since: "2027-09-16T07:30:00.000Z",
          due: "2027-09-17T07:30:00.000Z",
          owner: null,
        },
      ],
    },
    ...TASKS.groups,
  ],
});

const PHONE = { width: 390, height: 844 };

/** The task's own drawer, opened from its line in the list. */
async function openTask(page: Page, line: string) {
  await list(page).getByRole("button", { name: line }).click();
  const drawer = page.getByRole("dialog", { name: SUBJECT });
  await expect(drawer).toBeVisible();
  return drawer;
}

/** The drawer it closes in, opened over its own. */
async function openClose(page: Page) {
  const drawer = await openTask(page, LINE);
  await drawer.getByRole("button", { name: `${copy.open} · ${SUBJECT}` }).click();
  await expect(closing(page)).toBeVisible();
  return closing(page);
}

/** The question's button, once it is to be closed. */
const leaves = (page: Page) => yesTo(page, { title: `${copy.yes}?`, yes: copy.yes });

const submit = (page: Page) => closing(page).getByRole("button", { name: tasks.close.confirm });

// Money owed back that no refund reached waited nowhere.
test("lists each payment to refund, why, and what is owed back, and leads to the client’s payments", async ({
  page,
}) => {
  const task = (id: string, name: string, detail: string, facts: Task["facts"]) => ({
    id,
    person: { id: "22000000-0000-4000-8000-000000000030", name },
    facts,
    detail,
    since: "2027-09-20T07:30:00.000Z",
    due: "2027-09-21T07:30:00.000Z",
    owner: null,
  });
  await open(page, {
    overdue: 0,
    truncated: false,
    low_stock_places: 0,
    stock_to_send: 0,
    snoozed: [],
    lapsed: 0,
    staff: [],
    groups: [
      {
        group: "payment_to_refund",
        count: 3,
        ...CLOSABLE,
        tasks: [
          task("96000000-0000-4000-8000-000000000031", "Nikhil Suri", "let_go 200000 pay_Q1late", {
            group: "payment_to_refund",
            why: "let_go",
            amount: 200000,
            payment: "pay_Q1late",
            failed: null,
            sent: null,
          }),
          task("96000000-0000-4000-8000-000000000032", "Manoj Iyer", "refund_failed 3540000 pay_Q2fail", {
            group: "payment_to_refund",
            why: "refund_failed",
            amount: 3540000,
            payment: "pay_Q2fail",
            failed: { amount: 3540000, at: "2027-09-16T07:30:00.000Z" },
            sent: null,
          }),
          task("96000000-0000-4000-8000-000000000033", "Rohit Malhotra", "not_fitted 2100000 pay_Q3fit", {
            group: "payment_to_refund",
            why: "not_fitted",
            amount: 2100000,
            payment: "pay_Q3fit",
            failed: null,
            sent: null,
          }),
        ],
      },
    ],
  });
  await expect.poll(() => kindsListed(page)).toEqual([tasks.groups.payment_to_refund].sort());
  await expect(row(page, "Nikhil Suri")).toContainText("Rs. 2,000 to refund on pay_Q1late · refund refused");
  await expect(row(page, "Manoj Iyer")).toContainText("Rs. 35,400 to refund on pay_Q2fail · refund failed");
  // A fit paid for before it started, then booked for another day (ADR 0358).
  await expect(row(page, "Rohit Malhotra")).toContainText("Rs. 21,000 to refund on pay_Q3fit · not fitted");
  await expect(row(page, "Manoj Iyer").getByRole("link", { name: "Manoj Iyer", exact: true })).toHaveAttribute(
    "href",
    "/clients/22000000-0000-4000-8000-000000000030/payments",
  );
  // Each has a sum of its own left, so none closes with others.
  await page.getByRole("checkbox", { name: tables.chooseAll }).check();
  const bar = page.getByRole("group", { name: tables.chosen(3) });
  await expect(bar).toBeVisible();
  await expect(bar.getByRole("button", { name: copy.open, exact: true })).toHaveCount(0);
});

for (const phone of [false, true]) {
  test(`says what failed, what was sent since and what is left${phone ? ", on a phone" : ""}`, async ({ page }) => {
    if (phone) await page.setViewportSize(PHONE);
    await open(page, boardOf(LEFT));
    const drawer = await openTask(page, LINE);
    for (const [term, details] of [
      [tasks.about.refundFailed, `${rupees(500_000)}, Thu 16 Sep`],
      [tasks.about.sentSince, `${rupees(300_000)}, Mon 20 Sep`],
      [tasks.about.leftToSend, rupees(200_000)],
    ] as const) {
      await expect(drawer.getByRole("term").filter({ hasText: term })).toBeVisible();
      await expect(drawer.getByRole("definition").filter({ hasText: details }).first()).toBeVisible();
    }
    expect(await axeViolations(page)).toEqual([]);
  });

  test(`closes it as agreed for less, and it leaves the list${phone ? ", on a phone" : ""}`, async ({ page }) => {
    if (phone) await page.setViewportSize(PHONE);
    const board = keptBoard(boardOf(LEFT));
    const sent: unknown[] = [];
    const { promise: held, resolve: letGo } = Promise.withResolvers<undefined>();
    await open(page, boardOf(LEFT), undefined, {
      "GET /api/tasks": board.read,
      [CLOSE]: async (route) => {
        sent.push(route.request().postDataJSON());
        await held;
        await board.gone(empty())(route);
      },
    });
    const drawer = await openClose(page);
    await expect(drawer).toContainText(tasks.formSub(SUBJECT, tasks.notSent(rupees(200_000))));
    await submit(page).click();
    await expect(drawer.getByLabel(copy.label, { exact: true })).toBeFocused();
    expect(sent).toEqual([]);
    expect(await axeViolations(page)).toEqual([]);
    await drawer.getByLabel(copy.label, { exact: true }).selectOption(copy.agreed);
    await submit(page).click();
    expect(sent).toEqual([]);
    await leaves(page).click();
    // While it is sent, nothing in the form can be changed or sent again.
    const sending = drawer.locator('button[aria-busy="true"]');
    await sending.click();
    await expect(drawer.locator("[inert]").getByLabel(copy.label, { exact: true })).toHaveCount(1);
    letGo(undefined);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(list(page).getByRole("button", { name: LINE })).toHaveCount(0);
    expect(sent).toEqual([{ reason: copy.agreed, left: 200_000 }]);
  });
}

test("asks for Finance’s own words for any other reason", async ({ page }) => {
  const sent: unknown[] = [];
  const board = keptBoard(boardOf(LEFT));
  await open(page, boardOf(LEFT), undefined, {
    "GET /api/tasks": board.read,
    [CLOSE]: async (route) => {
      sent.push(route.request().postDataJSON());
      await board.gone()(route);
    },
  });
  const drawer = await openClose(page);
  await expect(drawer.getByRole("textbox")).toHaveCount(0);
  await drawer.getByLabel(copy.label, { exact: true }).selectOption({ label: copy.other });
  await submit(page).click();
  await expect(drawer.getByLabel(copy.ownWords)).toBeFocused();
  expect(sent).toEqual([]);
  await drawer.getByLabel(copy.ownWords).fill("Kept for the next visit.");
  expect(await axeViolations(page)).toEqual([]);
  await submit(page).click();
  await leaves(page).click();
  await expect.poll(() => sent).toEqual([{ reason: "Kept for the next visit.", left: 200_000 }]);
});

test("keeps the drawer and what was chosen where it could not be closed", async ({ page }) => {
  await open(page, boardOf(LEFT), undefined, { [CLOSE]: fails(503, "unavailable") });
  const drawer = await openClose(page);
  await drawer.getByLabel(copy.label, { exact: true }).selectOption(copy.agreed);
  await submit(page).click();
  await leaves(page).click();
  await expect(drawer.getByText(copy.errors.unknown)).toBeVisible();
  await expect(drawer.getByLabel(copy.label, { exact: true })).toHaveValue(copy.agreed);
  await expect(leaves(page)).toBeEnabled();
});

// Another part sent since the task was read: it is still listed, at the sum now left.
const LESS = { ...LEFT, amount: 100_000, sent: { amount: 400_000, at: "2027-09-21T07:30:00.000Z" } } as const;
const LESS_LINE = tasks.subs.refundLeft(rupees(100_000), rupees(500_000), "pay_Q2fail");

for (const { status, code, what, then, stays } of [
  { status: 404, code: "not_found", what: "it was refunded or closed", then: TASKS, stays: 0 },
  { status: 409, code: "terms_changed", what: "what is left changed", then: boardOf(LESS), stays: 1 },
] as const) {
  test(`goes back to the list, saying so, where ${what} meanwhile`, async ({ page }) => {
    let changed = false;
    await open(page, boardOf(LEFT), undefined, {
      "GET /api/tasks": (route) => json(changed ? then : boardOf(LEFT))(route),
      [CLOSE]: (route) => {
        changed = true;
        return fails(status, code)(route);
      },
    });
    const drawer = await openClose(page);
    await drawer.getByLabel(copy.label, { exact: true }).selectOption(copy.agreed);
    await submit(page).click();
    await leaves(page).click();
    await expect(page.getByRole("main").getByText(copy.errors[code])).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(list(page).getByRole("button", { name: LINE })).toHaveCount(0);
    await expect(list(page).getByRole("button", { name: LESS_LINE })).toHaveCount(stays);
  });
}

test("offers no Close while nothing was sent since it failed", async ({ page }) => {
  await open(page, boardOf({ ...LEFT, amount: 500_000, sent: null }));
  const drawer = await openTask(page, tasks.subs.payment_to_refund(rupees(500_000), "pay_Q2fail", "refund_failed"));
  await expect(drawer.getByRole("button", { name: `${tasks.owner.give} · ${SUBJECT}` })).toBeVisible();
  await expect(drawer.getByRole("button", { name: `${copy.open} · ${SUBJECT}` })).toHaveCount(0);
  await expect(drawer.getByText(tasks.about.leftToSend)).toHaveCount(0);
});

test("shows one who may only look the sums, and nothing to press", async ({ page }) => {
  await open(page, boardOf(LEFT), undefined, {
    "GET /api/whoami": json({
      signed_in_as: "ops@localhost",
      sign_out: null,
      staff: {
        enforced: true,
        listed: true,
        roles: rolesOf([{ department: "finance", level: "view", geography: "national", place: null }]),
        may_call: ["GET /api/tasks", "GET /api/alerts"],
      },
      cities: ["Gurgaon"],
      every_city: true,
    }),
  });
  const drawer = await openTask(page, LINE);
  await expect(drawer.getByText(tasks.about.leftToSend)).toBeVisible();
  // Its own way out is the only button.
  await expect(drawer.getByRole("button")).toHaveCount(1);
});

for (const { level, closes } of [
  { level: "act", closes: 0 },
  { level: "manage", closes: 1 },
] as const) {
  test(`${closes === 1 ? "offers" : "does not offer"} Close to one with ${level} on Money`, async ({ page }) => {
    await open(page, boardOf(LEFT), undefined, {
      "GET /api/whoami": json({
        signed_in_as: "ops@localhost",
        sign_out: null,
        staff: {
          enforced: true,
          listed: true,
          roles: rolesOf([{ department: "finance", level, geography: "national", place: null }]),
          may_call: ["GET /api/tasks", "GET /api/alerts", "POST /api/tasks/{group}/{id}/close"],
        },
        cities: ["Gurgaon"],
        every_city: true,
      }),
    });
    const drawer = await openTask(page, LINE);
    await expect(drawer.getByRole("button", { name: `${tasks.owner.give} · ${SUBJECT}` })).toBeVisible();
    await expect(drawer.getByRole("button", { name: `${copy.open} · ${SUBJECT}` })).toHaveCount(closes);
  });
}

test("shows on Done that it was closed, and why", async ({ page }) => {
  await open(page, TASKS, undefined, {
    "GET /api/tasks/done": json({
      tasks: [
        {
          id: ID,
          group: "payment_to_refund",
          person: { id: "22000000-0000-4000-8000-000000000030", name: SUBJECT },
          erased: false,
          detail: null,
          how: "closed",
          reason: copy.agreed,
          by: { kind: "staff", email: "asha.rao@maneman.test" },
          opened_at: "2027-09-16T07:30:00.000Z",
          closed_at: "2027-09-22T04:10:00.000Z",
          due: "2027-09-17T07:30:00.000Z",
        },
      ],
      truncated: false,
      groups: ["payment_to_refund"],
      staff: ["asha.rao@maneman.test"],
    }),
  });
  await page.getByRole("tab", { name: needsAHand.views.done, exact: true }).click();
  const closed = page.getByRole("region", { name: tasks.done.title }).getByRole("row").filter({ hasText: SUBJECT });
  await expect(closed).toContainText(tasks.done.closed(copy.agreed));
  await expect(closed).toContainText("Asha Rao");
});
