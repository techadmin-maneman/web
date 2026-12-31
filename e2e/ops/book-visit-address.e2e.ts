// Book a visit asks for a whole address, in a pincode we come to, before it offers a day (./book-visit.e2e.ts has the
// booking itself): from the client's page, Tasks, Dispatch and a recall. An address saved in the drawer changes what the
// windows are answered with, as it does for real. Every name, number and address is made up.

import type { Locator, Page, Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, BOARD, CLIENT, fails, json, RECORD, ROOM, TASKS, TASKS_READ_ON } from "./fixtures.ts";
import type { Answer, Answers, Call, OpsReply } from "./answer.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { quality } from "../../apps/ops/src/content/quality.ts";
import { givenAddress } from "../../apps/ops/src/content/given-address.ts";
import { CLOSE, DISMISS } from "../../packages/ui/words.ts";
import { AVAILABILITY, IMRAN, LINK_SENT, openVisits, panel, WINDOWS } from "./book-visit-fixtures.ts";
import { READ_BOARD, READ_ROOM } from "./dispatch-fixtures.ts";
import { allBut, holding } from "./fixtures/whoami.ts";
import { PLAIN } from "./tasks-fixtures.ts";

const copy = opsCopy.clients.visits.book;
const BOOK: Call = "POST /api/visits";
const SAVE: Call = `POST /api/clients/${CLIENT.id}/address`;

type Offered = OpsReply<"/api/visits/availability">;
type Saved = NonNullable<Offered["address"]>;

/** The address given on the phone, as the API answers the save. */
const GIVEN: Saved = {
  line1: "Sunrise Greens",
  line2: null,
  locality: "Sector 65",
  city: "Gurgaon",
  pincode: "122018",
  access_notes: null,
  building: null,
  flat: "Flat 1203",
  floor: null,
  tower: null,
  landmark: null,
  given_to_ops: { by: "ops@localhost", at: "2027-09-22T05:12:00.000Z" },
};
const FAR: Saved = { ...GIVEN, pincode: "400050", city: "Mumbai" };

/**
 * The windows and the save, as the API gives them: refused by `refusalOf` while the address stands as it does, and no
 * days with a refusal. `at` is what stands now, for a test to change; `asked` is each read's query, `saved` each address sent.
 */
function addressed(
  start: Saved | null,
  refusalOf: (address: Saved | null, kind: string) => Offered["address_refusal"],
  more: Partial<Offered> = {},
) {
  const at: { address: Saved | null; days: Offered["days"] } = { address: start, days: WINDOWS.days };
  const asked: Record<string, string>[] = [];
  const saved: unknown[] = [];
  const read: Answer = (route) => {
    const query = Object.fromEntries(new URL(route.request().url()).searchParams);
    asked.push(query);
    const refusal = refusalOf(at.address, query.kind ?? "");
    const body = {
      ...WINDOWS,
      ...more,
      kind: (query.kind ?? "service") as Offered["kind"],
      address: at.address,
      address_pincode: at.address?.pincode ?? null,
      address_refusal: refusal,
      days: refusal === null ? at.days : [],
    } satisfies Offered;
    return json(body)(route);
  };
  const save: Answer = (route) => {
    const sent = route.request().postDataJSON() as Saved;
    saved.push(sent);
    at.address = { ...GIVEN, line1: sent.line1, flat: sent.flat, pincode: sent.pincode, city: sent.city };
    return json(at.address)(route);
  };
  return { at, asked, saved, answers: { [AVAILABILITY]: read, [SAVE]: save } satisfies Answers };
}

const needsOne = (address: Saved | null) => (address === null ? "address_required" : null);
const notFar = (address: Saved | null) => (address?.pincode === FAR.pincode ? "not_served" : null);

const addressForm = (booking: Locator) => booking.getByRole("form", { name: givenAddress.title });
const day = (booking: Locator) => booking.getByRole("radio", { name: /^Thursday 23 September/ });

