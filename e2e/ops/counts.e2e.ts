// Operations · Counts (docs/decisions/0185-cycle-counts.md): a task opened and counted blind, a hair system held under
// labels counted by scanning them, one waiting for a sign-off signed off with why, and a count started now.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { expectNoPanel } from "./panel-leaving.ts";
import { expectTableFits } from "./table-fits.ts";
import { answer, changedBy, CONSUMABLES, fails, json, type Answers, type OpsReply } from "./fixtures.ts";
import { allBut } from "./fixtures/whoami.ts";
import { gate } from "./book-visit-fixtures.ts";
import { heldBack } from "./form-drawer.ts";
import { CLOSE, EDITING, WHOLE_NUMBER } from "../../apps/ops/src/content/common.ts";
import { counts as copy } from "../../apps/ops/src/content/counts.ts";
import { stock } from "../../apps/ops/src/content/stock.ts";
import { stockLabels } from "../../apps/ops/src/content/stock-labels.ts";
import { spend } from "../../apps/ops/src/content/spend.ts";
import { states } from "../../packages/ui/words.ts";
import { roundRupees } from "../../packages/web-kit/money.ts";
import { trackHolds } from "../tracks.ts";
import { noThenYes, yesNow } from "./question.ts";

const KIT = {
  id: "ct-1",
  place_id: "kit-1",
  place: "Imran Qureshi",
  item: null,
  count_class: "weekly" as const,
  due_on: "2026-09-21",
  state: "open" as const,
};
const ROOM = { ...KIT, id: "ct-2", place_id: "room-1", place: "Delhi stockroom", state: "sign_off" as const };
const PIECE = {
  consumable_code: "hs-1",
  name: "Essential 8×10",
  unit: "piece",
  sku: "piece",
  sku_size: 1,
  labelled: false,
  unknown_labels: [],
};
const SOLVENT = { ...PIECE, consumable_code: "solvent", name: "Solvent", unit: "ml", sku: "bottle", sku_size: 250 };

const BOOK = {
  tasks: [KIT, ROOM],
  places: [{ id: "room-1", name: "Delhi stockroom" }],
  classes: [
    { consumable_code: "solvent", name: "Solvent", count_class: "quarterly" as const, set: false, hair_system: false },
  ],
} satisfies OpsReply<"/api/count-tasks">;

async function open(page: Page, extra: Answers = {}): Promise<void> {
  await answer(page, { "GET /api/count-tasks": json(BOOK), ...extra });
  await page.goto("/counts");
  await expect(page.getByRole("heading", { level: 1, name: copy.title })).toBeVisible();
}

const posted = (page: Page, path: string) =>
  page.waitForRequest((request) => request.url().endsWith(path) && request.method() === "POST");

/** A row's action, by where its count stands, named with the count it opens. */
const opener = (place: string, act: string = copy.act.open) => `${act} · ${copy.heading(place, copy.classes.weekly)}`;

/** One of the page's views, or of the chips over its counts, by its words and whatever count follows them. */
const chip = (page: Page, words: string) => page.getByRole("radio", { name: new RegExp(`^${words}`) });

test("says beside its title how many counts are still due, a done one not among them", async ({ page }) => {
  const done = { ...KIT, id: "ct-3", place_id: "room-2", place: "Gurgaon stockroom", state: "done" as const };
  await open(page, { "GET /api/count-tasks": json({ ...BOOK, tasks: [KIT, ROOM, done] }) });
  await expect(page.getByRole("main").getByText(copy.due(2), { exact: true })).toBeVisible();
  // With none due, the list says so and the head says nothing.
  await answer(page, { "GET /api/count-tasks": json({ ...BOOK, tasks: [] }) });
  await page.reload();
  await expect(page.getByRole("main").getByText(copy.none, { exact: true })).toBeVisible();
  await expect(page.getByRole("main").getByText(copy.due(0), { exact: true })).toHaveCount(0);
});

