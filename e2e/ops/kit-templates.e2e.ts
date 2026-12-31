// Inventory › Kit templates (docs/decisions/0378-tools-and-kits.md): what fills a technician's kit in one go, added,
// copied, changed and issued to those who have none. Every name is made up.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, empty, fails, json, type Answers } from "./fixtures.ts";
import { KITS, KITS_UNCOSTED, NO_ITEMS, SENIOR, STARTER } from "./fixtures/kits.ts";
import { allBut } from "./fixtures/whoami.ts";
import { posted } from "./stock-fixtures.ts";
import { FAIZAN, SANDEEP } from "./technicians-fixtures.ts";
import { spilling } from "./table-fits.ts";
import { kits } from "../../apps/ops/src/content/kits.ts";
import { deleting } from "../../packages/ui/words.ts";
import { noThenYes, yesNow } from "./question.ts";

const copy = kits.templates;

async function open(page: Page, extra: Answers = {}): Promise<void> {
  await answer(page, { "GET /api/kit-templates": json(KITS), ...extra });
  await page.goto("/kit-templates");
  await expect(page.getByRole("heading", { level: 1, name: copy.title })).toBeVisible();
}

const row = (page: Page, name: string) =>
  page.getByRole("row").filter({ has: page.getByRole("button", { name, exact: true }) });

/** The row's own button, which opens it to what is in a kit. */
const opener = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

test("says nothing of kits to issue where there is no template to issue", async ({ page }) => {
  await open(page, { "GET /api/kit-templates": json({ ...KITS, templates: [] }) });
  await expect(page.getByText(copy.none, { exact: true })).toBeVisible();
  await expect(page.getByText(copy.toIssue(2))).toHaveCount(0);
});

/** A template with an item the warehouse holds plenty of for all who wait. */
const PLENTY = {
  ...KITS,
  held: KITS.held.map((each) => ({ ...each, quantity: 60 })),
};

test("lists each template with what is in it, how many the warehouse can fill, its cost and whose kit came from it", async ({
  page,
}) => {
  await open(page);
  const starter = row(page, "Starter kit");
  // A clipper and a dryer; glue and gloves, two bottles of the one still one SKU.
  await expect(starter).toContainText(copy.inKit(2, 2));
  // Two technicians have no kit, and three bottles of glue fill one.
  await expect(page.getByText(copy.toIssue(2))).toBeVisible();
  await expect(starter.getByText(copy.kits(1), { exact: true })).toBeVisible();
  await expect(starter).toContainText(copy.runsOutFirst("Bonding glue"));
  await expect(starter).toContainText("Rs. 11,100");
  await expect(starter).toContainText("Imran Qureshi");
  expect(await axeViolations(page)).toEqual([]);
});

test("opens a template to its lines, each beside what the warehouse holds, marking those too few for all who wait", async ({
  page,
}) => {
  await open(page);
  await expect(opener(page, "Starter kit")).toHaveAttribute("aria-expanded", "false");
  await opener(page, "Starter kit").click();
  await expect(opener(page, "Starter kit")).toHaveAttribute("aria-expanded", "true");
  const line = (name: string) =>
    page.getByRole("row").filter({ has: page.getByRole("rowheader", { name, exact: true }) });
  await expect(line("Bonding glue").getByRole("cell").nth(0)).toHaveText("2 bottles");
  await expect(line("Bonding glue").getByRole("cell").nth(1)).toHaveText("3 bottles");
  await expect(line("Bonding glue").getByRole("cell").nth(2)).toHaveText("Rs. 1,800");
  // On one ground to its last cell, beneath the buttons.
  const grounds = await line("Bonding glue").evaluate((row) =>
    [...row.children].map((cell) => getComputedStyle(cell).backgroundColor),
  );
  expect(new Set(grounds).size).toBe(1);
  // As many lines as the row counts: two tools and two SKUs.
  for (const name of ["Cordless clipper", "Hair dryer", "Gloves"]) await expect(line(name)).toBeVisible();
  const inkOf = (name: string, held: string) =>
    line(name)
      .getByText(held, { exact: true })
      .evaluate((element) => getComputedStyle(element).color);
  const short = await inkOf("Bonding glue", "3 bottles");
  expect(short).toBe(
    await row(page, "Starter kit")
      .getByText(copy.kits(1), { exact: true })
      .evaluate((element) => getComputedStyle(element).color),
  );
  expect(await inkOf("Gloves", "12 boxes")).not.toBe(short);
  expect(await axeViolations(page)).toEqual([]);
});

