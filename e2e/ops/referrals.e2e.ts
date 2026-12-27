// Referrals: the held queue and the referrers' figures,
// with the API answered from e2e/ops/fixtures.ts, since no route can put a
// grant into the held state from outside. The clock is fixed to the day the
// fixture's holds are read against, so "3 days held" reads the same on every run.

import type { Page } from "@playwright/test";
import { DISMISS, tables } from "../../packages/ui/words.ts";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, decidedBy, fails, HELD, json, REFERRERS, TASKS_READ_ON, type Answer, type Call } from "./fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { WAITING_FOR } from "../../apps/ops/src/content/common.ts";
import { expectTotals } from "./table-fits.ts";

const FIRST = "Rohit Malhotra → Vikram Sethi";
const GRANT = HELD.held[0]?.id ?? "";
const DECIDE: Call = `POST /api/referrals/${GRANT}/decision`;

/** The held list, and the decision that takes its first grant off it. */
const decided = (decision: Answer) => decidedBy(HELD, { ...HELD, held: HELD.held.slice(1) }, decision);

async function open(page: Page, decision = json({ state: "approved" }), path = "/referrals"): Promise<void> {
  await page.clock.setFixedTime(TASKS_READ_ON);
  const { read, write } = decided(decision);
  await answer(page, {
    "GET /api/referrals/held": read,
    "GET /api/referrers": json(REFERRERS),
    [DECIDE]: write,
  });
  await page.goto(path);
  await expect(page.getByRole("heading", { name: opsCopy.referrals.queue.title })).toBeVisible();
}

test("lists every held grant with the rule it met, and counts them", async ({ page }) => {
  await open(page);
  const queue = page.getByRole("region", { name: opsCopy.referrals.queue.title });
  await expect(queue.getByRole("listitem").filter({ hasText: "→" })).toHaveCount(3);
  await expect(queue.getByText(FIRST)).toBeVisible();
  await expect(queue.getByText(opsCopy.referrals.queue.signals.shared_address)).toBeVisible();
  await expect(queue.getByText(opsCopy.referrals.queue.signals.shared_upi)).toBeVisible();
  await expect(queue.getByText(opsCopy.referrals.queue.signals.monthly_cap)).toBeVisible();
  // Beside the page's title, as the redesign draws it.
  await expect(
    page.getByRole("main").getByText(opsCopy.referrals.queue.heldCount(HELD.held.length), { exact: true }),
  ).toBeVisible();
});

// The design writes how long a grant has waited; the queue once wrote the day of the first fit.
test("says how long each grant has been held, as the board writes it", async ({ page }) => {
  await open(page);
  const queue = page.getByRole("region", { name: opsCopy.referrals.queue.title });
  await expect(queue.getByRole("listitem").filter({ hasText: FIRST })).toContainText("3 days held");
  await expect(queue.getByRole("listitem").filter({ hasText: "Ashish Gill" })).toContainText("1 day held");
  await expect(queue.getByRole("listitem").filter({ hasText: "Karan Bose" })).toContainText("5 hours held");
});

// The held pair's names were plain text though the route gives both clients' IDs.
test("reaches either client’s page from the pair", async ({ page }) => {
  await open(page);
  const grant = page.getByRole("listitem").filter({ hasText: FIRST });
  await grant.getByRole("link", { name: "Vikram Sethi" }).click();
  expect(new URL(page.url()).pathname).toBe(`/clients/${HELD.held[0]?.referred.person_id ?? ""}/referrals`);
});

// Released as the redesign draws it, in one press: the hold's signals already say why it was held.
test("releases a reward in one press, with no reason asked", async ({ page }) => {
  await open(page);
  const grant = page.getByRole("listitem").filter({ hasText: FIRST });
  const sent = page.waitForRequest((request) => request.url().includes("/decision") && request.method() === "POST");
  await grant.getByRole("button", { name: opsCopy.referrals.queue.release, exact: true }).click();
  expect((await sent).postDataJSON()).toEqual({ decision: "approve", reason: null });
  await expect(page.getByText(FIRST)).toBeHidden();
  // The row is gone, so the keyboard goes to the queue's heading and not to the top of the page.
  await expect(page.getByRole("heading", { name: opsCopy.referrals.queue.title })).toBeFocused();
});

