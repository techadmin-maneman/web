import { expect, test } from "../support.ts";
import { DISMISS } from "../../packages/ui/words.ts";
import { axeViolations } from "../a11y.ts";
import { answer, fails, json, LEAVE_RECORDED, NO_LEAVE, STOCK, type OpsReply } from "./fixtures.ts";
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
import { review, WAITING_FOR } from "../../apps/ops/src/content/common.ts";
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

test("records leave, saying first that nobody can be booked on those days, and shows it at once", async ({ page }) => {
  await open(page);
  const main = await pageOf(page, "Imran Qureshi", "Leave");
  await main.getByRole("button", { name: "Record leave for Imran Qureshi" }).click();
  // The form takes the keyboard as it opens, where the button stood.
  await expect(daysButton(main)).toBeFocused();
  const record = main.getByRole("button", { name: opsCopy.technicians.leave.save });
  await record.click();
  await expect(daysButton(main)).toHaveAccessibleDescription(WAITING_FOR.days);
  await main.getByRole("radio", { name: opsCopy.technicians.leave.partDay }).check();
  await expect(main.getByText(WAITING_FOR.day, { exact: true })).toBeVisible();
  await main.getByRole("radio", { name: opsCopy.technicians.leave.wholeDays }).check();
  await chooseDays(main, { from: "2027-10-12", to: "2027-10-14" });
  // A routine entry, drawn as every other save is, not as a danger.
  await expect(record).toHaveCSS("background-color", INK);
  await main.getByLabel(opsCopy.technicians.leave.note).fill("Away");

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
  const shots = process.env.LEAVE_SHOTS_DIR;
  if (shots !== undefined) {
    for (const width of [360, 390, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      // The form scrolls within the page's own panel, which a full-page shot does not reach.
      await main.getByRole("button", { name: opsCopy.technicians.leave.save }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${shots}/ops-technician-leave-${String(width)}.png` });
    }
  }
  // However fast Record is pressed twice, the leave is sent once.
  await pressTwice(main.getByRole("button", { name: opsCopy.technicians.leave.save }));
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
  const period = main.getByRole("listitem").filter({ hasText: "12 to 14 Oct" });
  await expect(period).toContainText(opsCopy.technicians.leave.stranded.title(1));
  await expect(period).toContainText("Wed 13 Oct, 10:30 am · Rohit Malhotra");
});

test("says so when the dates do not make a period, and records nothing", async ({ page }) => {
  await open(page, { [RECORD_LEAVE]: fails(400, "invalid_request") });
  const main = await pageOf(page, "Imran Qureshi", "Leave");
  await main.getByRole("button", { name: "Record leave for Imran Qureshi" }).click();
  await chooseDays(main, { from: "2027-10-14", to: "2027-10-12" });
  await main.getByRole("button", { name: opsCopy.technicians.leave.save }).click();

  await expect(main.getByRole("alert")).toContainText(opsCopy.technicians.leave.errors.invalid_request);
});

// Part of one day is one day: a last day typed before a time is let go where it reads, not kept and sent as one day.
test("records part of one day, letting go of a last day typed before its times", async ({ page }) => {
  await open(page);
  const main = await pageOf(page, "Imran Qureshi", "Leave");
  await main.getByRole("button", { name: "Record leave for Imran Qureshi" }).click();
  const leave = opsCopy.technicians.leave;
  await chooseDays(main, { from: "2027-10-12", to: "2027-10-14" });
  await expect(main.getByRole("radio", { name: leave.wholeDays })).toBeChecked();

  const until = main.getByLabel(leave.toTime, { exact: true });
  await until.fill("4:00 pm");
  await until.press("Tab");
  await expect(main.getByRole("radio", { name: leave.partDay })).toBeChecked();
  await expect(daysButton(main)).toHaveAccessibleName(`${DATES.dates}: ${DATES.choose}`);
  await expect(main.getByLabel(leave.day, { exact: true })).toHaveValue("Tue 12 Oct");
  const sent = page.waitForRequest((request) => request.url().endsWith(LEAVE) && request.method() === "POST");
  await main.getByRole("button", { name: leave.save }).click();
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
  const { leave } = opsCopy.technicians;
  await main.getByLabel(leave.day, { exact: true }).fill("12 Oct 2027");
  await page.keyboard.press("Escape");
  await main.getByRole("radio", { name: leave.wholeDays }).click();
  await expect(main.getByRole("radio", { name: leave.wholeDays })).toBeChecked();
  await expect(main.getByLabel(leave.day, { exact: true })).toHaveValue(/^Tue 12 Oct/);
});

// Taking leave back put a technician into the booking pool at once, with no check, unlike every other change.
test("takes leave back only once asked", async ({ page }) => {
  await open(page);
  const main = await pageOf(page, "Sandeep Yadav", "Leave");
  const posted: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") posted.push(request.url());
  });

  await main.getByRole("button", { name: "Cancel Sandeep Yadav’s leave, 2 to 6 Oct" }).click();
  const check = page.getByRole("dialog", { name: "Cancel leave, 2 to 6 Oct?" });
  await expect(check).toBeVisible();
  await check.getByRole("button", { name: DISMISS.cancel }).click();
  await expect(check).toBeHidden();
  expect(posted).toEqual([]);

  await main.getByRole("button", { name: "Cancel Sandeep Yadav’s leave, 2 to 6 Oct" }).click();
  await answer(page, answersWith({ [SANDEEPS_LEAVE]: json(NO_LEAVE) }));
  const sent = page.waitForRequest((request) => request.url().endsWith(CANCEL) && request.method() === "POST");
  await check.getByRole("button", { name: review.send }).click();
  await sent;
  await expect(main.getByText(opsCopy.technicians.leave.none)).toBeVisible();
});

test("meets WCAG 2.2 AA, no box in a table, on the roster and the page, with a revoke, the leave form and its check open", async ({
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

  await backToRoster(page);
  const sandeep = await pageOf(page, "Sandeep Yadav", "Leave");
  await sandeep.getByRole("button", { name: "Cancel Sandeep Yadav’s leave, 2 to 6 Oct" }).click();
  expect(await axeViolations(page)).toEqual([]);
});