test("lights a template's row to its last cell while it is held down", async ({ page }) => {
  await open(page);
  const grounds = () =>
    row(page, "Starter kit").evaluate((element) => [
      ...new Set([...element.children].map((cell) => getComputedStyle(cell).backgroundColor)),
    ]);
  await opener(page, "Starter kit").hover();
  const over = await grounds();
  await page.mouse.down();
  const held = await grounds();
  await page.mouse.up();
  expect(held).toHaveLength(1);
  expect(held).not.toEqual(over);
});

test("sets a template's own figures heavier than those of the lines it opens to", async ({ page }) => {
  await open(page);
  await opener(page, "Starter kit").click();
  const own = row(page, "Starter kit");
  // Open, it stands on the tint a quiet button is drawn in, so its buttons are lighter than it, the pointer elsewhere.
  await page.mouse.move(1, 1);
  await expect(own.getByRole("button").last()).toHaveCSS("background-color", "rgb(255, 255, 255)");
  const cost = (line: typeof own) => line.getByRole("cell", { name: /^Rs\. / });
  await expect(cost(own)).toHaveCSS("font-weight", "600");
  await expect(cost(own.locator("xpath=following::tr[1]"))).toHaveCSS("font-weight", "400");
});

test("marks nothing short where the warehouse can fill a kit for all who wait, or none waits", async ({ page }) => {
  await open(page, { "GET /api/kit-templates": json(PLENTY) });
  await expect(row(page, "Senior kit")).toContainText(copy.kits(15));
  await expect(page.getByRole("main")).not.toContainText(copy.runsOutFirst("Bonding glue"));
  await answer(page, { "GET /api/kit-templates": json({ ...KITS, joiners: [] }) });
  await page.reload();
  // Three bottles of glue fill no Senior kit, and nobody needs one.
  await expect(row(page, "Senior kit")).toContainText(copy.kits(0));
  await expect(page.getByRole("main")).not.toContainText(copy.runsOutFirst("Bonding glue"));
  await expect(page.getByRole("button", { name: copy.issue("Senior kit") })).toHaveCount(0);
});

test("on a phone, says how many it can fill in the warning's ink, and opens to the same lines", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const starter = page.getByRole("listitem").filter({ has: page.getByRole("button", { name: /^Starter kit/ }) });
  await expect(starter).toContainText("Rs. 11,100");
  const enough = starter.getByText(copy.enoughFor(1), { exact: true });
  const ink = await enough.evaluate((element) => getComputedStyle(element).color);
  await starter.getByRole("button", { name: /^Starter kit/ }).click();
  const lines = page.getByRole("list", { name: "Starter kit" });
  await expect(lines.getByRole("listitem")).toHaveCount(4);
  await expect(starter.first()).toHaveCSS("background-color", "rgb(241, 243, 246)");
  // Its lines start where its own name does, past the arrow: 46 px in.
  const startOf = async (name: string) => (await page.getByTitle(name, { exact: true }).boundingBox())?.x ?? 0;
  const inset = (await startOf("Starter kit")) - ((await starter.first().boundingBox())?.x ?? 0);
  expect(inset).toBeCloseTo(46, 0);
  expect(await startOf("Gloves")).toBeCloseTo(await startOf("Starter kit"), 0);
  // Its own buttons start there too, and keep a ground of their own on the open row's.
  const own = starter.first().getByRole("button");
  expect((await own.nth(1).boundingBox())?.x).toBeCloseTo(await startOf("Starter kit"), 0);
  await expect(own.nth(1)).toHaveCSS("background-color", "rgb(255, 255, 255)");
  const warehouse = { kind: "warehouse", name: "" };
  const short = lines.getByText(copy.heldThere("3 bottles", warehouse), { exact: true });
  expect(await short.evaluate((element) => getComputedStyle(element).color)).toBe(ink);
  const fine = lines.getByText(copy.heldThere("12 boxes", warehouse), { exact: true });
  expect(await fine.evaluate((element) => getComputedStyle(element).color)).not.toBe(ink);
  expect(await axeViolations(page)).toEqual([]);
  await page.getByRole("button", { name: copy.change("Starter kit") }).click();
  await expect(page.getByRole("dialog", { name: "Starter kit" }).getByLabel(copy.name, { exact: true })).toHaveValue(
    "Starter kit",
  );
});

test("keeps every figure in its column, whatever the room", async ({ page }) => {
  await open(page);
  await opener(page, "Starter kit").click();
  for (const width of [1440, 1180, 1024, 820, 620]) {
    await page.setViewportSize({ width, height: 900 });
    const over = await spilling(page.getByRole("table"));
    expect(over, `at ${String(width)} px`).toEqual([]);
  }
});

