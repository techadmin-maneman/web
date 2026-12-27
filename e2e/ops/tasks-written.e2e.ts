// Tasks written by hand on Tasks (docs/decisions/0302-tasks-written-by-hand.md): New task in the page's head opens the
// panel a task is written in, for a department, about a client found by name, due when chosen, and whose it is; a
// written task on the board is marked done from its row. Every name and number here is made up.

import { expectBoxRooms } from "../box-rooms.ts";
import type { Page, Request, Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { fails, json, TASKS, type OpsReply, LISTED_WHOLE } from "./fixtures.ts";
import { detail, keptBoard, open, row } from "./tasks-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { rolesOf } from "./fixtures/whoami.ts";
import { keptWhole } from "../../packages/web-kit/kept-whole.ts";
import { TIMES } from "../../packages/ui/date-words.ts";

const copy = opsCopy.tasks.write;
const WRITTEN = "aa000000-0000-4000-8000-000000000001";
const ROHIT = { id: "22000000-0000-4000-8000-000000000007", name: "Rohit Malhotra", mobile: "+91 98100 04417" };

const FOUND = {
  clients: [
    {
      ...ROHIT,
      stage: "active",
      next_visit: null,
      under_way: false,
      not_a_client: false,
      in_clients: true,
      second_number: null,
      city: "Gurgaon",
      same_address: false,
    },
  ],
  more: false,
} satisfies OpsReply<"/api/clients/find", "post">;

/** The board with one task written by hand for Customer Care. */
const WITH_WRITTEN = {
  ...TASKS,
  groups: [
    ...TASKS.groups,
    {
      group: "staff_task_customer_care",
      count: 1,
      ...LISTED_WHOLE,
      closable: false,
      snoozable: true,
      tasks: [
        {
          id: WRITTEN,
          person: { id: ROHIT.id, name: ROHIT.name },
          detail: "Call back about the evening slot",
          facts: { group: "staff_task_customer_care" },
          since: "2027-09-20T11:30:00.000Z",
          due: "2027-09-20T11:30:00.000Z",
          owner: null,
        },
      ],
    },
  ],
} satisfies OpsReply<"/api/tasks">;

/** The written task's panel, which its client heads and its words follow. */
async function writtenPanel(page: Page) {
  await detail(page, "Call back about the evening slot");
  const panel = page.getByRole("dialog", { name: ROHIT.name });
  await expect(panel).toContainText("Call back about the evening slot");
  return panel;
}

test("brings into view that the client chosen was refused, and says it at Change", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await open(page, TASKS, undefined, {
    "POST /api/clients/find": json(FOUND),
    "POST /api/tasks": fails(400, "invalid_request", ["client"]),
  });
  await page.getByRole("button", { name: copy.open }).click();
  const panel = page.getByRole("dialog", { name: copy.title });
  await panel.getByLabel(copy.what, { exact: true }).fill("Call back about the evening slot");
  await panel.getByLabel(copy.client, { exact: true }).fill("Rohit");
  await panel.getByRole("button", { name: ROHIT.name }).click();
  await panel.getByLabel(copy.time, { exact: true }).scrollIntoViewIfNeeded();
  const refused = panel.getByRole("alert").filter({ hasText: copy.errors.client });
  await panel.getByRole("button", { name: copy.add }).click();
  await expect(refused).toBeInViewport();
  await expect(panel.getByRole("button", { name: copy.change })).toHaveAccessibleDescription(copy.errors.client);
  expect(await axeViolations(page)).toEqual([]);
});

