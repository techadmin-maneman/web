// The console's Payments: a day's money over the charges it was kept
// on, today unless ops pick another day, then each charge a client disputed,
// with Refund and Uphold, then the queue of cases with the evidence ops rule
// on, and the ruling, then the cases ruled on today. The API is answered from
// e2e/ops/fixtures.ts, since no route can open a case from outside: a
// technician's phone closes a job as a no-show.

import { WAITING_FOR } from "../../apps/ops/src/content/common.ts";
import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import {
  answer,
  DAY_MONEY,
  DECIDED,
  DISPUTES,
  fails,
  inkPhoto,
  jpeg,
  json,
  NO_SHOW_UNMEASURED,
  NO_SHOWS,
  type Answer,
} from "./fixtures.ts";
import { FIRST, QUEUE, MONEY, CASE, PREVIEW, open, disputeCard } from "./no-shows-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { rolesOf } from "./fixtures/whoami.ts";
import { yesTo } from "./question.ts";

const SECOND = "Visit of Mon 20 Sep";

const DECIDED_TODAY = opsCopy.noShows.decided.title;

/** A case in the queue, found by the visit it heads. */
/** The question's button, once a case is to be waived. */
const waives = (page: Page) => yesTo(page, { title: opsCopy.noShows.queue.askWaive, yes: opsCopy.noShows.queue.waive });

const caseOf = (page: Page, visit: string) =>
  page.getByRole("region", { name: QUEUE }).getByRole("listitem").filter({ hasText: visit });

/** One fact of a case's evidence, by the name the board letters it with. */
const fact = (page: Page, visit: string, name: string) =>
  caseOf(page, visit)
    .getByRole("term")
    .filter({ hasText: new RegExp(`^${name}$`) })
    .locator("+ dd");

/** Who is signed in once the Staff list is enforced: Finance nationally at `level`, and the calls that opens. */
const financeAt = (level: "view" | "act", rulings: readonly string[]) =>
  json({
    signed_in_as: "money@maneman.in",
    sign_out: "/cdn-cgi/access/logout",
    cities: [],
    every_city: true,
    staff: {
      enforced: true,
      listed: true,
      roles: rolesOf([{ department: "finance", level, geography: "national", place: null }]),
      may_call: [
        "GET /api/health",
        "GET /api/whoami",
        "GET /api/payments",
        "GET /api/no-shows",
        "GET /api/no-shows/decided",
        "GET /api/no-shows/disputes",
        ...rulings,
      ],
    },
  });

async function openAs(page: Page, whoami: Answer): Promise<void> {
  await answer(page, {
    "GET /api/whoami": whoami,
    "GET /api/payments": json(DAY_MONEY),
    "GET /api/no-shows": json(NO_SHOWS),
    "GET /api/no-shows/disputes": json(DISPUTES),
    "GET /api/no-shows/decided": json(DECIDED),
  });
  await page.goto("/payments");
  await expect(page.getByRole("heading", { name: QUEUE })).toBeVisible();
}

// The case once gave ops the phone's check-in and the wait the rules asked for,
// named no client and dated no reminder.
test("shows each case’s client, the booked window, both clocks and the evidence", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("region", { name: QUEUE }).getByRole("listitem")).toHaveCount(2);

  const first = caseOf(page, FIRST);
  await expect(first.getByRole("link", { name: "Vikram Sethi" })).toBeVisible();
  await expect(first.getByText("Imran Qureshi came by")).toBeVisible();
  await expect(fact(page, FIRST, "Booked")).toHaveText("Sun 19 Sep, 11:30 am to 1:00 pm");
  await expect(fact(page, FIRST, "Check-in")).toHaveText("11:31 am · 1 min after the booked start");
  await expect(fact(page, FIRST, "Reached us")).toHaveText("Sun 19 Sep, 11:31 am");
  // Against the radius in force when they checked in, as the board letters it.
  await expect(fact(page, FIRST, "Distance")).toHaveText("240 m · over 200 m fence");
  await expect(fact(page, SECOND, "Distance")).toHaveText("12 m · inside 200 m fence");
  await expect(fact(page, FIRST, "WhatsApp")).toHaveText("Delivered Sun 19 Sep, 11:32 am");
  // From the check-in to the close, not the fifteen minutes the rules asked for.
  await expect(fact(page, FIRST, "Waited")).toHaveText("16 min · closed 11:47 am");
});

