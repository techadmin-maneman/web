// Settings, Job sheet: each kind of visit's checklist and the partial reasons, which the technician app reads with each
// job (docs/decisions/0087-consumables-and-stock.md; docs/open-points.md, item 28). Each item's words change where they
// read, and it is moved, taken off or put back by its own buttons, each change sent at once and whole, every item under
// its own code (docs/decisions/0212-editing-in-place.md).

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, fails, JOB_SHEET, json, type Answers } from "./fixtures.ts";
import { settings as settingsCopy } from "../../apps/ops/src/content/settings.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { DISMISS } from "../../packages/ui/words.ts";
import { settingsPageNames } from "../../apps/ops/src/content/settings-shell.ts";
import { ROUTE_NEEDS } from "../../src/policy/console-routes.ts";

const copy = settingsCopy.jobSheet;

async function open(page: Page, extra: Answers = {}): Promise<void> {
  await answer(page, { "GET /api/job-sheet": json(JOB_SHEET), ...extra });
  await page.goto("/settings/job-sheet");
  await expect(page.getByRole("heading", { level: 1, name: settingsPageNames["job-sheet"] })).toBeVisible();
}

const posted = (page: Page, path: string) =>
  page.waitForRequest((request) => request.url().endsWith(path) && request.method() === "POST");

const checklist = (page: Page) => page.getByRole("region", { name: "Service visit checklist" });

/** The service checklist as it stands, each item under its code with the client's words. */
const SERVICE = [
  { code: "piece_removed", label: "Piece removed", client: "Hair patch removed" },
  { code: "scalp_cleaned", label: "Scalp cleaned", client: "Scalp cleaned" },
  { code: "piece_refitted", label: "Piece refitted", client: "Refitted" },
];

test("shows a kind’s checklist in its order, who set it, and what was taken off", async ({ page }) => {
  await open(page);
  await expect(page).toHaveTitle("Job sheet · Settings · Mane Man Ops");

  const list = checklist(page);
  const first = list.getByRole("button", { name: `${EDITING.change} ${copy.item(1)}` });
  await expect(first.locator("xpath=ancestor::*[@data-roomed][1]")).toContainText("Piece removed");
  await expect(first.locator("xpath=ancestor::*[@data-roomed][1]")).toContainText("Hair patch removed");
  await expect(list.getByRole("button", { name: `${EDITING.change} ${copy.item(2)}` })).toHaveAccessibleDescription(
    "Scalp cleaned",
  );
  await expect(list.getByRole("button", { name: copy.up("Piece removed") })).toBeDisabled();
  await expect(list.getByRole("button", { name: copy.down("Piece refitted") })).toBeDisabled();
  await expect(
    list
      .getByRole("button", { name: `${EDITING.change} ${copy.item(3)}` })
      .locator("xpath=ancestor::*[@data-roomed][1]"),
  ).toContainText("Piece refitted");
  await expect(list).toContainText("Set by ops@maneman.in on 20 Sep 2027");
  await expect(list).toContainText("Adhesive renewed");
  await expect(list.getByRole("button", { name: copy.putBack("Adhesive renewed") })).toBeVisible();

  await page.getByLabel(copy.kind).selectOption({ label: "Replacement" });
  const replacement = page.getByRole("region", { name: "Replacement checklist" });
  await expect(
    replacement
      .getByRole("button", { name: `${EDITING.change} ${copy.item(1)}` })
      .locator("xpath=ancestor::*[@data-roomed][1]"),
  ).toContainText("Old piece removed");
  await expect(replacement).toContainText(copy.committed);
});

