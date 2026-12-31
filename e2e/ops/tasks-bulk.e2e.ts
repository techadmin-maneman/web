// Tasks chosen together on the board (apps/ops/src/tasks/BulkActions.tsx, docs/decisions/0282-tasks-chosen-together.md):
// a box a row, a run with Shift, the head's box for every row shown; taken, assigned or closed in one go, each the
// API's own change; and the keys a desk moves by. Every name is made up.

import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { fails, json, type OpsReply, LISTED_WHOLE } from "./fixtures.ts";
import { CLOSABLE, keptBoard, open, rows } from "./tasks-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { LEAVING, tables } from "../../packages/ui/words.ts";

const PEOPLE = ["Manish Tandon", "Arjun Sood", "Kabir Anand"] as const;

/** Three visits left partly done, nobody's, which ops may take, assign or close. */
const BOARD: OpsReply<"/api/tasks"> = {
  overdue: 3,
  truncated: false,
  low_stock_places: 0,
  stock_to_send: 0,
  snoozed: [],
  lapsed: 0,
  staff: ["ops@localhost", "anil@maneman.in"],
  groups: [
    {
      group: "partial_visit",
      count: 3,
      ...CLOSABLE,
      tasks: PEOPLE.map((name, at) => ({
        id: `98000000-0000-4000-8000-00000000000${String(at + 1)}`,
        person: { id: `22000000-0000-4000-8000-00000000001${String(at + 1)}`, name },
        facts: {
          group: "partial_visit" as const,
          kind: "service",
          reason_code: "client_unwell",
          reason: "Client unwell",
          not_fitted: null,
          ask: null,
          no_contact: false,
        },
        detail: "service Client unwell",
        since: "2027-09-18T06:00:00.000Z",
        due: `2027-09-2${String(at)}T06:00:00.000Z`,
        owner: null,
      })),
    },
  ],
};

/** Two erasures finished in Zoho, which close with no words, from their own row. */
const ERASURES: OpsReply<"/api/tasks"> = {
  overdue: 0,
  truncated: false,
  low_stock_places: 0,
  stock_to_send: 0,
  snoozed: [],
  lapsed: 0,
  staff: ["ops@localhost"],
  groups: [
    {
      group: "erasure_follow_up",
      count: 2,
      ...LISTED_WHOLE,
      closable: true,
      snoozable: false,
      tasks: [1, 2].map((n) => ({
        id: `99000000-0000-4000-8000-00000000000${String(n)}`,
        person: { id: `11000000-0000-4000-8000-00000000000${String(n)}`, name: "Erased" },
        facts: {
          group: "erasure_follow_up" as const,
          lead: null,
          person: `11000000-0000-4000-8000-00000000000${String(n)}`,
          calls: [],
        },
        detail: null,
        since: "2027-09-21T06:00:00.000Z",
        due: "2027-09-21T14:00:00.000Z",
        owner: null,
      })),
    },
  ],
};

/** Two guarantee claims, which close only from their own row. */
const CLAIMS: OpsReply<"/api/tasks"> = {
  overdue: 0,
  truncated: false,
  low_stock_places: 0,
  stock_to_send: 0,
  snoozed: [],
  lapsed: 0,
  staff: ["ops@localhost"],
  groups: [
    {
      group: "fit_guarantee_claim",
      count: 2,
      ...CLOSABLE,
      tasks: PEOPLE.slice(0, 2).map((name, at) => ({
        id: `98000000-0000-4000-8000-00000000001${String(at)}`,
        person: { id: `22000000-0000-4000-8000-00000000002${String(at)}`, name },
        facts: {
          group: "fit_guarantee_claim" as const,
          reference: `MM-ISS-004${String(at)}`,
          fitted_on: "2027-09-14",
          sign_off: "signed",
          conversation_id: null,
          photos: 0,
          references: [`MM-ISS-004${String(at)}`],
        },
        detail: "The edges lift at the front.",
        since: "2027-09-16T06:00:00.000Z",
        due: "2027-09-28T06:00:00.000Z",
        owner: null,
      })),
    },
  ],
};

const box = (page: Parameters<typeof rows>[0], name: string) =>
  page.getByRole("checkbox", { name: opsCopy.tasks.bulk.choose(opsCopy.tasks.groups.partial_visit, name) });