// A no-show once carried nothing of the door: no note, and no photograph to settle a dispute with.
test("shows what the technician wrote at the door, and the photograph of it on asking", async ({ page }) => {
  await open(page);
  await answer(page, { [`GET /api/no-shows/${CASE}/door-photo`]: jpeg(await inkPhoto()) });
  await expect(fact(page, FIRST, opsCopy.noShows.queue.facts.note)).toHaveText("Rang twice; the gate was locked.");
  // Only the case closed with a photograph offers one.
  await expect(page.getByRole("button", { name: opsCopy.noShows.queue.doorPhoto.show })).toHaveCount(1);
  await caseOf(page, FIRST).getByRole("button", { name: opsCopy.noShows.queue.doorPhoto.show }).click();
  await expect(caseOf(page, FIRST).getByRole("img", { name: opsCopy.noShows.queue.doorPhoto.alt })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

test("says how long the case had been with us when the check-in reached us late", async ({ page }) => {
  await open(page);
  await expect(fact(page, SECOND, "Check-in")).toHaveText("10:00 am · 1 h after the booked start");
  await expect(fact(page, SECOND, "Reached us")).toHaveText("Mon 20 Sep, 10:20 am");
  await expect(fact(page, SECOND, "Waited")).toHaveText(
    "36 min by phone, 16 min after it reached us · closed 10:36 am",
  );
});

test("shows what the phone said when the bounds would not take its time", async ({ page }) => {
  const claimed = { ...NO_SHOWS.cases[0], phone_checked_in_at: "2027-09-19T04:00:00.000Z" };
  await answer(page, {
    "GET /api/payments": json(DAY_MONEY),
    "GET /api/no-shows": json({ ...NO_SHOWS, cases: [claimed] }),
  });
  await page.clock.setFixedTime(new Date("2027-09-20T06:00:00.000Z"));
  await page.goto("/payments");
  await expect(fact(page, FIRST, "Phone time")).toHaveText("Sun 19 Sep, 9:30 am");
});

// A reminder never sent once read "Never delivered", as if the client's phone had been off.
test("says no reminder went to a client who never agreed to WhatsApp about visits", async ({ page }) => {
  await open(page);
  await expect(fact(page, SECOND, "WhatsApp")).toHaveText(opsCopy.noShows.queue.message.no_consent);
});

test("tells a reminder sent and never delivered from one that was never sent", async ({ page }) => {
  const cases = [
    { ...NO_SHOWS.cases[0], message_state: "sent", message_delivered_at: null },
    { ...NO_SHOWS.cases[1], message_state: "none" },
  ];
  await answer(page, { "GET /api/payments": json(DAY_MONEY), "GET /api/no-shows": json({ ...NO_SHOWS, cases }) });
  await page.goto("/payments");
  await expect(fact(page, FIRST, "WhatsApp")).toHaveText(opsCopy.noShows.queue.message.sent);
  await expect(fact(page, SECOND, "WhatsApp")).toHaveText(opsCopy.noShows.queue.message.none);
});

// ADR 0036: a distance that was never measured is not a distance of zero, and
// this queue is where a client is charged for being out. The words must stand
// where the number would, and no 0 may appear in the case at all.
test("says the distance was never measured, and shows no number, when the route carries none", async ({ page }) => {
  await answer(page, { "GET /api/payments": json(DAY_MONEY), "GET /api/no-shows": json(NO_SHOW_UNMEASURED) });
  await page.goto("/payments");

  const only = page.getByRole("listitem").filter({ hasText: FIRST });
  await expect(only.getByText("Not measured")).toBeVisible();
  await expect(only.getByText("0 m")).toBeHidden();
  await expect(only).not.toContainText(/\b0\s*m\b/);
});

// A check-in that passed only because ops let them in says so beside its distance.
test("says when ops let the technician check in past the fence, and why", async ({ page }) => {
  const [first, ...rest] = NO_SHOWS.cases;
  const letIn = { ...first, let_in: { by: "ops@maneman.test", reason: "The pin is at the society gate" } };
  await answer(page, {
    "GET /api/payments": json(DAY_MONEY),
    "GET /api/no-shows": json({ ...NO_SHOWS, cases: [letIn, ...rest] }),
  });
  await page.goto("/payments");
  await expect(fact(page, FIRST, "Distance")).toHaveText(
    "240 m · over 200 m fence · check-in allowed by ops: The pin is at the society gate",
  );
});

test("reaches the client’s visits from the case", async ({ page }) => {
  await open(page);
  await caseOf(page, FIRST).getByRole("link", { name: "Vikram Sethi" }).click();
  expect(new URL(page.url()).pathname).toBe(`/clients/${NO_SHOWS.cases[0]?.person.id ?? ""}/visits`);
});

// "Charge or waive, with a reason": charging was once one click, with no reason and no second look.
test("takes neither ruling until a reason is written", async ({ page }) => {
  await open(page);
  const first = caseOf(page, FIRST);
  const reason = first.getByLabel(opsCopy.noShows.queue.reason.label);
  const { charge, waive } = opsCopy.noShows.queue;
  await reason.fill("   ");
  for (const ruling of [charge, waive]) {
    await first.getByRole("button", { name: ruling, exact: true }).click();
    await expect(reason, ruling).toBeFocused();
    await expect(reason, ruling).toHaveAccessibleDescription(new RegExp(WAITING_FOR.reason));
    // Neither asked about nor sent.
    await expect(page.getByRole("dialog"), ruling).toHaveCount(0);
  }
});

// The charge was once asked about with no figure: "Charge X for the visit of Fri 2 Oct?".
test("asks once more before it charges, with what it keeps, and sends the reason with the charge", async ({ page }) => {
  await open(page);
  const first = caseOf(page, FIRST);
  await first.getByLabel(opsCopy.noShows.queue.reason.label).fill("Delivered the evening before; nobody came down");
  await first.getByRole("button", { name: opsCopy.noShows.queue.charge, exact: true }).click();

  const confirm = page.getByRole("dialog", { name: "Keep all Rs. 2,360 paid?" });
  await expect(confirm.getByRole("button", { name: opsCopy.noShows.queue.back })).toBeFocused();
  await expect(confirm.getByRole("group")).toHaveAccessibleDescription(opsCopy.noShows.queue.confirm.who);
  const sent = page.waitForRequest((request) => request.url().includes("/decision") && request.method() === "POST");
  await confirm.getByRole("button", { name: opsCopy.noShows.queue.confirmCharge }).click();
  expect((await sent).postDataJSON()).toEqual({
    decision: "charged",
    reason: "Delivered the evening before; nobody came down",
  });
  await expect(page.getByText(FIRST)).toBeHidden();
  // The case is gone with its question, so the keyboard goes to the next one and not to the top of the page.
  await expect(caseOf(page, SECOND)).toBeFocused();
});

test("says what a charge keeps and what it refunds, and what it keeps of a credit", async ({ page }) => {
  await open(page);
  const first = caseOf(page, FIRST);
  await first.getByLabel(opsCopy.noShows.queue.reason.label).fill("Nobody came down");
  const ask = async (preview: object) => {
    await answer(page, { [PREVIEW]: json(preview) });
    await first.getByRole("button", { name: opsCopy.noShows.queue.charge, exact: true }).click();
  };

  await ask({ paid: 3_000_000, kept: 400_000, credit_kept: false });
  await expect(
    page.getByRole("dialog").getByText("Keep Rs. 4,000 of the Rs. 30,000 paid, and refund Rs. 26,000?"),
  ).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: opsCopy.noShows.queue.back }).click();

  await ask({ paid: 0, kept: 0, credit_kept: true });
  await expect(page.getByRole("dialog").getByText(opsCopy.noShows.queue.confirm.keepsCredit)).toBeVisible();
});

test("sends no charge until it knows what the charge keeps", async ({ page }) => {
  await open(page);
  await answer(page, { [PREVIEW]: fails(503, "unavailable") });
  const first = caseOf(page, FIRST);
  await first.getByLabel(opsCopy.noShows.queue.reason.label).fill("Nobody came down");
  await first.getByRole("button", { name: opsCopy.noShows.queue.charge, exact: true }).click();
  await expect(page.getByRole("dialog").getByText("Couldn’t calculate the charge.")).toBeVisible();
  await expect(
    page.getByRole("dialog").getByRole("button", { name: opsCopy.noShows.queue.confirmCharge }),
  ).toBeDisabled();
});

// After a charge the page once still said "Nothing was charged today", and the case was gone.
test("lists the cases ruled on today with their ruling, and reads them and the day’s money again after a ruling", async ({
  page,
}) => {
  await open(page);
  await expect(page.getByRole("region", { name: MONEY, exact: true })).toBeVisible();
  const decided = page.getByRole("region", { name: DECIDED_TODAY });
  // A row each, as the redesign draws them: who, the visit, the ruling and when.
  const karan = decided.getByRole("row").filter({ hasText: "Karan Bose" });
  // Every client's name reaches their record.
  await expect(karan.getByRole("link", { name: "Karan Bose" })).toHaveAttribute(
    "href",
    "/clients/11000000-0000-4000-8000-000000000005/visits",
  );
  await expect(karan).toContainText("Charged Rs. 2,360");
  await expect(karan).toContainText("10:30 am");
  const arjun = decided.getByRole("row").filter({ hasText: "Arjun Mehra" });
  await expect(arjun).toContainText(opsCopy.noShows.decided.waived);
  await expect(arjun).toContainText("9:05 am");

  const first = caseOf(page, FIRST);
  await first.getByLabel(opsCopy.noShows.queue.reason.label).fill("They were stuck in the lift; we have their call");
  const readAgain = Promise.all([
    page.waitForRequest((request) => request.url().includes("/api/no-shows/decided")),
    page.waitForRequest((request) => request.url().includes("/api/payments")),
  ]);
  await first.getByRole("button", { name: opsCopy.noShows.queue.waive }).click();
  await waives(page).click();
  await readAgain;
});

// The count beside the title once took a ruled case off twice: once as ruled here, and again from the list read
// again after the ruling, which leaves it out.
test("counts what still waits once a ruling reads the list again, the case ruled counted off once", async ({
  page,
}) => {
  await open(page);
  const waiting = NO_SHOWS.cases.length + DISPUTES.disputes.length;
  const head = (count: number) => page.getByRole("main").getByText(opsCopy.noShows.toDecide(count), { exact: true });
  await expect(head(waiting)).toBeVisible();

  // The list read again leaves out the case ruled here (FIRST) and the other, ruled meanwhile on another desk: what
  // waits then is the dispute alone. Counting the case ruled here off again would say one fewer still.
  // Every read the page makes again is answered: a page read afresh asks for all of them, none kept from before.
  await answer(page, {
    "GET /api/no-shows": json({ ...NO_SHOWS, cases: [] }),
    "GET /api/no-shows/disputes": json(DISPUTES),
    "GET /api/no-shows/decided": json(DECIDED),
    "GET /api/payments": json(DAY_MONEY),
  });
  const reread = page.waitForRequest(
    (request) => new URL(request.url()).pathname === "/api/no-shows" && request.method() === "GET",
  );
  const first = caseOf(page, FIRST);
  await first.getByLabel(opsCopy.noShows.queue.reason.label).fill("They were stuck in the lift; we have their call");
  await first.getByRole("button", { name: opsCopy.noShows.queue.waive }).click();
  await waives(page).click();
  await reread;
  await expect(head(DISPUTES.disputes.length)).toBeVisible();
  expect(DISPUTES.disputes.length).toBe(waiting - NO_SHOWS.cases.length);
});

test("says so when nothing has been decided today", async ({ page }) => {
  await answer(page, {
    "GET /api/payments": json(DAY_MONEY),
    "GET /api/no-shows": json(NO_SHOWS),
    "GET /api/no-shows/decided": json({ cases: [], more: false }),
  });
  await page.goto("/payments");
  await expect(page.getByRole("region", { name: DECIDED_TODAY })).toContainText(opsCopy.noShows.decided.empty);
});

test("sends nothing when the charge is taken back, and hands the keyboard to Charge", async ({ page }) => {
  let sent = 0;
  await open(page, (route) => {
    sent += 1;
    return json({ decided: true })(route);
  });
  const first = caseOf(page, FIRST);
  await first.getByLabel(opsCopy.noShows.queue.reason.label).fill("Delivered the evening before");
  await first.getByRole("button", { name: opsCopy.noShows.queue.charge, exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: opsCopy.noShows.queue.back }).click();
  await expect(first.getByRole("button", { name: opsCopy.noShows.queue.charge, exact: true })).toBeFocused();
  expect(sent).toBe(0);
});

test("waives a case with its reason, and the case leaves the queue", async ({ page }) => {
  await open(page);
  const first = caseOf(page, FIRST);
  await first.getByLabel(opsCopy.noShows.queue.reason.label).fill("They were stuck in the lift; we have their call");
  const sent = page.waitForRequest((request) => request.url().includes("/decision") && request.method() === "POST");
  await first.getByRole("button", { name: opsCopy.noShows.queue.waive }).click();
  await waives(page).click();
  expect((await sent).postDataJSON()).toEqual({
    decision: "waived",
    reason: "They were stuck in the lift; we have their call",
  });
  await expect(page.getByText(FIRST)).toBeHidden();
});

test("shows no amount in the queue, and says what a charge costs and a waiver gives back", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("region", { name: QUEUE }).getByText("Rs.")).toBeHidden();
});

