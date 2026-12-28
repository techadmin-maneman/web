// Things that should line up, do (docs/decisions/0374-the-consoles-phone-screens.md): a form's boxes with each other and
// with the button beside one, a list's names, a panel's rows, and a button that stays put as a word comes beside it.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import {
  answer,
  CLIENT,
  CONSUMABLES,
  json,
  RECORD,
  SETTINGS,
  signedInLocally,
  STOCK,
  TASKS,
  type OpsReply,
} from "./fixtures.ts";
import { LEADS_READ_AT, leadsFound, OPEN_LEADS } from "./fixtures/leads.ts";
import { NO_CUSTOM_ORDERS, openClient, READ_RECORD, RECORD_PATH, visitRow } from "./clients-fixtures.ts";
import { expectBoxRooms } from "../box-rooms.ts";
import { open as openSettings } from "./settings-fixtures.ts";
import { open as openTasks } from "./tasks-fixtures.ts";
import { clients, tasks } from "../../apps/ops/src/content.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { settings } from "../../apps/ops/src/content/settings.ts";
import { foundUs } from "../../apps/ops/src/content/found-us.ts";
import { stockPlaces } from "../../apps/ops/src/content/stock-places.ts";
import { customOrders } from "../../apps/ops/src/content/custom-orders.ts";

const BOXES = "input:not([type=checkbox], [type=radio]), select, textarea";

const placeOf = async (locator: Locator) => {
  const box = await locator.boundingBox();
  if (box === null) throw new Error("it is not drawn");
  return { ...box, middle: box.y + box.height / 2, right: box.x + box.width, bottom: box.y + box.height };
};

/** Each box as it looks: where it starts and ends, how tall, its corners and its words' size. */
const boxesIn = (form: Locator) =>
  form.locator(BOXES).evaluateAll((all) =>
    all.map((box) => {
      // A mobile number's box is the edge drawn around its country and its figures.
      const drawn = getComputedStyle(box).borderTopWidth === "0px" ? (box.parentElement ?? box) : box;
      const { left, right, height } = drawn.getBoundingClientRect();
      const look = getComputedStyle(drawn);
      return {
        left: Math.round(left),
        right: Math.round(right),
        look: [Math.round(height), look.borderTopLeftRadius, getComputedStyle(box).fontSize].join(" "),
      };
    }),
  );

const rowHeights = (rows: Locator) =>
  rows.evaluateAll((all) => all.map((row) => Math.round(row.getBoundingClientRect().height)));

/** The size each is drawn at, once each. */
const sizesOf = async (words: Locator) => [
  ...new Set(await words.evaluateAll((all) => all.map((each) => getComputedStyle(each).fontSize))),
];

test("a list's filters are one size, and a row's name is as large as the facts beside it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(LEADS_READ_AT);
  await answer(page, {
    "GET /api/whoami": signedInLocally(["Gurgaon", "Delhi"]),
    "POST /api/leads/find": json(leadsFound(OPEN_LEADS)),
  });
  await page.goto("/leads");
  const main = page.getByRole("main");
  await expect(main.getByRole("rowheader").first()).toBeVisible();
  const days = main.getByRole("button", { name: /join date/i });
  await expect(days).toBeVisible();
  expect(await main.locator("select").count()).toBeGreaterThan(1);
  expect(await sizesOf(main.locator("select").or(days))).toEqual(["13px"]);
  expect(await sizesOf(main.getByRole("rowheader").getByRole("link"))).toEqual(["14px"]);
  expect(await sizesOf(main.getByRole("cell").filter({ hasText: /^Gurgaon$/ }))).toEqual(["14px"]);
});

test("a setting's name is as large as its value", async ({ page }) => {
  await openSettings(page, "/settings/booking");
  const main = page.getByRole("main");
  const words = main.getByText("Demo to first fit", { exact: true }).or(main.getByText("0 days", { exact: true }));
  await expect(words).toHaveCount(2);
  expect(await sizesOf(words)).toEqual(["15px"]);
});

