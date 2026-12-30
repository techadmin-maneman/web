import { expect, test } from "../support.ts";
import { answer, DAY_MONEY, DECIDED, DISPUTES, fails, json, NO_SHOWS, TASKS_READ_ON } from "./fixtures.ts";
import { FIRST, MONEY, DISPUTE, RULE, DISPUTED, open, disputeCard } from "./no-shows-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";

const DISPUTES_QUEUE = opsCopy.noShows.dispute.queueTitle;

// The redesign says beside the title how many wait on a ruling, the no-shows and the disputed charges together.
test("says beside its title how many no-shows and disputed charges wait on a ruling", async ({ page }) => {
  await open(page);
  const waiting = NO_SHOWS.cases.length + DISPUTES.disputes.length;
  await expect(page.getByRole("main").getByText(opsCopy.noShows.toDecide(waiting), { exact: true })).toBeVisible();
});

// The money sat under "No-shows", only ever today's.
test("is the console’s Charges, at the address No-shows had", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("heading", { level: 1, name: opsCopy.noShows.title })).toBeVisible();
  const sideNav = page.getByRole("navigation", { name: opsCopy.shell.title });
  await expect(sideNav.getByRole("link", { name: opsCopy.noShows.title })).toHaveAttribute("aria-current", "page");
});

test("shows another day’s money when asked, and names the day it is for", async ({ page }) => {
  const monday = { ...DAY_MONEY, date: "2027-09-20", collected: 1_200_000, charges: [] };
  const asked: string[] = [];
  await open(page);
  await answer(page, {
    "GET /api/payments": (route) => {
      const date = new URL(route.request().url()).searchParams.get("date");
      if (date !== null) asked.push(date);
      return json(date === "2027-09-20" ? monday : DAY_MONEY)(route);
    },
  });
  const { pick } = opsCopy.noShows.money;
  await page.getByRole("button", { name: new RegExp(`^${pick}: `) }).click();
  const box = page.getByRole("dialog", { name: pick }).getByRole("textbox", { name: pick });
  await box.fill("2027-09-20");
  await box.press("Enter");

  const money = page.getByRole("region", { name: "Mon 20 Sep" });
  await expect(money.getByRole("heading", { level: 2 })).toHaveText("Mon 20 Sep");
  await expect(money.getByText("Collected", { exact: true })).toBeVisible();
  await expect(money.getByText("Rs. 12,000")).toBeVisible();
  await expect(money.getByText("Rs. 2,360 refunded that day")).toBeVisible();
  await expect(money.getByText("No charges that day.")).toBeVisible();
  expect([...new Set(asked)]).toEqual(["2027-09-20"]);
});

test("heads the day with the board’s three figures, as money", async ({ page }) => {
  await open(page);
  const money = page.getByRole("region", { name: MONEY, exact: true });
  await expect(money.getByText("Collected today")).toBeVisible();
  await expect(money.getByText("Rs. 84,000")).toBeVisible();
  await expect(money.getByText(opsCopy.noShows.money.figures.processing)).toBeVisible();
  await expect(money.getByText("Rs. 7,080")).toBeVisible();
  await expect(money.getByText("Rs. 2,360 refunded today")).toBeVisible();
});

// The board prices a no-show like a late cancellation, and the charge records what it kept
// (docs/decisions/0096-a-no-shows-charge-and-its-dispute.md): the figure adds both, and leaves nothing out.
test("adds what a charged no-show kept to the charges figure", async ({ page }) => {
  await open(page);
  const money = page.getByRole("region", { name: MONEY, exact: true });
  await expect(money.getByText(opsCopy.noShows.money.figures.charged)).toBeVisible();
  await expect(money.getByText("Rs. 4,720")).toBeVisible();
  await expect(money.getByText("not charged yet")).toBeHidden();
});

test("lists each charge with its client, its amount and the evidence for it", async ({ page }) => {
  await open(page);
  const charge = page.getByRole("listitem").filter({ hasText: "Vikram Sethi · cancelled late" });
  await expect(charge.getByText("Rs. 2,360")).toBeVisible();
  await expect(charge.getByText("Cancelled 9:14 am · visit was 10:00 am")).toBeVisible();
});

// Cancelled the evening before, it read as an hour after the visit.
test("gives a late change its day, and the visit's, when it came on a day before", async ({ page }) => {
  const charges = DAY_MONEY.charges.map((each, at) => (at === 0 ? { ...each, at: "2027-09-21T11:30:00.000Z" } : each));
  await open(page);
  await answer(page, { "GET /api/payments": json({ ...DAY_MONEY, charges }) });
  await page.reload();
  const charge = page.getByRole("listitem").filter({ hasText: "Vikram Sethi · cancelled late" });
  await expect(charge.getByText("Cancelled Tue 21 Sep, 5:00 pm · visit was Wed 22 Sep, 10:00 am")).toBeVisible();
});

