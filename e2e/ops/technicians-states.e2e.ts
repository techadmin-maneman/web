// The roster and a technician's page as the redesign draws them (docs/decisions/0330-technicians-and-their-pay-as-drawn.md):
// each technician's state and grade, their home and grade in the head, their week from Sunday with each day's hours, and
// what their kit is short of for booked visits, with a count asked for from its row. Every name and
// number here is made up.

import { expect, test } from "../support.ts";
import {
  BOARD,
  fails,
  json,
  RAVI,
  signedInLocally,
  STOCK,
  TECHNICIANS,
  type Answers,
  type OpsReply,
} from "./fixtures.ts";
import { FAIZAN, IMRAN, SANDEEP, READ_ROSTER, READ_STOCK, backToRoster, open, pageOf } from "./technicians-fixtures.ts";
import { states } from "../../packages/ui/words.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { counts } from "../../apps/ops/src/content/counts.ts";
import { allBut } from "./fixtures/whoami.ts";
import { spokenOn } from "./spoken.ts";

const copy = opsCopy.technicians;
const SENIOR = "9a000000-0000-4000-8000-000000000001";
const [imran, sandeep, faizan] = TECHNICIANS.technicians;

/** Pay's read: Imran a senior, Sandeep with no grade, Faizan outside the person's reach for pay. */
const PAY = {
  today: "2027-09-22",
  kinds: ["service"],
  cities: ["Gurgaon"],
  max_amount: 1000000,
  grades: [{ id: SENIOR, name: "Senior", technicians: 1 }],
  technicians: [
    { id: IMRAN, name: "Imran Qureshi", city: "Gurgaon", grade_id: SENIOR },
    { id: SANDEEP, name: "Sandeep Yadav", city: "Gurgaon", grade_id: null },
  ],
  rates: [],
  rate_history: [],
  grade_history: [],
} satisfies OpsReply<"/api/technician-pay">;

/** Seventeen tape strips for Imran's allotted visits, against none held as the demand read it. */
const SHORT = {
  days: 28,
  kits_short: [
    {
      technician_id: IMRAN,
      technician: "Imran Qureshi",
      city: "Gurgaon",
      consumable_code: "tape_strips",
      expected: 17,
      held: 0,
    },
  ],
} satisfies OpsReply<"/api/stock/demand">;

/** Imran's kit: three tape strips since the demand was read, solvent with none on record, and no hair system. */
const KIT = {
  ...STOCK,
  consumables: [
    ...STOCK.consumables,
    {
      code: "hs-1",
      name: "Test Essential · 8 × 10 in · #1B",
      unit: "piece",
      tool: false,
      sku: "piece",
      sku_size: 1,
      retired: false,
      hair_system: true,
      reorder_kit: null,
      reorder_central: null,
      reorder_store: null,
    },
  ],
  holdings: [
    {
      consumable_code: "tape_strips",
      place_id: IMRAN,
      quantity: 3,
      low: true,
      counted_at: null,
      reserved: 0,
      free: 3,
      lots: [],
    },
    {
      consumable_code: "solvent",
      place_id: IMRAN,
      quantity: 0,
      low: false,
      counted_at: null,
      reserved: 0,
      free: 0,
      lots: [],
    },
  ],
} satisfies OpsReply<"/api/stock">;

/** A count of Imran's tape strips, started. */
const STARTED = {
  task: {
    id: "ct-9",
    place_id: IMRAN,
    place: "Imran Qureshi",
    item: { consumable_code: "tape_strips", name: "Tape strips" },
    count_class: "weekly" as const,
    due_on: "2027-09-22",
    state: "open" as const,
  },
  items: [
    {
      consumable_code: "tape_strips",
      name: "Tape strips",
      unit: "strip",
      sku: "strip",
      sku_size: 1,
      state: "to_count" as const,
      labelled: false,
      unknown_labels: [],
    },
  ],
};

/** The roster opened by someone who may make every call, whoami answered at once so access settles. */
const openAll = (page: Parameters<typeof open>[0], changed: Answers = {}) =>
  open(page, { "GET /api/whoami": signedInLocally(["Gurgaon", "Delhi"]), ...changed });