test("reads a phone's row aloud with its day and how it stands", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, {
    "GET /api/count-tasks": json({ ...BOOK, tasks: [{ ...KIT, due_on: "2020-09-07", state: "recount" }] }),
  });
  const row = page.getByRole("button", { name: /Imran Qureshi/ });
  await expect(row).toHaveAccessibleName(/overdue/);
  await expect(row).toHaveAccessibleName(new RegExp(copy.states.recount));
});

test("opens a task and counts it blind", async ({ page }) => {
  const task = {
    task: KIT,
    items: [{ ...PIECE, state: "to_count" as const }],
  } satisfies OpsReply<"/api/count-tasks/{id}">;
  const done = { task: { ...KIT, state: "done" as const }, items: [{ ...PIECE, state: "settled" as const }] };
  await open(page, {
    "GET /api/count-tasks/{id}": json(task),
    "POST /api/count-tasks/{id}/counts": json(done),
  });
  await page.getByRole("button", { name: opener("Imran Qureshi") }).click();
  const panel = page.getByRole("dialog", { name: copy.heading("Imran Qureshi", copy.classes.weekly) });
  await expect(panel).toContainText(copy.saveCount);
  // How many are counted stands above the button, whose words keep to one line.
  const save = panel.getByRole("button", { name: copy.saveCount });
  const [button, said] = [await save.boundingBox(), await panel.getByText(copy.progress(0, 1)).boundingBox()];
  if (button === null || said === null) throw new Error("the count's button is not drawn");
  expect(button.height).toBe(40);
  expect(said.y + said.height).toBeLessThanOrEqual(button.y);
  await panel.getByLabel(copy.inSkus(PIECE)).fill("2");
  const request = posted(page, "/api/count-tasks/ct-1/counts");
  const sent = await noThenYes(page, save, copy.asked.saveCount);
  expect((await request).postDataJSON()).toEqual({ lines: [{ consumable_code: "hs-1", counted: 2 }] });
  await expect(page.getByRole("status").filter({ hasText: copy.countSaid(0) })).toHaveText(copy.countSaid(0));
  expect(sent).toHaveLength(1);
  expect(await axeViolations(page)).toEqual([]);
});

test("opens a count's drawer at once, by its name, loading or failing to load inside it", async ({ page }) => {
  const task = json({ task: KIT, items: [{ ...PIECE, state: "to_count" as const }] });
  const first = heldBack(fails(503, "unavailable"));
  await open(page, { "GET /api/count-tasks/{id}": first.reply });
  await page.getByRole("button", { name: opener("Imran Qureshi") }).click();
  const panel = page.getByRole("dialog", { name: copy.heading("Imran Qureshi", copy.classes.weekly) });
  await expect(panel.getByRole("status")).toContainText(states.loading);
  first.release();
  await expect(panel).toContainText(states.failed);
  expect(await axeViolations(page)).toEqual([]);
  await answer(page, { "GET /api/count-tasks/{id}": task });
  await panel.getByRole("button", { name: states.retry }).click();
  await expect(panel).toContainText(copy.saveCount);
  await expect(panel).toBeFocused();
  await panel.getByRole("button", { name: CLOSE }).click();
  await expect(page.getByRole("button", { name: opener("Imran Qureshi") })).toBeFocused();
});

// A figure changed while its count was being saved would be lost with nothing said.
test("holds its boxes, and its panel, while a count is saved, and says why one is refused", async ({ page }) => {
  const released = gate();
  await open(page, {
    "GET /api/count-tasks/{id}": json({ task: KIT, items: [{ ...PIECE, state: "to_count" as const }] }),
    "POST /api/count-tasks/{id}/counts": async (route) => {
      await released.passed;
      await fails(503, "unavailable")(route);
    },
  });
  await page.getByRole("button", { name: opener("Imran Qureshi") }).click();
  const panel = page.getByRole("dialog", { name: copy.heading("Imran Qureshi", copy.classes.weekly) });
  const box = panel.getByLabel(copy.inSkus(PIECE));
  await box.fill("2");
  await panel.getByRole("button", { name: copy.saveCount }).click();
  await yesNow(page).click();
  // What stands behind the question is out of reach while its act is on its way.
  const held = panel.locator("[inert]").filter({ has: page.getByLabel(copy.inSkus(PIECE), { exact: true }) });
  await expect(held).not.toHaveCount(0);
  await expect(panel.getByRole("button", { name: CLOSE })).toHaveCount(0);
  released.open();
  await expect(panel.getByText(copy.errors.unknown, { exact: true })).toBeVisible();
  await expect(held).toHaveCount(0);
  await expect(box).toHaveValue("2");
  await expect(panel.getByRole("button", { name: CLOSE })).toBeVisible();
});