/** No day, no time and no Book: nothing of a booking that cannot be made. */
async function offersNothing(booking: Locator) {
  await expect(booking.getByText(copy.full, { exact: true })).toHaveCount(0);
  await expect(booking.getByRole("heading", { name: copy.step(2, copy.day) })).toHaveCount(0);
  await expect(booking.getByRole("heading", { name: copy.step(3, copy.time) })).toHaveCount(0);
  await expect(booking.getByRole("button", { name: new RegExp(`^(${copy.chooseTime}|${copy.book} )`) })).toHaveCount(0);
}

/** The address read out on the phone, typed and saved in the drawer. */
async function giveAddress(booking: Locator) {
  const form = addressForm(booking);
  await form.getByRole("combobox", { name: givenAddress.building.label }).fill(GIVEN.line1);
  await form.getByLabel(givenAddress.flat).fill("Flat 1203");
  await form.getByLabel(givenAddress.locality).fill(GIVEN.locality);
  await form.getByLabel(givenAddress.city).fill(GIVEN.city);
  await form.getByLabel(givenAddress.pincode).fill(GIVEN.pincode);
  await booking.getByRole("button", { name: givenAddress.save }).click();
}

const openFromHead = (page: Page) => page.getByRole("button", { name: copy.open }).first().click();

/** A task done by booking, for this client, on the board. */
const board = (group: string, facts: object) =>
  ({
    ...TASKS,
    groups: [
      {
        group,
        count: 1,
        ...PLAIN,
        tasks: [
          {
            id: "95000000-0000-4000-8000-000000000001",
            person: { id: CLIENT.id, name: CLIENT.name },
            facts: { group, ...facts },
            detail: "",
            since: "2027-09-21T06:00:00.000Z",
            due: "2027-09-23T06:00:00.000Z",
            owner: null,
          },
        ],
      },
    ],
  }) as OpsReply<"/api/tasks">;

/** A consultation and fit asked for in one visit, on Friday morning, with a code. */
const ASKED = board("consultation_request", {
  date: "2027-09-24",
  window: "morning",
  one_visit: true,
  discount_code: "TENPC",
  first_fit: null,
});

async function openTask(page: Page, answers: Answers) {
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, { "GET /api/tasks": json(ASKED), ...answers });
  await page.goto("/tasks");
  const tasks = page.getByRole("region", { name: opsCopy.tasks.title });
  await tasks.getByRole("button", { name: `${copy.open} · ${CLIENT.name}` }).click();
  return panel(page);
}

test("asks for the address on the client’s page, then offers the days in the same drawer, the page showing it", async ({
  page,
}) => {
  const api = addressed(null, needsOne);
  let reads = 0;
  await openVisits(page, {
    ...api.answers,
    [`GET /api/clients/${CLIENT.id}`]: (route: Route) => {
      reads += 1;
      return json({ ...RECORD, address: null })(route);
    },
  });
  await expect(page.getByText(opsCopy.clients.visits.noAddress)).toBeVisible();
  await openFromHead(page);
  const booking = panel(page);
  await expect(addressForm(booking)).toBeVisible();
  await expect(booking.getByText(givenAddress.title)).toBeVisible();
  await offersNothing(booking);
  expect(await booking.locator("form form").count()).toBe(0);
  expect(await axeViolations(page)).toEqual([]);

  const before = reads;
  await giveAddress(booking);
  await expect(day(booking)).toBeVisible();
  await expect(addressForm(booking)).toHaveCount(0);
  // What had the keyboard went with the form: it is on the drawer's heading, not lost.
  await expect(booking.getByRole("heading", { name: copy.title(CLIENT.name) })).toBeFocused();
  expect(api.saved).toHaveLength(1);
  // The page behind has it already, its record not read again.
  await expect(page.getByText("Flat 1203, Sunrise Greens, Sector 65, Gurgaon 122018")).toHaveCount(1);
  expect(reads).toBe(before);
});