test("writes a task for a department about a client found by name, due when chosen, and says it was added", async ({
  page,
}) => {
  const written: Request[] = [];
  await open(page, TASKS, undefined, {
    "POST /api/clients/find": json(FOUND),
    "POST /api/tasks": (route) => {
      written.push(route.request());
      return json({ id: WRITTEN }, 201)(route);
    },
  });
  await page.getByRole("button", { name: copy.open }).click();
  const panel = page.getByRole("dialog", { name: copy.title });
  await panel.getByLabel(copy.what, { exact: true }).fill("Call back about the evening slot");
  await panel.getByLabel(copy.department, { exact: true }).selectOption("customer_care");
  await panel.getByLabel(copy.client, { exact: true }).fill("Rohit");
  await panel.getByRole("button", { name: ROHIT.name }).click();
  await expect(panel).toContainText(copy.chosen(ROHIT.name, ROHIT.mobile));
  await panel.getByLabel(copy.day, { exact: true }).fill("2027-09-21");
  await panel.getByLabel(copy.time, { exact: true }).fill("17:00");
  expect(await axeViolations(page)).toEqual([]);
  await panel.getByRole("button", { name: copy.add }).click();

  await expect(page.getByText(copy.added)).toBeVisible();
  await expect(panel).toHaveCount(0);
  expect(written.map((request) => request.postDataJSON() as unknown)).toEqual([
    {
      what: "Call back about the evening slot",
      department: "customer_care",
      client: ROHIT.id,
      city: null,
      due: "2027-09-21T11:30:00.000Z",
      owner: null,
    },
  ]);
});

test("sends no task while its time cannot be read, and says so on Enter and on Add", async ({ page }) => {
  const written: Request[] = [];
  await open(page, TASKS, undefined, {
    "POST /api/tasks": (route) => {
      written.push(route.request());
      return json({ id: WRITTEN }, 201)(route);
    },
  });
  await page.getByRole("button", { name: copy.open }).click();
  const panel = page.getByRole("dialog", { name: copy.title });
  await panel.getByLabel(copy.what, { exact: true }).fill("Call back about the evening slot");
  const time = panel.getByLabel(copy.time, { exact: true });
  await time.fill("9:3");
  await time.press("Enter");
  await expect(panel.getByRole("alert")).toHaveText(keptWhole(TIMES.unread));
  await panel.getByRole("button", { name: copy.add }).click();
  await expect(panel.getByRole("alert")).toHaveText(keptWhole(TIMES.unread));
  await expect(time).toBeFocused();
  expect(written).toEqual([]);
  await time.fill("9:30");
  await time.press("Enter");
  await expect(panel).toHaveCount(0);
  expect(written).toHaveLength(1);
});

test("shows every working hour without a scroll, beside the box, and the whole day's when asked", async ({ page }) => {
  await open(page, TASKS);
  await page.getByRole("button", { name: copy.open }).click();
  const time = page.getByRole("dialog", { name: copy.title }).getByLabel(copy.time, { exact: true });
  await time.click();
  const grid = page.getByRole("grid", { name: TIMES.times });
  for (const end of ["7:00 am", "8:45 pm"])
    await expect(grid.getByRole("gridcell", { name: end, exact: true })).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: TIMES.more }).click();
  for (const end of ["12:00 am", "11:45 pm"])
    await expect(grid.getByRole("gridcell", { name: end, exact: true })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: TIMES.fewer })).toBeInViewport({ ratio: 1 });
  await expect(time).toBeFocused();
  // Into what stands beneath the grid by Tab, and back to the box once Now is taken.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: new RegExp(`^${TIMES.now} `) })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(grid).toHaveCount(0);
  await expect(time).toBeFocused();
  await expect(time).toHaveValue(/ [ap]m$/);
  // Past a time typed, Tab leaves the grid behind.
  await time.fill("11:45");
  await expect(grid).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(grid).toHaveCount(0);
  await expect(time).toHaveValue("11:45 am");
});