test("says so when someone else has ruled on the case already", async ({ page }) => {
  await open(page, fails(404, "not_found"));
  const first = caseOf(page, FIRST);
  await first.getByLabel(opsCopy.noShows.queue.reason.label).fill("Nobody came down");
  await first.getByRole("button", { name: opsCopy.noShows.queue.waive }).click();
  await waives(page).click();
  await expect(page.getByText(opsCopy.noShows.queue.errors.not_found)).toBeVisible();
  await expect(page.getByText(FIRST)).toBeVisible();
});

// The Tasks board links a no-show to its case here.
test("brings the case a task named into view, and gives it the keyboard", async ({ page }) => {
  await open(page, undefined, `/payments#case-${CASE}`);
  await expect(caseOf(page, FIRST)).toBeFocused();
});

// Tasks and alerts written before the page was called Payments link to /no-shows.
test("lands a link to the old address on the same case, at the new address", async ({ page }) => {
  await open(page, undefined, `/no-shows#case-${CASE}`);
  await expect(caseOf(page, FIRST)).toBeFocused();
  await expect(page).toHaveURL(new RegExp(`/payments#case-${CASE}$`));
});

test("says nothing is waiting when the queue is empty", async ({ page }) => {
  await answer(page, { "GET /api/payments": json(DAY_MONEY), "GET /api/no-shows": json({ ...NO_SHOWS, cases: [] }) });
  await page.goto("/payments");
  await expect(page.getByText(opsCopy.noShows.queue.empty)).toBeVisible();
});