test("a form's boxes end at its columns", async ({ page }) => {
  await openTasks(page, TASKS);
  await page.getByRole("button", { name: tasks.write.open }).click();
  const form = page.getByRole("dialog", { name: tasks.write.title });
  // Two columns: every box starts at one of them, and ends at one of them.
  const boxes = await boxesIn(form);
  expect(new Set(boxes.map((each) => each.left)).size).toBeLessThanOrEqual(2);
  expect(new Set(boxes.map((each) => each.right)).size).toBeLessThanOrEqual(2);
});

test("a long table's heads stay at the top of the page as it scrolls, no row above them", async ({ page }) => {
  const [group] = TASKS.groups;
  const [task] = group?.tasks ?? [];
  if (group === undefined || task === undefined) throw new Error("there is no task");
  const many = Array.from({ length: 40 }, (_, at) => ({
    ...task,
    id: `91000000-0000-4000-8000-${String(at).padStart(12, "0")}`,
  }));
  await openTasks(page, { ...TASKS, groups: [{ ...group, count: many.length, tasks: many }] });
  const head = page.getByRole("columnheader").last();
  await expect(head).toBeVisible();
  const main = page.getByRole("main");
  await main.evaluate((each) => {
    each.scrollTop = each.scrollHeight / 2;
  });
  expect((await placeOf(head)).y).toBeCloseTo((await placeOf(main)).y, 0);
});

test("a mobile number's box is the same as the boxes beside it", async ({ page }) => {
  await page.goto("/clients");
  await page.getByRole("button", { name: foundUs.call.open }).click();
  const form = page.getByRole("dialog", { name: foundUs.call.open });
  await expect(form.getByLabel(foundUs.call.name)).toBeVisible();
  expect(new Set((await boxesIn(form)).map((each) => each.look)).size).toBe(1);
  const name = await placeOf(form.getByLabel(foundUs.call.name));
  const mobile = await placeOf(form.getByLabel(foundUs.call.mobile));
  expect(mobile.middle).toBeCloseTo(name.middle, 0);
  await expectBoxRooms(form, 3);
});

test("a box that is wrong, or can only be read, looks the same under a pointer", async ({ page }) => {
  await page.goto("/clients");
  await page.getByRole("button", { name: foundUs.call.open }).click();
  const form = page.getByRole("dialog", { name: foundUs.call.open });
  const edgeOf = (box: Locator) =>
    box.evaluate(async (input) => {
      const drawn = getComputedStyle(input).borderTopWidth === "0px" ? (input.parentElement ?? input) : input;
      await Promise.all(drawn.getAnimations().map((each) => each.finished));
      return getComputedStyle(drawn).borderTopColor;
    });
  // One that is its own box, and one held in a box with its country.
  for (const box of [form.getByLabel(foundUs.call.name), form.getByLabel(foundUs.call.mobile)]) {
    const atRest = await edgeOf(box);
    await box.hover();
    expect(await edgeOf(box)).not.toBe(atRest);
    for (const [is, value] of [
      ["aria-invalid", "true"],
      ["readonly", ""],
    ] as const) {
      await form.getByRole("heading").first().hover();
      await box.evaluate(
        (input, [name, on]) => {
          input.setAttribute(name, on);
        },
        [is, value] as const,
      );
      const away = await edgeOf(box);
      await box.hover();
      expect(await edgeOf(box), is).toBe(away);
      await box.evaluate((input, name) => {
        input.removeAttribute(name);
      }, is);
    }
  }
});

