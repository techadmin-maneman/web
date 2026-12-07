// A technician's Kit tab (docs/decisions/0374-tools-and-kits.md): their kit issued once, then items sent; what they asked
// for, sent or declined; what they did not receive, found or lost; and their tools, which are collected once they are
// switched off. Every name is made up.

import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { fails, json, RAVI, TECHNICIANS } from "./fixtures.ts";
import { KITS, NO_ITEMS, REQUEST, STARTER, THEIR_ITEMS, TOOL_RECORD, TOOLS } from "./fixtures/kits.ts";
import { allBut } from "./fixtures/whoami.ts";
import { expectNoBoxInATable } from "./no-box-in-a-table.ts";
import { IMRAN, open, pageOf, READ_KIT, READ_ROSTER } from "./technicians-fixtures.ts";
import { posted } from "./stock-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { kits } from "../../apps/ops/src/content/kits.ts";
import { tools } from "../../apps/ops/src/content/tools.ts";
import { LATEST } from "../../packages/ui/words.ts";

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
  await open(page, {
    [READ_TEMPLATES]: json(KITS),
    [READ_KIT]: json({ ...THEIR_ITEMS, coming: [{ code: "solvent", quantity: 100 }] }),
    "POST /api/technicians/{id}/kit/deliveries": json({ ...THEIR_ITEMS, request: null }),
  });
  const main = await pageOf(page, "Imran Qureshi", "Kit");
  await main.getByRole("region", { name: copy.requested }).getByRole("button", { name: copy.send }).click();
  const form = page.getByRole("dialog", { name: kits.send.title("Imran Qureshi") });
  await expect(form).toContainText(`${kits.send.requested(1)} ${kits.send.holds("40 ml")}`);
  await expect(form).toContainText(kits.send.notReceived(1, true));
  // One bottle of solvent comes already, so one of the two asked for is left to send.
  await expect(form.getByRole("textbox")).toHaveCount(4);
  await expect(form.getByText(kits.send.toSend(5))).toBeVisible();
  // More than the place holds holds the button, and says how many there are.
  const [glue] = await form.getByRole("textbox").all();
  await glue?.fill("4");
  await expect(form.getByRole("button", { name: kits.send.send })).toBeDisabled();
  await expect(form).toContainText(kits.held(3, { kind: "warehouse", name: "" }, true));
  await glue?.fill("1");
  await form.getByRole("button", { name: kits.send.removeLine("Gloves") }).click();
  expect(await axeViolations(page)).toEqual([]);
  const sent = posted(page, "/kit/deliveries");
  await form.getByRole("button", { name: kits.send.send }).click();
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
  await expect(main.getByRole("region", { name: copy.requested })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: copy.stock })).toBeFocused();
});

test("declines what they asked for, with why", async ({ page }) => {
  await open(page, {
    [READ_KIT]: json(THEIR_ITEMS),
    "POST /api/technicians/{id}/kit/requests/{request}/decline": json({ ...THEIR_ITEMS, request: null }),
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
  let settled = 0;
  await open(page, {
    [READ_KIT]: json(THEIR_ITEMS),
    "POST /api/technicians/{id}/kit/not-received/{transfer}": (route) => {
      settled += 1;
      if (settled === 1) return fails(404, "not_found")(route);
      return json({ ...THEIR_ITEMS, not_received: settled === 2 ? gloves : [] })(route);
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
  await back.click();
  await expect(page.getByText(`${copy.settleErrors.not_found} ${LATEST}`)).toBeVisible();
  const found = posted(page, "/kit/not-received/tr-dryer");
  await back.click();
  expect((await found).postDataJSON()).toEqual({ outcome: "back" });
  await expect(page.getByRole("status").filter({ hasText: copy.backSaid })).toBeVisible();
  await expect(page.getByRole("heading", { name: new RegExp(`^${copy.notReceived}`) })).toBeFocused();

  const lost = posted(page, "/kit/not-received/tr-gloves");
  await missing.getByRole("button", { name: copy.lost("Gloves") }).click();
  expect((await lost).postDataJSON()).toEqual({ outcome: "lost" });
  await expect(missing).toHaveCount(0);
  await expect(page.getByRole("heading", { name: copy.stock })).toBeFocused();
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
