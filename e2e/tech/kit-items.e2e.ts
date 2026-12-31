// What ops send a technician, and what the technician asks for (docs/decisions/0378-tools-and-kits.md): a kit or items
// received, with what did not come marked; items requested, in place of the request open; and the tools checked.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { holds, named } from "../holds.ts";
import { fakeTech, type Fake } from "./fake-tech.ts";
import { writesTo } from "./steps-fixtures.ts";
import * as techCopy from "../../apps/tech/src/content.ts";

const copy = techCopy.kit;

const KIT = "d1000000-0000-4000-8000-000000000001";
const ASKED = "d2000000-0000-4000-8000-000000000001";

const bottle = { unit: "ml", sku: "bottle", sku_size: 100 } as const;
const GLUE = { code: "glue", name: "Bonding glue", ...bottle } as const;
const SOLVENT = { code: "solvent", name: "Solvent", ...bottle } as const;
const CLIPPER = { code: "clipper", name: "Clipper", unit: "piece", sku: "piece", sku_size: 1 } as const;

const asked: NonNullable<Fake["kit"]["asked"]> = {
  id: ASKED,
  asked_at: new Date().toISOString(),
  reason: "other",
  note: "For the training day",
  items: [{ ...GLUE, quantity: 200 }],
};

/** A kit that holds some glue and a clipper, with what may be asked for. */
function withItems(fake: Fake): void {
  fake.kit = {
    ...fake.kit,
    held: [
      { ...GLUE, quantity: 145, usable: 145, low: false, ops_told: false, hair_system: false, lots: [], units: [] },
    ],
    tools: [
      { code: "clipper", label: "T-0001", name: "Clipper", status: "in_use" },
      { code: "dryer", label: "T-0002", name: "Hair dryer", status: "in_use" },
      { code: "trimmer", label: "T-0003", name: "Trimmer", status: "in_repair" },
    ],
    items: [
      { ...GLUE, tool: false, held: 145 },
      { ...SOLVENT, tool: false, held: 0 },
      { ...CLIPPER, tool: true, held: 1 },
      { ...CLIPPER, code: "mirror", name: "Mirror", tool: true, held: 0 },
    ],
  };
}

/** A delivery of a clipper and three bottles of glue. */
const withADelivery = (fake: Fake, kind: "kit" | "items" = "kit"): void => {
  fake.kit = {
    ...fake.kit,
    deliveries: [
      {
        id: KIT,
        kind,
        sent_at: "2026-12-05T05:00:00.000Z",
        lines: [
          { transfer_id: "tr-clipper", code: "clipper", name: "Clipper", label: "T-0009", quantity: 1, sku: "piece" },
          { transfer_id: "tr-glue", code: "glue", name: "Bonding glue", label: null, quantity: 3, sku: "bottle" },
        ],
      },
    ],
  };
};

const region = (page: Page, name: string) => page.getByRole("region", { name });
const line = (page: Page, section: string, name: string) =>
  region(page, section).getByRole("listitem").filter({ hasText: name });

/** How wide each is drawn. */
const widths = (all: readonly Locator[]) =>
  Promise.all(all.map(async (each) => Math.round((await each.boundingBox())?.width ?? 0)));

/** How many lines its words take. */
const linesOf = (words: Locator) =>
  words.evaluate((each) => {
    const range = document.createRange();
    range.selectNodeContents(each);
    return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
  });

