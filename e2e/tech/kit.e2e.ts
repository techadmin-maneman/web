// The technician's kit (docs/decisions/0164-the-kit-screen.md): opened from today, it shows what the kit holds with
// each lot's expiry, receives a top-up by the pieces scanned, and hands back returned pieces and expired stock; its
// writes need a network, and its buttons are greyed under their own names without one.

import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { labelsKeepTheirLine, linesOfLastTwo } from "../holds.ts";
import { fakeTech, type Fake } from "./fake-tech.ts";
import { writesTo } from "./steps-fixtures.ts";
import * as techCopy from "../../apps/tech/src/content.ts";
import { tab } from "./tabs.ts";

const copy = techCopy.kit;
const HAIR = "Mane Man Essential · 8 × 10 in · #1B · 20% grey · 120% density";

function withAKit(fake: Fake): void {
  fake.kit = {
    held: [
      {
        code: "solvent",
        name: "Solvent",
        unit: "ml",
        sku: "bottle",
        sku_size: 100,
        quantity: 120,
        low: false,
        ops_told: false,
        usable: 100,
        hair_system: false,
        lots: [
          { lot_code: "SV-1", expires_on: "2020-01-31", quantity: 20, use_first: false, recalled: false },
          { lot_code: "SV-2", expires_on: "2031-01-31", quantity: 60, use_first: false, recalled: false },
          { lot_code: "SV-3", expires_on: "2030-07-20", quantity: 40, use_first: true, recalled: false },
        ],
        units: [],
      },
    ],
    coming: [
      {
        id: "tr-1",
        code: "hs_exact",
        name: HAIR,
        unit: "piece",
        sku: "piece",
        sku_size: 1,
        quantity: 2,
        from: "Gurgaon stockroom",
        sent_at: "2030-07-01T05:00:00.000Z",
        units: ["MM-ESS-0000007-H", "MM-ESS-0000008-J"],
      },
    ],
    returned: [{ piece_code: "MM-STD-4417-B", returned_at: "2030-07-01T05:00:00.000Z", reason: "Base lifting" }],
    forecast: [],
    visits: 0,
    pieces: [],
    asked: null,
    deliveries: [],
    tools: [],
    check_by: null,
    items: [],
  };
}

test("opens from its tab, shows each lot’s expiry, and receives a top-up by the pieces scanned", async ({ page }) => {
  const fake = await fakeTech(page);
  withAKit(fake);
  await page.goto("/");
  await tab(page, techCopy.tabs.kit).click();
  await expect(page.getByRole("heading", { level: 1, name: copy.title })).toBeVisible();

  const held = page.getByRole("region", { name: copy.held.title });
  // An expired lot goes back to ops, and is listed there rather than as held.
  await expect(page.getByRole("region", { name: copy.returned.title })).toContainText(
    /SV-1 · 20\sml\s*Expired 31\sJan/,
  );
  await expect(held).not.toContainText("SV-1");
  // As the prototype writes a lot: its code and expiry, with how much where the item is in more than one.
  await expect(held).toContainText(copy.held.expires("SV-2 · 60 ml", "31 Jan 2031"));
  await expect(held).toContainText(copy.held.useFirst("SV-3", "20 Jul 2030"));

  const coming = page.getByRole("region", { name: copy.coming.title });
  // Scan opens the camera; a label it can't read is typed in beside it.
  await coming.getByRole("button", { name: copy.scan.camera }).click();
  await coming.getByRole("button", { name: copy.scan.type }).click();
  const scan = coming.getByLabel(copy.scan.label);
  await scan.fill("mm-ess-0000007-h");
  await scan.press("Enter");
  await expect(coming).toContainText(copy.coming.scanned(1, 2));
  await scan.fill("MM-ESS-0000099-A");
  await scan.press("Enter");
  await expect(coming.getByRole("alert")).toHaveText(copy.coming.notOnIt);
  expect(await axeViolations(page)).toEqual([]);

  await expect(coming.getByRole("button", { name: copy.coming.reportMissing })).toBeEnabled();
  await coming.getByRole("button", { name: copy.coming.restToCome(1) }).click();
  await expect.poll(() => writesTo(fake, "transfers/tr-1/receive").length).toBe(1);
  expect(writesTo(fake, "transfers/tr-1/receive")[0]?.body).toEqual({
    units: ["MM-ESS-0000007-H"],
    rest: "on_its_way",
  });
});