// A person who may only look reads the list, an item a line, spaced as the list reads, with nothing to change it.
test("reads a checklist to a person who may only look, an item a line, with nothing to change", async ({ page }) => {
  const mayCall = Object.keys(ROUTE_NEEDS).filter((route) => !route.startsWith("POST /api/job-sheet"));
  await open(page, {
    "GET /api/whoami": json({
      signed_in_as: "viewer@maneman.in",
      sign_out: null,
      staff: { enforced: true, listed: true, roles: [], may_call: mayCall },
      cities: ["Gurgaon"],
      every_city: true,
    }),
  });
  const items = checklist(page).getByRole("listitem");
  await expect(items).toHaveText(SERVICE.map((item) => item.label));
  await expect(checklist(page).getByRole("button", { name: new RegExp(EDITING.change) })).toHaveCount(0);
  const first = await items.nth(0).boundingBox();
  const second = await items.nth(1).boundingBox();
  expect((second?.y ?? 0) - ((first?.y ?? 0) + (first?.height ?? 0))).toBeGreaterThanOrEqual(7);
});

test("renames an item where it reads, its client's words and every code kept", async ({ page }) => {
  await open(page, { "POST /api/job-sheet/checklists/{visit_type}": json(JOB_SHEET) });
  const list = checklist(page);
  await list.getByRole("button", { name: `${EDITING.change} ${copy.item(2)}` }).click();
  const label = list.getByRole("textbox", { name: copy.item(2), exact: true });
  await label.fill("Scalp cleaned and dried");
  const sent = posted(page, "/api/job-sheet/checklists/service");
  await label.press("Enter");
  expect((await sent).postDataJSON()).toEqual({
    items: [SERVICE[0], { ...SERVICE[1], label: "Scalp cleaned and dried" }, SERVICE[2]],
  });
});

for (const width of [1440, 390]) {
  test(`keeps Saved on its name's line and the pencil's words off it at ${String(width)} px, once an item of three lines is kept by Enter`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await open(page, { "POST /api/job-sheet/checklists/{visit_type}": json(JOB_SHEET) });
    const list = checklist(page);
    await list.getByRole("button", { name: `${EDITING.change} ${copy.item(1)}` }).click();
    await list.getByRole("textbox", { name: copy.item(1), exact: true }).press("Enter");
    const saved = list.getByRole("status").filter({ hasText: EDITING.saved });
    await expect(saved).toBeVisible();
    const tip = page.locator('[popover="manual"]:popover-open');
    await expect(tip).toBeVisible();
    const [a, b] = [await saved.boundingBox(), await tip.boundingBox()];
    if (a === null || b === null) throw new Error("both are drawn");
    const isApart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
    expect(isApart, JSON.stringify({ saved: a, tip: b })).toBe(true);
    // On the line its name is on, whatever its tick stands on.
    const middleOf = async (words: string) => {
      const at = await list.getByText(words, { exact: true }).boundingBox();
      return at === null ? NaN : at.y + at.height / 2;
    };
    expect(Math.abs((await middleOf(EDITING.saved)) - (await middleOf(copy.item(1))))).toBeLessThan(1.5);
  });
}

test("moves an item and takes one off, each sent at once", async ({ page }) => {
  await open(page, { "POST /api/job-sheet/checklists/{visit_type}": json(JOB_SHEET) });
  const list = checklist(page);
  let sent = posted(page, "/api/job-sheet/checklists/service");
  await list.getByRole("button", { name: copy.up("Piece refitted") }).click();
  expect((await sent).postDataJSON()).toEqual({ items: [SERVICE[0], SERVICE[2], SERVICE[1]] });
  await expect(page.getByRole("status").filter({ hasText: copy.saved })).toHaveText(copy.saved);

  sent = posted(page, "/api/job-sheet/checklists/service");
  await list.getByRole("button", { name: copy.remove("Piece removed") }).click();
  expect((await sent).postDataJSON()).toEqual({ items: [SERVICE[1], SERVICE[2]] });
});