// A search has the whole of its line on a tablet, and a box is no wider than a form's.
for (const width of [390, 768, 1440]) {
  test(`the cross of a search typed in stands in its box at ${String(width)} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openSettings(page, "/settings/areas");
    const box = page.getByRole("searchbox", { name: settings.find });
    await box.fill("areas");
    const cross = await placeOf(box.locator("xpath=..").getByRole("button"));
    const edge = await placeOf(box);
    expect(cross.right).toBeLessThanOrEqual(edge.right + 1);
    expect(cross.x).toBeGreaterThan(edge.x + 100);
  });
}

test("a label on two lines keeps its box level with its neighbour's", async ({ page }) => {
  const words = settings.consumables.form;
  await answer(page, { "GET /api/consumables": json(CONSUMABLES) });
  await page.goto("/items");
  await page.getByRole("button", { name: words.addTitle }).click();
  const form = page.getByRole("dialog", { name: words.addTitle });
  const [one, long, two] = await Promise.all(
    [words.kit, words.store, words.central].map((label) => placeOf(form.getByLabel(label("")))),
  );
  // The long label's neighbour is whichever of the two shares its row.
  const short = [one, two].find((each) => Math.abs((each?.y ?? 0) - (long?.y ?? 0)) < 40);
  if (short === undefined || long === undefined) throw new Error("the long label has no neighbour");
  expect(short.middle).toBeCloseTo(long.middle, 0);
});

test("a name longer than its column runs on beneath, clear of the figure beside it", async ({ page }) => {
  const [item, ...items] = STOCK.consumables;
  if (item === undefined) throw new Error("there is no item");
  const name = "Mane Man Essential · 8 × 10 in · #1B · 20% grey · 100% density";
  await answer(page, { "GET /api/stock": json({ ...STOCK, consumables: [{ ...item, name }, ...items] }) });
  await page.goto("/stock/on-hand");
  const cell = page.getByRole("rowheader", { name });
  await expect(cell).toBeVisible();
  expect(await cell.evaluate((each) => each.scrollWidth - each.clientWidth)).toBeLessThanOrEqual(0);
});

test("a place's name sits in its row as every other does", async ({ page }) => {
  await answer(page, { "GET /api/stock": json(STOCK) });
  await page.goto("/stock/places");
  const rows = page.getByRole("region", { name: stockPlaces.title }).locator("tbody tr");
  await expect(rows.first()).toBeVisible();
  expect(new Set(await rowHeights(rows)).size).toBe(1);
});

async function openReward(page: Page, setBy: string | null) {
  const reward = SETTINGS.settings.find((rule) => rule.name === "referral_reward");
  if (reward === undefined) throw new Error("the settings have no referral reward");
  await openSettings(page, "/settings/referrals", {
    "GET /api/settings": json({ ...SETTINGS, settings: [{ ...reward, set_by: setBy }] }),
    "POST /api/settings/referral_reward": json({ ...reward, set_by: "ops@maneman.in" }),
  });
  return page.getByRole("region", { name: reward.title });
}

test("a panel's last row is as tall as the others, and ends the panel", async ({ page }) => {
  const panel = await openReward(page, null);
  const rows = panel.getByRole("group").first().locator("[data-roomed]");
  await expect(rows).toHaveCount(3);
  const heights = await rowHeights(rows);
  // Each but the last has the rule beneath it.
  for (const height of heights) expect(Math.abs(height - (heights[0] ?? 0))).toBeLessThanOrEqual(1);
  const last = await placeOf(rows.last());
  expect((await placeOf(panel)).bottom - last.bottom).toBeLessThanOrEqual(1);
});

test("a rule set by hand says so on a line of its own, ruled off from its last row", async ({ page }) => {
  const panel = await openReward(page, "ops@maneman.in");
  const standard = panel.locator("[data-roomed]").last();
  await expect(standard.getByRole("button")).toBeVisible();
  await expect(standard).toHaveCSS("border-top-width", "1px");
});

for (const width of [1440, 390]) {
  test(`every Change stands at its row's end at ${String(width)} px, and stays as Saved comes beside it`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    const panel = await openReward(page, "ops@maneman.in");
    const changes = panel.getByRole("button", { name: new RegExp(`^${EDITING.change} `) });
    await expect(changes).toHaveCount(3);
    const ends = await changes.evaluateAll((all) => all.map((each) => each.getBoundingClientRect().right));
    expect(Math.max(...ends) - Math.min(...ends)).toBeLessThanOrEqual(1);
    expect((await placeOf(panel)).right - Math.max(...ends)).toBeLessThanOrEqual(24);

    const before = await placeOf(changes.first());
    await changes.first().click();
    await page.getByRole("dialog").getByRole("button", { name: EDITING.save }).click();
    await expect(panel.getByRole("status")).toHaveText(EDITING.saved);
    expect(await placeOf(changes.first())).toEqual(before);
  });
}