test("opens the hours in a sheet on a phone, each quarter a finger's width and one beneath another", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, TASKS);
  await page.getByRole("button", { name: copy.open }).click();
  const time = page.getByRole("dialog", { name: copy.title }).getByLabel(copy.time, { exact: true });
  const sheet = page.getByRole("dialog", { name: copy.time, exact: true });
  const quarter = (name: string) => sheet.getByRole("gridcell", { name, exact: true });
  await time.click();
  const { width = 0, height = 0 } = (await quarter("10:15 am").boundingBox()) ?? {};
  expect([width, height].map(Math.round)).toEqual([44, 44]);
  // Larger text on a narrower phone: the columns still line up, and nothing runs past the edge.
  await page.setViewportSize({ width: 360, height: 844 });
  await page.evaluate(() => {
    document.documentElement.style.zoom = "1.3";
  });
  const lefts = await Promise.all(
    ["7:15 am", "12:15 pm", "1:15 pm"].map(async (each) => (await quarter(each).boundingBox())?.x),
  );
  expect(new Set(lefts).size).toBe(1);
  const last = await quarter("2:45 pm").boundingBox();
  expect((last?.x ?? 0) + (last?.width ?? 0)).toBeLessThanOrEqual(360);
  await quarter("10:15 am").click();
  await expect(sheet).toHaveCount(0);
  await expect(time).toHaveValue("10:15 am");
  await expect(time).toBeFocused();
});

test("lets no client be chosen, nor the panel be left, while the task is being added", async ({ page }) => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await open(page, TASKS, undefined, {
    "POST /api/clients/find": json(FOUND),
    "POST /api/tasks": async (route) => {
      await held;
      await json({ id: WRITTEN }, 201)(route);
    },
  });
  await page.getByRole("button", { name: copy.open }).click();
  const panel = page.getByRole("dialog", { name: copy.title });
  await panel.getByLabel(copy.what, { exact: true }).fill("Check the kit count");
  await panel.getByLabel(copy.client, { exact: true }).fill("Rohit");
  const choose = panel.getByRole("button", { name: ROHIT.name });
  await expect(choose).toBeEnabled();
  await panel.getByRole("button", { name: copy.add }).click();
  await expect(choose).toBeDisabled();
  await expect(panel.getByLabel(copy.client, { exact: true })).toBeDisabled();
  await expect(panel.getByRole("button", { name: opsCopy.CLOSE })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(panel).toBeVisible();
  release();
  await expect(panel).toHaveCount(0);
});

test("says under its box why a task was refused, and keeps the panel open", async ({ page }) => {
  await open(page, TASKS, undefined, { "POST /api/tasks": fails(400, "invalid_request", ["due"]) });
  await page.getByRole("button", { name: copy.open }).click();
  const panel = page.getByRole("dialog", { name: copy.title });
  await panel.getByLabel(copy.what, { exact: true }).fill("Check the kit count");
  await panel.getByRole("button", { name: copy.add }).click();
  await expect(panel.getByText(copy.errors.due).first()).toBeVisible();
  await expect(panel).toBeVisible();
  await expectBoxRooms(panel, 6);
});

// The box is held while the task is sent, and the browser takes the focus from one it was pressed in.
test("gives the focus to the box a task is refused for", async ({ page }) => {
  await open(page, TASKS, undefined, { "POST /api/tasks": fails(400, "invalid_request", ["due"]) });
  await page.getByRole("button", { name: copy.open }).click();
  const panel = page.getByRole("dialog", { name: copy.title });
  const what = panel.getByLabel(copy.what, { exact: true });
  await what.fill("Check the kit count");
  await what.press("Enter");
  await expect(panel.getByRole("alert")).toHaveText(copy.errors.due);
  await expect(panel.getByLabel(copy.day, { exact: true })).toBeFocused();
});

test("gives the focus back to the box Enter was pressed in, where no box is why a task was refused", async ({
  page,
}) => {
  await open(page, TASKS, undefined, { "POST /api/tasks": fails(503, "unavailable") });
  await page.getByRole("button", { name: copy.open }).click();
  const panel = page.getByRole("dialog", { name: copy.title });
  const what = panel.getByLabel(copy.what, { exact: true });
  await what.fill("Check the kit count");
  await what.press("Enter");
  await expect(panel.getByRole("alert")).toBeVisible();
  await expect(what).toBeFocused();
});