// A count that differs is counted again in the same panel: the recount waits for its own figure, and asks no reason;
// why it differs is the manager's, at sign-off.
test("counts again what differed, in the same panel, once the recount's figure is typed", async ({ page }) => {
  const task = { task: KIT, items: [{ ...PIECE, state: "to_count" as const }] };
  const again = { task: { ...KIT, state: "recount" as const }, items: [{ ...PIECE, state: "recount" as const }] };
  const waiting = { task: { ...KIT, state: "sign_off" as const }, items: [{ ...PIECE, state: "sign_off" as const }] };
  await open(page, {
    "GET /api/count-tasks/{id}": json(task),
    "POST /api/count-tasks/{id}/counts": json(again),
    "POST /api/count-tasks/{id}/recounts": json(waiting),
  });
  await page.getByRole("button", { name: opener("Imran Qureshi") }).click();
  const panel = page.getByRole("dialog", { name: copy.heading("Imran Qureshi", copy.classes.weekly) });
  await panel.getByLabel(copy.inSkus(PIECE)).fill("1");
  await panel.getByRole("button", { name: copy.saveCount }).click();
  await yesNow(page).click();

  await expect(panel).toContainText(copy.recountNote);
  const recount = panel.getByRole("button", { name: copy.saveRecount });
  await expect(panel.getByLabel(copy.inSkus(PIECE))).toHaveValue("");
  await expect(panel.getByLabel(copy.why)).toHaveCount(0);
  // Pressed with nothing counted, it goes to the box and sends nothing.
  await recount.click();
  await expect(panel.getByLabel(copy.inSkus(PIECE))).toBeFocused();
  await expect(panel.getByLabel(copy.inSkus(PIECE))).toHaveAttribute("aria-invalid", "true");
  await panel.getByLabel(copy.inSkus(PIECE)).fill("1");
  const request = posted(page, "/api/count-tasks/ct-1/recounts");
  const sent = await noThenYes(page, recount, copy.asked.saveRecount);
  expect((await request).postDataJSON()).toEqual({ lines: [{ consumable_code: "hs-1", counted: 1 }] });
  await expect(page.getByRole("status").filter({ hasText: copy.recountSaid(1) })).toHaveText(copy.recountSaid(1));
  expect(sent).toHaveLength(1);
});

// A weekly count of a place that had since run out offered "Save count" over nothing, and the panel no way out.
test("closes as counted a task whose place holds nothing of it now, and closes the panel", async ({ page }) => {
  const task = { task: KIT, items: [] } satisfies OpsReply<"/api/count-tasks/{id}">;
  const done = { task: { ...KIT, state: "done" as const }, items: [] };
  await open(page, {
    "GET /api/count-tasks/{id}": json(task),
    "POST /api/count-tasks/{id}/counts": json(done),
  });
  await page.getByRole("button", { name: opener("Imran Qureshi") }).click();
  const panel = page.getByRole("dialog", { name: copy.heading("Imran Qureshi", copy.classes.weekly) });
  await expect(panel).toContainText(copy.nothingHere);
  const request = posted(page, "/api/count-tasks/ct-1/counts");
  await noThenYes(page, panel.getByRole("button", { name: copy.closeEmpty }), copy.asked.closeEmpty);
  expect((await request).postDataJSON()).toEqual({ lines: [] });
  await panel.getByRole("button", { name: CLOSE }).click();
  await expect(panel).toBeHidden();
});