test("keeps the keyboard in the list as an item is moved, refused and taken off", async ({ page }) => {
  let refuses = false;
  let sheet = JOB_SHEET;
  await open(page, {
    "GET /api/job-sheet": (route) => json(sheet)(route),
    "POST /api/job-sheet/checklists/{visit_type}": (route) => {
      if (refuses) return fails(400, "invalid_request", ["items"])(route);
      const { items } = route.request().postDataJSON() as { items: typeof SERVICE };
      const checklists = JOB_SHEET.checklists.map((each) =>
        each.visit_type === "service" ? { ...each, items } : each,
      );
      sheet = { ...JOB_SHEET, checklists };
      return json(sheet)(route);
    },
  });
  const list = checklist(page);
  const does = (name: string) => list.getByRole("button", { name, exact: true });
  await does(copy.up("Piece refitted")).press("Enter");
  await expect(does(copy.up("Piece refitted"))).toBeFocused();
  // First now, it can go up no further.
  await page.keyboard.press("Enter");
  await expect(does(copy.down("Piece refitted"))).toBeFocused();
  refuses = true;
  await does(copy.remove("Piece removed")).press("Enter");
  await expect(list.getByRole("alert")).toBeVisible();
  await expect(does(copy.remove("Piece removed"))).toBeFocused();
  refuses = false;
  await page.keyboard.press("Enter");
  await expect(does(copy.remove("Scalp cleaned"))).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(does(copy.remove("Piece refitted"))).toBeFocused();
});

test("adds an item, a step with no client's words being the technician's alone", async ({ page }) => {
  await open(page, { "POST /api/job-sheet/checklists/{visit_type}": json(JOB_SHEET) });
  const list = checklist(page);
  // An item reads as the checklist itself, its name above its words, as the redesign draws it; a new one is asked for
  // from the list's head, above the items.
  const name = await list.getByText(copy.item(1), { exact: true }).boundingBox();
  const words = await list.getByText("Hair patch removed", { exact: true }).boundingBox();
  expect(words?.y).toBeGreaterThan((name?.y ?? 0) + (name?.height ?? 0) - 1);
  expect(Math.abs((words?.x ?? 0) - (name?.x ?? 0))).toBeLessThan(2);
  // At a desk too, the item's words start at the list's edge.
  const edge = await list.getByRole("list").first().boundingBox();
  expect(Math.abs((name?.x ?? 0) - (edge?.x ?? 0))).toBeLessThan(2);
  // Change and the item's own buttons stand on one line.
  const change = await list.getByRole("button", { name: `${EDITING.change} ${copy.item(1)}` }).boundingBox();
  const down = await list.getByRole("button", { name: copy.down("Piece removed") }).boundingBox();
  const middle = (box: typeof change) => (box?.y ?? 0) + (box?.height ?? 0) / 2;
  expect(Math.abs(middle(change) - middle(down))).toBeLessThan(1.5);
  const adding = await list.getByRole("button", { name: copy.add }).boundingBox();
  expect(adding?.y).toBeLessThan(name?.y ?? 0);
  await list.getByRole("button", { name: copy.add }).click();
  const add = list.getByRole("group", { name: copy.add });
  // Asked for from the head, the new item's box takes the keyboard, at the list's foot.
  await expect(add.getByLabel(copy.item(4), { exact: true })).toBeFocused();
  await add.getByLabel(copy.item(4), { exact: true }).fill("Photo angles checked");
  const sent = posted(page, "/api/job-sheet/checklists/service");
  await add.getByRole("button", { name: copy.addButton, exact: true }).click();
  expect((await sent).postDataJSON()).toEqual({
    items: [...SERVICE, { label: "Photo angles checked", client: null }],
  });
  // Added, the keyboard is back on the head's add, where it came from.
  await expect(list.getByRole("button", { name: copy.add })).toBeFocused();
});