test("marks a task written by hand done from its row, which leaves the board", async ({ page }) => {
  const done: string[] = [];
  const board = keptBoard(WITH_WRITTEN);
  await open(page, WITH_WRITTEN, undefined, {
    "GET /api/tasks": board.read,
    [`POST /api/tasks/staff/${WRITTEN}/done`]: (route) => {
      done.push(route.request().url());
      return board.gone()(route);
    },
  });
  const written = row(page, "Call back about the evening slot");
  await expect(written).toContainText(opsCopy.tasks.groups.staff_task_customer_care);
  await written.getByRole("button", { name: copy.doneLabel("Call back about the evening slot") }).click();
  await expect(written).toHaveCount(0);
  expect(done).toHaveLength(1);
});

// A task snoozed until the morning (docs/decisions/0303-snoozing-a-task.md): it leaves the list, and the page says so.
test("snoozes a task from its panel until tomorrow morning, which leaves the list", async ({ page }) => {
  const [replacements] = TASKS.groups;
  const kunal = replacements?.tasks.find((task) => task.person.name === "Kunal Mehta");
  if (replacements === undefined || kunal === undefined) throw new Error("the board has no task for Kunal Mehta");
  const snoozed: string[] = [];
  const board = keptBoard(TASKS);
  await open(page, TASKS, undefined, {
    "GET /api/tasks": board.read,
    [`POST /api/tasks/${replacements.group}/${kunal.id}/snooze`]: (route: Route) => {
      snoozed.push(route.request().url());
      return board.gone(json({ until: "2027-09-21T04:30:00.000Z" }))(route);
    },
  });
  const panel = await detail(page, "Kunal Mehta");
  await panel.getByRole("button", { name: opsCopy.tasks.snooze.button }).click();
  // Until the moment the API says, in the console's words: 10:00 am on Tuesday the 21st, in India.
  await expect(page.getByText(opsCopy.tasks.snooze.done("Tue 21 Sep, 10:00 am"))).toBeVisible();
  await expect(row(page, "Kunal Mehta")).toHaveCount(0);
  expect(snoozed).toHaveLength(1);
});

test("searches for a client on Enter in its box, rather than adding the task without them", async ({ page }) => {
  const written: Request[] = [];
  await open(page, TASKS, undefined, {
    "POST /api/clients/find": json(FOUND),
    "POST /api/tasks": (route) => {
      written.push(route.request());
      return json({ id: WRITTEN }, 201)(route);
    },
  });
  await page.getByRole("button", { name: copy.open }).click();
  const panel = page.getByRole("dialog", { name: copy.title });
  await panel.getByLabel(copy.what, { exact: true }).fill("Call back about the evening slot");
  await panel.getByLabel(copy.client, { exact: true }).fill("Rohit");
  await panel.getByLabel(copy.client, { exact: true }).press("Enter");
  await expect(panel.getByRole("button", { name: ROHIT.name })).toBeVisible();
  expect(written).toEqual([]);
  // Chosen, the keyboard is on Change, which takes the place of the button pressed.
  await panel.getByRole("button", { name: ROHIT.name }).click();
  await expect(panel.getByRole("button", { name: copy.change })).toBeFocused();
});

test("reads the board again once a task is added", async ({ page }) => {
  let reads = 0;
  page.on("request", (request) => {
    if (request.method() === "GET" && new URL(request.url()).pathname === "/api/tasks") reads += 1;
  });
  await open(page, TASKS, undefined, { "POST /api/tasks": json({ id: WRITTEN }, 201) });
  const before = reads;
  await page.getByRole("button", { name: copy.open }).click();
  const panel = page.getByRole("dialog", { name: copy.title });
  await panel.getByLabel(copy.what, { exact: true }).fill("Check the kit count");
  await panel.getByRole("button", { name: copy.add }).click();
  await expect(page.getByText(copy.added)).toBeVisible();
  await expect.poll(() => reads).toBeGreaterThan(before);
});