test("counts what is kept in bottles by the bottle, and what is in an open one", async ({ page }) => {
  const task = { task: KIT, items: [{ ...SOLVENT, state: "to_count" as const }] };
  const done = { task: { ...KIT, state: "done" as const }, items: [{ ...SOLVENT, state: "settled" as const }] };
  await open(page, {
    "GET /api/count-tasks/{id}": json(task),
    "POST /api/count-tasks/{id}/counts": json(done),
  });
  await page.getByRole("button", { name: opener("Imran Qureshi") }).click();
  const panel = page.getByRole("dialog", { name: copy.heading("Imran Qureshi", copy.classes.weekly) });
  const bottles = panel.getByLabel(copy.inSkus(SOLVENT));
  const loose = panel.getByLabel(stock.record.inUnit(copy.loose, "ml"));
  const save = panel.getByRole("button", { name: copy.saveCount });
  const saves: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") saves.push(request.url());
  });
  await loose.fill("60.5");
  await save.click();
  await expect(loose).toBeFocused();
  await expect(loose).toHaveAccessibleDescription(WHOLE_NUMBER);
  expect(saves).toEqual([]);
  await loose.fill("60");
  await expect(loose).toHaveAccessibleDescription("");
  await bottles.fill("2");
  expect(await axeViolations(page)).toEqual([]);
  const request = posted(page, "/api/count-tasks/ct-1/counts");
  await save.click();
  await yesNow(page).click();
  expect((await request).postDataJSON()).toEqual({ lines: [{ consumable_code: "solvent", counted: 560 }] });
});

test("signs off a difference with why", async ({ page }) => {
  // Its whole name, which runs on rather than scroll the drawer.
  const name = "Mane Man Essential · 8 × 10 in · #1B · 20% grey · 100% density";
  const task = { task: ROOM, items: [{ ...PIECE, name, state: "sign_off" as const }] };
  const lines = {
    lines: [
      {
        consumable_code: PIECE.consumable_code,
        name,
        unit: "piece",
        sku: "piece",
        sku_size: 1,
        held: 2,
        counted: 1,
        recounted: 1,
        missing_labels: ["MM-ESS-0000041-R"],
        unknown_labels: [],
      },
    ],
  } satisfies OpsReply<"/api/count-tasks/{id}/differences">;
  const done = { task: { ...ROOM, state: "done" as const }, items: [{ ...PIECE, state: "settled" as const }] };
  await open(page, {
    "GET /api/count-tasks/{id}": json(task),
    "GET /api/count-tasks/{id}/differences": json(lines),
    "POST /api/count-tasks/{id}/sign-off": json(done),
  });
  await chip(page, copy.chips.sign_off).click();
  await page.getByRole("button", { name: opener("Delhi stockroom", copy.act.sign_off) }).click();
  const panel = page.getByRole("dialog", { name: copy.heading("Delhi stockroom", copy.classes.weekly) });
  await expect(panel.getByRole("row").filter({ hasText: name })).toContainText("2");
  expect(await panel.evaluate((drawer) => drawer.scrollWidth - drawer.clientWidth), "scrolls sideways").toBe(0);
  await expect(panel).toContainText(copy.notScanned(["MM-ESS-0000041-R"]));
  await panel.getByLabel(copy.why).fill("One piece not found");
  const request = posted(page, "/api/count-tasks/ct-2/sign-off");
  const sent = await noThenYes(page, panel.getByRole("button", { name: copy.signOff }), copy.asked.signOff);
  expect((await request).postDataJSON()).toEqual({ note: "One piece not found" });
  await expect(page.getByRole("status").filter({ hasText: copy.signedSaid })).toHaveText(copy.signedSaid);
  expect(sent).toHaveLength(1);
  expect(await axeViolations(page)).toEqual([]);
});