for (const width of [1440, 390]) {
  test(`a row is as high with Saved as without it at ${String(width)} px, however long its value`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const panel = await openReward(page, "ops@maneman.in");
    await panel
      .getByRole("button", { name: new RegExp(`^${EDITING.change} `) })
      .first()
      .click();
    await page.getByRole("dialog").getByRole("button", { name: EDITING.save }).click();
    await expect(panel.getByRole("status")).toHaveText(EDITING.saved);
    const address = "House 4417, Tower C, Second Lane, Sector 65, Landmark: Next to the bank, Gurgaon, 122018";
    const rows = [
      { wide: 350, name: "Price", value: "Rs. 2,000" },
      { wide: 350, name: "Delivery address", value: address },
      { wide: 444, name: "Delivery address", value: address },
      { wide: 202, name: "Price", value: "Rs. 2,200 from 1 Nov" },
      { wide: 202, name: "Lasts", value: "30 days" },
    ];
    const grown = await panel.getByRole("status").evaluate((said, all) => {
      const row = said.closest<HTMLElement>("[data-roomed]");
      const [name, value] = [row?.children[0], row?.children[1]];
      if (!row || !name || !value) throw new Error("Saved stands in no row");
      const write = (cell: Element, words: string) => {
        const text = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT).nextNode();
        if (text !== null) text.nodeValue = words;
      };
      return all.map((each) => {
        row.style.width = `${String(each.wide)}px`;
        write(name, each.name);
        write(value, each.value);
        const withIt = row.getBoundingClientRect().height;
        const by = value.getBoundingClientRect();
        (said as HTMLElement).style.display = "none";
        const without = row.getBoundingClientRect().height;
        const moved = value.getBoundingClientRect().top - by.top;
        (said as HTMLElement).style.display = "";
        return [each.name, each.wide, Math.round(withIt - without), Math.round(moved)];
      });
    }, rows);
    expect(grown).toEqual(rows.map((each) => [each.name, each.wide, 0, 0]));
  });
}

test("a value starts on its name's first line where the name takes more than one, at rest and with Saved", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const panel = await openReward(page, "ops@maneman.in");
  await panel
    .getByRole("button", { name: new RegExp(`^${EDITING.change} `) })
    .first()
    .click();
  await page.getByRole("dialog").getByRole("button", { name: EDITING.save }).click();
  await expect(panel.getByRole("status")).toHaveText(EDITING.saved);
  const apart = await panel.getByRole("status").evaluate((said) => {
    const row = said.closest<HTMLElement>("[data-roomed]");
    const [name, value] = [row?.children[0], row?.children[1]];
    if (!row || !name || !value) throw new Error("Saved stands in no row");
    const wordsOf = (cell: Element) => {
      const text = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT).nextNode();
      if (text === null) throw new Error("it has no words");
      return text;
    };
    /** Where each line of some words starts, down the page. */
    const linesOf = (words: Node) => {
      const range = document.createRange();
      range.selectNodeContents(words);
      return [...new Set([...range.getClientRects()].map((line) => Math.round(line.top)))];
    };
    const [named, valued] = [wordsOf(name), wordsOf(value)];
    row.style.width = "350px";
    named.nodeValue = "How they first came to hear of us";
    return ["Google", "A friend who wears one, and then the site"].flatMap((words) => {
      valued.nodeValue = words;
      return ["", "none"].map((display) => {
        (said as HTMLElement).style.display = display;
        const [first, second] = [linesOf(named), linesOf(valued)];
        return { wraps: first.length > 1, apart: (second[0] ?? NaN) - (first[0] ?? NaN) };
      });
    });
  });
  expect(apart).toEqual(Array.from({ length: 4 }, () => ({ wraps: true, apart: 0 })));
});

test("the way to take a code off stands on the code's line", async ({ page }) => {
  const [coming] = RECORD.visits.upcoming;
  if (coming === undefined) throw new Error("the record has no visit to come");
  const code = { code: "WEDDNG25", amount_off: 50_000, given_by: "ops" as const };
  await openClient(page, `/clients/${CLIENT.id}/visits`, {
    [READ_RECORD]: json({
      ...RECORD,
      visits: {
        ...RECORD.visits,
        upcoming: [{ ...coming, type: "service" as const, prepaid: false, price_open: true, discount_code: code }],
      },
    } satisfies OpsReply<"/api/clients/{id}">),
  });
  const row = visitRow(page, "25 Sep");
  const words = await placeOf(row.getByText(/WEDDNG25/));
  const remove = await placeOf(row.getByRole("button", { name: clients.visits.code.removeLabel("25 Sep 2027") }));
  expect(remove.middle).toBeCloseTo(words.middle, 0);
  expect(remove.x).toBeGreaterThanOrEqual(words.right);
});