// Someone in Finance with View alone: they may write a task, but not look clients up, nor finish or snooze Care's.
test("offers no client search, and no Mark done or Snooze, where the person's access does not reach them", async ({
  page,
}) => {
  await open(page, WITH_WRITTEN, undefined, {
    "GET /api/whoami": json({
      signed_in_as: "finance@maneman.in",
      sign_out: "/cdn-cgi/access/logout",
      cities: [],
      every_city: true,
      staff: {
        enforced: true,
        listed: true,
        roles: rolesOf([{ department: "finance", level: "view", geography: "national", place: null }]),
        may_call: ["GET /api/health", "GET /api/whoami", "GET /api/tasks", "GET /api/alerts", "POST /api/tasks"],
      },
    } satisfies OpsReply<"/api/whoami">),
  });
  const written = row(page, "Call back about the evening slot");
  await expect(written).toBeVisible();
  await expect(written.getByRole("button", { name: /^Mark done/ })).toHaveCount(0);
  const panel = await writtenPanel(page);
  await expect(panel.getByRole("button", { name: opsCopy.tasks.snooze.button })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: /^Mark done/ })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: copy.open }).click();
  const writing = page.getByRole("dialog", { name: copy.title });
  await expect(writing.getByLabel(copy.what, { exact: true })).toBeVisible();
  await expect(writing.getByLabel(copy.client, { exact: true })).toHaveCount(0);
});

/** Someone whose work reaches Gurgaon and Delhi alone, who may call what any who write tasks may, and `also`. */
const cityHead = (...also: string[]) =>
  json({
    signed_in_as: "city.head@maneman.in",
    sign_out: "/cdn-cgi/access/logout",
    cities: ["Gurgaon", "Delhi"],
    every_city: false,
    staff: {
      enforced: true,
      listed: true,
      roles: rolesOf([{ department: "operations", level: "act", geography: "city", place: "Gurgaon" }]),
      may_call: ["GET /api/health", "GET /api/whoami", "GET /api/tasks", "GET /api/alerts", "POST /api/tasks", ...also],
    },
  } satisfies OpsReply<"/api/whoami">);

// With All cities in the header, a task about nobody needs a city.
test("asks a city of a task about nobody where the person's cities are some alone, and says when it is refused", async ({
  page,
}) => {
  const written: Request[] = [];
  await open(page, TASKS, undefined, {
    "GET /api/whoami": cityHead(),
    "POST /api/tasks": (route) => {
      written.push(route.request());
      return fails(400, "invalid_request", ["city"])(route);
    },
  });
  await page.getByRole("button", { name: copy.open }).click();
  const panel = page.getByRole("dialog", { name: copy.title });
  await panel.getByLabel(copy.what, { exact: true }).fill("Count the kit at the Gurgaon store");
  const city = panel.getByLabel(copy.city, { exact: true });
  await expect(city).toBeVisible();
  await city.selectOption("Gurgaon");
  await panel.getByRole("button", { name: copy.add }).click();
  await expect(panel.getByText(copy.errors.city).first()).toBeVisible();
  expect(written.map((request) => (request.postDataJSON() as { city: string | null }).city)).toEqual(["Gurgaon"]);
});

