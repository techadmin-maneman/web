// Operations · a call logged from the head of a client's page (docs/decisions/0434-task-exits.md): what came of it, a
// note, and, once they were spoken to, the open call tasks it dealt with, closed with it.

import type { Page } from "@playwright/test";
import { clients, tasks as taskCopy } from "../../apps/ops/src/content.ts";
import { leads } from "../../apps/ops/src/content/leads.ts";
import { shell } from "../../apps/ops/src/content/shell.ts";
import { states } from "../../packages/ui/words.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { expectMarkedChoices } from "./choice-marks.ts";
import { openClient, openTasks, READ_RECORD, READ_TIMELINE } from "./clients-fixtures.ts";
import { CLIENT, empty, fails, json, keeping, LISTED_WHOLE, RECORD, type Answers, type OpsReply } from "./fixtures.ts";
import { allBut } from "./fixtures/whoami.ts";
import { expectSending, heldBack } from "./form-drawer.ts";
import { pressTwice } from "./twice.ts";

const words = clients.logCall;
const copy = leads.log;
const LOG = "POST /api/clients/{id}/calls";

type Board = OpsReply<"/api/tasks">;
type Group = Board["groups"][number];

const RECALL = {
  group: "recall_call",
  count: 1,
  ...LISTED_WHOLE,
  closable: false,
  snoozable: true,
  tasks: [
    {
      id: "95000000-0000-4000-8000-000000000001",
      person: { id: CLIENT.id, name: CLIENT.name },
      facts: { group: "recall_call", piece_codes: ["MM-STD-4417-C"] },
      detail: "MM-STD-4417-C",
      since: "2027-09-20T06:00:00.000Z",
      due: "2027-09-22T06:00:00.000Z",
      owner: null,
    },
  ],
} satisfies Group;

const AT_RISK = {
  group: "at_risk_client",
  count: 1,
  ...LISTED_WHOLE,
  closable: true,
  snoozable: true,
  tasks: [
    {
      id: CLIENT.id,
      person: { id: CLIENT.id, name: CLIENT.name },
      facts: { group: "at_risk_client", last_visit_at: "2027-08-01T05:00:00.000Z", due_on: "2027-09-01" },
      detail: null,
      since: "2027-09-15T06:00:00.000Z",
      due: "2027-09-23T06:00:00.000Z",
      owner: null,
    },
  ],
} satisfies Group;

const boardOf = (...groups: Group[]): Board => ({
  overdue: 0,
  truncated: false,
  low_stock_places: 0,
  stock_to_send: 0,
  snoozed: [],
  lapsed: 0,
  staff: [],
  groups,
});

const LOGGED = {
  lines: [
    {
      ...{
        id: "k-9",
        at: "2027-09-22T05:00:00.000Z",
        by: { side: "staff", name: "neha@maneman.test" },
        kind: "contact",
      },
      ...{ way: "call", outcome: "spoke", text: "Will come in on Saturday." },
    },
  ],
};

const drawerOf = (page: Page) => page.getByRole("dialog", { name: words.title(CLIENT.name), exact: true });
const openButton = (page: Page) => page.getByRole("button", { name: words.open, exact: true });

async function openDrawer(page: Page, over: Answers) {
  await openClient(page, `/clients/${CLIENT.id}`, over);
  await openButton(page).click();
  const drawer = drawerOf(page);
  await expect(drawer).toBeVisible();
  return drawer;
}

test("closes the tasks ticked with the call, and reads Open tasks and the Timeline again", async ({ page }) => {
  const board = keeping(boardOf(RECALL, AT_RISK));
  const timeline = keeping({ lines: [] });
  const sent: unknown[] = [];
  const saved = board.to(boardOf(AT_RISK), timeline.to(LOGGED, empty()));
  // The menu's Tasks, read out with how many wait.
  const inMenu = (count: number) => page.getByRole("link", { name: shell.waiting(shell.nav.tasks, count, false) });
  const drawer = await openDrawer(page, {
    "GET /api/tasks": board.read,
    [READ_TIMELINE]: timeline.read,
    [LOG]: (route) => {
      sent.push(route.request().postDataJSON());
      return saved(route);
    },
  });
  const save = drawer.getByRole("button", { name: copy.save, exact: true });
  await save.click();
  await expect(drawer.getByRole("radio").first()).toBeFocused();
  expect(sent).toEqual([]);
  await expect(drawer.getByRole("checkbox")).toHaveCount(0);

  const outcomes = drawer.getByRole("group", { name: copy.what });
  const every = await outcomes.getByRole("radio").count();
  await expectMarkedChoices(outcomes, every, true);
  await drawer.getByRole("radio", { name: copy.outcomes.spoke }).check();
  await expectMarkedChoices(outcomes, every, false);
  const ticks = drawer.getByRole("group", { name: words.closes }).getByRole("checkbox");
  await expect(ticks).toHaveCount(2);
  // Several: whoever called says which it dealt with.
  for (const tick of await ticks.all()) await expect(tick).not.toBeChecked();
  expect(await axeViolations(page)).toEqual([]);

  await drawer.getByRole("checkbox", { name: taskCopy.groups.recall_call }).check();
  await drawer.getByLabel(copy.note, { exact: true }).fill("Will come in on Saturday.");
  await save.click();

  await expect(drawer).toHaveCount(0);
  await expect(page.getByText(words.saved, { exact: true })).toBeVisible();
  expect(sent).toEqual([
    {
      outcome: "spoke",
      note: "Will come in on Saturday.",
      tasks: [{ group: "recall_call", id: RECALL.tasks[0]?.id }],
    },
  ]);
  await expect(inMenu(1)).toBeVisible();
  await expect(openTasks(page).getByRole("listitem")).toHaveCount(1);
  await expect(openTasks(page)).not.toContainText(taskCopy.groups.recall_call);
  await expect(page.getByText("Will come in on Saturday.")).toBeVisible();
});