test("receives a hair system once its last piece is scanned, and offers Receive again where that fails", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  withAKit(fake);
  // The first receive is refused, with signal.
  let refused = true;
  await page.route("**/api/tech/kit/transfers/tr-1/receive", async (route) => {
    if (!refused) return route.fallback();
    refused = false;
    return route.fulfill({
      status: 400,
      json: { error: { code: "invalid_request", request_id: "kit-ref-3", fields: ["units"] } },
    });
  });
  await page.goto("/kit");
  const coming = page.getByRole("region", { name: copy.coming.title });
  await coming.getByRole("button", { name: copy.scan.camera }).click();
  await coming.getByRole("button", { name: copy.scan.type }).click();
  const scan = coming.getByLabel(copy.scan.label);
  for (const label of ["MM-ESS-0000007-H", "MM-ESS-0000008-J"]) {
    await scan.fill(label);
    await scan.press("Enter");
  }
  // The last piece in tries the receive; it did not go through, and Receive tries it again.
  await expect(coming.getByRole("alert")).toContainText(copy.notDone);
  await expect(coming.getByRole("button", { name: copy.coming.reportMissing })).toBeDisabled();
  await coming.getByRole("button", { name: copy.coming.receive, exact: true }).click();
  await expect.poll(() => writesTo(fake, "transfers/tr-1/receive").length).toBe(1);
  expect(writesTo(fake, "transfers/tr-1/receive")[0]?.body).toEqual({
    units: ["MM-ESS-0000007-H", "MM-ESS-0000008-J"],
    rest: "on_its_way",
  });
});

test("reports the pieces not scanned missing, with the ones that came", async ({ page }) => {
  const fake = await fakeTech(page);
  withAKit(fake);
  await page.goto("/kit");
  const coming = page.getByRole("region", { name: copy.coming.title });
  await expect(coming.getByRole("button", { name: copy.coming.reportMissing })).toBeDisabled();
  await coming.getByRole("button", { name: copy.scan.camera }).click();
  await coming.getByRole("button", { name: copy.scan.type }).click();
  await coming.getByLabel(copy.scan.label).fill("MM-ESS-0000008-J");
  await coming.getByLabel(copy.scan.label).press("Enter");
  await coming.getByRole("button", { name: copy.coming.reportMissing }).click();
  const question = page.getByRole("dialog", { name: copy.coming.sureMissing(1) });
  await question.getByRole("button", { name: copy.tools.cancel }).click();
  await expect(question).toHaveCount(0);
  expect(writesTo(fake, "transfers/tr-1/receive")).toEqual([]);
  await coming.getByRole("button", { name: copy.coming.reportMissing }).click();
  await question.getByRole("button", { name: copy.coming.reportMissing }).click();
  await expect.poll(() => writesTo(fake, "transfers/tr-1/receive").length).toBe(1);
  expect(writesTo(fake, "transfers/tr-1/receive")[0]?.body).toEqual({ units: ["MM-ESS-0000008-J"], rest: "missing" });
});

test("keeps scanning and reporting missing side by side, while the report is on its way too", async ({ page }) => {
  withAKit(await fakeTech(page));
  await page.route("**/transfers/tr-1/receive", () => new Promise(() => undefined));
  await page.goto("/kit");
  const coming = page.getByRole("region", { name: copy.coming.title });
  await coming.getByRole("button", { name: copy.scan.camera }).click();
  await coming.getByRole("button", { name: copy.scan.type }).click();
  await coming.getByLabel(copy.scan.label).fill("MM-ESS-0000008-J");
  await coming.getByLabel(copy.scan.label).press("Enter");
  const missing = coming.getByRole("button", { name: copy.coming.reportMissing }).first();
  /** Each one's column and size, and how far below the other the second stands: a press may scroll the page. */
  const places = async () => {
    const scan = await coming.getByRole("button", { name: copy.scan.stop }).boundingBox();
    const report = await missing.boundingBox();
    if (scan === null || report === null) throw new Error("one of the two is not drawn");
    return {
      scan: [scan.x, scan.width, scan.height],
      report: [report.x, report.width, report.height],
      below: report.y - scan.y,
    };
  };
  const stood = await places();
  expect(stood.below, "on one line").toBe(0);
  await missing.click();
  const report = page.getByRole("dialog").getByRole("button", { name: copy.coming.reportMissing });
  await report.click();
  await expect(report).toHaveAttribute("aria-busy", "true");
  await expect(report.locator("[class*='spinner']")).toBeVisible();
  expect(await places(), "where they stood").toEqual(stood);
});