test("asks why before it refuses one, and will not send an empty reason", async ({ page }) => {
  await open(page, json({ state: "rejected" }));
  const grant = page.getByRole("listitem").filter({ hasText: FIRST });
  await grant.getByRole("button", { name: opsCopy.referrals.queue.refuse, exact: true }).click();

  // The field takes the keyboard as it opens, where the button stood.
  await expect(grant.getByLabel(opsCopy.referrals.queue.reason.label)).toBeFocused();
  // It says what refusing does, and, pressed empty, what it needs.
  await expect(grant.getByLabel(opsCopy.referrals.queue.reason.label)).toHaveAccessibleDescription(
    opsCopy.referrals.queue.reason.final,
  );
  const confirm = grant.getByRole("button", { name: opsCopy.referrals.queue.reason.confirm });
  await confirm.click();
  await expect(grant.getByLabel(opsCopy.referrals.queue.reason.label)).toHaveAccessibleDescription(
    new RegExp(WAITING_FOR.reason),
  );
  await grant.getByLabel(opsCopy.referrals.queue.reason.label).fill("Same flat, one household");
  const sent = page.waitForRequest((request) => request.url().includes("/decision") && request.method() === "POST");
  await confirm.click();
  expect((await sent).postDataJSON()).toEqual({ decision: "reject", reason: "Same flat, one household" });
  await expect(page.getByText(FIRST)).toBeHidden();
});

test("hands the keyboard back to Refuse when the reason is not given", async ({ page }) => {
  await open(page);
  const grant = page.getByRole("listitem").filter({ hasText: FIRST });
  await grant.getByRole("button", { name: opsCopy.referrals.queue.refuse, exact: true }).click();
  await grant.getByRole("button", { name: DISMISS.cancel }).click();
  await expect(grant.getByRole("button", { name: opsCopy.referrals.queue.refuse, exact: true })).toBeFocused();
});

test("says so when someone else has decided the grant already", async ({ page }) => {
  await open(page, fails(404, "not_found"));
  const grant = page.getByRole("listitem").filter({ hasText: FIRST });
  await grant.getByRole("button", { name: opsCopy.referrals.queue.release, exact: true }).click();
  await expect(page.getByText(opsCopy.referrals.queue.errors.not_found)).toBeVisible();
  await expect(page.getByText(FIRST)).toBeVisible();
});

// Each row has its Release on one line, so the next one moves up under the finger as the first goes.
for (const after of [60, 300]) {
  test(`releases one reward by a second tap ${String(after)} ms after its row has gone, and the next by a press of its own`, async ({
    page,
  }) => {
    const alike = HELD.held.map((each) => ({ ...each, signals: HELD.held[0]?.signals ?? [] }));
    const sent: string[] = [];
    await page.clock.setFixedTime(TASKS_READ_ON);
    await answer(page, {
      // Read again, it holds those not decided yet.
      "GET /api/referrals/held": (route) =>
        json({ ...HELD, held: alike.filter(({ id }) => !sent.some((path) => path.includes(id))) })(route),
      "GET /api/referrers": json(REFERRERS),
      "POST /api/referrals/{id}/decision": async (route) => {
        sent.push(new URL(route.request().url()).pathname);
        await json({ state: "approved" })(route);
      },
    });
    await page.goto("/referrals");
    const release = page.getByRole("button", { name: opsCopy.referrals.queue.release, exact: true });
    await expect(release).toHaveCount(alike.length);
    const box = await release.first().boundingBox();
    if (box === null) throw new Error("no Release drawn");
    const spot = [box.x + box.width / 2, box.y + box.height / 2] as const;
    await page.mouse.click(...spot);
    await expect(release).toHaveCount(alike.length - 1);
    await page.waitForTimeout(after);
    await page.mouse.click(...spot);
    await page.waitForTimeout(600);
    expect(sent).toHaveLength(1);
    await page.mouse.click(...spot);
    await expect.poll(() => sent.length).toBe(2);
  });
}