test("names two of the technicians a template filled the kits of, and counts the rest", async ({ page }) => {
  const names = ["Imran Qureshi", "Sandeep Yadav", "Faizan Ali", "Ravi Kumar"];
  const technicians = names.map((name, at) => ({ id: `t-${String(at)}`, name }));
  await open(page, {
    "GET /api/kit-templates": json({ ...KITS, templates: KITS.templates.map((each) => ({ ...each, technicians })) }),
  });
  await expect(row(page, "Starter kit")).toContainText(copy.technicians(names));
  await expect(row(page, "Starter kit")).not.toContainText("Faizan");
});

// Those of one city see no cost (src/http/staff-access.ts, readsCosts).
test("shows no cost to those who do not see it", async ({ page }) => {
  await open(page, { "GET /api/kit-templates": json(KITS_UNCOSTED) });
  await expect(row(page, "Starter kit")).toContainText(copy.inKit(2, 2));
  await expect(page.getByRole("columnheader", { name: copy.columns.cost })).toHaveCount(0);
  await expect(page.getByRole("main")).not.toContainText("Rs.");
});

test("adds a template of tools and consumables, a box each, saying what it still needs", async ({ page }) => {
  await open(page, { "POST /api/kit-templates": json(KITS, 201) });
  await page.getByRole("button", { name: copy.add }).click();
  const form = page.getByRole("dialog", { name: copy.add });
  const save = form.getByRole("button", { name: copy.save });
  const name = form.getByLabel(copy.name, { exact: true });
  await save.click();
  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleDescription(copy.waits.name);
  await name.fill("Barber kit");
  await save.click();
  await expect(form.getByRole("textbox").nth(1)).toBeFocused();
  await expect(form.getByRole("textbox").nth(1)).toHaveAccessibleDescription(kits.send.waits.item);
  await form.getByLabel("Cordless clipper").fill("1");
  await form.getByLabel(copy.box("Bonding glue", "bottle")).fill("1.5");
  await expect(form).toContainText(copy.upTo(999));
  await save.click();
  await expect(form.getByLabel(copy.box("Bonding glue", "bottle"))).toBeFocused();
  await form.getByLabel(copy.box("Bonding glue", "bottle")).fill("3");
  expect(await axeViolations(page)).toEqual([]);
  const sent = posted(page, "/api/kit-templates");
  await form.getByRole("button", { name: copy.save }).click();
  expect((await sent).postDataJSON()).toEqual({
    name: "Barber kit",
    lines: [
      { consumable_code: "bonding_glue", quantity: 3 },
      { consumable_code: "clipper", quantity: 1 },
    ],
  });
  await expect(page.getByRole("status").filter({ hasText: copy.added })).toBeVisible();
});

test("copies a template, changes one, and says where another has the name", async ({ page }) => {
  await open(page, {
    "POST /api/kit-templates": fails(400, "invalid_request", ["name"]),
    "PATCH /api/kit-templates/{id}": json(KITS),
  });
  await row(page, "Starter kit")
    .getByRole("button", { name: copy.copy("Starter kit") })
    .click();
  const copying = page.getByRole("dialog", { name: copy.add });
  await expect(copying.getByLabel(copy.box("Bonding glue", "bottle"))).toHaveValue("2");
  // On a window too short for the form, what Save came to is at the name's box, far above it.
  await page.setViewportSize({ width: 1440, height: 400 });
  await copying.getByRole("button", { name: copy.save }).click();
  await expect(copying.getByRole("alert").filter({ hasText: copy.errors.name })).toBeInViewport();
  await expect(copying.getByText(copy.name, { exact: true })).toBeInViewport();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: copy.change("Senior kit") }).click();
  const changing = page.getByRole("dialog", { name: "Senior kit" });
  // Cleared, the item leaves the template.
  await changing.getByLabel("Cordless clipper").fill("");
  const sent = posted(page, `/api/kit-templates/${SENIOR}`, "PATCH");
  await changing.getByRole("button", { name: copy.save }).click();
  expect((await sent).postDataJSON()).toEqual({
    name: "Senior kit",
    lines: [{ consumable_code: "bonding_glue", quantity: 4 }],
  });
});

test("deletes a template once sure", async ({ page }) => {
  let left = KITS.templates;
  await open(page, {
    "GET /api/kit-templates": (route) => json({ ...KITS, templates: left })(route),
    "DELETE /api/kit-templates/{id}": (route) => {
      left = KITS.templates.filter((template) => template.id !== STARTER);
      return empty()(route);
    },
  });
  await page.getByRole("button", { name: copy.change("Starter kit") }).click();
  const form = page.getByRole("dialog", { name: "Starter kit" });
  await form.getByRole("button", { name: deleting.label("Starter kit") }).click();
  const sent = posted(page, `/api/kit-templates/${STARTER}`, "DELETE");
  await form.getByRole("button", { name: deleting.confirm, exact: true }).click();
  await sent;
  await expect(row(page, "Starter kit")).toHaveCount(0);
  await expect(row(page, "Senior kit")).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: copy.title })).toBeFocused();
});

