import { expect, test } from "../support.ts";
import { SAID } from "../../packages/ui/words.ts";
import { axeViolations } from "../a11y.ts";
import {
  answer,
  fails,
  json,
  keeping,
  LEAVE_CANCELLED,
  LEAVE_RECORDED,
  NO_LEAVE,
  STOCK,
  type OpsReply,
} from "./fixtures.ts";
import { SANDEEP_LEAVE } from "./fixtures/technicians.ts";
import { expectNoBoxInATable } from "./no-box-in-a-table.ts";
import {
  IMRAN,
  SANDEEP,
  LEAVE,
  CANCEL,
  READ_STOCK,
  IMRANS_LEAVE,
  SANDEEPS_LEAVE,
  RECORD_LEAVE,
  PHONE,
  answersWith,
  open,
  pageOf,
  backToRoster,
} from "./technicians-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { WAITING_FOR } from "../../apps/ops/src/content/common.ts";
import { pressTwice } from "./twice.ts";
import { stock } from "../../apps/ops/src/content/stock.ts";
import { chooseDays, daysButton } from "./period.ts";
import { DATES } from "../../packages/ui/date-words.ts";

const INK = "rgb(22, 35, 58)";

// ---- Their kit -------------------------------------------------------------------------------------------------

test("lists what their kit holds, marking what is low, with the way to Stock", async ({ page }) => {
  const kit = {
    ...STOCK,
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
        quantity: 150,
        low: false,
        counted_at: "2027-09-20T06:00:00.000Z",
        reserved: 0,
        free: 150,
        lots: [],
      },
      {
        consumable_code: "solvent",
        place_id: SANDEEP,
        quantity: 40,
        low: false,
        counted_at: null,
        reserved: 0,
        free: 40,
        lots: [],
      },
    ],
  } satisfies OpsReply<"/api/stock">;
  await open(page, { [READ_STOCK]: json(kit) });
  const main = await pageOf(page, "Imran Qureshi", "Kit");

  const tape = main.getByRole("row").filter({ hasText: "Tape strips" });
  await expect(tape).toContainText("3 strips");
  await expect(tape).toContainText(stock.low);
  await expect(main.getByRole("row").filter({ hasText: "Solvent" })).toContainText("1 bottle + 50 ml");
  await expect(main.getByRole("row").filter({ hasText: "Solvent" })).toContainText("Mon 20 Sep");
  await expect(main.getByText("40 ml")).toBeHidden();
  // A movement is recorded on the tab itself, in the drawer Stock opens, starting at their kit.
  await expect(page.getByRole("button", { name: stock.record.title })).toBeVisible();
});

test("offers no movement on a kit the role sees but does not record at", async ({ page }) => {
  await open(page, { [READ_STOCK]: json({ ...STOCK, holdings: [], recordable_places: ["central"] }) });
  const main = await pageOf(page, "Imran Qureshi", "Kit");
  await expect(main.getByText(opsCopy.technicians.kit.none)).toBeVisible();
  await expect(page.getByRole("button", { name: stock.record.title })).toHaveCount(0);
});

test("says so when their kit holds nothing on record", async ({ page }) => {
  await open(page, { [READ_STOCK]: json({ ...STOCK, holdings: [] }) });
  const main = await pageOf(page, "Faizan Ali", "Kit");
  await expect(main.getByText(opsCopy.technicians.kit.none)).toBeVisible();
});

// ---- Leave ------------------------------------------------------------------------------------------------------

// Leave is recorded here (ADR 0062), and it is the same rows the dispatch board
// reads, so it says what it does before it is sent.
test("lists the leave a technician is down for, and says when there is none", async ({ page }) => {
  await open(page);
  const sandeep = await pageOf(page, "Sandeep Yadav", "Leave");
  await expect(sandeep.getByText("2 to 6 Oct")).toBeVisible();
  await expect(sandeep.getByText("Family wedding")).toBeVisible();
  await backToRoster(page);
  const imran = await pageOf(page, "Imran Qureshi", "Leave");
  await expect(imran.getByText(opsCopy.technicians.leave.none)).toBeVisible();
});

// Reopened after one of three jobs had been moved, the panel showed the leave and not the two jobs still on it.
test("lists the jobs still booked on a leave each time the tab opens, each with the way to it on the board", async ({
  page,
}) => {
  await open(page);
  const main = await pageOf(page, "Sandeep Yadav", "Leave");
  const stranded = () => main.getByRole("listitem").filter({ hasText: "2 to 6 Oct" });
  await expect(stranded()).toContainText(opsCopy.technicians.leave.stranded.title(1));
  await expect(stranded()).toContainText("Mon 4 Oct, 10:30 am · Rohit Malhotra");
  await expect(
    stranded().getByRole("link", { name: "See Rohit Malhotra’s visit, Mon 4 Oct, 10:30 am, on the board" }),
  ).toHaveAttribute("href", "/dispatch?from=2027-10-04&find=Sandeep+Yadav&visit=22000000-0000-4000-8000-000000000001");

  await main.getByRole("link", { name: opsCopy.technicians.tabs.phones, exact: true }).click();
  await main.getByRole("link", { name: opsCopy.technicians.tabs.leave, exact: true }).click();
  await expect(stranded()).toContainText("Mon 4 Oct, 10:30 am · Rohit Malhotra");
});