test("hands the keyboard back to Add on Cancel, and to the list's heading once an add fills the list", async ({
  page,
}) => {
  // Room for one more; the answer to the add says the list is full.
  await open(page, {
    "GET /api/job-sheet": json({ ...JOB_SHEET, max_checklist_items: 4 }),
    "POST /api/job-sheet/checklists/{visit_type}": json({ ...JOB_SHEET, max_checklist_items: 3 }),
  });
  const list = checklist(page);
  const head = list.getByRole("button", { name: copy.add });
  await head.click();
  await list.getByRole("button", { name: DISMISS.cancel, exact: true }).click();
  await expect(head).toBeFocused();

  await head.click();
  const add = list.getByRole("group", { name: copy.add });
  await add.getByLabel(copy.item(4), { exact: true }).fill("Photo angles checked");
  await add.getByRole("button", { name: copy.addButton, exact: true }).click();
  await expect(list.getByRole("heading", { name: "Service visit checklist" })).toBeFocused();
});

test("puts an item taken off back on the list, under its own code", async ({ page }) => {
  await open(page, { "POST /api/job-sheet/checklists/{visit_type}": json(JOB_SHEET) });
  const sent = posted(page, "/api/job-sheet/checklists/service");
  await checklist(page)
    .getByRole("button", { name: copy.putBack("Adhesive renewed") })
    .click();
  expect((await sent).postDataJSON()).toEqual({
    items: [...SERVICE, { code: "adhesive_renewed", label: "Adhesive renewed", client: "Adhesive renewed" }],
  });
});

test("says why an item's words were refused, its box still open", async ({ page }) => {
  await open(page, { "POST /api/job-sheet/checklists/{visit_type}": fails(400, "invalid_request", ["items.0.label"]) });
  const list = checklist(page);
  await list.getByRole("button", { name: `${EDITING.change} ${copy.item(1)}` }).click();
  const label = list.getByRole("textbox", { name: copy.item(1), exact: true });
  await label.fill("Scalp cleaned");
  await label.press("Enter");
  await expect(list.getByRole("alert")).toHaveText(copy.limits.label(JOB_SHEET.max_label));
  await expect(label).toBeVisible();
});

test("sets the partial reasons the Tasks board reads", async ({ page }) => {
  await open(page, { "POST /api/job-sheet/partial-reasons": json(JOB_SHEET) });
  const reasons = page.getByRole("region", { name: copy.reasons });
  await reasons.getByRole("button", { name: copy.addReason }).click();
  const add = reasons.getByRole("group", { name: copy.addReason });
  await add.getByLabel(copy.reason(3)).fill("Power cut");
  const sent = posted(page, "/api/job-sheet/partial-reasons");
  await add.getByRole("button", { name: copy.addButton, exact: true }).click();
  expect((await sent).postDataJSON()).toEqual({
    items: [
      { code: "client_stopped_it", label: "Client stopped it partway" },
      { code: "piece_not_ready", label: "The piece was not ready" },
      { label: "Power cut" },
    ],
  });
});

test("sets the reasons a fit is not fitted, which the technician picks from at Can’t fit today", async ({ page }) => {
  await open(page, { "POST /api/job-sheet/not-fitted-reasons": json(JOB_SHEET) });
  const reasons = page.getByRole("region", { name: copy.notFittedReasons });
  await reasons.getByRole("button", { name: copy.addReason }).click();
  const add = reasons.getByRole("group", { name: copy.addReason });
  await add.getByLabel(copy.reason(3)).fill("Base too small");
  const sent = posted(page, "/api/job-sheet/not-fitted-reasons");
  await add.getByRole("button", { name: copy.addButton, exact: true }).click();
  expect((await sent).postDataJSON()).toEqual({
    items: [
      { code: "piece_damaged", label: "Hair patch damaged" },
      { code: "wrong_piece", label: "Wrong hair patch" },
      { label: "Base too small" },
    ],
  });
});

test("meets WCAG 2.2 AA, with an item being changed as well", async ({ page }) => {
  await open(page);
  expect(await axeViolations(page)).toEqual([]);

  await checklist(page)
    .getByRole("button", { name: `${EDITING.change} ${copy.item(1)}` })
    .click();
  await expect(checklist(page).getByRole("textbox", { name: copy.item(1), exact: true })).toBeFocused();
  expect(await axeViolations(page)).toEqual([]);
});