// Labels lost or unreadable never hold a top-up back.
test("receives a hair system's top-up whole without a scan", async ({ page }) => {
  const fake = await fakeTech(page);
  withAKit(fake);
  await page.goto("/kit");
  const coming = page.getByRole("region", { name: copy.coming.title });
  await coming.getByRole("button", { name: copy.coming.receiveAll }).click();
  await expect.poll(() => writesTo(fake, "transfers/tr-1/receive").length).toBe(1);
  expect(writesTo(fake, "transfers/tr-1/receive")[0]?.body).toEqual({ rest: "on_its_way" });
});

test("after part of a hair system is received, takes the piece still to come", async ({ page }) => {
  const fake = await fakeTech(page);
  withAKit(fake);
  const [topUp] = fake.kit.coming;
  // The API keeps the piece not yet in hand on its way.
  if (topUp !== undefined) {
    fake.kitAfter = { ...fake.kit, coming: [{ ...topUp, quantity: 1, units: ["MM-ESS-0000008-J"] }] };
  }
  await page.goto("/kit");
  const coming = page.getByRole("region", { name: copy.coming.title });
  await coming.getByRole("button", { name: copy.scan.camera }).click();
  await coming.getByRole("button", { name: copy.scan.type }).click();
  const scan = coming.getByLabel(copy.scan.label);
  await scan.fill("MM-ESS-0000007-H");
  await scan.press("Enter");
  // Once a piece is scanned, receiving them all unscanned is no longer offered beside receiving those scanned.
  await expect(coming.getByRole("button", { name: copy.coming.receiveAll })).toHaveCount(0);
  await coming.getByRole("button", { name: copy.coming.restToCome(1) }).click();

  // The piece received is no longer on the top-up: the one to come is still to scan.
  await expect(coming).toContainText(copy.coming.scanned(0, 1));
  await scan.fill("MM-ESS-0000008-J");
  await scan.press("Enter");
  await expect.poll(() => writesTo(fake, "transfers/tr-1/receive").length).toBe(2);
  expect(writesTo(fake, "transfers/tr-1/receive").map((write) => write.body)).toEqual([
    { units: ["MM-ESS-0000007-H"], rest: "on_its_way" },
    { units: ["MM-ESS-0000008-J"], rest: "on_its_way" },
  ]);
});

test("says a top-up was received or sent back elsewhere, and lists it no more", async ({ page }) => {
  const fake = await fakeTech(page);
  withAKit(fake);
  // Settled meanwhile: the receive is refused, and the kit read again holds it no more.
  await page.route("**/api/tech/kit/transfers/tr-1/receive", async (route) => {
    fake.kit = { ...fake.kit, coming: [] };
    await route.fulfill({
      status: 409,
      json: { error: { code: "transfer_settled", request_id: "kit-ref-4", fields: [] } },
    });
  });
  await page.goto("/kit");
  const coming = page.getByRole("region", { name: copy.coming.title });
  await coming.getByRole("button", { name: copy.scan.camera }).click();
  await coming.getByRole("button", { name: copy.scan.type }).click();
  const scan = coming.getByLabel(copy.scan.label);
  for (const label of ["MM-ESS-0000007-H", "MM-ESS-0000008-J"]) {
    await scan.fill(label);
    await scan.press("Enter");
  }
  await expect(page.getByRole("status").filter({ hasText: copy.coming.settled })).toBeVisible();
  await expect(page.getByRole("region", { name: copy.coming.title })).toHaveCount(0);
});