test("keeps what a task asked for through the save: the kind, the day, the window and the code", async ({ page }) => {
  const api = addressed(null, needsOne);
  const sent: unknown[] = [];
  const booking = await openTask(page, {
    ...api.answers,
    [BOOK]: async (route) => {
      sent.push(route.request().postDataJSON());
      await json({ ...LINK_SENT, date: "2027-09-24", window: "morning", technician: IMRAN }, 201)(route);
    },
  });
  await offersNothing(booking);
  await giveAddress(booking);
  await expect(booking.getByRole("radio", { name: copy.kinds.one_visit, exact: true })).toBeChecked();
  await expect(booking.getByRole("radio", { name: /^Friday 24 September/ })).toBeChecked();
  await expect(booking.getByLabel(copy.code)).toHaveValue("TENPC");
  await booking.getByRole("button", { name: /^Book Fri 24 Sep/ }).click();
  await expect(booking.getByRole("status")).toContainText("Payment link sent");
  const asked = { kind: "first_fit", one_visit: true, date: "2027-09-24", window: "morning", code: "TENPC" };
  expect(sent).toEqual([expect.objectContaining(asked)]);
  // Read before and after the save for the same booking.
  expect(api.asked).toHaveLength(2);
  expect(api.asked[1]).toEqual(api.asked[0]);
});

test("asks for the address in Dispatch’s drawer, then offers the days in it", async ({ page }) => {
  const api = addressed(null, needsOne);
  const found = {
    ...{ id: CLIENT.id, name: CLIENT.name, mobile: "+91 98100 04417", stage: "active" as const, next_visit: null },
    ...{ under_way: false, not_a_client: false, in_clients: true, second_number: null, city: "Gurgaon" },
    same_address: false,
  };
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, {
    [READ_BOARD]: json(BOARD),
    [READ_ROOM]: json(ROOM),
    "POST /api/clients/find": json({ clients: [found], more: false }),
    [`GET /api/clients/${CLIENT.id}`]: json({ ...RECORD, address: null }),
    ...api.answers,
  });
  await page.goto("/dispatch");
  await page.getByRole("button", { name: copy.open }).click();
  const finding = page.getByRole("dialog", { name: opsCopy.dispatch.book.title });
  await finding.getByLabel(opsCopy.tasks.write.client, { exact: true }).fill("Rohit");
  await finding.getByRole("button", { name: CLIENT.name }).click();
  const booking = panel(page);
  await offersNothing(booking);
  await giveAddress(booking);
  await expect(day(booking)).toBeVisible();
  await expect(booking.getByRole("radio", { name: copy.kinds.service, exact: true })).toBeChecked();
});

/** A lot recalled, one hair patch of it worn by this client. */
const RECALL = {
  ...{ id: "rc-1", number: 1, lot_id: "lot-1", lot_code: "BAD-0921", consumable_code: "hs-1", name: "Essential 8x10" },
  ...{ unit: "piece", sku: "piece", sku_size: 1, reason: "Knots shedding", raised_at: "2027-09-21T06:30:00.000Z" },
  closed_at: null,
};
const WORN = { piece_id: "piece-1", piece_code: "MM-ESS-0000001-A", due_on: "2027-09-21" };
const FREE = { amount: 0, amount_ex_gst: 0, gst_percent: 0 };
const RATES = {
  ...{ since: "2026-09-21", fewest_fitted: 10, by_code: [], by_lot: [], by_supplier: [], by_technician: [] },
  by_reason: [],
} satisfies OpsReply<"/api/quality/failures">;

