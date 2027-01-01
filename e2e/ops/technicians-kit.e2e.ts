// A technician's Kit tab (docs/decisions/0378-tools-and-kits.md): their kit issued once, then items sent; what they asked
// for, sent or declined; what they did not receive, found or lost; and their tools, which are collected once they are
// switched off. Every name is made up.

import type { Page, Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { changedBy, fails, json, keeping, RAVI, TECHNICIANS, type OpsReply } from "./fixtures.ts";
import { KITS, NO_ITEMS, REQUEST, STARTER, THEIR_ITEMS, TOOL_RECORD, TOOLS, uncosted } from "./fixtures/kits.ts";
import { allBut } from "./fixtures/whoami.ts";
import { expectNoBoxInATable } from "./no-box-in-a-table.ts";
import { IMRAN, open, pageOf, READ_KIT, READ_ROSTER } from "./technicians-fixtures.ts";
import { posted } from "./stock-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { kits } from "../../apps/ops/src/content/kits.ts";
import { tools } from "../../apps/ops/src/content/tools.ts";
import { DISMISS } from "../../packages/ui/words.ts";
import { noThenYes, yesNow } from "./question.ts";

const copy = kits.tab;
const READ_TEMPLATES = "GET /api/kit-templates" as const;

test("issues a technician with no kit theirs, once, and sends items from then on", async ({ page }) => {
  let issued = false;
  await open(page, {
    [READ_TEMPLATES]: json(KITS),
    [READ_KIT]: (route) => json({ ...NO_ITEMS, has_kit: issued })(route),
    "POST /api/technicians/{id}/kit/deliveries": (route) => {
      issued = true;
      return json({ ...NO_ITEMS, has_kit: true })(route);
    },
  });
  const main = await pageOf(page, "Faizan Ali", "Kit");
  await expect(main.getByText(opsCopy.technicians.kit.none)).toBeVisible();
  await page.getByRole("button", { name: kits.issue.title }).click();
  const form = page.getByRole("dialog", { name: kits.issue.to("Faizan Ali") });
  await form.getByLabel(kits.issue.template).selectOption(STARTER);
  // It is theirs alone: no one else to tick.
  await expect(form.getByRole("checkbox")).toHaveCount(0);
  const sent = posted(page, "/kit/deliveries");
  await form.getByRole("button", { name: kits.send.send }).click();
  await yesNow(page).click();
  expect((await sent).postDataJSON()).toMatchObject({ kind: "kit", template_id: STARTER, request_id: null });
  await expect(page.getByRole("status").filter({ hasText: kits.issue.issued(1) })).toBeVisible();
  await expect(page.getByRole("button", { name: kits.send.open })).toBeVisible();
  await expect(page.getByRole("button", { name: kits.issue.title })).toHaveCount(0);
});

test("lists what they asked for, did not receive and have, and opens a tool's record", async ({ page }) => {
  await open(page, {
    [READ_KIT]: json(THEIR_ITEMS),
    "GET /api/tools": json(TOOLS),
    "GET /api/tools/{id}": json(TOOL_RECORD),
  });
  const main = await pageOf(page, "Imran Qureshi", "Kit");
  const asked = main.getByRole("region", { name: copy.requested });
  await expect(asked.getByRole("row", { name: /^Bonding glue/ })).toContainText("1 bottle40 ml");
  await expect(asked.getByRole("row", { name: /^Solvent/ })).toContainText("2 bottles0 bottles");
  await expect(asked).toContainText("Used extra: Two long refits");

  const missing = main.getByRole("region", { name: copy.notReceived });
  await expect(missing.getByRole("row", { name: /^Hair dryer, T-0006/ })).toContainText("Starter kit");
  await expect(missing.getByRole("row", { name: /^Gloves/ })).toContainText(`2 boxes${copy.items}`);

  // One not received is listed as that, not as theirs.
  const theirs = main.getByRole("region", { name: copy.tools });
  await expect(theirs.getByRole("row")).toHaveCount(3);
  await expect(theirs.getByRole("row", { name: /T-0005/ })).toContainText(tools.statuses.on_its_way);
  expect(await axeViolations(page)).toEqual([]);
  await expectNoBoxInATable(page, "a technician's Kit tab");

  await theirs.getByRole("button", { name: tools.open("Cordless clipper", "T-0001") }).click();
  await expect(page.getByRole("dialog", { name: "Cordless clipper" })).toContainText("Kesh Supplies");
});

test("starts Send items at what they asked for and did not receive, less what is on its way", async ({ page }) => {
  const coming = [{ code: "solvent", quantity: 100 }];
  const kit = changedBy({ ...THEIR_ITEMS, coming }, { ...THEIR_ITEMS, request: null });
  await open(page, {
    [READ_TEMPLATES]: json(KITS),
    [READ_KIT]: kit.read,
    "POST /api/technicians/{id}/kit/deliveries": kit.write,
  });
  const main = await pageOf(page, "Imran Qureshi", "Kit");
  await main.getByRole("region", { name: copy.requested }).getByRole("button", { name: copy.send }).click();
  const form = page.getByRole("dialog", { name: kits.send.title("Imran Qureshi") });
  await expect(form).toContainText(`${kits.send.requested(1)} ${kits.send.holds("40 ml")}`);
  await expect(form).toContainText(kits.send.notReceived(1, true));
  // One bottle of solvent comes already, so one of the two asked for is left to send.
  await expect(form.getByRole("textbox")).toHaveCount(4);
  await expect(form.getByText(kits.send.toSend(5))).toBeVisible();
  // More than the place holds is not sent, and says how many there are.
  const [glue] = await form.getByRole("textbox").all();
  await glue?.fill("4");
  await form.getByRole("button", { name: kits.send.send }).click();
  await expect(form.getByRole("textbox").first()).toBeFocused();
  await expect(yesNow(page)).toHaveCount(0);
  await expect(form).toContainText(kits.held(3, { kind: "warehouse", name: "" }, true));
  await glue?.fill("1");
  await form.getByRole("button", { name: kits.send.removeLine("Gloves") }).click();
  await expect(form.getByRole("button", { name: kits.send.addLine })).toBeFocused();
  expect(await axeViolations(page)).toEqual([]);
  const sent = posted(page, "/kit/deliveries");
  const all = await noThenYes(page, form.getByRole("button", { name: kits.send.send }), kits.send.asked(3));
  expect((await sent).postDataJSON()).toEqual({
    id: expect.any(String),
    kind: "items",
    template_id: null,
    request_id: REQUEST,
    from: "central",
    lines: [
      { consumable_code: "bonding_glue", quantity: 1 },
      { consumable_code: "dryer", quantity: 1 },
      { consumable_code: "solvent", quantity: 1 },
    ],
  });
  await expect(page.getByRole("status").filter({ hasText: kits.send.sent })).toBeVisible();
  expect(all).toHaveLength(1);
  await expect(main.getByRole("region", { name: copy.requested })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: copy.stock })).toBeFocused();
});

