import { expect, test } from "../support.ts";
import { BOARD, empty, fails, json, ROHIT, VIKRAM } from "./fixtures.ts";
import {
  MOVE_IT,
  READ_BOARD,
  ROHIT_BLOCK,
  listed,
  moveTo,
  ROHIT_JOB,
  open,
  press,
  reason,
  sentTo,
} from "./dispatch-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { ICON_SIZES } from "../../packages/brand/icons.ts";
import { DISMISS } from "../../packages/ui/words.ts";

test("draws the week, every technician and the jobs on their days", async ({ page }) => {
  await open(page);
  // The week, beside the title and between the head's steps back and on.
  await expect(page.getByRole("button", { name: "19 to 25 Sep", exact: true })).toBeVisible();

  const grid = page.getByRole("table");
  await expect(grid.getByRole("columnheader")).toHaveText([
    "Fri 1964% bookedRoutes",
    "Sat 2092% booked, peak dayRoutes",
    "Sun 2188% booked, peak dayRoutes",
    "Mon 2258% bookedRoutes",
    "Tue 2364% bookedRoutes",
    "Wed 2461% bookedRoutes",
    "Thu 2567% bookedRoutes",
  ]);
  await expect(grid.getByRole("rowheader")).toHaveText([
    "Imran QureshiSec 40–65",
    "Sandeep YadavSec 1–39",
    "Arjun NegiDLF 1–5",
    "Faizan AliSohna Rd",
  ]);
  await expect(page.getByRole("button", { name: ROHIT_BLOCK })).toContainText("Sec 65 · service");
  // Each block says when it starts, not only its window.
  await expect(page.getByRole("button", { name: ROHIT_BLOCK })).toContainText("9:00 am");
  await expect(page.getByRole("button", { name: "Sanjay B., Sat 20 Sep, 9:00 am" })).toContainText(
    "Sec 43 · first fit",
  );
});

// The visits by kind, a chip each, a consultation and fit in one visit a kind of its own.
test("shows one kind of visit alone from its chip, and every kind again from All types", async ({ page }) => {
  await open(page);
  const kinds = page.getByRole("radiogroup", { name: opsCopy.dispatch.kinds.label });
  const { all, service, consultation, one_visit: oneVisit, first_fit: firstFit, replacement } = opsCopy.dispatch.kinds;
  await expect(kinds.getByRole("radio")).toHaveText([all, service, consultation, oneVisit, firstFit, replacement]);
  await expect(page.getByRole("button", { name: ROHIT_BLOCK })).toBeVisible();

  await kinds.getByRole("radio", { name: opsCopy.dispatch.kinds.first_fit, exact: true }).click();
  await expect(kinds.getByRole("radio", { name: opsCopy.dispatch.kinds.first_fit, exact: true })).toBeChecked();
  await expect(page.getByRole("button", { name: "Sanjay B., Sat 20 Sep, 9:00 am" })).toBeVisible();
  await expect(page.getByRole("button", { name: ROHIT_BLOCK })).toHaveCount(0);

  await kinds.getByRole("radio", { name: opsCopy.dispatch.kinds.all, exact: true }).click();
  await expect(page.getByRole("button", { name: ROHIT_BLOCK })).toBeVisible();
});

// A kind with no visits on the board says so, rather than leaving bare lanes.
test("says when the board has no visits of the kind chosen", async ({ page }) => {
  await open(page);
  const kinds = page.getByRole("radiogroup", { name: opsCopy.dispatch.kinds.label });
  await kinds.getByRole("radio", { name: opsCopy.dispatch.kinds.one_visit, exact: true }).click();
  await expect(page.getByText(opsCopy.dispatch.kinds.none)).toBeVisible();
  await kinds.getByRole("radio", { name: opsCopy.dispatch.kinds.all, exact: true }).click();
  await expect(page.getByText(opsCopy.dispatch.kinds.none)).toHaveCount(0);
});

// "Block heights follow their slots, about 42, 63 and 84 px", and one slot's grows to hold its two lines.
test("draws each job as tall as the slots it takes, so its size reads from its height", async ({ page }) => {
  await open(page);
  const heightOf = async (name: string) => (await page.getByRole("button", { name }).boundingBox())?.height ?? 0;

  const oneSlot = await heightOf(ROHIT_BLOCK);
  const slotAndAHalf = await heightOf("Kunal M., Tue 23 Sep, 12:00 pm");
  const twoSlots = await heightOf("Sanjay B., Sat 20 Sep, 9:00 am");

  expect(Math.abs(oneSlot - 46)).toBeLessThanOrEqual(1);
  expect(Math.abs(slotAndAHalf - 63)).toBeLessThanOrEqual(1);
  expect(Math.abs(twoSlots - 84)).toBeLessThanOrEqual(1);
});

