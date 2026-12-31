// Inventory › Tools (docs/decisions/0378-tools-and-kits.md): each tool by its label, with whom and at what cost; its
// record, where it is moved, lost, found, retired or sent to repair; and tools added by hand. Every name is made up.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, changedBy, fails, json, keeping, type Answers } from "./fixtures.ts";
import { TOOL_RECORD, TOOLS, toolsWith, uncosted } from "./fixtures/kits.ts";
import { allBut } from "./fixtures/whoami.ts";
import { posted } from "./stock-fixtures.ts";
import { tools as copy } from "../../apps/ops/src/content/tools.ts";
import { DISMISS, EDITING, tables } from "../../packages/ui/words.ts";
import { expectTableFits } from "./table-fits.ts";
import { drawerNamed } from "./form-drawer.ts";
import { writes } from "./question.ts";

async function open(page: Page, extra: Answers = {}): Promise<void> {
  await answer(page, { "GET /api/tools": json(TOOLS), "GET /api/tools/{id}": json(TOOL_RECORD), ...extra });
  await page.goto("/tools");
  await expect(page.getByRole("heading", { level: 1, name: copy.title })).toBeVisible();
}

const row = (page: Page, label: string) => page.getByRole("row").filter({ hasText: label });

/** A kind of tool's own row, by the button that opens it to its pieces: the first panel's, or the lost and retired's. */
const kind = (page: Page, name: string, panel: string = copy.title) =>
  page.getByRole("region", { name: panel, exact: true }).getByRole("button", { name, exact: true });

/** Its pieces shown, once each. */
async function opened(page: Page, name: string): Promise<void> {
  if ((await kind(page, name).getAttribute("aria-expanded")) === "false") await kind(page, name).click();
}

async function recordOf(page: Page, name: string, label: string) {
  await opened(page, name);
  await page.getByRole("button", { name: copy.open(name, label), exact: true }).click();
  const record = await drawerNamed(page, name);
  await expect(record.getByRole("button", { name: `${EDITING.change} ${copy.columns.cost}` })).toBeVisible();
  return record;
}

test("keeps a tool's long name inside the page on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  const name = "Cordless clipper for a fade, black, with a spare battery";
  await open(page, { "GET /api/tools": json({ ...TOOLS, tools: TOOLS.tools.map((tool) => ({ ...tool, name })) }) });
  await kind(page, name).first().click();
  await kind(page, name).last().click();
  await expect(row(page, "T-0001")).toBeVisible();
  const main = page.getByRole("main");
  expect(await main.evaluate((each) => each.scrollWidth - each.clientWidth), "scrolls sideways").toBe(0);
});

test("ends every cost on one line down the table, the largest to the paisa too, at every width", async ({ page }) => {
  const tools = TOOLS.tools.map((tool) => ({ ...tool, cost: 9_99_999_99 }));
  await open(page, { "GET /api/tools": json({ ...TOOLS, tools }) });
  await opened(page, "Cordless clipper");
  const table = page.getByRole("table").first();
  await expect(table.locator("tfoot")).toContainText("Rs. 59,99,999.94");
  // 1165 and 1160 stand either side of where the day bought gives way; 601 is the first past a phone's.
  for (const width of [1440, 1410, 1366, 1280, 1165, 1160, 1024, 900, 768, 700, 601]) {
    await page.setViewportSize({ width, height: 900 });
    const ends = await table.locator("tr > :last-child").evaluateAll((cells) =>
      cells.map((cell) => {
        const words = document.createRange();
        words.selectNodeContents(cell);
        const past = parseFloat(getComputedStyle(cell).paddingRight);
        return Math.round(cell.getBoundingClientRect().right - past - words.getBoundingClientRect().right);
      }),
    );
    expect(ends.length, "costs down the table").toBeGreaterThan(5);
    expect(new Set(ends), `px short of the column's end, the window ${String(width)} px wide`).toEqual(new Set([0]));
  }
});