const rowOf = (page: Parameters<typeof open>[0], name: string) =>
  page.getByRole("table").first().getByRole("row").filter({ hasText: name });

test("says the kits couldn't be read, and gives no state rather than working", async ({ page }) => {
  await openAll(page, { "GET /api/stock/demand": fails(503, "unavailable") });
  await expect(page.getByRole("alert").filter({ hasText: copy.kitsUnread })).toBeVisible();
  const status = rowOf(page, "Imran Qureshi").getByRole("cell").last();
  await expect(status).toContainText(states.none);
  await expect(status).not.toContainText(copy.states.working);
});

test("gives each technician their state: in training through its day, away today, kit short, else working", async ({
  page,
}) => {
  const roster = {
    ...TECHNICIANS,
    technicians: [
      // Training holds through the day it ends, as booking reads it.
      { ...imran, training_end_date: "2027-09-22" },
      // Away today and short too: away comes first.
      {
        ...sandeep,
        leave: [
          {
            id: "89000000-0000-4000-8000-000000000009",
            from: "2027-09-21",
            to: "2027-09-23",
            from_time: null,
            to_time: null,
            note: null,
          },
        ],
      },
      // Its day passed: out of training, with nobody marking it done.
      { ...faizan, training_end_date: "2027-09-21" },
    ],
  };
  const short = { ...SHORT, kits_short: [...SHORT.kits_short, { ...SHORT.kits_short[0], technician_id: SANDEEP }] };
  await openAll(page, { [READ_ROSTER]: json(roster), "GET /api/stock/demand": json(short) });
  await expect(rowOf(page, "Imran Qureshi")).toContainText(copy.states.training);
  await expect(rowOf(page, "Sandeep Yadav")).toContainText(copy.states.away);
  await expect(rowOf(page, "Faizan Ali")).toContainText(copy.states.working);

  await openAll(page, {
    "GET /api/stock/demand": json({ ...SHORT, kits_short: [{ ...SHORT.kits_short[0], technician_id: FAIZAN }] }),
  });
  await expect(rowOf(page, "Faizan Ali")).toContainText(copy.states.kit_short);
  await expect(rowOf(page, "Imran Qureshi")).toContainText(copy.states.working);
});

test("shows each technician's grade to those whose access gives grades, and no grade where pay has none", async ({
  page,
}) => {
  await openAll(page, { "GET /api/technician-pay": json(PAY) });
  await expect(page.getByRole("columnheader", { name: copy.gradeColumn })).toBeVisible();
  await expect(rowOf(page, "Imran Qureshi")).toContainText("Senior");
  await expect(rowOf(page, "Sandeep Yadav")).toContainText(copy.noGrade);
  // Outside the person's reach for pay: not said to have none.
  await expect(rowOf(page, "Faizan Ali")).not.toContainText(copy.noGrade);
});

test("shows no Grade column, and reads no pay, to someone whose access gives no grades", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/technician-pay")) asked.push(request.url());
  });
  await open(page, { "GET /api/whoami": allBut((call) => call.includes("/api/technician-pay")) });
  await expect(rowOf(page, "Imran Qureshi")).toBeVisible();
  await expect(page.getByRole("columnheader", { name: copy.gradeColumn })).toHaveCount(0);
  expect(asked).toEqual([]);
});

test("names those switched off in a line beneath the fold's title", async ({ page }) => {
  await openAll(page, { [READ_ROSTER]: json({ ...TECHNICIANS, switched_off: [RAVI] }) });
  const off = page.getByRole("region", { name: copy.switchedOff });
  await expect(off).toContainText(copy.switchedOffLine(1));
});