// A name and its time share a line where both fit, and the time goes beneath where they do not.
for (const [width, text] of [
  [1280, 100],
  [1366, 100],
  [1440, 100],
  [1024, 130],
] as const) {
  test(`shows each client's name whole on the week at ${String(width)} and ${String(text)}% text, clear of its time`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    await page.evaluate((size) => {
      document.documentElement.style.fontSize = `${String(size)}%`;
    }, text);
    await page.evaluate(() => document.fonts.ready);
    const names = await page
      .getByRole("table")
      .locator("td button > span:first-child > span:first-child")
      .evaluateAll((all) =>
        all.map((name) => {
          const time = name.nextElementSibling?.getBoundingClientRect();
          const box = name.getBoundingClientRect();
          return {
            name: name.textContent,
            whole: name.scrollWidth <= name.clientWidth,
            clear: time !== undefined && (time.left >= box.right || time.top >= box.bottom),
          };
        }),
      );
    expect(names).toHaveLength(26);
    expect(names.filter(({ whole, clear }) => !whole || !clear)).toEqual([]);
  });
}

test("marks the days a technician is away, and still shows the jobs already on them", async ({ page }) => {
  await open(page);
  // Faizan is away on the Sunday and the Monday, and holds a job on each.
  await expect(page.getByText("Faizan Ali is away on Sun 21 Sep")).toBeAttached();
  await expect(page.getByText("Faizan Ali is away on Mon 22 Sep")).toBeAttached();
  await expect(page.getByRole("button", { name: "Nitin R., Sun 21 Sep, 12:00 pm" })).toBeVisible();
  await expect(page.getByText("Faizan Ali is away on Tue 23 Sep")).toHaveCount(0);
  // The mark was named by an aria-label on a plain span, which ARIA forbids.
  await expect(page.locator("main span[aria-label]")).toHaveCount(0);
});

test("marks a trainee's day away as away, with the jobs left on it, not as training", async ({ page }) => {
  const trainee = BOARD.technicians.map((each) =>
    each.name === "Faizan Ali" ? { ...each, training_until: "2027-12-31" } : each,
  );
  await open(page, { [READ_BOARD]: json({ ...BOARD, technicians: trainee }) });
  await expect(page.getByText("Faizan Ali is away on Sun 21 Sep")).toBeAttached();
  await expect(page.getByText("Faizan Ali is away on Mon 22 Sep")).toBeAttached();
  // The days he is not away still say he is in training.
  await expect(page.getByText(opsCopy.dispatch.board.trainingLabel("Faizan Ali"))).toHaveCount(5);
});

// Training is judged a day at a time, as booking judges it: the mark stops after its day, and the row says till when.
test("marks a trainee's days in training only, and says till when beside their name", async ({ page }) => {
  const trainee = BOARD.technicians.map((each) =>
    each.name === "Faizan Ali" ? { ...each, training_until: "2025-09-23" } : each,
  );
  await open(page, { [READ_BOARD]: json({ ...BOARD, technicians: trainee }) });
  // 19, 20 and 23 September; the 21st and 22nd he is away, and from the 24th he takes visits.
  await expect(page.getByText(opsCopy.dispatch.board.trainingLabel("Faizan Ali"))).toHaveCount(3);
  await expect(page.getByText(opsCopy.dispatch.board.inTraining("Tue 23 Sep"))).toBeVisible();
});

test("marks leave over part of a day with its hours, and not as a day away", async ({ page }) => {
  const sandeep = BOARD.technicians[1]?.technician_id ?? "";
  const part = { technician_id: sandeep, from: "2025-09-23", to: "2025-09-23", from_time: "14:00", to_time: "17:00" };
  await open(page, { [READ_BOARD]: json({ ...BOARD, leave: [...BOARD.leave, { ...part, note: null }] }) });
  await expect(page.getByText("Sandeep Yadav is away 2:00 pm to 5:00 pm on Tue 23 Sep")).toBeAttached();
  await expect(page.getByText("Sandeep Yadav is away on Tue 23 Sep")).toHaveCount(0);
});