const differed = (code: string, name: string, item: { unit: string; sku: string; sku_size: number }) => ({
  consumable_code: code,
  name,
  ...item,
  missing_labels: [],
  unknown_labels: [],
});
/** A bottle short after a recount, and two strips over by both counts: Rs 50 and Rs 25 at the items' costs. */
const DIFFERENCES = {
  lines: [
    {
      ...differed("solvent", "Solvent", { unit: "ml", sku: "bottle", sku_size: 100 }),
      held: 500,
      counted: 300,
      recounted: 400,
    },
    {
      ...differed("tape_strips", "Tape strips", { unit: "strip", sku: "strip", sku_size: 1 }),
      held: 20,
      counted: 22,
      recounted: 22,
    },
  ],
} satisfies OpsReply<"/api/count-tasks/{id}/differences">;

async function openSignOff(page: Page, extra: Answers = {}) {
  const items = [
    { ...SOLVENT, state: "sign_off" as const },
    { ...PIECE, consumable_code: "tape_strips", name: "Tape strips", state: "sign_off" as const },
  ];
  await open(page, {
    "GET /api/count-tasks/{id}": json({ task: ROOM, items }),
    "GET /api/count-tasks/{id}/differences": json(DIFFERENCES),
    "GET /api/consumables": json(CONSUMABLES),
    ...extra,
  });
  await chip(page, copy.chips.sign_off).click();
  await page.getByRole("button", { name: /Delhi stockroom/ }).click();
  return page.getByRole("dialog", { name: copy.heading("Delhi stockroom", copy.classes.weekly) });
}

test("says what each difference is worth at cost, their total, and a first count that was another", async ({
  page,
}) => {
  const panel = await openSignOff(page);
  const solvent = panel.getByRole("row").filter({ hasText: "Solvent" });
  const tape = panel.getByRole("row").filter({ hasText: "Tape strips" });
  await expect(solvent.getByRole("cell").last()).toContainText(copy.signed(-1, "1 bottle"));
  await expect(solvent.getByRole("cell").last()).toContainText(copy.signed(-1, roundRupees(50_00)));
  await expect(tape.getByRole("cell").last()).toContainText(copy.signed(1, "2 strips"));
  await expect(tape.getByRole("cell").last()).toContainText(copy.signed(1, roundRupees(25_00)));
  await expect(panel.getByRole("row").last()).toContainText(copy.signed(-1, roundRupees(25_00)));
  await expect(solvent).toContainText(copy.firstCount("3 bottles"));
  await expect(tape).not.toContainText("First count");
});

test("keeps a sign-off inside its drawer, amounts in two units and a worth in crores alike", async ({ page }) => {
  const gloves = differed("solvent", "Nitrile gloves", { unit: "piece", sku: "box", sku_size: 100 });
  const mixed = { lines: [{ ...gloves, held: 1240, counted: 1130, recounted: 1170 }] };
  const panel = await openSignOff(page, { "GET /api/count-tasks/{id}/differences": json(mixed) });
  await expect(panel.getByRole("row").filter({ hasText: "Nitrile gloves" })).toContainText("12 boxes + 40 pieces");
  await expectTableFits(page, panel.getByRole("table"), { inset: true });

  await page.setViewportSize({ width: 1440, height: 900 });
  const crores = {
    lines: [{ ...gloves, sku: "piece", sku_size: 1, held: 12_000, counted: 10_500, recounted: 10_400 }],
  };
  const dear = CONSUMABLES.consumables.map((each) => ({ ...each, sku_cost: 10_000_000 }));
  await answer(page, {
    "GET /api/count-tasks/{id}/differences": json(crores),
    "GET /api/consumables": json({ ...CONSUMABLES, consumables: dear }),
  });
  await panel.getByRole("button", { name: CLOSE }).click();
  await page.getByRole("button", { name: opener("Delhi stockroom", copy.act.sign_off) }).click();
  await expect(panel).toContainText("12,000 pieces");
  expect(await panel.evaluate((drawer) => drawer.scrollWidth - drawer.clientWidth), "scrolls sideways").toBe(0);
});

