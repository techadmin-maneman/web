// Dispatch as the redesign draws it (docs/decisions/0332-the-rest-as-drawn.md): a visit booked from the board's head for
// a client found by name, the board read again after; and the day with each technician's initials, one in training
// said as such, and the legend beneath it. Every name and number here is made up.

import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { BOARD, CLIENT, json, RECORD, ROOM, TASKS_READ_ON, type Answers, type OpsReply } from "./fixtures.ts";
import { AVAILABILITY, LINK_SENT, panel, WINDOWS } from "./book-visit-fixtures.ts";
import { READ_BOARD, READ_ROOM } from "./dispatch-fixtures.ts";
import { answer } from "./answer.ts";
import { CLOSE } from "../../packages/ui/words.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";

const copy = opsCopy.dispatch;
const write = opsCopy.tasks.write;

const FOUND = {
  clients: [
    {
      id: CLIENT.id,
      name: CLIENT.name,
      mobile: "+91 98100 04417",
      stage: "active",
      next_visit: null,
      under_way: false,
      not_a_client: false,
      second_number: null,
      city: "Gurgaon",
      same_address: false,
    },
  ],
  more: false,
} satisfies OpsReply<"/api/clients/find", "post">;

/** Dispatch on the fixed day, the board's reads counted, with `more` answered beside it. */
async function openDispatch(page: import("@playwright/test").Page, more: Answers = {}) {
  const reads = { board: 0 };
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, {
    [READ_BOARD]: (route) => {
      reads.board += 1;
      return json(BOARD)(route);
    },
    [READ_ROOM]: json(ROOM),
    ...more,
  });
  await page.goto("/dispatch");
  await expect(page.getByRole("heading", { level: 1, name: copy.title })).toBeVisible();
  return reads;
}

/** Book a visit from the head, the client found by name and chosen. */
async function chooseRohit(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: opsCopy.clients.visits.book.open }).click();
  const drawer = page.getByRole("dialog", { name: copy.book.title });
  await drawer.getByLabel(write.client, { exact: true }).fill("Rohit");
  await drawer.getByRole("button", { name: write.find }).click();
  await drawer.getByRole("button", { name: write.chooseLabel(CLIENT.name) }).click();
  return drawer;
}

test("books a visit for a client found from the head, and reads the board again once it is booked", async ({
  page,
}) => {
  const reads = await openDispatch(page, {
    "POST /api/clients/find": json(FOUND),
    [`GET /api/clients/${CLIENT.id}`]: json(RECORD),
    [AVAILABILITY]: json(WINDOWS),
    "POST /api/visits": json(LINK_SENT, 201),
  });
  await chooseRohit(page);
  const booking = panel(page);
  await expect(booking).toBeVisible();
  await booking.getByRole("radio", { name: "12 pm", exact: true }).check();
  await booking
    .getByLabel(opsCopy.clients.visits.book.technician, { exact: true })
    .selectOption({ label: "Sandeep Rawat" });
  await booking.getByRole("button", { name: opsCopy.clients.visits.book.bookAt("Thu 23 Sep", "12 pm") }).click();
  const booked = booking.getByRole("status").filter({ hasText: "Payment link sent for Rs. 2,000." });
  await expect(booked).toContainText("Service visit, Thu 23 Sep, 12 pm, with Sandeep Rawat.");
  const before = reads.board;
  await booking.getByRole("button", { name: CLOSE }).click();
  await expect.poll(() => reads.board).toBeGreaterThan(before);
});

test("says in the drawer that an erased client cannot be booked, and starts again once it is closed", async ({
  page,
}) => {
  await openDispatch(page, {
    "POST /api/clients/find": json(FOUND),
    [`GET /api/clients/${CLIENT.id}`]: json({
      id: CLIENT.id,
      erased_at: "2027-09-01T06:00:00.000Z",
      visits: { upcoming: [], past: [] },
      payments: [],
      payment_links: [],
      invoices: [],
    }),
  });
  const drawer = await chooseRohit(page);
  await expect(drawer.getByText(copy.book.erased)).toBeVisible();
  await drawer.getByRole("button", { name: CLOSE }).click();
  await expect(drawer).toHaveCount(0);
  // Opened again, it asks who the visit is for from the start.
  await page.getByRole("button", { name: opsCopy.clients.visits.book.open }).click();
  await expect(
    page.getByRole("dialog", { name: copy.book.title }).getByLabel(write.client, { exact: true }),
  ).toBeVisible();
});

test("draws each technician's initials, one in training as not taking visits, and the legend beneath the day", async ({
  page,
}) => {
  const technicians = BOARD.technicians.map((each, at) =>
    at === 3 ? { ...each, training_until: "2027-12-31", days: each.days.map((day) => ({ ...day, blocks: [] })) } : each,
  );
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, { [READ_BOARD]: json({ ...BOARD, technicians }), [READ_ROOM]: json(ROOM) });
  await page.goto("/dispatch");
  const day = page.getByRole("table", { name: copy.day.label("Fri 19 Sep") });
  const trainee = technicians[3];
  if (trainee === undefined) throw new Error("the board has no fourth technician");
  const row = day.getByRole("row").filter({ has: page.getByRole("rowheader", { name: new RegExp(trainee.name) }) });
  await expect(row.getByRole("rowheader")).toContainText(trainee.initials);
  await expect(row).toContainText(copy.board.training);
  await expect(page.getByText(copy.legend.ghost, { exact: true })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});