test("shades a chosen task's row to its last cell, the pointer on it or not", async ({ page }) => {
  await open(page, BOARD);
  const row = rows(page).filter({ hasText: PEOPLE[0] });
  const grounds = () =>
    row.evaluate((element) => [
      ...new Set([...element.children].map((cell) => getComputedStyle(cell).backgroundColor)),
    ]);
  await box(page, PEOPLE[0]).check();
  const over = await grounds();
  await page.mouse.move(1, 1);
  expect(over).toHaveLength(1);
  expect(await grounds()).toEqual(over);
});

test("takes the tasks chosen, a run with Shift, each its own change, and keeps those refused chosen, saying why", async ({
  page,
}) => {
  const owners: unknown[] = [];
  const board = keptBoard(BOARD);
  await open(page, BOARD, undefined, {
    "GET /api/tasks": board.read,
    "PUT /api/tasks/{group}/{id}/owner": async (route) => {
      const body = route.request().postDataJSON() as { owner: string };
      owners.push(body.owner);
      // The third is no longer the person's to take.
      if (route.request().url().endsWith("00000000003/owner")) return fails(403, "not_permitted")(route);
      return board.owned(route);
    },
  });
  await box(page, PEOPLE[0]).check();
  await box(page, PEOPLE[2]).click({ modifiers: ["Shift"] });
  await expect(page.getByText(tables.chosen(3))).toBeVisible();
  // The tick stands inside its box, in the table's rows as anywhere (a row's own rule once pushed it out).
  const mark = await box(page, PEOPLE[0]).evaluate((input) => {
    const [outer, inner] = [input.parentElement, input.nextElementSibling].map((part) => part?.getBoundingClientRect());
    if (outer === undefined || inner === undefined) throw new Error("the box has no tick");
    return (
      inner.left >= outer.left && inner.right <= outer.right && inner.top >= outer.top && inner.bottom <= outer.bottom
    );
  });
  expect(mark).toBe(true);
  expect(await axeViolations(page)).toEqual([]);

  await page.getByRole("button", { name: opsCopy.tasks.bulk.take(3) }).click();
  await expect(page.getByText(opsCopy.tasks.bulk.partly(2, 1, opsCopy.tasks.owner.errors.not_permitted))).toBeVisible();
  expect(owners).toEqual(["ops@localhost", "ops@localhost", "ops@localhost"]);
  // Its owner by first name, ops@localhost read as "Ops", in the cell after its box, whom and when.
  await expect(rows(page).filter({ hasText: PEOPLE[0] }).getByRole("cell").nth(3)).toHaveText(/^Ops$/);
  // Chosen still, to try again.
  await expect(box(page, PEOPLE[2])).toBeChecked();
});

// The page read itself again a quarter of a second after each change, and laid what the run came to over that read.
test("reads the board again once, after the last of the chosen is answered", async ({ page }) => {
  const board = keptBoard(BOARD);
  const order: string[] = [];
  await open(page, BOARD, undefined, {
    "GET /api/tasks": (route) => {
      order.push("read");
      return board.read(route);
    },
    "PUT /api/tasks/{group}/{id}/owner": async (route) => {
      // Longer than the page waits after a change before it reads itself again (packages/ui/useLoad.ts).
      await new Promise((resolve) => setTimeout(resolve, 600));
      order.push("taken");
      await board.owned(route);
    },
  });
  for (const name of PEOPLE) await box(page, name).check();
  // As it opens, the page reads the board once, or twice where the menu's own read is answered before its script comes.
  order.length = 0;
  await page.getByRole("button", { name: opsCopy.tasks.bulk.take(3) }).click();
  await expect.poll(() => order).toEqual(["taken", "taken", "taken", "read"]);
  for (const name of PEOPLE) {
    await expect(rows(page).filter({ hasText: name }).getByRole("cell").nth(3)).toHaveText(/^Ops$/);
  }
});