/** Send items to Imran, whose kit is theirs, opened from the Kit tab's head. */
async function sending(page: Page, kit: OpsReply<"/api/technicians/{id}/kit"> = { ...NO_ITEMS, has_kit: true }) {
  await open(page, {
    [READ_TEMPLATES]: json({
      ...KITS,
      held: [...KITS.held.filter((each) => each.consumable_code !== "gloves"), HELD_GLOVES],
    }),
    [READ_KIT]: json(kit),
    "POST /api/technicians/{id}/kit/deliveries": json(kit),
  });
  await pageOf(page, "Imran Qureshi", "Kit");
  await page.getByRole("button", { name: kits.send.open }).click();
  return page.getByRole("dialog", { name: kits.send.title("Imran Qureshi") });
}

const HELD_GLOVES = { place_id: "central", consumable_code: "gloves", quantity: 1200 };

test("marks what Send items still needs, and keeps the keyboard on the line in hand", async ({ page }) => {
  const form = await sending(page);
  const send = form.getByRole("button", { name: kits.send.send });
  await send.click();
  await expect(form.getByRole("button", { name: kits.send.addLine })).toBeFocused();
  await expect(form.getByRole("button", { name: kits.send.addLine })).toHaveAccessibleDescription(kits.send.waits.item);
  // Nothing to send is not counted.
  await expect(form).not.toContainText(kits.send.toSend(0));

  const add = form.getByRole("button", { name: kits.send.addLine });
  await add.click();
  const item = form.getByLabel(kits.send.item);
  await expect(item).toBeFocused();
  // A line added is not lost to a press beside the drawer.
  await page.mouse.click(4, 400);
  await expect(item).toBeVisible();
  await item.focus();
  await item.selectOption("gloves");
  await expect(item).toBeFocused();
  const quantity = form.getByLabel(kits.send.quantity("box"));
  await quantity.fill("");
  await send.click();
  await expect(quantity).toBeFocused();
  await expect(quantity).toHaveAccessibleDescription(new RegExp(`${kits.send.waits.quantity}$`));
  await quantity.fill("1x");
  await send.click();
  await expect(quantity).toBeFocused();
  expect(await axeViolations(page)).toEqual([]);

  await form.getByRole("button", { name: kits.send.removeLine("Gloves") }).click();
  await expect(add).toBeFocused();
  await send.click();
  await expect(add).toHaveAccessibleDescription(kits.send.waits.item);
});