test("lists a charged no-show with what its charge kept, and the evidence", async ({ page }) => {
  await open(page);
  const charge = page.getByRole("listitem").filter({ hasText: "Karan Bose · no-show" });
  await expect(charge.getByText("Rs. 2,360")).toBeVisible();
  await expect(charge.getByText("Imran Qureshi came by · visit was 11:30 am")).toBeVisible();
});

// A no-show charged before a charge recorded what it kept: words, never a nought.
test("says a no-show’s amount was not recorded where its charge kept none on record", async ({ page }) => {
  const unrecorded = {
    ...DAY_MONEY,
    charged: 236_000,
    charges: DAY_MONEY.charges.map((charge) => (charge.kind === "no_show" ? { ...charge, amount: null } : charge)),
  };
  await answer(page, { "GET /api/payments": json(unrecorded), "GET /api/no-shows": json(NO_SHOWS) });
  await page.goto("/payments");
  const charge = page.getByRole("listitem").filter({ hasText: "Karan Bose · no-show" });
  await expect(charge.getByText(opsCopy.noShows.money.charges.noAmount)).toBeVisible();
  await expect(charge.getByText("Rs.")).toBeHidden();
});

// A disputed charge once floated between the panels, with no count and nothing that could link to it.
test("lists the disputed charges in a queue with their count, and opens the one a task names", async ({ page }) => {
  await open(page, undefined, `/payments#dispute-${DISPUTE}`);
  const queue = page.getByRole("region", { name: DISPUTES_QUEUE });
  await expect(queue.getByRole("listitem")).toHaveCount(1);
  await expect(queue.getByText("1", { exact: true })).toBeVisible();
  await expect(queue.getByRole("listitem").filter({ hasText: DISPUTED })).toBeFocused();
});

test("draws a disputed charge: the client’s words, what the charge took, and the board’s four rows", async ({
  page,
}) => {
  await open(page);
  const card = disputeCard(page);
  await expect(card.getByText(opsCopy.noShows.dispute.label)).toBeVisible();
  await expect(card.getByText("I was home all morning. Nobody rang the bell.")).toBeVisible();
  await expect(card.getByText("Kept Rs. 2,360 for the visit of Sat 18 Sep.")).toBeVisible();
  const row = (name: string) =>
    card
      .getByRole("term")
      .filter({ hasText: new RegExp(`^${name}$`) })
      .locator("+ dd");
  await expect(row("Check-in")).toHaveText("11:31 am");
  await expect(row("Distance")).toHaveText("240 m · over 200 m fence");
  await expect(row("WhatsApp")).toHaveText("Delivered 11:32 am");
  await expect(row("Waited")).toHaveText("16 min · closed 11:47 am");
});

// A check-in held over a day was re-timed to when it reached us, and read as the phone's own time.
test("says beside a disputed check-in when the bounds moved the phone’s time", async ({ page }) => {
  const dispute = DISPUTES.disputes[0];
  const moved = {
    ...dispute,
    checked_in_at: "2027-09-18T07:33:00.000Z",
    phone_checked_in_at: "2027-09-18T03:48:00.000Z",
  };
  await answer(page, {
    "GET /api/payments": json(DAY_MONEY),
    "GET /api/no-shows": json(NO_SHOWS),
    "GET /api/no-shows/disputes": json({ disputes: [moved], more: false }),
    "GET /api/no-shows/decided": json(DECIDED),
  });
  await page.goto("/payments");
  const checkIn = disputeCard(page)
    .getByRole("term")
    .filter({ hasText: /^Check-in$/ })
    .locator("+ dd");
  await expect(checkIn).toHaveText("1:03 pm · phone time adjusted (phone said 9:18 am)");
});

// The name was plain text, and the client could not be reached from the card.
test("reaches the client’s visits from their name, and the client on WhatsApp or by phone", async ({ page }) => {
  await open(page);
  const card = disputeCard(page);
  const person = DISPUTES.disputes[0]?.person;
  await expect(card.getByRole("link", { name: "Vikram Sethi", exact: true })).toHaveAttribute(
    "href",
    `/clients/${person?.id ?? ""}/visits`,
  );
  await expect(card.getByRole("link", { name: "WhatsApp Vikram Sethi" })).toHaveAttribute(
    "href",
    "https://wa.me/919810060916",
  );
  await expect(card.getByRole("link", { name: "Call Vikram Sethi on +91 98100 60916" })).toHaveAttribute(
    "href",
    "tel:+919810060916",
  );
});