test.describe("what ops sent", () => {
  test("is received whole in one tap, and says so", async ({ page }) => {
    const fake = await fakeTech(page);
    withItems(fake);
    withADelivery(fake);
    fake.kitAfter = { ...fake.kit, deliveries: [] };
    await page.goto("/kit");
    const arriving = region(page, copy.arriving.titles.kit);
    await expect(arriving).toContainText(copy.coming.sent("5 Dec"));
    await expect(line(page, copy.arriving.titles.kit, "Clipper")).toContainText("T-0009");
    await expect(line(page, copy.arriving.titles.kit, "Bonding glue")).toContainText("3 bottles");
    expect(await axeViolations(page)).toEqual([]);
    await arriving.getByRole("button", { name: copy.arriving.receive(2) }).click();
    await expect
      .poll(() => writesTo(fake, `deliveries/${KIT}/receive`).map((write) => write.body))
      .toEqual([{ not_received: [] }]);
    const said = page.getByRole("status").filter({ hasText: copy.arriving.done });
    await expect(said).toBeVisible();
    await expect(arriving).toHaveCount(0);
    // The button pressed went with its card.
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  });

  test("is received less what did not come, marked a line or so many of it", async ({ page }) => {
    const fake = await fakeTech(page);
    withItems(fake);
    withADelivery(fake, "items");
    await page.goto("/kit");
    const title = copy.arriving.titles.items;
    const glue = line(page, title, "Bonding glue");
    await glue.getByRole("button", { name: copy.arriving.notReceived }).click();
    // Two of three came, until said otherwise.
    await expect(glue).toContainText(copy.arriving.some(1));
    await expect(glue).toContainText(copy.arriving.came(3));
    await glue.getByRole("button", { name: techCopy.steps.consumables.less("Bonding glue", 1, "bottle") }).click();
    await expect(glue).toContainText(copy.arriving.some(2));
    const clipper = line(page, title, "Clipper");
    await clipper.getByRole("button", { name: copy.arriving.notReceived }).click();
    await expect(region(page, title).getByRole("button", { name: copy.arriving.receiveRest(3) })).toBeVisible();
    await clipper.getByRole("button", { name: copy.arriving.undo }).click();
    expect(await axeViolations(page)).toEqual([]);
    await region(page, title)
      .getByRole("button", { name: copy.arriving.receiveRest(2) })
      .click();
    await expect
      .poll(() => writesTo(fake, `deliveries/${KIT}/receive`).map((write) => write.body))
      .toEqual([{ not_received: [{ transfer_id: "tr-glue", quantity: 2 }] }]);
  });

  test("is marked in Hindi, one as one", async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("mm-tech-language", "hi");
    });
    const fake = await fakeTech(page);
    withItems(fake);
    withADelivery(fake);
    await page.goto("/kit");
    await page.getByRole("button", { name: "नहीं मिला" }).first().click();
    await expect(page.getByRole("button", { name: "लें, 1 नहीं मिला" })).toBeVisible();
  });

  test("says it did not go through, and keeps what was marked", async ({ page }) => {
    const fake = await fakeTech(page);
    withItems(fake);
    withADelivery(fake);
    await page.route("**/receive", (route) =>
      route.fulfill({
        status: 400,
        json: { error: { code: "invalid_request", request_id: "kit-ref-7", fields: ["not_received"] } },
      }),
    );
    await page.goto("/kit");
    const title = copy.arriving.titles.kit;
    await line(page, title, "Clipper").getByRole("button", { name: copy.arriving.notReceived }).click();
    const receive = region(page, title).getByRole("button", { name: copy.arriving.receiveRest(1) });
    await receive.click();
    await expect(region(page, title).getByRole("alert")).toContainText(copy.notDone);
    await expect(region(page, title).getByRole("alert")).toContainText("kit-ref-");
    await expect(receive).toBeVisible();
  });
});

