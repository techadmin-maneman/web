// Operations · Counts (docs/decisions/0185-cycle-counts.md): a task opened and counted blind, a hair system held under
// labels counted by scanning them, one waiting for a sign-off signed off with why, and a count started now.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, changedBy, fails, json, type Answers, type OpsReply } from "./fixtures.ts";
import { gate } from "./book-visit-fixtures.ts";
import { CLOSE, WHOLE_NUMBER } from "../../apps/ops/src/content/common.ts";
import { counts as copy } from "../../apps/ops/src/content/counts.ts";
import { stock } from "../../apps/ops/src/content/stock.ts";
import { stockLabels } from "../../apps/ops/src/content/stock-labels.ts";
import { spend } from "../../apps/ops/src/content/spend.ts";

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
  await expect(panel).toContainText(copy.countNote);
  await panel.getByLabel(copy.counted(PIECE.name)).fill("2");
  const request = posted(page, "/api/count-tasks/ct-1/counts");
  await panel.getByRole("button", { name: copy.saveCount }).click();
  expect((await request).postDataJSON()).toEqual({ lines: [{ consumable_code: "hs-1", counted: 2 }] });
  await expect(page.getByRole("status").filter({ hasText: copy.countSaid(0) })).toHaveText(copy.countSaid(0));
  expect(await axeViolations(page)).toEqual([]);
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
  const box = panel.getByLabel(copy.counted(PIECE.name));
  await box.fill("2");
  await panel.getByRole("button", { name: copy.saveCount }).click();
  await expect(box).toBeDisabled();
  await expect(panel.getByRole("button", { name: CLOSE })).toHaveCount(0);
  released.open();
  await expect(panel.getByText(copy.errors.unknown, { exact: true })).toBeVisible();
  await expect(box).toBeEnabled();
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
  await panel.getByLabel(copy.counted(PIECE.name)).fill("1");
  await panel.getByRole("button", { name: copy.saveCount }).click();

  await expect(panel).toContainText(copy.recountNote);
  const recount = panel.getByRole("button", { name: copy.saveRecount });
  await expect(panel.getByLabel(copy.counted(PIECE.name))).toHaveValue("");
  await expect(panel.getByLabel(copy.why)).toHaveCount(0);
  await expect(recount).toBeDisabled();
  await panel.getByLabel(copy.counted(PIECE.name)).fill("1");
  await expect(recount).toBeEnabled();
  const request = posted(page, "/api/count-tasks/ct-1/recounts");
  await recount.click();
  expect((await request).postDataJSON()).toEqual({ lines: [{ consumable_code: "hs-1", counted: 1 }] });
  await expect(page.getByRole("status").filter({ hasText: copy.recountSaid(1) })).toHaveText(copy.recountSaid(1));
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
  await panel.getByRole("button", { name: copy.closeEmpty }).click();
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
  const bottles = panel.getByLabel(stock.record.inUnit(copy.counted("Solvent"), "bottles"));
  const loose = panel.getByLabel(stock.record.inUnit(copy.loose("Solvent"), "ml"));
  const save = panel.getByRole("button", { name: copy.saveCount });
  await expect(save).toBeDisabled();
  await loose.fill("60.5");
  await expect(save).toBeDisabled();
  await expect(loose).toHaveAccessibleDescription(WHOLE_NUMBER);
  await loose.fill("60");
  await expect(loose).toHaveAccessibleDescription("");
  await expect(save).toBeEnabled();
  await bottles.fill("2");
  expect(await axeViolations(page)).toEqual([]);
  const request = posted(page, "/api/count-tasks/ct-1/counts");
  await save.click();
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
  await page.getByRole("button", { name: opener("Delhi stockroom", copy.act.sign_off) }).click();
  const panel = page.getByRole("dialog", { name: copy.heading("Delhi stockroom", copy.classes.weekly) });
  await expect(panel.getByRole("row").filter({ hasText: name })).toContainText("2");
  expect(await panel.evaluate((drawer) => drawer.scrollWidth - drawer.clientWidth), "scrolls sideways").toBe(0);
  await expect(panel).toContainText(copy.notScanned(["MM-ESS-0000041-R"]));
  await panel.getByLabel(copy.why).fill("One piece not found");
  const request = posted(page, "/api/count-tasks/ct-2/sign-off");
  await panel.getByRole("button", { name: copy.signOff }).click();
  expect((await request).postDataJSON()).toEqual({ note: "One piece not found" });
  await expect(page.getByRole("status").filter({ hasText: copy.signedSaid })).toHaveText(copy.signedSaid);
  expect(await axeViolations(page)).toEqual([]);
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
  await expect(panel).toContainText(copy.scanEach(PIECE.name));
  for (const label of ["MM-ESS-0000041-R", flagged[0] ?? ""]) {
    await panel.getByLabel(stockLabels.scan.label, { exact: true }).fill(label);
    await panel.getByRole("button", { name: spend.add }).click();
  }
  await panel.getByLabel(copy.unlabelled(PIECE.name)).fill("1");
  const request = posted(page, "/api/count-tasks/ct-1/counts");
  await panel.getByRole("button", { name: copy.saveCount }).click();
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
  await open(page, {
    "POST /api/count-tasks": json(started, 201),
    "GET /api/count-tasks/{id}": json(started),
  });
  await page.getByRole("button", { name: copy.startTitle }).click();
  const form = page.getByRole("dialog", { name: copy.startTitle });
  await form.getByLabel(copy.place).selectOption("room-1");
  await form.getByLabel(copy.item).selectOption("solvent");
  const request = posted(page, "/api/count-tasks");
  await form.getByRole("button", { name: copy.start }).click();
  expect((await request).postDataJSON()).toEqual({ place_id: "room-1", consumable_code: "solvent" });
  await expect(page.getByRole("dialog", { name: copy.heading("Delhi stockroom", "Solvent") })).toContainText(
    copy.counted("Solvent"),
  );
});