test("issues a template to each technician ticked, no more than the place holds", async ({ page }) => {
  const sent: { url: string; body: unknown }[] = [];
  await open(page, {
    "GET /api/kit-templates": (route) =>
      json({ ...KITS, joiners: KITS.joiners.filter(({ id }) => !sent.some(({ url }) => url.includes(id))) })(route),
    "POST /api/technicians/{id}/kit/deliveries": async (route) => {
      sent.push({ url: new URL(route.request().url()).pathname, body: route.request().postDataJSON() as unknown });
      await json({ ...NO_ITEMS, has_kit: true })(route);
    },
  });
  await row(page, "Starter kit")
    .getByRole("button", { name: copy.issue("Starter kit") })
    .click();
  const form = page.getByRole("dialog", { name: kits.issue.title });
  const glue = form.getByLabel(copy.box("Bonding glue", "bottle"));
  await expect(glue).toHaveValue("2");
  await form.getByRole("checkbox", { name: "Sandeep Yadav" }).check();
  // Three bottles go round as one each, and it says why.
  await expect(glue).toHaveValue("1");
  const warehouse = { kind: "warehouse", name: "" };
  await expect(form).toContainText(kits.held(3, warehouse, true));
  await glue.fill("2");
  await form.getByRole("button", { name: kits.send.send }).click();
  // More than there is asks nothing: the box is marked.
  await expect(glue).toBeFocused();
  await expect(yesNow(page)).toHaveCount(0);
  await glue.fill("1");
  expect(await axeViolations(page)).toEqual([]);
  await form.getByRole("button", { name: kits.send.send }).click();
  await yesNow(page).click();
  const lines = ["clipper", "dryer", "bonding_glue", "gloves"].map((code) => ({ consumable_code: code, quantity: 1 }));
  const body = {
    id: expect.any(String),
    kind: "kit",
    template_id: STARTER,
    request_id: null,
    from: "central",
  };
  await expect
    .poll(() => sent)
    .toEqual([
      { url: `/api/technicians/${FAIZAN}/kit/deliveries`, body: { ...body, lines } },
      { url: `/api/technicians/${SANDEEP}/kit/deliveries`, body: { ...body, lines } },
    ]);
  await expect(page.getByRole("status").filter({ hasText: kits.issue.issued(2) })).toBeVisible();
  // Nobody waits now, so there is no kit to issue.
  await expect(page.getByText(copy.toIssue(2))).toHaveCount(0);
  await expect(page.getByRole("button", { name: copy.issue("Starter kit") })).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 2, name: copy.title })).toBeFocused();
});

test("asks before it sends a kit, and No sends nothing", async ({ page }) => {
  await open(page, { "POST /api/technicians/{id}/kit/deliveries": json({ ...NO_ITEMS, has_kit: true }) });
  const send = (await issuing(page)).getByRole("button", { name: kits.send.send });
  const sent = await noThenYes(page, send, kits.issue.asked(["Faizan Ali"]));
  await expect(page.getByRole("status").filter({ hasText: kits.issue.issued(1) })).toBeVisible();
  expect(sent).toHaveLength(1);
});

test("sends a kit tried again under its own ID, so it is sent once", async ({ page }) => {
  const ids: string[] = [];
  await open(page, {
    "POST /api/technicians/{id}/kit/deliveries": async (route) => {
      ids.push((route.request().postDataJSON() as { id: string }).id);
      if (ids.length === 1) return route.abort("failed");
      return json({ ...NO_ITEMS, has_kit: true })(route);
    },
  });
  await row(page, "Starter kit")
    .getByRole("button", { name: copy.issue("Starter kit") })
    .click();
  const form = page.getByRole("dialog", { name: kits.issue.title });
  await form.getByRole("button", { name: kits.send.send }).click();
  await yesNow(page).click();
  await expect(form.getByRole("alert")).toBeVisible();
  await form.getByRole("button", { name: kits.send.send }).click();
  await yesNow(page).click();
  await expect(page.getByRole("status").filter({ hasText: kits.issue.issued(1) })).toBeVisible();
  expect(new Set(ids).size).toBe(1);
});