// A visit is moved from its drawer to a technician's day from the list, then a start; the board is not dragged on.
test("says how much of a day the job takes, and lists only the technicians' days it would land on", async ({
  page,
}) => {
  await open(page);
  await press(page, ROHIT_BLOCK);
  await press(page, "Move visit");

  await expect(page.getByText("Moving Rohit M., service visit, 1 h 30 min.")).toBeVisible();
  // Each line's kept-whole spaces read as plain ones.
  const days = (await listed(page).allInnerTexts()).map((day) => day.replaceAll("\u00a0", " "));
  expect(days).toContain("Arjun Negi · Sun 21 Sep · from 9:00 am");
  expect(days).toContain("Faizan Ali · Tue 23 Sep · from 9:00 am");
  // Faizan is away on the Sunday, and Arjun's Tuesday has no room at all.
  expect(days.filter((day) => day.startsWith("Faizan Ali · Sun 21 Sep"))).toEqual([]);
  expect(days.filter((day) => day.startsWith("Arjun Negi · Tue 23 Sep"))).toEqual([]);
  // Nothing on the board is a drop target.
  await expect(page.getByRole("button", { name: /^Move Rohit Malhotra to / })).toHaveCount(0);

  // Sandeep's Saturday afternoon is full: his day's sheet offers the morning and the evening.
  await moveTo(page, "Sandeep Yadav", "Sat 20 Sep");
  const starts = page.getByRole("dialog").getByLabel(opsCopy.dispatch.move.start).locator("option");
  await expect(starts).toHaveText(["9:00 am", "4:00 pm"]);
});

test("names leave when the server refuses a move onto a day off", async ({ page }) => {
  await open(page, { [MOVE_IT]: fails(409, "on_leave") });
  await press(page, ROHIT_BLOCK);
  await press(page, "Move visit");
  await moveTo(page, "Sandeep Yadav", "Sat 20 Sep");
  await reason(page, "Client asked");
  await press(page, "Move and notify");

  await expect(page.getByRole("alert")).toHaveText("Sandeep Yadav is away on Sat 20 Sep.");
});

// The tray paired the offered day with the asked window, and named no client.
test("lists the tray’s jobs with their client, the window asked beside the one offered, and who invited them", async ({
  page,
}) => {
  await open(page);
  const tray = page.getByRole("complementary", { name: opsCopy.dispatch.tray.title });
  const first = tray.getByRole("listitem").first();
  await expect(first).toContainText("Vikram Sethi");
  await expect(first).toContainText(opsCopy.dispatch.typeNames.first_fit);
  // The client asked for a morning, on no recorded day, and is being offered a Saturday evening.
  await expect(first).toContainText("Asked for the morning");
  await expect(first).not.toContainText("Asked for Sat");
  await expect(first).toContainText("Offered Sat, evening");
  await expect(first).toContainText("Referred by Rohit Malhotra");
  // A visit with no Request behind it says so, rather than repeating the offered window.
  const last = tray.getByRole("listitem").last();
  await expect(last).toContainText(opsCopy.dispatch.tray.notAsked);
  await expect(last).toContainText("Offered Sun, afternoon");
});

// A tray click picked the job up at once, so it could not be read before it was assigned.
test("opens a tray job’s drawer, the client’s name a link, with Assign", async ({ page }) => {
  await open(page);
  const job = page.getByRole("complementary", { name: opsCopy.dispatch.tray.title }).getByRole("button").first();
  await job.click();

  const drawer = page.getByRole("dialog", { name: "Vikram Sethi" });
  await expect(drawer).toContainText("Asked for the morning · Offered Sat, evening");
  await expect(drawer).toContainText("First fit · 3 h");
  await expect(drawer).toContainText("Sec 43 · 122018");
  await expect(drawer).toContainText("Rohit Malhotra");
  await expect(drawer.getByRole("button", { name: opsCopy.dispatch.drawer.assign })).toBeVisible();
  await expect(drawer.getByRole("link", { name: "WhatsApp Vikram" })).toHaveAttribute(
    "href",
    "https://wa.me/919810000002",
  );
  await expect(drawer.getByRole("heading").getByRole("link")).toHaveAttribute("href", `/clients/${VIKRAM.id}/visits`);
  // Nothing is in hand until Assign is pressed.
  await expect(page.getByLabel(opsCopy.dispatch.landing.list)).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(job).toBeFocused();
});