test("lists a recalled lot to hand back, not as held, and says low until it goes back", async ({ page }) => {
  const fake = await fakeTech(page);
  withAKit(fake);
  const [solvent] = fake.kit.held;
  if (solvent !== undefined) {
    fake.kit = {
      ...fake.kit,
      held: [
        {
          ...solvent,
          quantity: 12,
          usable: 2,
          low: true,
          ops_told: false,
          lots: [
            { lot_code: "SV-9", expires_on: "2031-01-31", quantity: 10, use_first: false, recalled: true },
            { lot_code: "SV-2", expires_on: "2031-01-31", quantity: 2, use_first: false, recalled: false },
          ],
        },
      ],
    };
  }
  await page.goto("/kit");
  const back = page.getByRole("region", { name: copy.returned.title });
  await expect(back.getByRole("listitem").filter({ hasText: "SV-9" })).toContainText(copy.held.recalled);
  await expect(back.getByRole("listitem").filter({ hasText: "SV-9" })).toContainText(copy.expired.recalledWord);
  const held = page.getByRole("region", { name: copy.held.title });
  await expect(held).not.toContainText("SV-9");
  await expect(held).toContainText(copy.held.lowUntilBack);
  // The figure is what is fit to use, not the 12 ml the kit's count holds.
  await expect(held.getByText("2 ml", { exact: true })).toBeVisible();
  await expect(held.getByText("12 ml", { exact: true })).toHaveCount(0);
});

// The kit read "Contour tape strip · -4 strips".
test("says an item is out, and how far short, rather than a count below nought", async ({ page }) => {
  const fake = await fakeTech(page);
  withAKit(fake);
  const [solvent] = fake.kit.held;
  if (solvent === undefined) throw new Error("the kit holds solvent");
  const held = page.getByRole("region", { name: copy.held.title });
  const expired = { lot_code: "SV-1", expires_on: "2020-01-31", quantity: 10, use_first: false, recalled: false };
  const cases = [
    // Nothing to hand back, and ops' count not told of it, as for a hair system: only how far short.
    { item: { ...solvent, quantity: -4, usable: -4, ops_told: false, lots: [] }, says: copy.held.outAlone("1 bottle") },
    // Expired stock to hand back, which tells ops once it is back.
    {
      item: { ...solvent, quantity: 6, usable: -4, ops_told: false, lots: [expired] },
      says: copy.held.outUntilBack("1 bottle"),
    },
    // Ops' own count finds it low: they know.
    {
      item: { ...solvent, quantity: -4, usable: -4, ops_told: true, lots: [] },
      says: copy.held.out("1 bottle", false),
    },
  ];
  for (const { item, says } of cases) {
    fake.kit = { ...fake.kit, held: [item] };
    await page.goto("/kit");
    // As the prototype draws one out: nought in its figure, and beneath, how far short and who knows.
    await expect(held.getByRole("listitem")).toContainText(["Solvent" + says + "0 bottles"]);
  }

  // A hair system's expired piece goes back by its own Hand back, and ops' count never watches one: only that it is out.
  const hairSystem = {
    ...solvent,
    code: "hs_essential",
    name: "Mane Man Essential",
    unit: "piece",
    sku: "piece",
    sku_size: 1,
    quantity: 1,
    usable: 0,
    ops_told: false,
    hair_system: true,
    lots: [{ ...expired, quantity: 1 }],
  };
  fake.kit = { ...fake.kit, held: [hairSystem] };
  await page.goto("/kit");
  await expect(held.getByRole("listitem")).toContainText([`Mane Man Essential${copy.held.outAlone(null)}`]);
  await expect(held).not.toContainText(copy.held.outUntilBack(null));
});

test("hands back the pieces that came off, and the expired stock", async ({ page }) => {
  const fake = await fakeTech(page);
  withAKit(fake);
  await page.goto("/kit");
  const back = page.getByRole("region", { name: copy.returned.title });
  await expect(back.getByRole("listitem").first()).toContainText("MM-STD-4417-B" + copy.returned.line("1 Jul"));
  const pieces = copy.returned.handBack(1);
  await back.getByRole("button", { name: pieces }).click();
  const question = page.getByRole("dialog", { name: `${pieces}?` });
  expect(await axeViolations(page)).toEqual([]);
  await question.getByRole("button", { name: copy.tools.cancel }).click();
  await expect(question).toHaveCount(0);
  expect(writesTo(fake, "hand-back")).toEqual([]);
  await back.getByRole("button", { name: pieces }).click();
  await question.getByRole("button", { name: pieces }).click();
  await expect(question).toHaveCount(0);
  await back.getByRole("button", { name: copy.expired.handBack }).click();
  await page.getByRole("dialog").getByRole("button", { name: copy.expired.handBack }).click();
  await expect.poll(() => writesTo(fake, "hand-back").length).toBe(2);
  expect(writesTo(fake, "hand-back").map((write) => write.body)).toEqual([
    { pieces: ["MM-STD-4417-B"], expired: false },
    { pieces: [], expired: true },
  ]);
});