// A reminder that was skipped read "Not delivered" on the evidence a refund is ruled on.
test("says on a disputed charge that the reminder never went, where it was not sent", async ({ page }) => {
  const disputes = [{ ...DISPUTES.disputes[0], message_state: "not_sent", message_delivered_at: null }];
  await answer(page, {
    "GET /api/payments": json(DAY_MONEY),
    "GET /api/no-shows": json(NO_SHOWS),
    "GET /api/no-shows/disputes": json({ disputes, more: false }),
    "GET /api/no-shows/decided": json(DECIDED),
  });
  await page.clock.setFixedTime(TASKS_READ_ON);
  await page.goto("/payments");
  const whatsapp = disputeCard(page)
    .getByRole("term")
    .filter({ hasText: /^WhatsApp$/ })
    .locator("+ dd");
  await expect(whatsapp).toHaveText(opsCopy.clients.links.unsent);
});

test("takes Refund and Uphold only once the note is written, and sends the ruling with it", async ({ page }) => {
  await open(page);
  const card = disputeCard(page);
  for (const ruling of [opsCopy.noShows.dispute.refund, opsCopy.noShows.dispute.uphold]) {
    await card.getByRole("button", { name: ruling }).click();
    await expect(card.getByLabel(opsCopy.noShows.dispute.reason.label), ruling).toBeFocused();
    await expect(page.getByRole("dialog"), ruling).toHaveCount(0);
  }
  await card.getByLabel(opsCopy.noShows.dispute.reason.label).fill("The bell was broken that week");

  const sent = page.waitForRequest((request) => request.url().includes("/ruling") && request.method() === "POST");
  // Read again once ruled, as the board does: the dispute has gone.
  await answer(page, {
    "GET /api/no-shows/disputes": json({ disputes: [], more: false }),
    [RULE]: json({ ruled: true }),
  });
  await card.getByRole("button", { name: opsCopy.noShows.dispute.refund }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Refund/ })
    .click();
  expect((await sent).postDataJSON()).toEqual({ ruling: "refunded", reason: "The bell was broken that week" });
  await expect(page.getByText(DISPUTED)).toBeHidden();
  await expect(
    page.getByRole("region", { name: DISPUTES_QUEUE }).getByText(opsCopy.noShows.dispute.none),
  ).toBeVisible();
  // The dispute is gone, so the keyboard goes to the queue's heading.
  await expect(page.getByRole("heading", { name: DISPUTES_QUEUE })).toBeFocused();
});

test("upholds a charge with its note", async ({ page }) => {
  await open(page);
  const card = disputeCard(page);
  await card.getByLabel(opsCopy.noShows.dispute.reason.label).fill("They rang twice and waited");
  const sent = page.waitForRequest((request) => request.url().includes("/ruling") && request.method() === "POST");
  await card.getByRole("button", { name: opsCopy.noShows.dispute.uphold }).click();
  expect((await sent).postDataJSON()).toEqual({ ruling: "upheld", reason: "They rang twice and waited" });
});

test("says so when someone else has ruled on the dispute already", async ({ page }) => {
  await open(page, undefined, undefined, fails(404, "not_found"));
  const card = disputeCard(page);
  await card.getByLabel(opsCopy.noShows.dispute.reason.label).fill("The bell was broken");
  await card.getByRole("button", { name: opsCopy.noShows.dispute.uphold }).click();
  await expect(page.getByText(opsCopy.noShows.dispute.errors.not_found)).toBeVisible();
});

test("says so when nothing was charged on the day", async ({ page }) => {
  await answer(page, {
    "GET /api/payments": json({
      ...DAY_MONEY,
      collected: 0,
      refunds_processing: 0,
      refunded: 0,
      charged: 0,
      charges: [],
    }),
    "GET /api/no-shows": json(NO_SHOWS),
  });
  await page.clock.setFixedTime(TASKS_READ_ON);
  await page.goto("/payments");
  await expect(page.getByText("No charges today.")).toBeVisible();
  // A day on which nothing came in is a nought, which is true and not a guess.
  await expect(page.getByRole("region", { name: MONEY, exact: true }).getByText("Rs. 0").first()).toBeVisible();
  await expect(page.getByText("not charged yet")).toBeHidden();
});

test("says so when the day’s money cannot be loaded, and leaves the queue standing", async ({ page }) => {
  await answer(page, { "GET /api/payments": fails(503, "unavailable"), "GET /api/no-shows": json(NO_SHOWS) });
  await page.goto("/payments");
  await expect(page.getByRole("alert")).toContainText(opsCopy.states.failed);
  await expect(page.getByText(FIRST)).toBeVisible();
});

test("reads the queue of undecided cases, not every case", async ({ page }) => {
  const asked = page.waitForRequest((request) => request.url().includes("/api/no-shows?"));
  await open(page);
  expect(new URL((await asked).url()).searchParams.get("decision")).toBe("undecided");
});