// Under Unassigned, a task taken leaves the view: the words, and the one refused, stay.
test("keeps the one refused chosen and its words, where those taken leave the Unassigned view", async ({ page }) => {
  const board = keptBoard(BOARD);
  await open(page, BOARD, undefined, {
    "GET /api/tasks": board.read,
    "PUT /api/tasks/{group}/{id}/owner": async (route) =>
      (route.request().url().endsWith("00000000003/owner") ? fails(403, "not_permitted") : board.owned)(route),
  });
  await page
    .getByRole("radiogroup", { name: opsCopy.tasks.filters.label })
    .getByRole("radio", { name: new RegExp(`^${opsCopy.tasks.filters.views.nobody}`) })
    .click();
  await page.getByRole("checkbox", { name: tables.chooseAll }).check();
  await page.getByRole("button", { name: opsCopy.tasks.bulk.take(3) }).click();
  const words = page.getByText(opsCopy.tasks.bulk.partly(2, 1, opsCopy.tasks.owner.errors.not_permitted));
  await expect(rows(page)).toHaveCount(1);
  await expect(words).toBeVisible();
  await expect(box(page, PEOPLE[2])).toBeChecked();
  await expect(page.getByText(tables.chosen(1))).toBeVisible();
});

// A task changed meanwhile is said first, and the board read again, as a row's own refusal does.
test("says first that a task changed meanwhile, and reads the board again", async ({ page }) => {
  let reads = 0;
  page.on("request", (request) => {
    if (request.method() === "GET" && new URL(request.url()).pathname === "/api/tasks") reads += 1;
  });
  await open(page, BOARD, undefined, {
    "PUT /api/tasks/{group}/{id}/owner": async (route) => {
      if (route.request().url().endsWith("00000000002/owner")) return fails(403, "not_permitted")(route);
      if (route.request().url().endsWith("00000000003/owner")) return fails(404, "not_found")(route);
      return json({ owner: "ops@localhost" })(route);
    },
  });
  const before = reads;
  await page.getByRole("checkbox", { name: tables.chooseAll }).check();
  await page.getByRole("button", { name: opsCopy.tasks.bulk.take(3) }).click();
  // The page drawn again, and the frame says the run's words above it, the counts with them.
  await expect(
    page.getByText(opsCopy.tasks.bulk.partly(1, 2, opsCopy.tasks.owner.errors.not_found), { exact: false }),
  ).toBeVisible();
  await expect.poll(() => reads).toBeGreaterThan(before);
});

// A claim asks whether the hair system was at fault, and an erasure closes with no words: each from its own row.
test("offers no Close for erasure follow-ups or guarantee claims chosen together", async ({ page }) => {
  await open(page, ERASURES);
  await page.getByRole("checkbox", { name: tables.chooseAll }).check();
  const bar = page.getByRole("group", { name: tables.chosen(2) });
  await expect(bar).toBeVisible();
  await expect(bar.getByRole("button", { name: opsCopy.tasks.close.erasureFollowUp.open, exact: true })).toHaveCount(0);
  await open(page, CLAIMS);
  await page.getByRole("checkbox", { name: tables.chooseAll }).check();
  await expect(bar).toBeVisible();
  await expect(bar.getByRole("button", { name: opsCopy.tasks.close.guaranteeClaim.open, exact: true })).toHaveCount(0);
});

test("says it could not confirm the changes whose answers never came, and keeps every task chosen", async ({
  page,
}) => {
  await open(page, BOARD, undefined, {
    "PUT /api/tasks/{group}/{id}/owner": (route) => route.abort("internetdisconnected"),
  });
  await page.getByRole("checkbox", { name: tables.chooseAll }).check();
  await page.getByRole("button", { name: opsCopy.tasks.bulk.take(3) }).click();
  await expect(page.getByText(opsCopy.tasks.bulk.partly(0, 3, opsCopy.tasks.owner.errors.unconfirmed))).toBeVisible();
  await expect(page.getByText(tables.chosen(3))).toBeVisible();
});

test("shows it is assigning, takes no second press, and keeps the keyboard there where it is refused", async ({
  page,
}) => {
  const { promise: held, resolve: answered } = Promise.withResolvers<undefined>();
  await open(page, BOARD, undefined, {
    "PUT /api/tasks/{group}/{id}/owner": async (route) => {
      await held;
      return fails(403, "not_permitted")(route);
    },
  });
  await box(page, PEOPLE[0]).check();
  const assign = page.getByRole("button", { name: opsCopy.tasks.bulk.assignTo });
  await assign.click();
  await page.getByRole("option", { name: "Anil", exact: true }).click();
  await expect(assign).toHaveAttribute("aria-busy", "true");
  // Close, beside it, waits and keeps its look.
  const close = page.getByRole("button", { name: opsCopy.tasks.close.open });
  await expect(close).toHaveAttribute("data-settling", "true");
  await expect(close).not.toHaveAttribute("aria-busy");
  await assign.press("Enter");
  await expect(assign).toHaveAttribute("aria-expanded", "false");
  await expect(assign).toBeFocused();
  answered(undefined);
  await expect(page.getByText(opsCopy.tasks.bulk.partly(0, 1, opsCopy.tasks.owner.errors.not_permitted))).toBeVisible();
  await expect(assign).toBeFocused();
  await expect(assign).not.toHaveAttribute("aria-busy");
});

