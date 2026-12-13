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
import { kits } from "../../apps/ops/src/content/kits.ts";
import { deleting, LATEST } from "../../packages/ui/words.ts";

const copy = kits.templates;

async function open(page: Page, extra: Answers = {}): Promise<void> {
  await answer(page, { "GET /api/kit-templates": json(KITS), ...extra });
  await page.goto("/kit-templates");
  await expect(page.getByRole("heading", { level: 1, name: copy.title })).toBeVisible();
}

const row = (page: Page, name: string) =>
  page.getByRole("row").filter({ has: page.getByRole("button", { name: copy.open(name), exact: true }) });

test("lists each template with what it holds, what that costs and whose kit came from it", async ({ page }) => {
  await open(page);
  // Two tools, three SKUs: the clipper and the dryer, two bottles of glue and a box of gloves.
  const starter = row(page, "Starter kit");
  await expect(starter.getByRole("cell", { name: "2", exact: true })).toBeVisible();
  await expect(starter).toContainText(copy.skus(3));
  await expect(starter).toContainText("Rs. 11,100");
  await expect(starter).toContainText("Imran Qureshi");
  expect(await axeViolations(page)).toEqual([]);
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
  await expect(row(page, "Starter kit")).toContainText(copy.skus(3));
  await expect(page.getByRole("columnheader", { name: copy.columns.cost })).toHaveCount(0);
  await expect(page.getByRole("main")).not.toContainText("Rs.");
});

test("adds a template of tools and consumables, a box each, saying what it still needs", async ({ page }) => {
  await open(page, { "POST /api/kit-templates": json(KITS, 201) });
  await page.getByRole("button", { name: copy.add }).click();
  const form = page.getByRole("dialog", { name: copy.add });
  const save = form.getByRole("button", { name: copy.save });
  await expect(save).toBeDisabled();
  await expect(save).toHaveAccessibleDescription(copy.waits.name);
  await form.getByLabel(copy.name, { exact: true }).fill("Barber kit");
  await expect(save).toHaveAccessibleDescription(kits.send.waits.item);
  await form.getByLabel("Cordless clipper").fill("1");
  await expect(save).toBeEnabled();
  await form.getByLabel(copy.box("Bonding glue", "bottle")).fill("1.5");
  await expect(form).toContainText(copy.upTo(999));
  await expect(save).toHaveAccessibleDescription(kits.send.waits.check);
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
  await expect(copying.getByRole("paragraph").filter({ hasText: copy.errors.name })).toBeInViewport();
  await expect(copying.getByText(copy.name, { exact: true })).toBeInViewport();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: copy.open("Senior kit"), exact: true }).click();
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
  await page.getByRole("button", { name: copy.open("Starter kit"), exact: true }).click();
  const form = page.getByRole("dialog", { name: "Starter kit" });
  await form.getByRole("button", { name: deleting.label("Starter kit") }).click();
  const sent = posted(page, `/api/kit-templates/${STARTER}`, "DELETE");
  await form.getByRole("button", { name: deleting.confirm }).click();
  await sent;
  await expect(row(page, "Starter kit")).toHaveCount(0);
  await expect(row(page, "Senior kit")).toBeVisible();
});

test("issues a template to each technician ticked, no more than the place holds", async ({ page }) => {
  const sent: { url: string; body: unknown }[] = [];
  await open(page, {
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
  await expect(form.getByRole("button", { name: kits.send.send })).toBeDisabled();
  await glue.fill("1");
  expect(await axeViolations(page)).toEqual([]);
  await form.getByRole("button", { name: kits.send.send }).click();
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
  await expect(form.getByRole("alert")).toBeVisible();
  await form.getByRole("button", { name: kits.send.send }).click();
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

test("says what Send waits for: a technician, a quantity, or one put right", async ({ page }) => {
  await open(page);
  const form = await issuing(page);
  const send = form.getByRole("button", { name: kits.send.send });
  await expect(send).toBeEnabled();
  await form.getByRole("checkbox", { name: "Faizan Ali" }).uncheck();
  await expect(send).toBeDisabled();
  await expect(send).toHaveAccessibleDescription(kits.issue.waits.technician);
  await form.getByRole("checkbox", { name: "Faizan Ali" }).check();
  for (const box of await form.getByRole("textbox").all()) await box.fill("");
  await expect(send).toHaveAccessibleDescription(kits.send.waits.quantity);
  await form.getByLabel(copy.box("Bonding glue", "bottle")).fill("4");
  await expect(send).toHaveAccessibleDescription(kits.send.waits.check);
  expect(await axeViolations(page)).toEqual([]);
  await form.getByLabel(copy.box("Bonding glue", "bottle")).fill("3");
  await expect(send).toBeEnabled();
  await expect(send).toHaveAccessibleDescription("");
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
  // Sandeep's may have gone, its answer lost, so it is not said not to have.
  await expect(form).toContainText(kits.issue.partly(["Faizan Ali"], []));
  await expect(form).toContainText(kits.sendErrors.unconfirmed);
  // The one sent theirs is no longer to choose, and the warehouse holds that much less.
  await expect(form.getByRole("checkbox")).toHaveCount(1);
  await expect(form.getByRole("checkbox", { name: "Sandeep Yadav" })).toBeChecked();
  await expect(form).toContainText(kits.held(11, { kind: "warehouse", name: "" }, false));
  expect(await axeViolations(page)).toEqual([]);
  await form.getByRole("button", { name: kits.send.send }).click();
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
  const named = kits.issue.partly(["Faizan Ali"], ["Sandeep Yadav"]);
  await expect(page.getByText(`${named} ${kits.sendErrors.not_changeable} ${LATEST}`)).toBeVisible();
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
  await page.getByRole("button", { name: copy.open("Starter kit"), exact: true }).click();
  const record = page.getByRole("dialog", { name: "Starter kit" });
  await expect(record).toContainText("2 bottles");
  await expect(record.getByRole("textbox")).toHaveCount(0);
});