test("books the replacement free from a recall, as a step of its drawer, and Back shows the recall as it stands", async ({
  page,
}) => {
  let worn = [{ ...WORN, person_id: CLIENT.id, person: CLIENT.name }];
  const api = addressed(null, needsOne, {
    owed: [{ id: WORN.piece_id, why: "recall", piece_code: WORN.piece_code, since: RECALL.raised_at }],
  });
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, {
    "GET /api/recalls": json({ recalls: [RECALL], lots: [] }),
    "GET /api/recalls/{id}": (route) => json({ ...RECALL, held: [], worn, clients: worn.length })(route),
    [BOOK]: json(
      {
        ...LINK_SENT,
        outcome: "booked",
        visit_id: "33000000-0000-4000-8000-000000000011",
        pays: "nothing",
        price: FREE,
        link: null,
      },
      201,
    ),
    "GET /api/quality/failures": json(RATES),
    "GET /api/stock/expiry-risk": json({ total_value: 0, lots: [] }),
    ...api.answers,
  });
  await page.goto("/quality");
  await page
    .getByRole("radiogroup", { name: quality.show })
    .getByRole("radio", { name: new RegExp(`^${quality.recalls}`) })
    .click();
  await page.getByRole("button", { name: quality.view(quality.number(1)) }).click();
  const book = page.getByRole("button", { name: quality.bookFreeLabel(CLIENT.name) });
  await book.click();
  const booking = panel(page);
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await booking.getByRole("button", { name: DISMISS.back, exact: true }).click();
  await expect(book).toBeFocused();
  await book.click();
  await offersNothing(booking);
  await giveAddress(booking);
  await expect(day(booking)).toBeVisible();
  await expect(booking.getByRole("radio", { name: copy.kinds.replacement, exact: true })).toBeChecked();
  await expect(booking.getByText(copy.pays.covered)).toBeVisible();

  await booking.getByRole("radio", { name: "12:00 pm", exact: true }).check();
  await booking.getByRole("button", { name: copy.bookAt("Thu 23 Sep", "12:00 pm") }).click();
  await expect(booking.getByRole("status")).toContainText(copy.outcomes.booked);
  // The recall is read again as Back shows it: replaced since, they wear it no more.
  worn = [];
  await booking.getByRole("button", { name: DISMISS.back, exact: true }).click();
  const recall = page.getByRole("dialog", { name: quality.number(1) });
  await expect(recall).toContainText(quality.noneWorn);
  await expect(recall.getByText(copy.outcomes.booked, { exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
});

test("opens the form on the parts already saved", async ({ page }) => {
  const part = { ...GIVEN, locality: "" };
  const api = addressed(part, (address) => (address?.locality === "" ? "address_required" : null));
  await openVisits(page, api.answers);
  await openFromHead(page);
  const form = addressForm(panel(page));
  await expect(form.getByRole("combobox", { name: givenAddress.building.label })).toHaveValue(GIVEN.line1);
  await expect(form.getByLabel(givenAddress.pincode)).toHaveValue(GIVEN.pincode);
  await expect(form.getByLabel(givenAddress.locality)).toHaveValue("");
  await panel(page).getByRole("button", { name: DISMISS.cancel }).click();
  await expect(panel(page)).toHaveCount(0);
});

test("says we don’t come to the pincode, never full, and offers the days once the address is replaced", async ({
  page,
}) => {
  const api = addressed(FAR, notFar);
  await openVisits(page, api.answers);
  await openFromHead(page);
  const booking = panel(page);
  await expect(booking.getByText(givenAddress.notServed(FAR.pincode))).toBeVisible();
  await offersNothing(booking);
  expect(await axeViolations(page)).toEqual([]);

  const replace = booking.getByRole("button", { name: givenAddress.change });
  await replace.click();
  const step = page.getByRole("dialog", { name: givenAddress.title });
  await expect(step.getByLabel(givenAddress.pincode)).toHaveValue(FAR.pincode);
  await step.getByRole("button", { name: DISMISS.cancel }).click();
  await expect(replace).toBeFocused();

  await replace.click();
  await step.getByLabel(givenAddress.city).fill(GIVEN.city);
  await step.getByLabel(givenAddress.pincode).fill(GIVEN.pincode);
  await step.getByRole("button", { name: givenAddress.save }).click();
  await expect(day(booking)).toBeVisible();
  await expect(booking.getByText(givenAddress.notServed(FAR.pincode))).toHaveCount(0);
});

test("takes a service visit where a paused pincode takes no demo, the kind changed in the drawer", async ({ page }) => {
  const api = addressed(GIVEN, (_address, kind) => (kind === "consultation" ? "not_served" : null));
  await openVisits(page, api.answers);
  await openFromHead(page);
  const booking = panel(page);
  await expect(day(booking)).toBeVisible();
  await booking.getByRole("radio", { name: copy.kinds.consultation, exact: true }).click();
  await expect(booking.getByText(givenAddress.notServed(GIVEN.pincode))).toBeVisible();
  await offersNothing(booking);
  await booking.getByRole("radio", { name: copy.kinds.service, exact: true }).click();
  await expect(day(booking)).toBeVisible();
});

for (const [said, address] of [
  [opsCopy.clients.visits.noAddress, null],
  [givenAddress.incomplete, { ...GIVEN, city: "" }],
] as const)
  test(`says "${said}" to someone who may book and not save an address`, async ({ page }) => {
    const api = addressed(address, () => "address_required");
    await openVisits(page, { ...api.answers, "GET /api/whoami": allBut((call) => call.endsWith("/address")) });
    await openFromHead(page);
    const booking = panel(page);
    await expect(booking.getByText(said, { exact: true })).toBeVisible();
    await expect(addressForm(booking)).toHaveCount(0);
    await offersNothing(booking);
  });

test("turns to the address where a booking is refused for want of one, and lets the time picked go", async ({
  page,
}) => {
  const api = addressed(GIVEN, needsOne);
  await openVisits(page, {
    ...api.answers,
    [BOOK]: async (route) => {
      // Gone meanwhile; at the next address nobody is free at noon.
      api.at.address = null;
      api.at.days = WINDOWS.days.map((each) => ({
        ...each,
        starts: each.starts.filter(({ time }) => time !== "12:00"),
      }));
      await fails(409, "address_required")(route);
    },
  });
  await openFromHead(page);
  const booking = panel(page);
  await booking.getByRole("radio", { name: "12:00 pm", exact: true }).check();
  await booking.getByRole("button", { name: /^Book Thu 23 Sep/ }).click();
  await expect(addressForm(booking)).toBeVisible();
  await offersNothing(booking);
  await giveAddress(booking);
  await expect(day(booking)).toBeChecked();
  await expect(booking.getByRole("button", { name: copy.chooseTime })).toBeDisabled();
});

test("lets a task’s window go too, once a booking in it is refused for its address", async ({ page }) => {
  const api = addressed(GIVEN, needsOne);
  const booking = await openTask(page, {
    ...api.answers,
    [BOOK]: async (route) => {
      api.at.address = null;
      await fails(409, "address_required")(route);
    },
  });
  await booking.getByRole("button", { name: /^Book Fri 24 Sep/ }).click();
  await giveAddress(booking);
  await expect(booking.getByRole("radio", { name: /^Friday 24 September/ })).toBeChecked();
  await expect(booking.getByRole("button", { name: copy.chooseTime })).toBeDisabled();
});

test("lets the time picked go where another kind is stopped by the address, and still shows the code typed", async ({
  page,
}) => {
  const api = addressed(GIVEN, (_address, kind) => (kind === "consultation" ? "not_served" : null));
  await openVisits(page, api.answers);
  await openFromHead(page);
  const booking = panel(page);
  await booking.getByRole("radio", { name: "12:00 pm", exact: true }).check();
  await booking.getByRole("button", { name: copy.addCode }).click();
  await booking.getByLabel(copy.code).fill("TENPC");
  await booking.getByRole("radio", { name: copy.kinds.consultation, exact: true }).click();
  await expect(booking.getByText(givenAddress.notServed(GIVEN.pincode))).toBeVisible();
  await expect(booking.getByRole("radio", { name: copy.kinds.consultation, exact: true })).toBeFocused();
  await booking.getByRole("radio", { name: copy.kinds.service, exact: true }).click();
  await expect(booking.getByLabel(copy.code)).toHaveValue("TENPC");
  await expect(booking.getByRole("button", { name: copy.chooseTime })).toBeDisabled();
});

test("lets Growth save a lead’s address from their task, and offers the days", async ({ page }) => {
  const api = addressed(null, needsOne);
  const booking = await openTask(page, { ...api.answers, "GET /api/whoami": holding("growth") });
  await giveAddress(booking);
  await expect(booking.getByRole("radio", { name: /^Friday 24 September/ })).toBeChecked();
});

test("still says Full of each day nobody is free on, at an address we come to", async ({ page }) => {
  const days = WINDOWS.days.map((each) => ({ ...each, starts: [] }));
  await openVisits(page, { [AVAILABILITY]: json({ ...WINDOWS, days }) });
  await openFromHead(page);
  const booking = panel(page);
  await expect(booking.getByText(copy.full, { exact: true })).toHaveCount(days.length);
  await expect(booking.getByText(copy.noDays)).toBeVisible();
  await booking.getByRole("button", { name: CLOSE }).click();
});