test.describe("items asked for", () => {
  test("open at what the next seven days are short of, what is on its way counted", async ({ page }) => {
    const fake = await fakeTech(page);
    withItems(fake);
    fake.kit = {
      ...fake.kit,
      forecast: [
        { ...GLUE, need: 160, have: 145, coming: 100 },
        { ...SOLVENT, need: 180, have: 0, coming: 0 },
      ],
      visits: 9,
    };
    await page.goto("/kit");
    const week = region(page, copy.forecast.title);
    await expect(week.getByRole("row", { name: /^Bonding glue/ })).toContainText(copy.forecast.onItsWay);
    // Short in what is sent, never in ml.
    await expect(week.getByRole("row", { name: /^Solvent/ })).toContainText(copy.forecast.short("2 bottles"));
    expect(await axeViolations(page)).toEqual([]);

    await week.getByRole("link", { name: copy.request.title }).click();
    await expect(page).toHaveURL(/\/kit\/request$/);
    await expect(page.getByRole("radio", { name: copy.request.reasons.running_low })).toBeChecked();
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole("button", { name: copy.request.send(2) }).click();
    await expect(page).toHaveURL(/\/kit$/);
    expect(writesTo(fake, "kit/requests")[0]?.body).toEqual({
      id: expect.any(String),
      replaces: null,
      reason: "running_low",
      items: [{ code: "solvent", quantity: 2 }],
    });
  });

  test("open at as many as the week is short of, past 99, and at no more than one request takes", async ({ page }) => {
    const fake = await fakeTech(page);
    withItems(fake);
    fake.kit = {
      ...fake.kit,
      forecast: [
        { ...GLUE, need: 12_145, have: 145, coming: 0 },
        { ...SOLVENT, need: 200_000, have: 0, coming: 0 },
      ],
    };
    await page.goto("/kit/request");
    await page.getByRole("button", { name: copy.request.send(1119) }).click();
    await expect(page).toHaveURL(/\/kit$/);
    expect(writesTo(fake, "kit/requests")[0]?.body).toMatchObject({
      items: [
        { code: "glue", quantity: 120 },
        { code: "solvent", quantity: 999 },
      ],
    });
  });

  test("after extra use, say what is left, a whole number", async ({ page }) => {
    const fake = await fakeTech(page);
    withItems(fake);
    await page.goto("/kit/request");
    // Nothing is short, so nothing is picked.
    await expect(page.getByRole("button", { name: copy.request.send(0) })).toBeDisabled();
    await expect(page.getByText(copy.request.pickItem)).toBeVisible();
    await expect(page.getByText(copy.request.inKit("1 bottle + 45 ml"))).toBeVisible();
    await expect(page.getByText("T-0001")).toBeVisible();
    await expect(page.getByText(copy.request.notInKit)).toBeVisible();

    const more = (name: string, sku: string) =>
      page.getByRole("button", { name: techCopy.steps.consumables.more(name, 1, sku) });
    await more("Bonding glue", "bottle").click();
    await more("Mirror", "piece").click();
    // One of a tool is all one asks for.
    await expect(more("Mirror", "piece")).toBeDisabled();
    const left = page.getByLabel(copy.request.left("ml"));
    await expect(left).toHaveCount(1);
    await left.fill("12.5");
    await expect(page.getByText(copy.request.leftWrong)).toBeVisible();
    await expect(page.getByRole("button", { name: copy.request.send(2) })).toBeDisabled();
    await left.fill("20");
    // Two boxes alike are told apart by their items.
    await more("Solvent", "bottle").click();
    await expect(left.first()).toHaveAccessibleDescription("Bonding glue");
    await expect(left.last()).toHaveAccessibleDescription("Solvent");
    await page.getByRole("button", { name: techCopy.steps.consumables.less("Solvent", 1, "bottle") }).click();
    await page.getByLabel(copy.request.note).fill("Two long refits");
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole("button", { name: copy.request.send(2) }).click();
    await expect(page).toHaveURL(/\/kit$/);
    expect(writesTo(fake, "kit/requests")[0]?.body).toEqual({
      id: expect.any(String),
      replaces: null,
      reason: "used_extra",
      note: "Two long refits",
      items: [
        { code: "glue", quantity: 1, left: 20 },
        { code: "mirror", quantity: 1 },
      ],
    });
  });

  test("take the place of the request open, and are cancelled from Kit", async ({ page }) => {
    const fake = await fakeTech(page);
    withItems(fake);
    fake.kit = { ...fake.kit, asked, forecast: [{ ...GLUE, need: 300, have: 145, coming: 0 }] };
    await page.goto("/kit");
    const requested = region(page, copy.requested.title);
    await expect(requested).toContainText("2 bottles");
    await expect(requested).toContainText(copy.requested.withOps);
    await expect(region(page, copy.forecast.title).getByRole("row", { name: /^Bonding glue/ })).toContainText(
      copy.forecast.requested,
    );
    expect(await axeViolations(page)).toEqual([]);

    await page.getByRole("link", { name: copy.request.title }).click();
    await expect(page.getByLabel(copy.request.note)).toHaveValue("For the training day");
    await page.getByRole("button", { name: techCopy.steps.consumables.more("Solvent", 1, "bottle") }).click();
    await page.getByRole("button", { name: copy.request.send(3) }).click();
    await expect(page).toHaveURL(/\/kit$/);
    expect(writesTo(fake, "kit/requests")[0]?.body).toMatchObject({
      replaces: ASKED,
      reason: "other",
      items: [
        { code: "glue", quantity: 2 },
        { code: "solvent", quantity: 1 },
      ],
    });

    fake.kitAfter = { ...fake.kit, asked: null };
    await requested.getByRole("button", { name: copy.requested.cancel }).click();
    const message = page.locator("[data-messages]");
    await expect(message).toContainText(copy.requested.cancelled);
    await expect(requested).toHaveCount(0);
    expect(writesTo(fake, `requests/${ASKED}/cancel`)).toHaveLength(1);

    // Undo puts it back, and Kit shows it again.
    fake.kitAfter = { ...fake.kit, asked };
    await message.getByRole("button", { name: copy.arriving.undo }).click();
    await expect(requested).toContainText(copy.requested.withOps);
    await expect(message).toBeEmpty();
    expect(writesTo(fake, `requests/${ASKED}/restore`)).toHaveLength(1);
  });

  test("put back after another was asked say so; with the answer lost, are put back by their own id or tried again", async ({
    page,
  }) => {
    const fake = await fakeTech(page);
    withItems(fake);
    let answers: "changed" | "lost" = "changed";
    let restores = 0;
    await page.route(`**/api/tech/kit/requests/${ASKED}/restore`, (route) => {
      restores += 1;
      return answers === "lost"
        ? route.abort()
        : route.fulfill({ status: 409, json: { error: { code: "not_changeable", request_id: "req-1" } } });
    });
    const requested = region(page, copy.requested.title);
    const message = page.locator("[data-messages]");
    const cancelAndUndo = async () => {
      fake.kit = { ...fake.kit, asked };
      fake.kitAfter = { ...fake.kit, asked: null };
      await page.goto("/kit");
      await requested.getByRole("button", { name: copy.requested.cancel }).click();
      await message.getByRole("button", { name: copy.arriving.undo }).click();
    };
    await cancelAndUndo();
    await expect(message).toContainText(copy.request.changed);
    await expect(message.getByRole("button")).toHaveCount(0);

    answers = "lost";
    await cancelAndUndo();
    await expect(message).toContainText(copy.notDone);
    await expect(requested).toHaveCount(0);
    // It had landed after all: the kit shows that same request open.
    fake.kit = { ...fake.kit, asked };
    await message.getByRole("button", { name: techCopy.today.retry }).click();
    await expect(requested).toContainText(copy.requested.withOps);
    await expect(message).toBeEmpty();
    expect(restores).toBe(3);
  });

  test("say where ops answered the last request meanwhile, and go on the next tap", async ({ page }) => {
    const fake = await fakeTech(page);
    withItems(fake);
    fake.kit = { ...fake.kit, asked };
    const bodies: { id: string; replaces: string | null }[] = [];
    await page.route("**/api/tech/kit/requests", (route) => {
      bodies.push(route.request().postDataJSON() as { id: string; replaces: string | null });
      if (bodies.length > 1) return route.fallback();
      // Ops sent what was asked.
      fake.kit = { ...fake.kit, asked: null };
      return route.fulfill({
        status: 409,
        json: { error: { code: "not_changeable", request_id: "kit-ref-8", fields: [] } },
      });
    });
    await page.goto("/kit/request");
    const send = page.getByRole("button", { name: copy.request.send(2) });
    await send.click();
    await expect(page.getByRole("alert")).toHaveText(copy.request.changed);
    await send.click();
    await expect(page).toHaveURL(/\/kit$/);
    expect(bodies.map((body) => body.replaces)).toEqual([ASKED, null]);
    expect(bodies[0]?.id).not.toBe(bodies[1]?.id);
  });

  test("tried again after a failure, go once, under the same ID", async ({ page }) => {
    const fake = await fakeTech(page);
    withItems(fake);
    const ids: string[] = [];
    await page.route("**/api/tech/kit/requests", (route) => {
      ids.push((route.request().postDataJSON() as { id: string }).id);
      if (ids.length > 1) return route.fallback();
      return route.fulfill({
        status: 400,
        json: { error: { code: "invalid_request", request_id: "kit-ref-9", fields: ["items"] } },
      });
    });
    await page.goto("/kit/request");
    await page.getByRole("button", { name: techCopy.steps.consumables.more("Solvent", 1, "bottle") }).click();
    const send = page.getByRole("button", { name: copy.request.send(1) });
    await send.click();
    const alert = page.getByRole("alert");
    await expect(alert).toContainText(copy.notDone);
    await expect(alert).toBeInViewport();
    await send.click();
    await expect(page).toHaveURL(/\/kit$/);
    expect(new Set(ids).size).toBe(1);
  });

  test("need signal", async ({ page, context }) => {
    const fake = await fakeTech(page);
    withItems(fake);
    await page.goto("/kit/request");
    await page.getByRole("button", { name: techCopy.steps.consumables.more("Solvent", 1, "bottle") }).click();
    fake.online = false;
    await context.setOffline(true);
    await expect(page.getByRole("button", { name: copy.needsSignal })).toBeDisabled();
  });
});