// A client chosen takes the city's box away, and what it was refused for was said again beneath the form.
test("says no more of a city refused once the task is about a client", async ({ page }) => {
  await open(page, TASKS, undefined, {
    "GET /api/whoami": cityHead("POST /api/clients/find"),
    "POST /api/clients/find": json(FOUND),
    "POST /api/tasks": fails(400, "invalid_request", ["city"]),
  });
  await page.getByRole("button", { name: copy.open }).click();
  const panel = page.getByRole("dialog", { name: copy.title });
  await panel.getByLabel(copy.what, { exact: true }).fill("Call back about the evening slot");
  await panel.getByRole("button", { name: copy.add }).click();
  await expect(panel.getByText(copy.errors.city).first()).toBeVisible();
  await panel.getByLabel(copy.client, { exact: true }).fill("Rohit");
  await panel.getByRole("button", { name: ROHIT.name }).click();
  await expect(panel.getByLabel(copy.city, { exact: true })).toHaveCount(0);
  await expect(panel.getByText(copy.errors.city)).toHaveCount(0);
});

test("names someone marked not a client as that, not as a lead", async ({ page }) => {
  const [rohit] = FOUND.clients;
  await open(page, TASKS, undefined, {
    "POST /api/clients/find": json({ clients: [{ ...rohit, stage: "lead", not_a_client: true }], more: false }),
  });
  await page.getByRole("button", { name: copy.open }).click();
  const panel = page.getByRole("dialog", { name: copy.title });
  await panel.getByLabel(copy.client, { exact: true }).fill("Rohit");
  const found = panel.getByRole("button", { name: ROHIT.name });
  await expect(found).toContainText(opsCopy.clients.notAClient);
  await expect(found).not.toContainText(opsCopy.clients.stages.lead);
});

test("searches only once there is enough to find by, and offers another try when the search fails", async ({
  page,
}) => {
  const searched: Request[] = [];
  let up = false;
  await open(page, TASKS, undefined, {
    "POST /api/clients/find": (route) => {
      searched.push(route.request());
      return (up ? json(FOUND) : fails(503, "unavailable"))(route);
    },
  });
  await page.getByRole("button", { name: copy.open }).click();
  const panel = page.getByRole("dialog", { name: copy.title });
  const box = panel.getByLabel(copy.client, { exact: true });
  await box.fill("R");
  await box.press("Enter");
  await expect(panel).toBeVisible();
  expect(searched).toEqual([]);
  await box.fill("Rohit");
  const retry = panel.getByRole("button", { name: opsCopy.states.retry });
  await expect(retry).toBeVisible();
  up = true;
  await retry.click();
  await expect(panel.getByRole("button", { name: ROHIT.name })).toBeVisible();
});

test("names a written task about nobody as for no client, in its row and its panel", async ({ page }) => {
  const [written] = WITH_WRITTEN.groups.at(-1)?.tasks ?? [];
  if (written === undefined) throw new Error("the board has no written task");
  const nobody = {
    ...WITH_WRITTEN,
    groups: [...TASKS.groups, { ...WITH_WRITTEN.groups.at(-1), tasks: [{ ...written, person: null }] }],
  } as unknown as OpsReply<"/api/tasks">;
  await open(page, nobody);
  await expect(row(page, "Call back about the evening slot")).toContainText(copy.noClient);
  await detail(page, "Call back about the evening slot");
  await expect(page.getByRole("dialog", { name: copy.noClient })).toBeVisible();
});

test("says why a written task could not be snoozed, and that one done or gone meanwhile is so", async ({ page }) => {
  await open(page, WITH_WRITTEN, undefined, {
    [`POST /api/tasks/staff/${WRITTEN}/done`]: fails(404, "not_found"),
    [`POST /api/tasks/staff_task_customer_care/${WRITTEN}/snooze`]: fails(403, "not_permitted"),
  });
  const panel = await writtenPanel(page);
  await panel.getByRole("button", { name: opsCopy.tasks.snooze.button }).click();
  await expect(panel.getByText(opsCopy.tasks.snooze.errors.not_permitted)).toBeVisible();
  // Done or gone since the board was read: the panel closes on the board read again, which says so.
  await panel.getByRole("button", { name: /^Mark done/ }).click();
  await expect(page.getByText(copy.errors.not_found).first()).toBeVisible();
  await expect(panel).toHaveCount(0);
});