test("sends more than 99 of an item, and no more at once than one sending takes", async ({ page }) => {
  const asked = {
    ...THEIR_ITEMS.request,
    items: [{ code: "gloves", name: "Gloves", unit: "box", sku: "box", sku_size: 1, quantity: 1100, held: 0 }],
  };
  const form = await sending(page, { ...NO_ITEMS, has_kit: true, request: asked });
  await expect(form.getByLabel(kits.send.quantity("box"))).toHaveValue("999");
  await form.getByLabel(kits.send.quantity("box")).fill("120");
  const sent = posted(page, "/kit/deliveries");
  await form.getByRole("button", { name: kits.send.send }).click();
  await yesNow(page).click();
  expect((await sent).postDataJSON()).toMatchObject({ lines: [{ consumable_code: "gloves", quantity: 120 }] });
});

test("says items are sent each time they are", async ({ page }) => {
  const said = page.getByRole("status").filter({ hasText: kits.send.sent });
  let form = await sending(page);
  for (const time of [1, 2]) {
    await form.getByRole("button", { name: kits.send.addLine }).click();
    await form.getByRole("button", { name: kits.send.send }).click();
    await yesNow(page).click();
    await expect(said, `sent ${String(time)}`).toBeVisible();
    await expect(said, `gone ${String(time)}`).toBeHidden({ timeout: 10_000 });
    if (time === 2) return;
    await page.getByRole("button", { name: kits.send.open }).click();
    form = page.getByRole("dialog", { name: kits.send.title("Imran Qureshi") });
  }
});

// Those of one city see no cost (src/http/staff-access.ts, readsCosts).
test("lists their tools at no cost to those who do not see it", async ({ page }) => {
  await open(page, { [READ_KIT]: json({ ...THEIR_ITEMS, tools: uncosted(THEIR_ITEMS.tools) }) });
  const main = await pageOf(page, "Imran Qureshi", "Kit");
  const theirs = main.getByRole("region", { name: copy.tools });
  await expect(theirs.getByRole("row", { name: /T-0001/ })).toBeVisible();
  await expect(theirs.getByRole("columnheader", { name: copy.toolColumns.cost })).toHaveCount(0);
  await expect(theirs).not.toContainText("Rs.");
});

test("declines what they asked for, with why", async ({ page }) => {
  const kit = changedBy(THEIR_ITEMS, { ...THEIR_ITEMS, request: null });
  await open(page, {
    [READ_KIT]: kit.read,
    "POST /api/technicians/{id}/kit/requests/{request}/decline": kit.write,
  });
  const main = await pageOf(page, "Imran Qureshi", "Kit");
  await main.getByRole("button", { name: kits.decline.open }).click();
  const form = page.getByRole("dialog", { name: kits.decline.title });
  await form.getByLabel(kits.decline.reason).fill("You have enough for the week");
  const sent = posted(page, `/kit/requests/${REQUEST}/decline`);
  await form.getByRole("button", { name: kits.decline.confirm }).click();
  expect((await sent).postDataJSON()).toEqual({ reason: "You have enough for the week" });
  await expect(page.getByRole("status").filter({ hasText: kits.decline.declined })).toBeVisible();
  await expect(main.getByRole("region", { name: copy.requested })).toHaveCount(0);
});