test("records leave in the right drawer, and shows it at once", async ({ page }) => {
  await open(page);
  const main = await pageOf(page, "Imran Qureshi", "Leave");
  await main.getByRole("button", { name: "Record leave for Imran Qureshi" }).click();
  const drawer = page.getByRole("dialog", { name: "Record leave for Imran Qureshi" });
  // Its first box takes the keyboard as the drawer opens.
  await expect(daysButton(drawer)).toBeFocused();
  const record = drawer.getByRole("button", { name: opsCopy.technicians.leave.save });
  await record.click();
  await expect(daysButton(drawer)).toHaveAccessibleDescription(WAITING_FOR.days);
  await drawer.getByRole("radio", { name: opsCopy.technicians.leave.partDay }).check();
  await expect(drawer.getByText(WAITING_FOR.day, { exact: true })).toBeVisible();
  await drawer.getByRole("radio", { name: opsCopy.technicians.leave.wholeDays }).check();
  await chooseDays(drawer, { from: "2027-10-12", to: "2027-10-14" });
  // A routine entry, drawn as every other save is, not as a danger.
  await expect(record).toHaveCSS("background-color", INK);
  await drawer.getByLabel(opsCopy.technicians.leave.note).fill("Away");

  // Their leave is read again, with the new period and the job it falls on.
  const recorded = {
    leave: [
      {
        id: LEAVE_RECORDED.id,
        from: "2027-10-12",
        to: "2027-10-14",
        from_time: null,
        to_time: null,
        note: "Away",
        jobs: [
          {
            appointment_id: "22000000-0000-4000-8000-000000000002",
            starts_at: "2027-10-13T05:00:00.000Z",
            type: "service",
            client: "Rohit Malhotra",
          },
        ],
      },
    ],
  } satisfies OpsReply<"/api/technicians/{id}/leave">;
  await answer(page, answersWith({ [IMRANS_LEAVE]: json(recorded) }));
  const sent = page.waitForRequest((request) => request.url().endsWith(LEAVE) && request.method() === "POST");
  let records = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith(LEAVE)) records += 1;
  });
  // However fast Record is pressed twice, the leave is sent once.
  await pressTwice(drawer.getByRole("button", { name: opsCopy.technicians.leave.save }));
  expect((await sent).postDataJSON()).toEqual({
    from: "2027-10-12",
    to: "2027-10-14",
    note: "Away",
    leave_type: "casual",
  });

  await expect(page.getByRole("status").filter({ hasText: opsCopy.technicians.leave.recorded })).toHaveText(
    opsCopy.technicians.leave.recorded,
  );
  expect(records).toBe(1);
  await expect(drawer).toHaveCount(0);
  // The first leave moves the button beneath the list, and the keyboard is on it there.
  await expect(main.getByRole("button", { name: "Record leave for Imran Qureshi" })).toBeFocused();
  const period = main.getByRole("listitem").filter({ hasText: "12 to 14 Oct" });
  await expect(period).toContainText(opsCopy.technicians.leave.stranded.title(1));
  await expect(period).toContainText("Wed 13 Oct, 10:30 am · Rohit Malhotra");
});

test("says so when the dates do not make a period, and records nothing", async ({ page }) => {
  await open(page, { [RECORD_LEAVE]: fails(400, "invalid_request") });
  const main = await pageOf(page, "Imran Qureshi", "Leave");
  await main.getByRole("button", { name: "Record leave for Imran Qureshi" }).click();
  const drawer = page.getByRole("dialog", { name: "Record leave for Imran Qureshi" });
  await chooseDays(drawer, { from: "2027-10-14", to: "2027-10-12" });
  await drawer.getByRole("button", { name: opsCopy.technicians.leave.save }).click();

  await expect(drawer.getByRole("alert")).toContainText(opsCopy.technicians.leave.errors.invalid_request);
});

// Part of one day is one day: a last day typed before a time is let go where it reads, not kept and sent as one day.
test("records part of one day, letting go of a last day typed before its times", async ({ page }) => {
  await open(page);
  const main = await pageOf(page, "Imran Qureshi", "Leave");
  await main.getByRole("button", { name: "Record leave for Imran Qureshi" }).click();
  const drawer = page.getByRole("dialog", { name: "Record leave for Imran Qureshi" });
  const leave = opsCopy.technicians.leave;
  await chooseDays(drawer, { from: "2027-10-12", to: "2027-10-14" });
  await expect(drawer.getByRole("radio", { name: leave.wholeDays })).toBeChecked();

  const until = drawer.getByLabel(leave.toTime, { exact: true });
  await until.fill("4:00 pm");
  await until.press("Tab");
  await expect(drawer.getByRole("radio", { name: leave.partDay })).toBeChecked();
  await expect(daysButton(drawer)).toHaveAccessibleName(`${DATES.dates}: ${DATES.choose}`);
  await expect(drawer.getByLabel(leave.day, { exact: true })).toHaveValue("Tue 12 Oct");
  const sent = page.waitForRequest((request) => request.url().endsWith(LEAVE) && request.method() === "POST");
  await drawer.getByRole("button", { name: leave.save }).click();
  expect((await sent).postDataJSON()).toEqual({
    from: "2027-10-12",
    to: "2027-10-12",
    from_time: "14:00",
    to_time: "16:00",
    leave_type: "casual",
  });
});