test("offers no Close where the tasks chosen are not all of one group that closes", async ({ page }) => {
  await open(page);
  await page.getByRole("checkbox", { name: tables.chooseAll }).check();
  await expect(page.getByRole("button", { name: opsCopy.tasks.bulk.assignTo })).toBeVisible();
  await expect(page.getByRole("button", { name: opsCopy.tasks.close.open })).toHaveCount(0);
});

test("assigns every row shown to one person, and closes them all with one reason", async ({ page }) => {
  const owners: unknown[] = [];
  const reasons: unknown[] = [];
  const board = keptBoard(BOARD);
  await open(page, BOARD, undefined, {
    "GET /api/tasks": board.read,
    "PUT /api/tasks/{group}/{id}/owner": async (route) => {
      const body = route.request().postDataJSON() as { owner: string };
      owners.push(body.owner);
      return board.owned(route);
    },
    "POST /api/tasks/{group}/{id}/close": async (route) => {
      reasons.push(route.request().postDataJSON());
      return board.gone()(route);
    },
  });
  await page.getByRole("checkbox", { name: tables.chooseAll }).check();
  await page.getByRole("button", { name: opsCopy.tasks.bulk.assignTo }).click();
  expect(await axeViolations(page)).toEqual([]);
  await page.getByRole("option", { name: "Anil", exact: true }).click();
  await expect(page.getByText(opsCopy.tasks.bulk.done(3))).toBeVisible();
  expect(owners).toEqual(["anil@maneman.in", "anil@maneman.in", "anil@maneman.in"]);

  await page.getByRole("checkbox", { name: tables.chooseAll }).check();
  // Close asks why in the right drawer, ready to type in; pressed without it, nothing closes and the box is marked.
  await page.getByRole("button", { name: opsCopy.tasks.close.open }).click();
  await expect(page.getByLabel(opsCopy.tasks.close.label)).toBeFocused();
  await page.getByRole("button", { name: opsCopy.tasks.bulk.close(3) }).click();
  await expect(page.getByLabel(opsCopy.tasks.close.label)).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel(opsCopy.tasks.close.label)).toBeFocused();
  expect(reasons).toEqual([]);
  expect(await axeViolations(page)).toEqual([]);
  // Left, nothing closes and the tasks stay chosen.
  await page.getByLabel(opsCopy.tasks.close.label).fill("Moved away; no more visits.");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: LEAVING.yes }).click();
  await expect(page.getByLabel(opsCopy.tasks.close.label)).toHaveCount(0);
  await expect(page.getByText(tables.chosen(3))).toBeVisible();
  await page.getByRole("button", { name: opsCopy.tasks.close.open }).click();
  await page.getByLabel(opsCopy.tasks.close.label).fill("Moved away; no more visits.");
  await page.getByRole("button", { name: opsCopy.tasks.bulk.close(3) }).click();
  await expect(rows(page)).toHaveCount(0);
  expect(reasons).toEqual(Array.from({ length: 3 }, () => ({ reason: "Moved away; no more visits." })));
});

test("moves along the rows by j, k and the arrows, chooses by x, a run by Shift and x, and opens by Enter", async ({
  page,
}) => {
  await open(page, BOARD);
  const name = (person: string) => rows(page).filter({ hasText: person }).getByRole("button").first();
  await name(PEOPLE[0]).focus();
  await page.keyboard.press("j");
  await expect(name(PEOPLE[1])).toBeFocused();
  await page.keyboard.press("k");
  await expect(name(PEOPLE[0])).toBeFocused();
  await page.keyboard.press("x");
  await expect(box(page, PEOPLE[0])).toBeChecked();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(name(PEOPLE[2])).toBeFocused();
  // Shift sends the letter's capital: the run from the last one chosen.
  await page.keyboard.press("Shift+KeyX");
  await expect(page.getByText(tables.chosen(3))).toBeVisible();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(name(PEOPLE[0])).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: PEOPLE[0] })).toBeVisible();
});