test("gives their home and grade in the head, and the board's way only while they take visits", async ({ page }) => {
  const roster = {
    ...TECHNICIANS,
    technicians: [{ ...imran, home: { label: "Sector 45, Gurgaon" } }, sandeep, faizan],
  };
  await openAll(page, {
    [READ_ROSTER]: json({ ...roster, switched_off: [RAVI] }),
    "GET /api/technician-pay": json(PAY),
  });
  await pageOf(page, "Imran Qureshi");
  // Their home by its area: their city is beside it already.
  await expect(page.getByText(copy.head.home("Sector 45"), { exact: true })).toBeVisible();
  await expect(page.getByText(copy.head.grade("Senior"))).toBeVisible();
  await expect(page.getByRole("link", { name: copy.week.open })).toBeVisible();

  await backToRoster(page);
  await pageOf(page, "Sandeep Yadav");
  await expect(page.getByText(copy.noGrade, { exact: true })).toBeVisible();

  // The board lists only those taking visits.
  await backToRoster(page);
  await pageOf(page, "Ravi Kumar");
  await expect(page.getByRole("main")).toContainText(copy.head.off);
  await expect(page.getByRole("link", { name: copy.week.open })).toHaveCount(0);
});

test("reads their week from its Sunday, each day with their hours and today marked", async ({ page }) => {
  const roster = {
    ...TECHNICIANS,
    technicians: [{ ...imran, hours: [{ weekday: 1, starts: "09:00", ends: "20:00" }] }, sandeep, faizan],
  };
  const read = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/dispatch");
  const dates = ["2027-09-19", "2027-09-20", "2027-09-21", "2027-09-22", "2027-09-23", "2027-09-24", "2027-09-25"];
  await openAll(page, { [READ_ROSTER]: json(roster), "GET /api/dispatch": json({ ...BOARD, dates, technicians: [] }) });
  await pageOf(page, "Imran Qureshi");
  // 22 September 2027 is a Wednesday.
  expect(new URL((await read).url()).searchParams.get("from")).toBe("2027-09-19");
  const week = page.getByRole("main").getByRole("region", { name: copy.tabs.week });
  const days = week.getByRole("term");
  await expect(days.filter({ hasText: copy.week.hours("09:00", "20:00") })).toHaveCount(1);
  await expect(days.filter({ hasText: copy.week.off })).not.toHaveCount(0);
  await expect(week.locator("dt[aria-current='date']")).toContainText(", today");
});

test("says On leave on each day the whole of which they are away, with the visits still booked on it", async ({
  page,
}) => {
  const hours = [0, 1, 2, 3, 4, 5].map((weekday) => ({ weekday, starts: "09:00", ends: "20:00" }));
  const dates = ["2027-09-19", "2027-09-20", "2027-09-21", "2027-09-22", "2027-09-23", "2027-09-24", "2027-09-25"];
  const [first] = BOARD.technicians;
  const visit = first?.days.flatMap((day) => day.blocks).find((block) => block.client !== null);
  if (first === undefined || visit === undefined) throw new Error("the board has no visit to put on the day");
  const away = (from: string, to: string, times: readonly [string, string] | null, technician_id: string = IMRAN) => ({
    technician_id,
    from,
    to,
    from_time: times?.[0] ?? null,
    to_time: times?.[1] ?? null,
    note: null,
  });
  const board = {
    ...BOARD,
    dates,
    technicians: [
      {
        ...first,
        technician_id: IMRAN,
        days: dates.map((date) => ({
          date,
          blocks: date === "2027-09-24" ? [{ ...visit, starts_at: `${date}T04:30:00.000Z` }] : [],
        })),
      },
    ],
    leave: [
      // Begun the week before and over by today, the whole of Friday, a day off, and part of Thursday.
      away("2027-09-15", "2027-09-20", null),
      away("2027-09-24", "2027-09-25", null),
      away("2027-09-23", "2027-09-23", ["14:00", "17:00"]),
      away("2027-09-21", "2027-09-21", null, SANDEEP),
    ],
  } satisfies OpsReply<"/api/dispatch">;
  const roster = { ...TECHNICIANS, technicians: [{ ...imran, hours }, sandeep, faizan] };
  await openAll(page, { [READ_ROSTER]: json(roster), "GET /api/dispatch": json(board) });
  await pageOf(page, "Imran Qureshi");
  const week = page.getByRole("main").getByRole("region", { name: copy.tabs.week });
  const worked = copy.week.hours("09:00", "20:00");
  const said = [copy.week.onLeave, copy.week.onLeave, worked, worked, worked, copy.week.onLeave, copy.week.onLeave];
  await expect(week.getByRole("term")).toHaveText(said.map((words) => new RegExp(`${words}$`)));
  await expect(week.getByRole("link")).toHaveText(new RegExp(`^10:00 am · ${visit.client ?? ""}`));
  await expect(week.getByRole("link")).toHaveAttribute("href", new RegExp(visit.appointment_id));
  // On a phone a visit of one line has a finger's height.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => (await week.getByRole("link").boundingBox())?.height).toBeGreaterThanOrEqual(48);
});