test("keeps a sign-off's amounts on one line where one column alone holds two units", async ({ page }) => {
  const gloves = differed("solvent", "Nitrile gloves", { unit: "piece", sku: "box", sku_size: 100 });
  const remover = differed("tape_strips", "Adhesive remover", { unit: "ml", sku: "bottle", sku_size: 500 });
  const lines = [
    { ...gloves, held: 1200, counted: 1100, recounted: 1150 },
    { ...remover, held: 6000, counted: 5500, recounted: 5500 },
  ];
  const panel = await openSignOff(page, { "GET /api/count-tasks/{id}/differences": json({ lines }) });
  await expect(panel.getByRole("row").filter({ hasText: "Nitrile gloves" })).toContainText("11 boxes + 50 pieces");
  const lineCounts = await panel.locator("tbody td:not(:last-child)").evaluateAll((cells) =>
    cells.map((cell) => {
      const words = document.createRange();
      words.selectNodeContents(cell);
      return new Set([...words.getClientRects()].map((rect) => Math.round(rect.top))).size;
    }),
  );
  expect(lineCounts, "lines each amount takes: held and counted, a row at a time").toEqual([1, 1, 1, 1]);
});

test("scrolls nothing sideways on a phone where a sign-off's costs did not load", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const panel = await openSignOff(page, { "GET /api/consumables": (route) => route.abort() });
  await expect(panel.getByRole("row").filter({ hasText: "—None" })).toHaveCount(2);
  const past = await panel.getByRole("table").evaluate((table) => {
    const room = table.parentElement;
    return room === null ? null : room.scrollWidth - room.clientWidth;
  });
  expect(past, "px past the table's room").toBe(0);
});

test("says nothing of a difference's worth to someone who may not read unit costs", async ({ page }) => {
  const panel = await openSignOff(page, { "GET /api/whoami": allBut((call) => call === "GET /api/consumables") });
  await expect(panel.getByRole("row").filter({ hasText: "Solvent" })).toContainText(copy.signed(-1, "1 bottle"));
  await expect(panel.getByRole("row")).toHaveCount(1 + DIFFERENCES.lines.length);
  await expect(panel.getByRole("table")).not.toContainText("₹");
});

test("shows the counts and changes nothing, to those who may only look", async ({ page }) => {
  await open(page, {
    "GET /api/whoami": allBut((call) => !call.startsWith("GET ")),
    "GET /api/count-tasks/{id}": json({ task: KIT, items: [{ ...PIECE, state: "to_count" as const }] }),
  });
  await expect(page.getByRole("button", { name: copy.startTitle })).toHaveCount(0);
  await page.getByRole("button", { name: opener("Imran Qureshi") }).click();
  const panel = page.getByRole("dialog", { name: copy.heading("Imran Qureshi", copy.classes.weekly) });
  await expect(panel.getByRole("button", { name: CLOSE })).toBeVisible();
  await expect(panel.getByRole("button")).toHaveCount(1);
  await expect(panel.getByRole("textbox")).toHaveCount(0);
});

// The counted row is under Done now, so the button it was opened from is gone.
test("gives the keyboard to the chip shown, once a count moves on and its drawer closes", async ({ page }) => {
  const done = { ...KIT, state: "done" as const };
  const counting = changedBy(BOOK, { ...BOOK, tasks: [done, ROOM] }, json({ task: done, items: [] }));
  await open(page, {
    "GET /api/count-tasks": counting.read,
    "GET /api/count-tasks/{id}": json({ task: KIT, items: [{ ...PIECE, state: "to_count" as const }] }),
    "POST /api/count-tasks/{id}/counts": counting.write,
  });
  await page.getByRole("button", { name: opener("Imran Qureshi") }).click();
  const panel = page.getByRole("dialog", { name: copy.heading("Imran Qureshi", copy.classes.weekly) });
  await panel.getByLabel(copy.inSkus(PIECE)).fill("2");
  await panel.getByRole("button", { name: copy.saveCount }).click();
  await yesNow(page).click();
  await expect(panel).toContainText(copy.done);
  await expect(page.getByText(copy.noneIn.due, { exact: true })).toBeAttached();
  await panel.getByRole("button", { name: CLOSE }).click();
  await expect(panel).toBeHidden();
  await expect(chip(page, copy.chips.due)).toBeFocused();
});