// The drawer's badge, WhatsApp {client} and Open client.
test("opens a block’s drawer with the client, the badge, and both ways to reach them", async ({ page }) => {
  await open(page);
  await press(page, ROHIT_BLOCK);

  const drawer = page.getByRole("dialog", { name: "Rohit Malhotra" });
  await expect(drawer).toContainText("Fri 19 Sep · 9:00 am · Imran Qureshi");
  await expect(drawer).toContainText(opsCopy.dispatch.drawer.badges.prepaid);
  await expect(drawer).toContainText("Service visit · 1 h 30 min");
  await expect(drawer).toContainText("Sec 65 · 122018");
  await expect(drawer).toContainText(opsCopy.dispatch.drawer.states.scheduled);
  await expect(drawer.getByRole("link", { name: "WhatsApp Rohit" })).toHaveAttribute(
    "href",
    "https://wa.me/919810000001",
  );
  // WhatsApp's mark no larger than the call's icon beside it.
  const marks = drawer.getByRole("link", { name: /^(Call|WhatsApp) Rohit$/ }).locator("svg");
  await expect(marks).toHaveCount(2);
  for (const mark of await marks.all()) await expect(mark).toHaveAttribute("width", String(ICON_SIZES.sm));
  await expect(drawer.getByRole("heading").getByRole("link")).toHaveAttribute("href", `/clients/${ROHIT.id}/visits`);

  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(page.getByRole("button", { name: ROHIT_BLOCK })).toBeFocused();
});

// A building pin far from the door blocked the job, and ops had no way to let the technician in.
test("lets the technician check in to a visit today past the geofence, with a reason", async ({ page }) => {
  const startsAt = ROHIT_JOB?.starts_at ?? "";
  const before = new Date(Date.parse(startsAt) - 30 * 60_000);
  const sent = sentTo(page, `/api/visits/${ROHIT_JOB?.appointment_id ?? ""}/let-in`);
  await open(page, { [`POST /api/visits/${ROHIT_JOB?.appointment_id ?? ""}/let-in`]: json({ let_in: true }) }, before);
  await press(page, ROHIT_BLOCK);
  await page
    .getByRole("dialog", { name: "Rohit Malhotra" })
    .getByRole("button", { name: opsCopy.dispatch.drawer.letIn })
    .click();

  // A step of the visit's own drawer: Back shows the visit, the keyboard on what opened the step.
  await expect(page.getByRole("dialog")).toHaveCount(1);
  const panel = page.getByRole("dialog", { name: "Allow Imran Qureshi to check in" });
  await panel.getByRole("button", { name: DISMISS.back }).click();
  const visit = page.getByRole("dialog", { name: "Rohit Malhotra" });
  await expect(visit.getByRole("button", { name: opsCopy.dispatch.drawer.letIn })).toBeFocused();
  await visit.getByRole("button", { name: opsCopy.dispatch.drawer.letIn }).click();
  const confirm = panel.getByRole("button", { name: opsCopy.dispatch.drawer.letIn });
  await confirm.click();
  expect(sent).toEqual([]);
  await panel.getByRole("textbox", { name: opsCopy.dispatch.letIn.reason }).fill("The pin is at the society gate");
  await confirm.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveText(opsCopy.dispatch.letIn.done("Imran Qureshi"));
  expect(sent).toEqual([{ reason: "The pin is at the society gate" }]);
});

test("keeps why a check-in was refused in its step, with what was typed, the board read again behind it", async ({
  page,
}) => {
  const visit = ROHIT_JOB?.appointment_id ?? "";
  const before = new Date(Date.parse(ROHIT_JOB?.starts_at ?? "") - 30 * 60_000);
  let reads = 0;
  await open(
    page,
    {
      [READ_BOARD]: (route) => {
        reads += 1;
        return json(BOARD)(route);
      },
      [`POST /api/visits/${visit}/let-in`]: fails(409, "not_changeable"),
    },
    before,
  );
  await press(page, ROHIT_BLOCK);
  await page.getByRole("dialog").getByRole("button", { name: opsCopy.dispatch.drawer.letIn }).click();
  const step = page.getByRole("dialog", { name: "Allow Imran Qureshi to check in" });
  await step.getByRole("textbox", { name: opsCopy.dispatch.letIn.reason }).fill("The pin is at the society gate");
  const readBefore = reads;
  await step.getByRole("button", { name: opsCopy.dispatch.drawer.letIn }).click();

  await expect.poll(() => reads).toBeGreaterThan(readBefore);
  await expect(step.getByRole("alert")).toHaveText(opsCopy.dispatch.letIn.errors.not_changeable);
  await expect(step.getByRole("textbox")).toHaveValue("The pin is at the society gate");
});