test("hands back once for two taps, and says it did not go through with the reference to quote", async ({ page }) => {
  const fake = await fakeTech(page);
  withAKit(fake);
  let asked = 0;
  // Registered after the fake, so it answers first: slow enough for the second tap to land inside the first.
  await page.route("**/api/tech/kit/hand-back", async (route) => {
    asked += 1;
    await new Promise((resolve) => setTimeout(resolve, 500));
    await route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({ error: { code: "invalid_request", request_id: "kit-ref-1", fields: [] } }),
    });
  });
  await page.goto("/kit");
  const back = page.getByRole("region", { name: copy.returned.title });
  await back.getByRole("button", { name: copy.returned.handBack(1) }).click();
  const question = page.getByRole("dialog");
  const hand = question.getByRole("button", { name: copy.returned.handBack(1) });
  await hand.click();
  // Forced, because the tap this guards against is one the technician makes whether the button takes it or not.
  await hand.click({ force: true });
  await expect(question.getByRole("alert")).toContainText(copy.notDone);
  await expect(question).toContainText("kit-ref-");
  expect(asked).toBe(1);
  await expect(hand).toBeVisible();

  // Refused because an earlier one, whose answer was lost, took them back: the kit holds none, so it is done.
  fake.kit = { ...fake.kit, returned: [] };
  await hand.click();
  await expect(question).toHaveCount(0);
  await expect(back.getByText("MM-STD-4417-B")).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: copy.handedBack })).toBeVisible();
  expect(asked).toBe(2);
});

test("asks of expired stock by its item and how much, or by how many items", async ({ page }) => {
  const fake = await fakeTech(page);
  withAKit(fake);
  const lot = { lot_code: "S-1", quantity: 200, expires_on: "2026-01-31", recalled: false, use_first: false };
  const held = (code: string, name: string, lots: (typeof lot)[]) => ({
    ...{ code, name, unit: "ml", sku: "bottle", sku_size: 100, quantity: 300, usable: 0, low: false, ops_told: false },
    ...{ hair_system: false, units: [], lots },
  });
  const solvent = held("solvent", "Solvent", [lot, { ...lot, lot_code: "S-2", quantity: 100 }]);
  const ask = async (title: string) => {
    await page.goto("/kit");
    await page.getByRole("button", { name: copy.expired.handBack }).click();
    await expect(page.getByRole("dialog", { name: title })).toBeVisible();
  };
  fake.kit = { ...fake.kit, held: [solvent] };
  await ask("Hand back 3 bottles of Solvent?");
  fake.kit = { ...fake.kit, held: [solvent, held("glue", "Bonding glue", [lot])] };
  await ask(copy.expired.sureItems(2));
});

test("greys its buttons under their own names with no network, and wakes them with one", async ({ page, context }) => {
  const fake = await fakeTech(page);
  withAKit(fake);
  const [pieces] = fake.kit.coming;
  if (pieces === undefined) throw new Error("a top-up on its way");
  const glue = { ...pieces, id: "tr-2", code: "glue", name: "Bonding glue", units: [] };
  fake.kit = {
    ...fake.kit,
    coming: [pieces, glue],
    tools: [{ code: "clipper", label: "T-0001", name: "Clipper", status: "in_use" }],
  };
  await page.goto("/kit");
  // The heading draws before the kit has loaded, so the signal goes only once the kit is on screen.
  await expect(page.getByRole("region", { name: copy.held.title })).toBeVisible();
  // No signal at all: the fake answers nothing either, as the network would not.
  fake.online = false;
  await context.setOffline(true);
  const names = [
    ...[copy.scan.camera, copy.coming.reportMissing, copy.coming.receiveAll],
    ...[copy.coming.receive, copy.returned.handBack(1), copy.expired.handBack],
  ];
  for (const name of names) await expect(page.getByRole("button", { name, exact: true }), name).toBeDisabled();
  await page.getByRole("button", { name: copy.tools.check }).click();
  await expect(page.getByRole("button", { name: copy.tools.confirm(1, 0) })).toBeDisabled();
  await context.setOffline(false);
  fake.online = true;
  for (const name of names.filter((each) => each !== copy.coming.reportMissing))
    await expect(page.getByRole("button", { name, exact: true }), name).toBeEnabled();
});