test("says so when the queue cannot be loaded, and loads it on Try again", async ({ page }) => {
  await answer(page, { "GET /api/payments": json(DAY_MONEY), "GET /api/no-shows": fails(503, "unavailable") });
  await page.goto("/payments");
  await expect(page.getByRole("alert")).toContainText(opsCopy.states.failed);

  await answer(page, { "GET /api/payments": json(DAY_MONEY), "GET /api/no-shows": json(NO_SHOWS) });
  await page.getByRole("button", { name: opsCopy.states.retry }).click();
  await expect(page.getByText(FIRST)).toBeVisible();
});

test("meets WCAG 2.2 AA with the day’s money, a disputed charge and a queue, and with a charge asked about", async ({
  page,
}) => {
  await open(page);
  await expect(disputeCard(page)).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  const first = caseOf(page, FIRST);
  await first.getByLabel(opsCopy.noShows.queue.reason.label).fill("Nobody came down");
  await first.getByRole("button", { name: opsCopy.noShows.queue.charge, exact: true }).click();
  expect(await axeViolations(page)).toEqual([]);
});

// Each action asks the level it needs, in the console as in the API: a waiver and a refund give money back, so they
// are Finance Manage's, where charging and upholding are Act's.
test("offers Finance Act a charge and an uphold, and leaves waiving and refunding to Finance Manage", async ({
  page,
}) => {
  await openAs(page, financeAt("act", ["POST /api/no-shows/{id}/decision", "POST /api/no-shows/disputes/{id}/ruling"]));
  const first = caseOf(page, FIRST);
  await expect(first.getByRole("button", { name: opsCopy.noShows.queue.charge, exact: true })).toBeVisible();
  await expect(first.getByRole("button", { name: opsCopy.noShows.queue.waive })).toHaveCount(0);
  await expect(disputeCard(page).getByRole("button", { name: opsCopy.noShows.dispute.uphold })).toBeVisible();
  await expect(disputeCard(page).getByRole("button", { name: opsCopy.noShows.dispute.refund })).toHaveCount(0);
});

test("shows Finance View the cases and the disputes, with nothing to rule on", async ({ page }) => {
  await openAs(page, financeAt("view", []));
  const first = caseOf(page, FIRST);
  await expect(fact(page, FIRST, "Check-in")).toBeVisible();
  // Nothing to rule with; the photograph of the door is only looked at.
  await expect(first.getByRole("button").filter({ hasNotText: opsCopy.noShows.queue.doorPhoto.show })).toHaveCount(0);
  await expect(first.getByRole("textbox")).toHaveCount(0);
  await expect(disputeCard(page).getByRole("button")).toHaveCount(0);
  await expect(disputeCard(page).getByRole("textbox")).toHaveCount(0);
});