// A grant held for a consultation and fit not yet paid can be refused, and released once it is paid.
test("says a release waits for the friend’s payment, and keeps the grant held", async ({ page }) => {
  await open(page, fails(409, "not_paid"));
  const grant = page.getByRole("listitem").filter({ hasText: FIRST });
  await grant.getByRole("button", { name: opsCopy.referrals.queue.release, exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(opsCopy.referrals.queue.errors.not_paid);
  await expect(page.getByText(FIRST)).toBeVisible();
});

// The Tasks board links a referral review to its row here.
test("brings the grant a task named into view, and gives it the keyboard", async ({ page }) => {
  await open(page, undefined, `/referrals#held-${GRANT}`);
  await expect(page.getByRole("listitem").filter({ hasText: FIRST })).toBeFocused();
});

test("shows every referrer’s figures, the busiest first, as the route orders them", async ({ page }) => {
  await open(page);
  const rows = page.getByRole("row");
  await expect(rows.nth(1)).toContainText("Karan Bose");
  await expect(rows.nth(1)).toContainText("19");
  // Each name opens the referrer's page.
  await expect(rows.nth(1).getByRole("link", { name: "Karan Bose" })).toHaveAttribute(
    "href",
    `/clients/${REFERRERS.referrers[0]?.person_id ?? ""}/referrals`,
  );
  await expect(page.getByRole("button", { name: opsCopy.referrals.table.more })).toBeHidden();
});

test("reads the referrers a page at a time", async ({ page }) => {
  const second = {
    referrers: [
      {
        code: "NA1234",
        person_id: "11000000-0000-4000-8000-000000000006",
        name: "Nikhil Arora",
        opens: 5,
        consultations: 1,
        fits: 1,
        granted: 3,
        redeemed: 1,
      },
    ],
    next_cursor: null,
  };
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, {
    "GET /api/referrals/held": json(HELD),
    "GET /api/referrers": (route) => {
      const cursor = new URL(route.request().url()).searchParams.get("cursor");
      return json(cursor === null ? { ...REFERRERS, next_cursor: "NA" } : second)(route);
    },
  });
  await page.goto("/referrals");
  await expect(page.getByRole("row").filter({ hasText: "Karan Bose" })).toBeVisible();
  // A total of the pages so far would leave the rest out.
  const total = page.getByRole("row", { name: tables.total });
  await expect(total).toHaveCount(0);

  const asked = page.waitForRequest((request) => request.url().includes("/api/referrers?cursor=NA"));
  await page.getByRole("button", { name: opsCopy.referrals.table.more }).click();
  await asked;
  await expect(page.getByRole("row").filter({ hasText: "Nikhil Arora" })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "Karan Bose" })).toBeVisible();
  await expect(page.getByRole("button", { name: opsCopy.referrals.table.more })).toBeHidden();
  await expectTotals(page, page.getByRole("table"), [tables.total, "36", "15", "10", "27", "10"]);
});

test("says so when more referrers cannot be read, with a way to try again", async ({ page }) => {
  let down = true;
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, {
    "GET /api/referrals/held": json({ held: [] }),
    "GET /api/referrers": (route) => {
      const more = route.request().url().includes("cursor=");
      if (more && down) return fails(503, "unavailable")(route);
      return json({ ...REFERRERS, next_cursor: more ? null : "NA" })(route);
    },
  });
  await page.goto("/referrals");
  await page.getByRole("button", { name: opsCopy.referrals.table.more }).click();
  await expect(page.getByRole("alert")).toContainText(opsCopy.states.failed);
  await expect(page.getByRole("row").filter({ hasText: "Karan Bose" })).toBeVisible();
  down = false;
  await page.getByRole("button", { name: opsCopy.states.retry }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("button", { name: opsCopy.referrals.table.more })).toBeHidden();
});