test("counts a hair system held under labels by scanning them, and flags one not held there", async ({ page }) => {
  const labelled = { ...PIECE, labelled: true };
  const task = { task: KIT, items: [{ ...labelled, state: "to_count" as const }] };
  const flagged = ["MM-ESS-0000099-K"];
  const counted = {
    task: { ...KIT, state: "recount" as const },
    items: [{ ...labelled, state: "recount" as const, unknown_labels: flagged }],
  };
  await open(page, {
    "GET /api/count-tasks/{id}": json(task),
    "POST /api/count-tasks/{id}/counts": json(counted),
  });
  await page.getByRole("button", { name: opener("Imran Qureshi") }).click();
  const panel = page.getByRole("dialog", { name: copy.heading("Imran Qureshi", copy.classes.weekly) });
  await expect(panel).toContainText(copy.progress(0, 1));
  for (const label of ["MM-ESS-0000041-R", flagged[0] ?? ""]) {
    await panel.getByLabel(stockLabels.scan.label, { exact: true }).fill(label);
    await panel.getByRole("button", { name: spend.add }).click();
  }
  await expect(panel).toContainText(copy.progress(1, 1));
  await panel.getByLabel(copy.unlabelled).fill("1");
  const request = posted(page, "/api/count-tasks/ct-1/counts");
  await panel.getByRole("button", { name: copy.saveCount }).click();
  await yesNow(page).click();
  expect((await request).postDataJSON()).toEqual({
    lines: [{ consumable_code: "hs-1", counted: 3, labels: ["MM-ESS-0000041-R", "MM-ESS-0000099-K"] }],
  });
  await expect(panel).toContainText(copy.notHeld(flagged));
  expect(await axeViolations(page)).toEqual([]);
});

test("starts a count of one item at one place, and opens it", async ({ page }) => {
  const started = {
    task: {
      ...KIT,
      id: "ct-3",
      place_id: "room-1",
      place: "Delhi stockroom",
      item: { consumable_code: "solvent", name: "Solvent" },
    },
    items: [{ ...SOLVENT, state: "to_count" as const }],
  };
  const opening = heldBack(json(started));
  await open(page, {
    "POST /api/count-tasks": json(started, 201),
    "GET /api/count-tasks/{id}": opening.reply,
  });
  await page.getByRole("button", { name: copy.startTitle }).click();
  const form = page.getByRole("dialog", { name: copy.startTitle });
  await form.getByLabel(copy.place).selectOption("room-1");
  await form.getByLabel(copy.item).selectOption("solvent");
  const request = posted(page, "/api/count-tasks");
  await form.getByRole("button", { name: copy.start }).click();
  expect((await request).postDataJSON()).toEqual({ place_id: "room-1", consumable_code: "solvent" });
  // It is not in the list yet: its drawer is named from the start all the same.
  const panel = page.getByRole("dialog", { name: copy.heading("Delhi stockroom", "Solvent") });
  await expect(panel.getByRole("status")).toContainText(states.loading);
  opening.release();
  await expect(panel).toContainText(copy.progress(0, 1));
});

test("lists the counts by where each stands, those to count again first, and marks one overdue", async ({ page }) => {
  const again = { ...KIT, id: "ct-4", place_id: "kit-2", place: "Kabir Sethi", state: "recount" as const };
  const late = { ...KIT, id: "ct-5", place_id: "room-2", place: "Gurgaon stockroom", due_on: "2020-01-06" };
  await open(page, { "GET /api/count-tasks": json({ ...BOOK, tasks: [late, again, ROOM] }) });
  const heads = page.getByRole("region", { name: copy.title }).getByRole("rowheader");
  await expect(heads).toHaveText(["Kabir Sethi", "Gurgaon stockroom"]);
  await expect(page.getByRole("row").filter({ hasText: "Gurgaon stockroom" })).toContainText("overdue");
  await chip(page, copy.chips.sign_off).click();
  await expect(heads).toHaveText(["Delhi stockroom"]);
  await chip(page, copy.chips.done).click();
  await expect(page.getByText(copy.noneIn.done, { exact: true })).toBeVisible();
});