test("names a hair system's pieces by its tier in the forecast", async ({ page }) => {
  const fake = await fakeTech(page);
  withAKit(fake);
  fake.kit = { ...fake.kit, pieces: [{ product: "hs_essential", name: "Mane Man Essential", need: 2, have: 1 }] };
  await page.goto("/kit");
  const days = page.getByRole("region", { name: copy.forecast.title });
  await expect(days.getByRole("row", { name: new RegExp(`^${copy.forecast.pieces("Essential")}`) })).toContainText(
    copy.forecast.short("1 piece"),
  );
  expect(await linesOfLastTwo(days.getByText(copy.forecast.pieces("Essential")))).toBe(1);
});

test("keeps every column of the forecast on a small phone whose text is drawn larger", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  const fake = await fakeTech(page);
  withAKit(fake);
  const tape = { code: "tape", name: "Tape strips, extra strong", unit: "ml", sku: "bottle", sku_size: 100 } as const;
  fake.kit = {
    ...fake.kit,
    forecast: [{ ...tape, need: 300, have: 120, coming: 0 }],
    pieces: [{ product: "hs_essential", name: "Mane Man Essential", need: 2, have: 1 }],
  };
  await page.goto("/kit");
  // A phone's scroll bar takes no room.
  await page.evaluate(() => {
    document.documentElement.style.scrollbarWidth = "none";
  });
  const days = page.getByRole("region", { name: copy.forecast.title });
  await expect(days.getByRole("row")).toHaveCount(3);
  const past = () =>
    days.getByRole("table").evaluate((table) => {
      const room = table.parentElement ?? table;
      const { right } = room.getBoundingClientRect();
      return table.getBoundingClientRect().right - (right - parseFloat(getComputedStyle(room).paddingRight));
    });
  expect(await past()).toBeLessThanOrEqual(1);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "130%";
  });
  expect(await past()).toBeLessThanOrEqual(1);
});

test("offers ops' call and WhatsApp only where the kit shows nothing", async ({ page }) => {
  const fake = await fakeTech(page);
  withAKit(fake);
  const call = page.getByRole("link", { name: techCopy.ops.call });
  await page.goto("/kit");
  await expect(page.getByRole("region", { name: copy.held.title })).toBeVisible();
  await expect(call).toHaveCount(0);

  // Empty, with nothing coming and nothing to hand back: the way to ops is all there is.
  fake.kit = { ...fake.kit, held: [], coming: [], returned: [] };
  await page.goto("/kit");
  await expect(page.getByText(copy.held.none)).toBeVisible();
  await expect(call).toBeVisible();
  await labelsKeepTheirLine(page, [call, page.getByRole("link", { name: techCopy.ops.whatsApp })], [390, 375]);

  // And where the kit did not load.
  await page.route("**/api/tech/kit", (route) => route.abort("failed"));
  await page.goto("/kit");
  await expect(page.getByText(copy.failed)).toBeVisible();
  await expect(call).toBeVisible();
});