// The page asked for came back with the rows as they stood at the press, the old figure with them.
test("shows the figures a decision moved, with more referrers on their way", async ({ page }) => {
  const { promise: held, resolve: letGo } = Promise.withResolvers<undefined>();
  const [first] = REFERRERS.referrers;
  if (first === undefined) throw new Error("the fixture has no referrer");
  let granted = first.granted;
  await page.clock.setFixedTime(TASKS_READ_ON);
  const { read, write } = decided(json({ state: "approved" }));
  await answer(page, {
    "GET /api/referrals/held": read,
    "GET /api/referrers": async (route) => {
      const more = route.request().url().includes("cursor=");
      if (more) await held;
      const row = more ? { ...first, code: "NA1234", name: "Nikhil Arora" } : { ...first, granted };
      await json({ referrers: [row], next_cursor: more ? null : "NA" })(route);
    },
    [DECIDE]: (route) => {
      granted += 41;
      return write(route);
    },
  });
  await page.goto("/referrals");
  const row = page.getByRole("row").filter({ hasText: first.name });
  await page.getByRole("button", { name: opsCopy.referrals.table.more }).click();
  const grant = page.getByRole("listitem").filter({ hasText: FIRST });
  await grant.getByRole("button", { name: opsCopy.referrals.queue.release, exact: true }).click();
  await expect(page.getByText(FIRST)).toBeHidden();
  letGo(undefined);
  await expect(page.getByRole("row").filter({ hasText: "Nikhil Arora" })).toBeVisible();
  await expect(row).toContainText(String(first.granted + 41));
});

test("says nothing is held when the queue is empty", async ({ page }) => {
  await answer(page, { "GET /api/referrals/held": json({ held: [] }), "GET /api/referrers": json(REFERRERS) });
  await page.goto("/referrals");
  await expect(page.getByText(opsCopy.referrals.queue.empty)).toBeVisible();
});

test("says so when the queue cannot be loaded, and loads it on Try again", async ({ page }) => {
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, { "GET /api/referrals/held": fails(503, "unavailable"), "GET /api/referrers": json(REFERRERS) });
  await page.goto("/referrals");
  await expect(page.getByRole("alert")).toContainText(opsCopy.states.failed);

  await answer(page, { "GET /api/referrals/held": json(HELD), "GET /api/referrers": json(REFERRERS) });
  await page.getByRole("button", { name: opsCopy.states.retry }).click();
  await expect(page.getByText(FIRST)).toBeVisible();
});

test("meets WCAG 2.2 AA with a queue, and with Refuse's reason open", async ({ page }) => {
  await open(page, json({ state: "rejected" }));
  expect(await axeViolations(page)).toEqual([]);

  await page
    .getByRole("listitem")
    .filter({ hasText: FIRST })
    .getByRole("button", { name: opsCopy.referrals.queue.refuse, exact: true })
    .click();
  expect(await axeViolations(page)).toEqual([]);
});

test("sorts the referrers by a column, and finds one by name", async ({ page }) => {
  await open(page);
  const referrers = page.getByRole("region", { name: opsCopy.referrals.table.title });
  const rows = referrers.locator("tbody tr");
  await expect(rows.first()).toContainText("Karan Bose");
  await referrers.getByRole("button", { name: opsCopy.referrals.table.columns.fits, exact: true }).click();
  await expect(referrers.getByRole("columnheader", { name: opsCopy.referrals.table.columns.fits })).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
  await expect(rows.first()).toContainText("Vikram Sethi");
  await referrers.getByRole("searchbox", { name: opsCopy.tables.search }).fill("rohit");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Rohit Malhotra");
});