const classRow = (page: Page) => page.getByRole("button", { name: `${EDITING.change} Solvent` });

test("changes an item's count class in its drawer, the keyboard back on its row under its new class", async ({
  page,
}) => {
  const changed = { ...BOOK, classes: [{ ...BOOK.classes[0], count_class: "weekly" as const, set: true }] };
  const changing = changedBy(BOOK, changed);
  await open(page, {
    "GET /api/count-tasks": changing.read,
    "POST /api/consumables/{code}/count-class": changing.write,
  });
  await chip(page, copy.classesTitle).click();
  await expect(page.getByRole("group", { name: copy.classGroup(copy.classes.quarterly, 1) })).toContainText("Solvent");
  await classRow(page).click();
  const drawer = page.getByRole("dialog", { name: "Solvent" });
  const widthOf = async (part: Locator) => (await part.boundingBox())?.width;
  const [box, now] = [drawer.getByLabel(copy.countClass), drawer.getByText(EDITING.now)];
  expect(await widthOf(box), "as wide as the step").toBe(await widthOf(now));
  await drawer.getByLabel(copy.countClass).selectOption("weekly");
  const request = posted(page, "/api/consumables/solvent/count-class");
  // A busy machine paints a frame before the row is drawn anew.
  await page.evaluate(() => {
    window.requestAnimationFrame = (run) => {
      queueMicrotask(() => {
        run(performance.now());
      });
      return 0;
    };
  });
  await drawer.getByRole("button", { name: EDITING.save }).click();
  expect((await request).postDataJSON()).toEqual({ count_class: "weekly" });
  await expect(drawer).toBeHidden();
  await expect(page.getByRole("group", { name: copy.classGroup(copy.classes.weekly, 1) })).toContainText("Solvent");
  await expect(classRow(page)).toBeFocused();
  expect(await axeViolations(page)).toEqual([]);
});

test("holds the class drawer while it saves, and keeps what was chosen where it is refused", async ({ page }) => {
  const released = gate();
  await open(page, {
    "POST /api/consumables/{code}/count-class": async (route) => {
      await released.passed;
      await fails(503, "unavailable")(route);
    },
  });
  await chip(page, copy.classesTitle).click();
  await classRow(page).click();
  const drawer = page.getByRole("dialog", { name: "Solvent" });
  const box = drawer.getByLabel(copy.countClass);
  await box.selectOption("weekly");
  await drawer.getByRole("button", { name: EDITING.save }).click();
  await expect(drawer.getByRole("button", { name: EDITING.save })).toHaveAttribute("aria-busy", "true");
  await expect(drawer.getByRole("button", { name: CLOSE })).toHaveCount(0);
  released.open();
  await expect(drawer.getByText(copy.errors.unknown, { exact: true })).toBeVisible();
  await expect(box).toHaveValue("weekly");
});

test("stays on the classes as the page is read again, where the item has gone", async ({ page }) => {
  await open(page, { "POST /api/consumables/{code}/count-class": fails(404, "not_found") });
  await chip(page, copy.classesTitle).click();
  await classRow(page).click();
  const drawer = page.getByRole("dialog", { name: "Solvent" });
  await drawer.getByLabel(copy.countClass).selectOption("weekly");
  await drawer.getByRole("button", { name: EDITING.save }).click();
  // The drawer says it too, until it has gone.
  await expectNoPanel(page);
  await expect(page.getByText(copy.errors.not_found)).toBeVisible();
  await expect(chip(page, copy.classesTitle)).toBeChecked();
});

test("holds its two views' words and counts at every width and text size", async ({ page }) => {
  await open(page);
  const track = page.getByRole("radiogroup", { name: copy.show });
  await expect(track.getByText(/^\d+$/)).toHaveCount(2);
  await trackHolds(track, "Counts");
});