test.describe("the tools", () => {
  test("are listed by their labels, and checked: which are there and which are missing", async ({ page }) => {
    const fake = await fakeTech(page);
    withItems(fake);
    fake.kit = { ...fake.kit, check_by: "2026-12-31" };
    const [clipper, dryer, trimmer] = fake.kit.tools;
    if (clipper === undefined || dryer === undefined || trimmer === undefined) throw new Error("three tools");
    fake.kitAfter = { ...fake.kit, check_by: null, tools: [clipper, { ...dryer, status: "missing" }, trimmer] };
    await page.goto("/kit");
    const tools = region(page, copy.tools.title);
    await expect(tools).toContainText(copy.tools.checkBy("31 Dec"));
    await expect(line(page, copy.tools.title, "Trimmer")).toContainText(copy.tools.inRepair);

    await tools.getByRole("button", { name: copy.tools.check }).click();
    // One in repair is not there to find.
    await expect(tools.getByRole("listitem")).toHaveCount(2);
    const confirm = tools.getByRole("button", { name: copy.tools.confirm(2, 0) });
    await expect(confirm).toBeVisible();
    const [one, other] = await widths([confirm, tools.getByRole("button", { name: copy.tools.cancel })]);
    expect(one).toBe(other);
    await line(page, copy.tools.title, "Hair dryer").getByRole("button", { name: copy.tools.missing }).click();
    expect(await axeViolations(page)).toEqual([]);
    await tools.getByRole("button", { name: copy.tools.confirm(2, 1) }).click();
    await expect
      .poll(() => writesTo(fake, "tools/check").map((write) => write.body))
      .toEqual([{ have: ["T-0001"], missing: ["T-0002"] }]);
    await expect(page.getByRole("status").filter({ hasText: copy.tools.checked })).toBeVisible();
    await expect(tools).not.toContainText(copy.tools.checkBy("31 Dec"));
    await expect(line(page, copy.tools.title, "Hair dryer")).toContainText(copy.tools.missing);

    // Checked again, the one missing starts as missing; put away, the button takes the keyboard back.
    const check = tools.getByRole("button", { name: copy.tools.check });
    await check.click();
    await expect(tools.getByRole("button", { name: copy.tools.confirm(2, 1) })).toBeVisible();
    // Cancel may stand where the check was pressed: a second tap there counts only once it has stood a moment.
    const cancel = tools.getByRole("button", { name: copy.tools.cancel });
    await expect(async () => {
      if (await cancel.isVisible()) await cancel.click({ timeout: 500 });
      await expect(check).toBeFocused({ timeout: 300 });
    }).toPass();
  });
});