test("says what the kit is short of against what it holds now, and asks for a count from the row", async ({ page }) => {
  const system = { ...SHORT.kits_short[0], consumable_code: "hs-1", expected: 1 };
  await openAll(page, {
    [READ_STOCK]: json(KIT),
    "GET /api/stock/demand": json({ ...SHORT, kits_short: [...SHORT.kits_short, system] }),
    "POST /api/count-tasks": json(STARTED, 201),
  });
  const main = await pageOf(page, "Imran Qureshi", "Kit");
  await expect(page.getByText(copy.figures.items(2))).toBeVisible();
  const tape = main.getByRole("row").filter({ hasText: "Tape strips" });
  // Seventeen needed, three held now: fourteen short, whatever the demand read held.
  await expect(tape).toContainText(copy.kit.shortBy("14 strips"));
  // Hair systems counted together, by the redesign's words; each is named in its row, one the kit holds none of at 0.
  await expect(main).toContainText(copy.kit.shortNotice(["14 tape strips", "1 hair patch"]));
  const systemRow = main.getByRole("row").filter({ hasText: "Test Essential · 8 × 10 in · #1B" });
  await expect(systemRow).toContainText("0 pieces");
  await expect(systemRow).toContainText(copy.kit.shortBy("1 piece"));
  await expect(systemRow.getByRole("button")).toHaveCount(0);
  // A count needs something on record to count against.
  await expect(main.getByRole("row").filter({ hasText: "Solvent" }).getByRole("button")).toHaveCount(0);

  const sent = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/count-tasks");
  await tape.getByRole("button", { name: copy.kit.askCount("Tape strips") }).click();
  expect((await sent).postDataJSON()).toEqual({ place_id: IMRAN, consumable_code: "tape_strips" });
  await expect(spokenOn(page)).toContainText(copy.kit.counting("Imran"));
});

test("says at the foot of the window when a count is refused, by the item", async ({ page }) => {
  await openAll(page, {
    [READ_STOCK]: json(KIT),
    "GET /api/stock/demand": json(SHORT),
    "POST /api/count-tasks": fails(403, "not_permitted"),
  });
  const main = await pageOf(page, "Imran Qureshi", "Kit");
  await main.getByRole("button", { name: copy.kit.askCount("Tape strips") }).click();
  await expect(page.getByRole("alert")).toHaveText(`Tape strips: ${counts.errors.not_permitted}`);
  await expect(page.getByRole("status").filter({ hasText: counts.errors.not_permitted })).toHaveCount(0);
});

test("offers no count to someone who may not ask for one", async ({ page }) => {
  await open(page, {
    "GET /api/whoami": allBut((call) => call === "POST /api/count-tasks"),
    [READ_STOCK]: json(KIT),
    "GET /api/stock/demand": json(SHORT),
  });
  const main = await pageOf(page, "Imran Qureshi", "Kit");
  await expect(main.getByRole("row").filter({ hasText: "Tape strips" })).toBeVisible();
  await expect(main.getByRole("columnheader", { name: copy.kit.columns.actions })).toHaveCount(0);
  await expect(main.getByRole("button", { name: copy.kit.askCount("Tape strips") })).toHaveCount(0);
});

test("says so when what the allotted visits need cannot be read, and reads it on Try again", async ({ page }) => {
  let failing = true;
  await openAll(page, {
    [READ_STOCK]: json(KIT),
    "GET /api/stock/demand": (route) => (failing ? route.abort() : json(SHORT)(route)),
  });
  const main = await pageOf(page, "Imran Qureshi", "Kit");
  await expect(main.getByText(copy.kit.shortUnread)).toBeVisible();
  failing = false;
  await main.getByRole("button", { name: states.retry }).click();
  await expect(main.getByRole("row").filter({ hasText: "Tape strips" })).toContainText(copy.kit.shortBy("14 strips"));
});