/** Starter kit's issuing, opened from its row. */
async function issuing(page: Page) {
  await row(page, "Starter kit")
    .getByRole("button", { name: copy.issue("Starter kit") })
    .click();
  return page.getByRole("dialog", { name: kits.issue.title });
}

test("marks what Send still needs: a technician, a quantity, or one put right", async ({ page }) => {
  await open(page);
  const form = await issuing(page);
  const send = form.getByRole("button", { name: kits.send.send });
  await form.getByRole("checkbox", { name: "Faizan Ali" }).uncheck();
  await send.click();
  await expect(form.getByRole("group", { name: kits.issue.people, exact: true })).toHaveAccessibleDescription(
    kits.issue.waits.technician,
  );
  await form.getByRole("checkbox", { name: "Faizan Ali" }).check();
  for (const box of await form.getByRole("textbox").all()) await box.fill("");
  await send.click();
  await expect(form.getByRole("textbox").first()).toBeFocused();
  // In the place of what the warehouse holds, until the box is filled.
  await expect(form.getByRole("textbox").first()).toHaveAccessibleDescription(kits.send.waits.quantity);
  await form.getByLabel(copy.box("Bonding glue", "bottle")).fill("4");
  await send.click();
  await expect(form.getByLabel(copy.box("Bonding glue", "bottle"))).toBeFocused();
  expect(await axeViolations(page)).toEqual([]);
  await form.getByLabel(copy.box("Bonding glue", "bottle")).fill("3");
  await expect(form.locator('[aria-invalid="true"]')).toHaveCount(0);
});

test("issued to several and refused partway, names who has theirs, and sends the rest on the next press", async ({
  page,
}) => {
  const sent: string[] = [];
  await open(page, {
    "POST /api/technicians/{id}/kit/deliveries": (route) => {
      sent.push(new URL(route.request().url()).pathname.split("/")[3] ?? "");
      return sent.length === 2 ? route.abort("failed") : json({ ...NO_ITEMS, has_kit: true })(route);
    },
  });
  const form = await issuing(page);
  await form.getByRole("checkbox", { name: "Sandeep Yadav" }).check();
  await form.getByRole("button", { name: kits.send.send }).click();
  await yesNow(page).click();
  // Sandeep's may have gone, its answer lost, so it is not said not to have.
  await expect(form).toContainText(kits.issue.partly(["Faizan Ali"], []));
  await expect(form).toContainText(kits.sendErrors.unconfirmed);
  // The one sent theirs is no longer to choose, and the warehouse holds that much less.
  await expect(form.getByRole("checkbox")).toHaveCount(1);
  await expect(form.getByRole("checkbox", { name: "Sandeep Yadav" })).toBeChecked();
  await expect(form).toContainText(kits.held(11, { kind: "warehouse", name: "" }, false));
  expect(await axeViolations(page)).toEqual([]);
  await form.getByRole("button", { name: kits.send.send }).click();
  await yesNow(page).click();
  await expect(page.getByRole("status").filter({ hasText: kits.issue.issued(2) })).toBeVisible();
  expect(sent).toEqual([FAIZAN, SANDEEP, SANDEEP]);
});

test("refused partway by a change since, reads the page again and says who has theirs", async ({ page }) => {
  let sent = 0;
  await open(page, {
    "POST /api/technicians/{id}/kit/deliveries": (route) => {
      sent += 1;
      return sent === 1 ? json({ ...NO_ITEMS, has_kit: true })(route) : fails(409, "not_changeable")(route);
    },
  });
  const form = await issuing(page);
  await form.getByRole("checkbox", { name: "Sandeep Yadav" }).check();
  await form.getByRole("button", { name: kits.send.send }).click();
  await yesNow(page).click();
  const named = kits.issue.partly(["Faizan Ali"], ["Sandeep Yadav"]);
  await expect(page.getByText(`${named} ${kits.sendErrors.not_changeable}`)).toBeVisible();
  await expect(form).toHaveCount(0);
});

test("shows a template and changes nothing, to those who may only look", async ({ page }) => {
  await open(page, {
    "GET /api/whoami": allBut(
      (call) => / \/api\/kit-templates|\/kit\/deliveries/.test(call) && !call.startsWith("GET "),
    ),
  });
  await expect(page.getByRole("button", { name: copy.add })).toHaveCount(0);
  await expect(page.getByRole("button", { name: copy.issue("Starter kit") })).toHaveCount(0);
  for (const act of [copy.copy, copy.change]) {
    await expect(page.getByRole("button", { name: act("Starter kit") })).toHaveCount(0);
  }
  await opener(page, "Starter kit").click();
  await expect(page.getByRole("table")).toContainText("2 bottles");
});