test("offers no way past the geofence for a visit on another day", async ({ page }) => {
  await open(page, {}, new Date("2025-09-18T02:30:00Z"));
  await press(page, ROHIT_BLOCK);
  await expect(
    page.getByRole("dialog", { name: "Rohit Malhotra" }).getByRole("button", { name: opsCopy.dispatch.drawer.letIn }),
  ).toHaveCount(0);
});

// The drawer and the picker are modal; nothing behind them takes the keyboard. Past the
// panel's last control the browser's own come next (the page's body holds focus), then the panel's first.
test("keeps the keyboard off the board behind an open panel", async ({ page }) => {
  await open(page);
  await press(page, ROHIT_BLOCK);
  await expect(page.getByRole("dialog", { name: "Rohit Malhotra" })).toBeVisible();
  for (let step = 0; step < 12; step += 1) {
    await page.keyboard.press("Tab");
    const behind = await page.evaluate(() => {
      const active = document.activeElement;
      const panel = document.querySelector("dialog[open]");
      return active !== null && active !== document.body && panel?.contains(active) !== true;
    });
    expect(behind, `Tab ${String(step + 1)} reached the board behind the drawer`).toBe(false);
  }
});

// A fit's payment given back after the fit read "Refunded: not fitted", as one given back with nothing fitted does.
for (const fitted of [true, false]) {
  test(`says a fit's payment was given back ${fitted ? "after the fit" : "with nothing fitted"}`, async ({ page }) => {
    const approval = {
      state: "paid",
      product: "natural",
      product_name: "Mane Man Natural",
      asks: 1,
      asked_at: "2025-09-19T03:50:00.000Z",
      answered_at: "2025-09-19T03:55:00.000Z",
      paid_at: "2025-09-19T03:55:00.000Z",
      refunded: true,
      fitted,
    };
    await open(page, {
      "GET /api/visits/{id}/story": json({
        steps: [],
        sent_back: [],
        may_send_back: [],
        sign_off: null,
        fit_approval: approval,
      }),
    });
    await press(page, ROHIT_BLOCK);
    const story = page
      .getByRole("dialog", { name: "Rohit Malhotra" })
      .getByRole("region", { name: opsCopy.dispatch.drawer.story.title });
    const fit = opsCopy.dispatch.drawer.story.fitApproval;
    const line = `${fit.sent("Mane Man Natural")} · ${fitted ? fit.refundedFitted : fit.refunded}`;
    await expect(story.getByText(line, { exact: true })).toBeVisible();
  });
}

// The drawer said "Consultation · 1 slot" and nothing of what happened.
test("tells what happened on a visit in its drawer, step by step, and opens its photographs", async ({ page }) => {
  await open(page, {
    "GET /api/visits/{id}/story": json({
      steps: [
        { kind: "check_in", at: "2025-09-19T03:32:00.000Z", technician: "Imran Qureshi", outcome: null, door: null },
        {
          kind: "before_photos",
          at: "2025-09-19T03:40:00.000Z",
          technician: "Imran Qureshi",
          outcome: null,
          door: null,
        },
        { kind: "outcome", at: "2025-09-19T05:00:00.000Z", technician: "Imran Qureshi", outcome: "done", door: null },
      ],
      sent_back: [],
      may_send_back: [],
      sign_off: null,
      fit_approval: {
        state: "paid",
        product: "natural",
        product_name: "Mane Man Natural",
        asks: 1,
        asked_at: "2025-09-19T03:50:00.000Z",
        answered_at: "2025-09-19T03:55:00.000Z",
        paid_at: "2025-09-19T03:55:00.000Z",
        refunded: false,
        fitted: false,
      },
    }),
  });
  await press(page, ROHIT_BLOCK);
  const story = page
    .getByRole("dialog", { name: "Rohit Malhotra" })
    .getByRole("region", { name: opsCopy.dispatch.drawer.story.title });
  await expect(story.getByRole("listitem")).toHaveText([
    "9:02 am" + (opsCopy.dispatch.drawer.story.steps.check_in ?? "") + "Imran Qureshi",
    "9:10 am" + (opsCopy.dispatch.drawer.story.steps.before_photos ?? "") + "Imran Qureshi",
    "10:30 am" + opsCopy.dispatch.drawer.story.step("Closed", "done") + "Imran Qureshi",
  ]);
  const fit = opsCopy.dispatch.drawer.story.fitApproval;
  await expect(story.getByText(`${fit.sent("Mane Man Natural")} · ${fit.paid("9:25 am")}`)).toBeVisible();
  await expect(story.getByRole("link", { name: opsCopy.dispatch.drawer.story.photos })).toHaveAttribute(
    "href",
    `/clients/${ROHIT.id}/photos`,
  );
});