test("ticks a client's only open call task, and lets it be left open", async ({ page }) => {
  const sent: unknown[] = [];
  const drawer = await openDrawer(page, {
    "GET /api/tasks": json(boardOf(RECALL)),
    [LOG]: (route) => {
      sent.push(route.request().postDataJSON());
      return empty()(route);
    },
  });
  await drawer.getByRole("radio", { name: copy.outcomes.spoke }).check();
  const tick = drawer.getByRole("checkbox", { name: taskCopy.groups.recall_call });
  await expect(tick).toBeChecked();
  await tick.uncheck();
  await drawer.getByRole("button", { name: copy.save, exact: true }).click();
  await expect(drawer).toHaveCount(0);
  expect(sent).toEqual([{ outcome: "spoke", tasks: [] }]);
});

for (const outcome of ["no_answer", "wrong"] as const) {
  test(`closes nothing on a call that did not reach them: ${outcome}`, async ({ page }) => {
    const sent: unknown[] = [];
    const drawer = await openDrawer(page, {
      "GET /api/tasks": json(boardOf(RECALL)),
      [LOG]: (route) => {
        sent.push(route.request().postDataJSON());
        return empty()(route);
      },
    });
    // Spoken to first, then put right: the tick goes with the answer it was for.
    await drawer.getByRole("radio", { name: copy.outcomes.spoke }).check();
    await expect(drawer.getByRole("checkbox")).toHaveCount(1);
    await drawer.getByRole("radio", { name: copy.outcomes[outcome] }).check();
    await expect(drawer.getByRole("checkbox")).toHaveCount(0);
    await drawer.getByRole("button", { name: copy.save, exact: true }).click();
    await expect(drawer).toHaveCount(0);
    expect(sent).toEqual([{ outcome, tasks: [] }]);
  });
}

test("asks only what came of the call while no call task is open", async ({ page }) => {
  const drawer = await openDrawer(page, { "GET /api/tasks": json(boardOf()) });
  await drawer.getByRole("radio", { name: copy.outcomes.spoke }).check();
  await expect(drawer.getByRole("button", { name: copy.save, exact: true })).toBeEnabled();
  await expect(drawer.getByRole("checkbox")).toHaveCount(0);
  await expect(drawer.getByText(words.closes, { exact: true })).toHaveCount(0);
});

test("holds the drawer while it sends, says a refusal in it, and sends again", async ({ page }) => {
  const first = heldBack(fails(403, "not_permitted"));
  let tries = 0;
  const drawer = await openDrawer(page, {
    "GET /api/tasks": json(boardOf(RECALL)),
    [LOG]: (route) => {
      tries += 1;
      return tries === 1 ? first.reply(route) : empty()(route);
    },
  });
  await drawer.getByRole("radio", { name: copy.outcomes.spoke }).check();
  await drawer.getByLabel(copy.note, { exact: true }).fill("Call back at six.");
  await pressTwice(drawer.getByRole("button", { name: copy.save, exact: true }));
  await expectSending(drawer);
  first.release();
  await expect(drawer.getByText(copy.errors.not_permitted, { exact: true })).toBeVisible();
  expect(tries).toBe(1);
  await expect(drawer.getByLabel(copy.note, { exact: true })).toHaveValue("Call back at six.");
  await drawer.getByRole("button", { name: copy.save, exact: true }).click();
  await expect(drawer).toHaveCount(0);
  await expect(page.getByText(words.saved, { exact: true })).toBeVisible();
});

test("says the tasks are loading where they will stand, once they were spoken to", async ({ page }) => {
  const board = heldBack(json(boardOf(RECALL)));
  const drawer = await openDrawer(page, { "GET /api/tasks": board.reply });
  const loading = drawer.getByText(states.loading, { exact: true });
  await expect(drawer.getByRole("radio", { name: copy.outcomes.spoke })).toBeVisible();
  await expect(loading).toHaveCount(0);
  await drawer.getByRole("radio", { name: copy.outcomes.spoke }).check();
  await expect(loading).toHaveCount(1);
  board.release();
  await expect(drawer.getByRole("checkbox", { name: taskCopy.groups.recall_call })).toBeChecked();
  await expect(loading).toHaveCount(0);
});

test("offers the tasks again when they fail to load", async ({ page }) => {
  let down = true;
  const drawer = await openDrawer(page, {
    "GET /api/tasks": (route) => (down ? fails(500, "internal_error") : json(boardOf(RECALL)))(route),
  });
  await drawer.getByRole("radio", { name: copy.outcomes.spoke }).check();
  const again = drawer.getByRole("button", { name: states.retry, exact: true });
  await expect(again).toBeVisible();
  down = false;
  await again.click();
  await expect(drawer.getByRole("checkbox", { name: taskCopy.groups.recall_call })).toBeChecked();
});

test("shows no Log a call on a lead's page, whose contacts are logged on Follow-up", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}`, { [READ_RECORD]: json({ ...RECORD, is_lead: true }) });
  await expect(page.getByRole("heading", { name: CLIENT.name, exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Follow-up/u })).toBeVisible();
  await expect(openButton(page)).toHaveCount(0);
});

test("shows no Log a call to one who may not log it", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}`, {
    "GET /api/whoami": allBut((call) => call === LOG),
    "GET /api/tasks": json(boardOf(RECALL)),
  });
  await expect(page.getByRole("heading", { name: CLIENT.name, exact: true })).toBeVisible();
  await expect(openTasks(page).getByRole("listitem")).toHaveCount(1);
  await expect(openButton(page)).toHaveCount(0);
});