test("keeps three standings, and the day a tool was bought, each on one line on a small laptop", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  const [clipper] = TOOLS.tools;
  if (clipper === undefined) throw new Error("no tool to list");
  const tools = ["in_use", "spare", "on_its_way"].map((status, at) => ({
    ...clipper,
    id: `unit-9${String(at)}`,
    label: `T-009${String(at)}`,
    bought_on: "2026-12-22",
    status,
  }));
  await open(page, { "GET /api/tools": json({ ...TOOLS, tools }) });
  // The room of the scroll bar a laptop draws, which a browser under test does not.
  await page.locator("html").evaluate((root) => {
    root.style.paddingRight = "15px";
  });
  await opened(page, clipper.name);
  const linesOf = (words: Locator) =>
    words.evaluate((each) => {
      const range = document.createRange();
      range.selectNodeContents(each);
      return new Set([...range.getClientRects()].map((line) => Math.round(line.top))).size;
    });
  expect(await linesOf(page.getByRole("cell", { name: "1 in use · 1 spare · 1 on its way" }))).toBe(1);
  const bought = row(page, "T-0090").getByText("22 Dec 2026").filter({ visible: true });
  expect(await linesOf(bought)).toBe(1);
});

test("breaks a long name in its own column, not over how the tool stands", async ({ page }) => {
  const place = { id: "t-9", kind: "kit", name: "Venkatanarasimharajuvaripeta Rao" };
  await open(page, { "GET /api/tools": json({ ...TOOLS, tools: TOOLS.tools.map((tool) => ({ ...tool, place })) }) });
  await opened(page, "Cordless clipper");
  await expect(row(page, "T-0001")).toContainText(place.name);
  await expectTableFits(page, page.getByRole("table").first(), { to: 700 });
});

test("sets those lost or retired under their panel's title, and a kind's pieces in from it, on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const title = page.getByText(copy.gone, { exact: true });
  await title.click();
  const clipper = page.getByRole("region", { name: copy.gone }).getByRole("button", { name: /^Cordless clipper/ });
  await expect(clipper).toHaveAttribute("aria-expanded", "false");
  await expect(clipper).toContainText(copy.meta(2, "1 lost · 1 retired", "Rs. 12,000"));
  const start = async (words: Locator) => (await words.boundingBox())?.x ?? 0;
  // The row's arrow stands under the title, its name past it.
  expect(await start(clipper.locator("svg"))).toBe(await start(title));
  const name = await start(clipper.getByText("Cordless clipper"));
  await clipper.click();
  await expect(clipper).toHaveAttribute("aria-expanded", "true");
  const piece = page.getByText("T-0007");
  await expect(piece).toBeVisible();
  expect(await start(piece)).toBe(name);
  expect(await axeViolations(page)).toEqual([]);
});

test("says what the tools cost in all beneath their list, on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await expect(page.locator("tfoot").first()).toContainText("Rs. 27,000");
});

test("lists each kind of tool, how many and what they cost, opening to each by its label, those lost or retired apart", async ({
  page,
}) => {
  await open(page);
  // Six of ours, at what they cost; one lost and one retired are ours no more.
  await expect(page.getByText(copy.sub(6, "Rs. 27,000"))).toBeVisible();
  const kinds = page.getByRole("region", { name: copy.title, exact: true });
  const summed = kinds
    .getByRole("row")
    .filter({ has: page.getByRole("button", { name: "Cordless clipper", exact: true }) });
  await expect(summed).toContainText(copy.places(3));
  await expect(summed).toContainText("1 in use · 1 spare · 1 missing");
  await expect(summed).toContainText("Rs. 18,000");
  await expect(kinds.locator("tfoot")).toContainText("6");
  await expect(row(page, "T-0001")).toHaveCount(0);

  await kind(page, "Cordless clipper").click();
  await expect(kind(page, "Cordless clipper")).toHaveAttribute("aria-expanded", "true");
  const clipper = row(page, "T-0001");
  await expect(clipper).toContainText("Imran Qureshi");
  await expect(clipper).toContainText(copy.statuses.in_use);
  await expect(clipper).toContainText("Rs. 6,000");
  await expect(row(page, "T-0003")).toContainText(copy.statuses.missing);
  await kind(page, "Hair dryer").click();
  await expect(row(page, "T-0006")).toContainText(copy.statuses.not_received);
  await expect(row(page, "T-0007")).toHaveCount(0);
  await page.getByText(copy.gone, { exact: true }).click();
  await kind(page, "Cordless clipper", copy.gone).click();
  await expect(row(page, "T-0007")).toContainText(copy.statuses.lost);
  expect(await axeViolations(page)).toEqual([]);

  await page.getByRole("searchbox", { name: tables.search, exact: true }).first().fill("T-0005");
  await expect(row(page, "T-0005")).toBeVisible();
  await expect(row(page, "T-0001")).toHaveCount(0);
});