for (const language of ["en", "hi"] as const) {
  test(`keeps how an item stands on one line on a small phone, its letters drawn wider, in ${language}`, async ({
    page,
  }) => {
    await page.addInitScript((chosen) => {
      window.localStorage.setItem("mm-tech-language", chosen);
    }, language);
    const fake = await fakeTech(page);
    fake.kit = { ...fake.kit, forecast: [{ ...GLUE, name: "Bonding adhesive", need: 900, have: 145, coming: 0 }] };
    await page.setViewportSize({ width: 360, height: 844 });
    await page.goto("/kit");
    const standing = page.getByRole("table").getByRole("row").nth(1).getByRole("cell").last();
    await expect(standing).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    // One machine draws its letters wider than another: a third of a px each here.
    await standing.evaluate((cell) => {
      cell.style.letterSpacing = "0.33px";
    });
    expect(await linesOf(standing)).toBe(1);
    const past = await page.getByRole("table").evaluate((table) => {
      const room = table.parentElement ?? table;
      return table.getBoundingClientRect().right - room.getBoundingClientRect().right;
    });
    expect(past).toBeLessThanOrEqual(1);
  });
}

/** How far each control and line of words in these cards ends past its card, or the screen: the app hides what spills. */
const pastTheirCards = (cards: Locator) =>
  cards.evaluateAll((all) =>
    all.flatMap((card) => {
      const edge = Math.min(card.getBoundingClientRect().right, window.innerWidth);
      return [...card.querySelectorAll("button, p, span")]
        .filter((part) => part.getBoundingClientRect().right > edge + 1)
        .map((part) => part.textContent || part.getAttribute("aria-label"));
    }),
  );