test("settles what they did not receive, back where it was sent from or lost", async ({ page }) => {
  const gloves = THEIR_ITEMS.not_received.filter((item) => item.code === "gloves");
  const kit = keeping(THEIR_ITEMS);
  let settled = 0;
  await open(page, {
    [READ_KIT]: kit.read,
    "POST /api/technicians/{id}/kit/not-received/{transfer}": (route) => {
      settled += 1;
      if (settled === 1) return fails(404, "not_found")(route);
      return kit.to({ ...THEIR_ITEMS, not_received: settled === 2 ? gloves : [] })(route);
    },
  });
  const main = await pageOf(page, "Imran Qureshi", "Kit");
  const missing = main.getByRole("region", { name: copy.notReceived });
  // The gloves were sent from a place outside the caller's cities, so only the dryer goes back.
  await expect(missing.getByRole("button", { name: copy.back("Gloves", { kind: "warehouse", name: "" }) })).toHaveCount(
    0,
  );
  const back = missing.getByRole("button", {
    name: copy.back("Hair dryer, T-0006", { kind: "warehouse", name: "" }),
  });
  const asked = page.getByRole("dialog");
  await back.click();
  // Asked first: put aside, nothing is sent and the keyboard is on the button again.
  await expect(asked).toContainText(`${copy.back("Hair dryer, T-0006", { kind: "warehouse", name: "" })}?`);
  await asked.getByRole("button", { name: DISMISS.cancel, exact: true }).click();
  await expect(asked).toHaveCount(0);
  await expect(back).toBeFocused();
  expect(settled).toBe(0);
  await back.click();
  await asked.getByRole("button", { name: tools.found.open }).click();
  await expect(asked).toHaveCount(0);
  await expect(page.getByText(copy.settleErrors.not_found)).toBeVisible();
  const found = posted(page, "/kit/not-received/tr-dryer");
  await back.click();
  await asked.getByRole("button", { name: tools.found.open }).click();
  expect((await found).postDataJSON()).toEqual({ outcome: "back" });
  await expect(page.getByRole("status").filter({ hasText: copy.backSaid })).toBeVisible();
  await expect(page.getByRole("heading", { name: new RegExp(`^${copy.notReceived}`) })).toBeFocused();

  const lost = posted(page, "/kit/not-received/tr-gloves");
  await missing.getByRole("button", { name: copy.lost("Gloves") }).click();
  await expect(asked).toContainText(`${copy.lost("Gloves")}?`);
  await asked.getByRole("button", { name: tools.lost.confirm }).click();
  expect((await lost).postDataJSON()).toEqual({ outcome: "lost" });
  await expect(missing).toHaveCount(0);
  await expect(page.getByRole("heading", { name: copy.stock })).toBeFocused();
});

test("reads the kit again after an item whose settling had no answer, or a fault for one", async ({ page }) => {
  for (const unheard of [(route: Route) => route.abort(), fails(500, "internal_error")]) {
    let items = THEIR_ITEMS.not_received;
    await open(page, {
      [READ_KIT]: (route) => json({ ...THEIR_ITEMS, not_received: items })(route),
      "POST /api/technicians/{id}/kit/not-received/{transfer}": (route) => {
        items = items.filter((item) => item.code !== "gloves");
        return unheard(route);
      },
    });
    const main = await pageOf(page, "Imran Qureshi", "Kit");
    const lost = main.getByRole("button", { name: copy.lost("Gloves") });
    await lost.click();
    const asked = page.getByRole("dialog");
    await asked.getByRole("button", { name: tools.lost.confirm }).click();
    await expect(asked).toContainText(copy.settleErrors.unconfirmed);
    await asked.getByRole("button", { name: DISMISS.cancel, exact: true }).click();
    await expect(lost).toHaveCount(0);
    // The row goes with the keyboard on its button, which goes on to the panel's heading.
    await expect(page.getByRole("heading", { name: new RegExp(`^${copy.notReceived}`) })).toBeFocused();
    await page.unrouteAll();
  }
});

test("shows what they were sent and changes nothing, to those who may only look", async ({ page }) => {
  await open(page, {
    "GET /api/whoami": allBut((call) => call.startsWith("POST /api/technicians/{id}/kit")),
    [READ_KIT]: json(THEIR_ITEMS),
  });
  const main = await pageOf(page, "Imran Qureshi", "Kit");
  await expect(main.getByRole("region", { name: copy.notReceived })).toContainText("Hair dryer, T-0006");
  await expect(page.getByRole("button", { name: kits.send.open })).toHaveCount(0);
  await expect(main.getByRole("region", { name: copy.requested }).getByRole("button")).toHaveCount(0);
  await expect(main.getByRole("region", { name: copy.notReceived }).getByRole("button")).toHaveCount(0);
});

test("names the tools to collect before a technician is switched off, and lists them after", async ({ page }) => {
  await open(page, {
    [READ_ROSTER]: json({ ...TECHNICIANS, switched_off: [RAVI] }),
    [READ_KIT]: json(THEIR_ITEMS),
  });
  await page.goto(`/technicians/${RAVI.id}`);
  const collect = page.getByRole("region", { name: opsCopy.technicians.switchOff.tools });
  await expect(collect.getByRole("row", { name: /T-0001/ })).toBeVisible();
  await expect(page.getByRole("region", { name: copy.notReceived })).toContainText("T-0006");
  expect(await axeViolations(page)).toEqual([]);

  await page.goto(`/technicians/${IMRAN}`);
  await page.getByRole("button", { name: opsCopy.technicians.head.edit }).click();
  const details = page.getByRole("dialog", { name: "Imran Qureshi" });
  await details.getByRole("button", { name: opsCopy.technicians.switchOff.openLabel("Imran Qureshi") }).click();
  await expect(details).toContainText(
    opsCopy.technicians.switchOff.collect(["Hair dryer, T-0005", "Cordless clipper, T-0001"]),
  );
});