test("narrows the pieces to one place, its kinds and total with them", async ({ page }) => {
  await open(page);
  const kinds = page.getByRole("region", { name: copy.title, exact: true });
  const where = kinds.getByLabel(copy.columns.where, { exact: true });
  await expect(where.getByRole("option")).toHaveText([
    tables.allOf(copy.columns.where),
    "Imran Qureshi",
    "National warehouse",
    "Sandeep Yadav",
  ]);
  await where.selectOption("Imran Qureshi");
  await expect(kinds).toContainText(tables.count(2, 6));
  await expect(kinds.locator("tfoot")).toContainText("Rs. 9,000");
  await kind(page, "Hair dryer").click();
  await expect(row(page, "T-0005")).toBeVisible();
  await expect(row(page, "T-0004")).toHaveCount(0);
});

test("opens a tool's record with whom it was bought from and what became of it", async ({ page }) => {
  await open(page);
  const record = await recordOf(page, "Cordless clipper", "T-0001");
  await expect(record).toContainText("2 Sep 2027, Kesh Supplies, PO-0009");
  await expect(record).toContainText(copy.history.added);
  await expect(record).toContainText("National warehouse, PO-0009");
  await expect(record).toContainText("Imran Qureshi, Starter kit");
  await expect(record).toContainText(copy.history.receivedBy("Imran"));
  await expect(record).toContainText(copy.history.checked);
  expect(await axeViolations(page)).toEqual([]);
});

test("moves a tool: at once to a place, and sent to a technician until they receive it", async ({ page }) => {
  const tools = changedBy(
    TOOLS,
    toolsWith("T-0001", { status: "on_its_way", place: { id: "t-s", kind: "kit", name: "Sandeep Yadav" } }),
  );
  await open(page, { "GET /api/tools": tools.read, "POST /api/tools/{id}/move": tools.write });
  const record = await recordOf(page, "Cordless clipper", "T-0001");
  await record.getByRole("button", { name: copy.move.open }).click();
  const step = page.getByRole("dialog", { name: copy.move.asked("Cordless clipper") });
  await expect(step.getByRole("button", { name: DISMISS.cancel })).toBeFocused();
  const to = step.getByLabel(copy.move.to);
  // Where it is now is no place to move it to.
  await expect(to.getByRole("option", { name: "Imran Qureshi" })).toHaveCount(0);
  await to.selectOption({ label: "Sandeep Yadav" });
  const sent = posted(page, "/api/tools/unit-1/move");
  const all = writes(page);
  await step.getByRole("button", { name: copy.move.confirm, exact: true }).dblclick();
  expect((await sent).postDataJSON()).toEqual({
    to: "88000000-0000-4000-8000-000000000002",
    delivery_id: expect.any(String),
  });
  await expect(page.getByRole("status").filter({ hasText: copy.move.sent })).toBeVisible();
  expect(all).toHaveLength(1);
  // The button pressed is gone, so the keyboard is on the record.
  await expect(record.getByRole("group", { name: "Cordless clipper" })).toBeFocused();
  // Nothing more is done with it until they receive it.
  await expect(record.getByRole("button", { name: copy.move.open })).toHaveCount(0);
  await expect(record).toContainText(copy.statuses.on_its_way);
});

test("marks a tool lost with what happened, and says so where it has moved since", async ({ page }) => {
  await open(page, { "POST /api/tools/{id}/lost": fails(409, "not_changeable") });
  const record = await recordOf(page, "Cordless clipper", "T-0001");
  const lost = record.getByRole("button", { name: copy.lost.open });
  const step = page.getByRole("dialog", { name: copy.lost.asked("Cordless clipper") });
  const yes = step.getByRole("button", { name: copy.lost.confirm, exact: true });
  await lost.click();
  // Pressed with no note, nothing is lost and the box is marked.
  await yes.click();
  await expect(step.getByLabel(copy.lost.note)).toHaveAttribute("aria-invalid", "true");
  await step.getByRole("button", { name: DISMISS.cancel }).click();
  await expect(lost).toBeFocused();

  await lost.click();
  await step.getByLabel(copy.lost.note).fill("Left in a cab");
  const sent = posted(page, "/api/tools/unit-1/lost");
  await yes.click();
  expect((await sent).postDataJSON()).toEqual({ note: "Left in a cab" });
  await expect(page.getByText(copy.errors.not_changeable)).toBeVisible();
});