// Each item's class read beside the counts, and changed in a drawer (docs/decisions/0308-the-inventory-screens-to-the-22-november-redesign.md).
test("reads each item's count class beside the counts, and changes one in its drawer", async ({ page }) => {
  const changed = { ...BOOK, classes: [{ ...BOOK.classes[0], count_class: "weekly" as const, set: true }] };
  const changing = changedBy(BOOK, changed);
  await open(page, {
    "GET /api/count-tasks": changing.read,
    "POST /api/consumables/{code}/count-class": changing.write,
  });
  const classes = page.getByRole("region", { name: copy.classesTitle });
  await expect(classes.getByRole("term")).toHaveText(["Solvent"]);
  await expect(classes.getByRole("definition")).toHaveText([copy.classes.quarterly]);
  await classes.getByRole("button", { name: copy.change }).click();
  const drawer = page.getByRole("dialog", { name: copy.classesTitle });
  const request = posted(page, "/api/consumables/solvent/count-class");
  await drawer.getByLabel("Solvent").selectOption("weekly");
  expect((await request).postDataJSON()).toEqual({ count_class: "weekly" });
  await drawer.getByRole("button", { name: CLOSE }).click();
  await expect(classes.getByRole("definition")).toHaveText([copy.classes.weekly]);
});

test("shows the class chosen while it is set, and puts it back where it is refused, the keyboard still on it", async ({
  page,
}) => {
  const released = gate();
  const [solvent] = BOOK.classes;
  const others = Array.from({ length: 24 }, (_, nth) => ({
    ...solvent,
    consumable_code: `item-${String(nth)}`,
    name: `Item ${String(nth)}`,
  }));
  await open(page, {
    "GET /api/count-tasks": json({ ...BOOK, classes: [solvent, ...others] }),
    "POST /api/consumables/{code}/count-class": async (route) => {
      await released.passed;
      await fails(503, "unavailable")(route);
    },
  });
  await page.getByRole("region", { name: copy.classesTitle }).getByRole("button", { name: copy.change }).click();
  const drawer = page.getByRole("dialog", { name: copy.classesTitle });
  const box = drawer.getByLabel("Item 11", { exact: true });
  await box.focus();
  // Its box ends where the window does, so a line beneath it would be out of sight.
  await box.evaluate((node) => {
    let scroller = node.parentElement;
    while (scroller !== null && scroller.scrollHeight <= scroller.clientHeight) scroller = scroller.parentElement;
    scroller?.scrollBy({ top: node.getBoundingClientRect().bottom - window.innerHeight, behavior: "instant" });
  });
  await box.selectOption("weekly");
  await expect(box).toHaveValue("weekly");
  await expect(box).toBeDisabled();
  released.open();
  await expect(drawer.getByText(copy.errors.unknown, { exact: true })).toBeInViewport({ ratio: 1 });
  await expect(box).toHaveAccessibleDescription(copy.errors.unknown);
  await expect(box).toHaveValue("");
  await expect(box).toBeFocused();
});