// Arjun's closed consultation showed no state, Kabir's no-show vanished, and a proposed move left no mark.
test("marks each block done, not done, or with a move proposed, and keys the board beneath", async ({ page }) => {
  const [imran, ...others] = BOARD.technicians;
  const [day, ...days] = imran?.days ?? [];
  const [rohit, ...blocks] = day?.blocks ?? [];
  if (imran === undefined || day === undefined || rohit === undefined) throw new Error("the board has Rohit's visit");
  const marked = (status: "completed" | "terminated") => ({
    ...BOARD,
    technicians: [{ ...imran, days: [{ ...day, blocks: [{ ...rohit, status }, ...blocks] }, ...days] }, ...others],
  });
  await open(page, { [READ_BOARD]: json(marked("completed")) });
  const rohitDone = page.getByRole("button", {
    name: `${ROHIT_BLOCK}, ${opsCopy.dispatch.chips.completed}`,
    exact: true,
  });
  await expect(rohitDone).toContainText(opsCopy.dispatch.chips.completed);
  await expect(page.getByRole("table").locator("caption")).toContainText(opsCopy.dispatch.legend.replacement);

  await open(page, { [READ_BOARD]: json(marked("terminated")) });
  const rohitNotDone = page.getByRole("button", {
    name: `${ROHIT_BLOCK}, ${opsCopy.dispatch.chips.terminated}`,
    exact: true,
  });
  await expect(rohitNotDone).toContainText(opsCopy.dispatch.chips.terminated);
});

test("says Late on the week of a visit past its start with nobody there, and nothing of one to come", async ({
  page,
}) => {
  await open(page, {}, new Date("2025-09-19T05:00:00Z"));
  const { late } = opsCopy.dispatch.day;
  const rohit = page.getByRole("button", { name: `${ROHIT_BLOCK}, ${late}`, exact: true });
  await expect(rohit.getByText(late, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Vikram S\., Fri 19 Sep/ })).not.toContainText(late);
});

// A landed step goes back to the technician with what to fix (docs/decisions/0246-closed-and-sent-back.md).
test("sends a landed step back to the technician with what to fix, and says so beneath it", async ({ page }) => {
  const visit = ROHIT_JOB?.appointment_id ?? "";
  const step = {
    kind: "before_photos",
    at: "2025-09-19T03:40:00.000Z",
    technician: "Imran Qureshi",
    outcome: null,
    door: null,
  };
  let sentBack = false;
  const sent = sentTo(page, `/api/visits/${visit}/send-back`);
  await open(page, {
    "GET /api/visits/{id}/story": (route) =>
      json({
        steps: [step],
        sent_back: sentBack
          ? [{ kind: "before_photos", reason: "Front is blurred", sent_at: "2025-09-19T06:00:00.000Z" }]
          : [],
        may_send_back: sentBack ? [] : ["before_photos"],
        sign_off: null,
        fit_approval: null,
      })(route),
    "POST /api/visits/{id}/send-back": async (route) => {
      sentBack = true;
      await empty()(route);
    },
  });
  await press(page, ROHIT_BLOCK);
  const drawer = page.getByRole("dialog");
  const story = drawer.getByRole("region", { name: opsCopy.dispatch.drawer.story.title });
  const words = opsCopy.dispatch.drawer.story.sendBack;
  await story.getByRole("button", { name: words.action }).click();
  await expect(drawer).toHaveAccessibleName(words.action);
  await expect(story).toBeHidden();
  const confirm = drawer.getByRole("button", { name: words.confirm });
  await confirm.click();
  await expect(drawer.getByRole("textbox", { name: words.reason })).toBeFocused();
  expect(sent).toEqual([]);
  // Beside its Cancel, not over it.
  const cancel = await drawer.getByRole("button", { name: DISMISS.cancel }).boundingBox();
  expect(cancel?.y).toBe((await confirm.boundingBox())?.y);
  await drawer.getByRole("textbox", { name: words.reason }).fill("Front is blurred");
  await confirm.click();

  await expect(story.getByText(words.sent("Front is blurred"))).toBeVisible();
  await expect(story.getByRole("button", { name: words.action })).toHaveCount(0);
  expect(sent).toEqual([{ step: "before_photos", reason: "Front is blurred" }]);
});