// Its longest status ran on beneath the row's buttons, which stay at the table's right edge.
for (const width of [844, 1024, 1280, 1366, 1440]) {
  test(`a visit's row shows its whole status at ${String(width)} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const [coming] = RECORD.visits.upcoming;
    if (!coming?.technician) throw new Error("the record has no visit to come");
    const missed = {
      ...coming,
      date: "2026-09-25",
      starts_at: "2026-09-25T05:00:00.000Z",
      ends_at: "2026-09-25T07:00:00.000Z",
      type: "first_fit" as const,
      service: "Mane Man Essential",
      stage: "missed" as const,
      prepaid: true,
      price_open: true,
      technician: { ...coming.technician, name: "Venkatesh Krishnamurthy" },
    };
    await openClient(page, `/clients/${CLIENT.id}/visits`, {
      [READ_RECORD]: json({
        ...RECORD,
        visits: { ...RECORD.visits, upcoming: [missed] },
      } satisfies OpsReply<"/api/clients/{id}">),
    });
    const row = visitRow(page, "25 Sep");
    const status = await placeOf(row.getByText(clients.visits.stages.missed, { exact: true }));
    const paid = await placeOf(row.getByText(clients.visits.prepaid, { exact: true }));
    const buttons = await placeOf(row.getByRole("cell").last());
    await expect(row.getByRole("cell").last().getByRole("button")).toHaveCount(3);
    expect(Math.max(status.right, paid.right)).toBeLessThanOrEqual(buttons.x);
    await expect(row.getByText(clients.visits.time("10:30", "12:30")).filter({ visible: true })).toHaveCount(1);
  });
}

test("a client's hair profile ends with its last row", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/pieces`);
  const profile = page.getByRole("region", { name: clients.profile.title });
  const rows = profile.locator("[data-roomed]");
  await expect(rows.first()).toBeVisible();
  const ends = await rows.evaluateAll((all) => all.map((row) => row.getBoundingClientRect().bottom));
  expect((await placeOf(profile)).bottom - Math.max(...ends)).toBeLessThanOrEqual(1);
});

// On a phone a card's value too long for the line runs on in a column of its own beside its name, not beneath it.
for (const width of [390, 360]) {
  test(`a custom order's long status stays on its name's line at ${String(width)} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const free = {
      ...NO_CUSTOM_ORDERS,
      orders: [
        {
          id: "co-1",
          number: 12,
          product: "essential",
          base_width_in: 7.5,
          base_length_in: 9,
          colour: "1B",
          grey_percent: 30,
          density_percent: 120,
          note: null,
          supplier_id: "sup-1",
          supplier_price: 15000,
          currency: "USD",
          amount: 0,
          promised_on: "2027-10-20",
          status: "paid" as const,
          short_url: null,
          link_sent_at: null,
          paid_at: "2027-09-22T05:12:00.000Z",
          paid_by: "free" as const,
          po_number: 31,
          po_id: "po-31",
          piece_at: null,
          refund_reason: null,
          raised_at: "2027-09-22T05:12:00.000Z",
          may_cancel: true,
        },
      ],
    } satisfies OpsReply<"/api/clients/{id}/custom-orders">;
    await openClient(page, `/clients/${CLIENT.id}/pieces`, { [`GET ${RECORD_PATH}/custom-orders`]: json(free) });
    const status = page
      .getByRole("region", { name: customOrders.title })
      .getByRole("cell")
      .filter({ hasText: customOrders.paidThus.free ?? "" });
    const cell = await placeOf(status);
    const value = await placeOf(status.locator("> span"));
    // Its first line is the name's line, and every line of it stands clear of the name.
    expect(value.y - cell.y).toBeLessThanOrEqual(8);
    expect(value.x - cell.x).toBeGreaterThanOrEqual(40);
    expect(value.right).toBeLessThanOrEqual(cell.right + 1);
  });
}