test("keeps whole days chosen by the press that leaves the day of a part", async ({ page }) => {
  await open(page);
  const main = await pageOf(page, "Imran Qureshi", "Leave");
  await main.getByRole("button", { name: "Record leave for Imran Qureshi" }).click();
  const drawer = page.getByRole("dialog", { name: "Record leave for Imran Qureshi" });
  const { leave } = opsCopy.technicians;
  await drawer.getByLabel(leave.day, { exact: true }).fill("12 Oct 2027");
  await page.keyboard.press("Escape");
  await drawer.getByRole("radio", { name: leave.wholeDays }).click();
  await expect(drawer.getByRole("radio", { name: leave.wholeDays })).toBeChecked();
  await expect(drawer.getByLabel(leave.day, { exact: true })).toHaveValue(/^Tue 12 Oct/);
});

test("marks the days when Record is pressed with none, sends nothing, and gives the keyboard back on Escape", async ({
  page,
}) => {
  await open(page);
  const main = await pageOf(page, "Imran Qureshi", "Leave");
  const opener = main.getByRole("button", { name: "Record leave for Imran Qureshi" });
  await opener.click();
  const drawer = page.getByRole("dialog", { name: "Record leave for Imran Qureshi" });
  let records = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith(LEAVE)) records += 1;
  });
  await drawer.getByRole("button", { name: opsCopy.technicians.leave.save }).click();
  await expect(daysButton(drawer)).toHaveAccessibleDescription(WAITING_FOR.days);
  await expect(daysButton(drawer)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect(records).toBe(0);
});

test("says leave with no answer is not confirmed, keeping the drawer and what was typed", async ({ page }) => {
  await open(page, { [RECORD_LEAVE]: (route) => route.abort() });
  const main = await pageOf(page, "Imran Qureshi", "Leave");
  await main.getByRole("button", { name: "Record leave for Imran Qureshi" }).click();
  const drawer = page.getByRole("dialog", { name: "Record leave for Imran Qureshi" });
  await chooseDays(drawer, { from: "2027-10-12", to: "2027-10-14" });
  await drawer.getByLabel(opsCopy.technicians.leave.note).fill("Away");
  await drawer.getByRole("button", { name: opsCopy.technicians.leave.save }).click();
  await expect(drawer.getByRole("alert")).toContainText(opsCopy.technicians.leave.errors.unconfirmed);
  await expect(drawer.getByLabel(opsCopy.technicians.leave.note)).toHaveValue("Away");
});

test("takes leave back with one press, and puts it back with Undo", async ({ page }) => {
  await open(page);
  const main = await pageOf(page, "Sandeep Yadav", "Leave");
  const leave = keeping(SANDEEP_LEAVE);
  const restored = json({ jobs: [] } satisfies OpsReply<"/api/technicians/{id}/leave/{leave}/restore", "post">);
  await answer(
    page,
    answersWith({
      [SANDEEPS_LEAVE]: leave.read,
      [`POST ${CANCEL}`]: leave.to(NO_LEAVE, json(LEAVE_CANCELLED)),
      [`POST ${CANCEL.replace(/cancel$/, "restore")}`]: leave.to(SANDEEP_LEAVE, restored),
    }),
  );

  const takeBack = main.getByRole("button", { name: "Cancel Sandeep Yadav’s leave, 2 to 6 Oct" });
  await takeBack.click();
  await expect(main.getByText(opsCopy.technicians.leave.none)).toBeVisible();
  const said = page.locator("[data-messages]");
  await expect(said).toContainText(SAID.removed);
  expect(await axeViolations(page)).toEqual([]);
  await said.getByRole("button", { name: SAID.undo }).click();
  await expect(takeBack).toBeVisible();
  await expect(said.getByRole("button", { name: SAID.undo })).toHaveCount(0);
});

test("meets WCAG 2.2 AA, no box in a table, on the roster and the page, with a revoke and the leave form open", async ({
  page,
}) => {
  await open(page);
  expect(await axeViolations(page)).toEqual([]);

  const main = await pageOf(page, "Imran Qureshi", "Phones");
  await main.getByRole("button", { name: PHONE }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  await page.keyboard.press("Escape");

  await main.getByRole("link", { name: opsCopy.technicians.tabs.leave, exact: true }).click();
  await main.getByRole("button", { name: "Record leave for Imran Qureshi" }).click();
  await expectNoBoxInATable(page, "Record leave");
  expect(await axeViolations(page)).toEqual([]);
});