for (const language of ["en", "hi"] as const) {
  test(`keeps a line marked not received inside its card, with the text at 130%, in ${language}`, async ({ page }) => {
    await page.addInitScript((chosen) => {
      window.localStorage.setItem("mm-tech-language", chosen);
    }, language);
    const fake = await fakeTech(page);
    withItems(fake);
    withADelivery(fake);
    await page.goto("/kit");
    const words = language === "hi" ? "नहीं मिला" : copy.arriving.notReceived;
    const notReceived = page.getByRole("button", { name: words, exact: true });
    await notReceived.last().click();
    await notReceived.first().click();
    await expect(notReceived).toHaveCount(0);
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate(() => {
        document.documentElement.style.setProperty("zoom", "1.3");
      });
      expect(await pastTheirCards(page.locator("main section")), `at ${String(width)} px`).toEqual([]);
    }
  });
}

const SIZES = [360, 390].flatMap((width) => [1, 1.3].map((zoom) => ({ width, zoom })));

for (const language of ["en", "hi"] as const) {
  test(`holds Kit and Request items within a phone's width, with the text at 130%, in ${language}`, async ({
    page,
  }) => {
    await page.addInitScript((chosen) => {
      window.localStorage.setItem("mm-tech-language", chosen);
    }, language);
    const fake = await fakeTech(page);
    withItems(fake);
    withADelivery(fake);
    const long = { ...GLUE, name: "Bonding adhesive" };
    fake.kit = {
      ...fake.kit,
      items: [{ ...long, tool: false, held: 145 }, ...fake.kit.items.slice(1)],
      forecast: [
        { ...long, need: 300, have: 145, coming: 0 },
        { ...SOLVENT, need: 80, have: 80, coming: 0 },
        { ...SOLVENT, code: "cleanser", name: "Cleanser", need: 80, have: 0, coming: 100 },
      ],
    };
    await page.goto("/kit");
    const rows = page.getByRole("table").getByRole("row");
    await expect(rows).toHaveCount(4);
    for (const width of [360, 390]) {
      await page.setViewportSize({ width, height: 844 });
      for (const at of [1, 2, 3]) {
        const standing = rows.nth(at).getByRole("cell").last();
        expect(await linesOf(standing), `how item ${String(at)} stands, at ${String(width)} px`).toBe(1);
      }
    }
    for (const path of ["/kit", "/kit/request"]) {
      await page.goto(path);
      await expect(page.getByText(long.name).first()).toBeVisible();
      for (const size of SIZES) await holds(page, size, `${path} at ${named(size)}`);
    }
  });
}

test("asks why on the page itself, in line with the note under it", async ({ page }) => {
  withItems(await fakeTech(page));
  await page.goto("/kit/request");
  const why = page.getByRole("region", { name: copy.request.why });
  const note = page.getByRole("textbox", { name: copy.request.note });
  await expect(why).toBeVisible();
  await expect(note).toBeVisible();
  const [title, box] = [await why.getByRole("heading").boundingBox(), await note.boundingBox()];
  expect([title?.x, title?.width], "the group's left edge and its width").toEqual([box?.x, box?.width]);
  // White on white, a card would draw its line round the group: nothing between it and the page's body has one.
  const lines = await why.evaluate((group) => {
    const edged: string[] = [];
    for (let each: Element | null = group; each !== null && each.tagName !== "MAIN"; each = each.parentElement)
      if (getComputedStyle(each).borderLeftWidth !== "0px") edged.push(each.className);
    return edged;
  });
  expect(lines, "a line round the group").toEqual([]);
});