test("tells two top-ups' buttons apart, and starts each card alike", async ({ page }) => {
  const fake = await fakeTech(page);
  withAKit(fake);
  const [pieces] = fake.kit.coming;
  if (pieces === undefined) throw new Error("a top-up on its way");
  const glue = { ...pieces, id: "tr-2", code: "glue", name: "Bonding glue", units: [] };
  const tape = { ...glue, id: "tr-3", code: "tape", name: "Tape strips", sent_at: "2030-07-02T05:00:00.000Z" };
  fake.kit = { ...fake.kit, coming: [pieces, glue, tape] };
  await page.goto("/kit");
  const coming = page.getByRole("region", { name: copy.coming.title });
  const receive = coming.getByRole("button", { name: copy.coming.receive, exact: true });
  await expect(receive).toHaveCount(2);
  await expect(receive.first()).toHaveAccessibleDescription(/^Bonding glue/);
  await expect(receive.last()).toHaveAccessibleDescription(/^Tape strips/);
  for (const name of [copy.scan.camera, copy.coming.reportMissing, copy.coming.receiveAll])
    await expect(coming.getByRole("button", { name, exact: true })).toHaveAccessibleDescription(/^Mane Man Essential/);

  // Without a head, a card's first line stands as far under its top as its button does over its foot, by the padding.
  const room = () =>
    receive.last().evaluate((button) => {
      const card = button.closest("li, section > *") ?? button;
      const box = card.getBoundingClientRect();
      const words = document.createRange();
      words.selectNodeContents(card.querySelector("ul span[id]") ?? card);
      return Math.abs(
        words.getBoundingClientRect().top - box.top - (box.bottom - button.getBoundingClientRect().bottom),
      );
    });
  expect(await room(), "two lines, its day beneath").toBeLessThanOrEqual(6);
  fake.kit = { ...fake.kit, coming: [pieces, glue] };
  await page.goto("/kit");
  await expect(receive).toHaveCount(1);
  expect(await room(), "one line, its day in the head").toBeLessThanOrEqual(6);
});

test("breaks no lot's code, and starts no line on a dot, on a small phone whose text is drawn larger", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 844 });
  const fake = await fakeTech(page);
  withAKit(fake);
  const lot = { lot_code: "AR-2504", expires_on: "2020-01-31", quantity: 60, use_first: false, recalled: false };
  fake.kit = { ...fake.kit, held: fake.kit.held.map((item) => ({ ...item, name: "Adhesive remover", lots: [lot] })) };
  await page.goto("/kit");
  await page.evaluate(() => {
    document.documentElement.style.setProperty("zoom", "1.3");
  });
  /** The words of each line the row that holds these is drawn on. */
  const linesOf = (words: string) =>
    page
      .getByRole("listitem")
      .filter({ hasText: words })
      .first()
      .evaluate((row) => {
        const lines = new Map<number, string>();
        const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node !== null; node = walker.nextNode())
          for (const { 0: letter, index } of (node.textContent ?? "").matchAll(/./gsu)) {
            const range = document.createRange();
            range.setStart(node, index);
            range.setEnd(node, index + letter.length);
            const top = Math.round(range.getBoundingClientRect().top);
            lines.set(top, (lines.get(top) ?? "") + letter);
          }
        return [...lines.values()].map((line) => line.trim());
      });
  await expect(page.getByText("AR-2504").first()).toBeVisible();
  expect((await linesOf("AR-2504")).filter((line) => line.includes("AR-2504"))).toHaveLength(1);
  const patch = await linesOf("120% density");
  expect(patch.length).toBeGreaterThan(2);
  expect(patch.filter((line) => line.startsWith("·"))).toEqual([]);
});

test("sets what stands at a row's end as its amounts are, an expired lot's in red", async ({ page }) => {
  const fake = await fakeTech(page);
  withAKit(fake);
  const [solvent] = fake.kit.held;
  if (solvent === undefined) throw new Error("something held");
  fake.kit = {
    ...fake.kit,
    held: [solvent, { ...solvent, code: "tape", name: "Tape strips", low: true, lots: [] }],
    tools: [{ code: "clipper", label: "T-0001", name: "Clipper", status: "in_use" }],
  };
  await page.goto("/kit");
  const look = (region: string, words: string) =>
    page
      .getByRole("region", { name: region })
      .getByText(words, { exact: true })
      .evaluate((end) => {
        const { color, fontSize, fontWeight } = getComputedStyle(end);
        return { color, size: `${fontSize} ${fontWeight}` };
      });
  const expired = await look(copy.returned.title, copy.expired.word);
  const label = await look(copy.tools.title, "T-0001");
  expect([expired.size, label.size]).toEqual(["15px 600", "15px 600"]);
  const red = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.color = "var(--ui-error)";
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  });
  expect(expired.color).toBe(red);
  expect(label.color).not.toBe(red);
  // An amount neither low nor out is as quiet as a tool's label.
  const amounts = page.getByRole("region", { name: copy.held.title }).getByRole("listitem");
  const colour = (row: number) =>
    amounts.nth(row).evaluate((item) => getComputedStyle(item.querySelector("[class*=figure]") ?? item).color);
  expect(await colour(0)).toBe(label.color);
  expect(await colour(1)).not.toBe(label.color);
});