test("asks in the record's own drawer before a tool is moved, lost or retired, and No sends nothing", async ({
  page,
}) => {
  await open(page);
  const sent = writes(page);
  const record = await recordOf(page, "Cordless clipper", "T-0001");
  for (const act of [copy.move, copy.lost, copy.retire]) {
    const opener = record.getByRole("button", { name: act.open });
    await opener.click();
    const step = page.getByRole("dialog", { name: act.asked("Cordless clipper") });
    await expect(step.getByRole("button", { name: act.confirm, exact: true })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await step.getByRole("button", { name: DISMISS.cancel, exact: true }).click();
    await expect(opener).toBeFocused();
  }
  expect(sent).toEqual([]);
});

test("marks a tool lost once, however its question is pressed", async ({ page }) => {
  const tools = changedBy(TOOLS, toolsWith("T-0001", { status: "lost", place: null }));
  await open(page, { "GET /api/tools": tools.read, "POST /api/tools/{id}/lost": tools.write });
  const sent = writes(page);
  const record = await recordOf(page, "Cordless clipper", "T-0001");
  await record.getByRole("button", { name: copy.lost.open }).click();
  const step = page.getByRole("dialog", { name: copy.lost.asked("Cordless clipper") });
  await step.getByLabel(copy.lost.note).fill("Left in a cab");
  await step.getByRole("button", { name: copy.lost.confirm, exact: true }).dblclick();
  await expect(page.getByRole("status").filter({ hasText: copy.lost.done })).toBeVisible();
  expect(sent).toHaveLength(1);
});

test("retires a tool once, with why, however its question is pressed", async ({ page }) => {
  const tools = changedBy(TOOLS, toolsWith("T-0001", { status: "retired", place: null }));
  const sent: unknown[] = [];
  await open(page, {
    "GET /api/tools": tools.read,
    "POST /api/tools/{id}/retire": (route) => {
      sent.push(route.request().postDataJSON());
      return tools.write(route);
    },
  });
  const record = await recordOf(page, "Cordless clipper", "T-0001");
  await record.getByRole("button", { name: copy.retire.open }).click();
  const step = page.getByRole("dialog", { name: copy.retire.asked("Cordless clipper") });
  await step.getByLabel(copy.retire.note).fill("Worn out");
  expect(sent).toEqual([]);
  await step.getByRole("button", { name: copy.retire.confirm, exact: true }).dblclick();
  await expect(page.getByRole("status").filter({ hasText: copy.retire.done })).toBeVisible();
  expect(sent).toEqual([{ note: "Worn out" }]);
});

test("sends a tool to repair from its status, and finds one that was missing", async ({ page }) => {
  let wrong: string | null = null;
  const tools = keeping(TOOLS);
  await open(page, {
    "GET /api/tools": tools.read,
    "GET /api/tools/{id}": (route) => {
      const repair = { at: "2027-09-21T06:00:00.000Z", what: "in_repair", place: null, template: null, note: wrong };
      return json({ ...TOOL_RECORD, history: [...TOOL_RECORD.history, ...(wrong === null ? [] : [repair])] })(route);
    },
    "PATCH /api/tools/{id}": (route) => {
      wrong = (route.request().postDataJSON() as { note: string }).note;
      return tools.to(toolsWith("T-0001", { status: "in_repair" }))(route);
    },
    "POST /api/tools/{id}/found": json(toolsWith("T-0003", { status: "in_use" })),
  });
  const clipper = await recordOf(page, "Cordless clipper", "T-0001");
  await clipper.getByRole("button", { name: `${EDITING.change} ${copy.columns.status}` }).click();
  await clipper.getByRole("combobox", { name: copy.columns.status }).selectOption("in_repair");
  await clipper.getByRole("button", { name: EDITING.save }).click();
  const wrongBox = clipper.getByLabel(copy.repair);
  await expect(wrongBox).toHaveAccessibleDescription(`${copy.errors.wrong} ${EDITING.now} ${copy.statuses.in_use}`);
  await expect(wrongBox).toHaveAttribute("aria-invalid", "true");
  await wrongBox.fill("Blade slipping");
  expect(await axeViolations(page)).toEqual([]);
  const repaired = posted(page, "/api/tools/unit-1", "PATCH");
  await clipper.getByRole("button", { name: EDITING.save }).click();
  expect((await repaired).postDataJSON()).toEqual({ in_repair: true, note: "Blade slipping" });
  // Its history is read again, the keyboard kept where the change was made.
  await expect(clipper).toContainText("Blade slipping");
  await expect(clipper.getByRole("button", { name: `${EDITING.change} ${copy.columns.status}` })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(row(page, "T-0001")).toContainText(copy.statuses.in_repair);

  const missing = await recordOf(page, "Cordless clipper", "T-0003");
  const found = posted(page, "/api/tools/unit-3/found");
  await missing.getByRole("button", { name: copy.found.open }).click();
  await found;
  await expect(page.getByRole("status").filter({ hasText: copy.found.done })).toBeVisible();
});

test("adds tools bought without an order, starting at what one costs", async ({ page }) => {
  await open(page, { "POST /api/tools": json(TOOLS, 201) });
  await page.getByRole("button", { name: copy.add.title }).click();
  const form = page.getByRole("dialog", { name: copy.add.title });
  await form.getByLabel(copy.add.tool).selectOption("clipper");
  await expect(form.getByLabel(copy.add.cost)).toHaveValue("6000");
  await form.getByLabel(copy.add.quantity).fill("51");
  await form.getByRole("button", { name: copy.add.add, exact: true }).click();
  await expect(form).toContainText(copy.countUpTo(50));
  expect(await axeViolations(page)).toEqual([]);

  await form.getByLabel(copy.add.quantity).fill("2");
  const sent = posted(page, "/api/tools");
  await form.getByRole("button", { name: copy.add.add, exact: true }).click();
  expect((await sent).postDataJSON()).toEqual({
    consumable_code: "clipper",
    quantity: 2,
    cost: 600000,
    bought_on: "2027-09-21",
  });
  await expect(page.getByRole("status").filter({ hasText: copy.add.added(2) })).toBeVisible();
});

// Those of one city see no cost (src/http/staff-access.ts, readsCosts).
test("shows no cost to those who do not see it, in the list and the record", async ({ page }) => {
  const [first] = uncosted([TOOL_RECORD.tool]);
  await open(page, {
    "GET /api/tools": json({ ...TOOLS, tools: uncosted(TOOLS.tools), items: [] }),
    "GET /api/tools/{id}": json({ ...TOOL_RECORD, tool: first ?? TOOL_RECORD.tool, purchase: null }),
  });
  await expect(page.getByText(copy.sub(6, null), { exact: true })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: copy.columns.cost })).toHaveCount(0);
  await expect(page.getByRole("main")).not.toContainText("Rs.");
  await opened(page, "Cordless clipper");
  await page.getByRole("button", { name: copy.open("Cordless clipper", "T-0001"), exact: true }).click();
  const record = page.getByRole("dialog", { name: "Cordless clipper" });
  await expect(record).toContainText(copy.history.checked);
  await expect(record).not.toContainText("Rs.");
  await expect(record.getByRole("button", { name: `${EDITING.change} ${copy.columns.cost}` })).toHaveCount(0);
});

test("shows a tool and changes nothing, to those who may only look", async ({ page }) => {
  await open(page, { "GET /api/whoami": allBut((call) => call.includes(" /api/tools") && !call.startsWith("GET ")) });
  await expect(page.getByRole("button", { name: copy.add.title })).toHaveCount(0);
  await opened(page, "Cordless clipper");
  await page.getByRole("button", { name: copy.open("Cordless clipper", "T-0001"), exact: true }).click();
  const record = page.getByRole("dialog", { name: "Cordless clipper" });
  await expect(record).toContainText("Rs. 6,000");
  for (const name of [copy.move.open, copy.lost.open, copy.retire.open]) {
    await expect(record.getByRole("button", { name })).toHaveCount(0);
  }
});

test("keeps the tools to the page on a narrow screen, when each was bought beneath its name", async ({ page }) => {
  await open(page);
  await opened(page, "Cordless clipper");
  await expectTableFits(page, page.getByRole("table").first(), { to: 700 });
  await expect(row(page, "T-0001").getByText(/2 Sep/).filter({ visible: true })).toHaveCount(1);
});
