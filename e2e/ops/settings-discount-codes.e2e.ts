import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { wrappedButtons } from "../wrapped-buttons.ts";
import { DISCOUNT_CODES, empty, fails, json, keeping } from "./fixtures.ts";
import { open, posted } from "./settings-fixtures.ts";
import { expectTableFits, expectTotals } from "./table-fits.ts";
import { deleting } from "../../apps/ops/src/content/common.ts";
import { settings as settingsCopy } from "../../apps/ops/src/content/settings.ts";
import { askedIn, SAID, tables } from "../../packages/ui/words.ts";
import { spokenOn } from "./spoken.ts";

// Discount codes (docs/decisions/0108-discount-codes.md), which no board draws. A row opens its code's record, where
// it is switched off, or changed and deleted while no booking has used it
// (docs/decisions/0283-changed-and-deleted-while-unused.md).
test.describe("the discount codes", () => {
  const copy = settingsCopy.discountCodes;

  // Four ways to search: codes took "Code starts with" and a Find; they are now found as typed.
  test("finds codes by how they begin as it is typed, with no Find to press", async ({ page }) => {
    await open(page, "/settings/discount-codes");
    const asked = page.waitForRequest((request) => request.url().includes("/api/discount-codes?code=DIW"));
    await page.getByRole("search", { name: copy.find }).getByRole("searchbox", { name: copy.find }).fill("DIW");
    await asked;
    await expect(page.getByRole("button", { name: copy.findButton, exact: true })).toHaveCount(0);
  });
  test("fills the line with the search on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, "/settings/discount-codes");
    const search = page.getByRole("search", { name: copy.find }).getByRole("searchbox", { name: copy.find });
    await expect(search).toBeVisible();
    const [box, panel] = await Promise.all([
      search.boundingBox(),
      page.locator("[data-panel]").filter({ has: search }).boundingBox(),
    ]);
    if (box === null || panel === null) throw new Error("the search is not drawn");
    expect(panel.x + panel.width - box.x - box.width).toBeCloseTo(box.x - panel.x, 0);
  });
  test("keeps the codes to the page on a narrow screen, a code's revenue beneath what it gave", async ({ page }) => {
    await open(page, "/settings/discount-codes");
    await page.getByRole("radiogroup", { name: copy.views.label }).getByText(copy.views.all).click();
    const codes = page.getByRole("table").filter({ has: page.getByRole("button", { name: copy.open("TYPO10") }) });
    // At a desk all ten stand side by side, the last in view.
    await page.setViewportSize({ width: 1440, height: 900 });
    expect(await codes.evaluate((table) => table.scrollWidth - (table.parentElement?.clientWidth ?? 0))).toBe(0);
    await expectTableFits(page, codes, { to: 900 });
    const capped = codes.getByRole("row").filter({ hasText: "WEDDNG25" });
    const revenue = capped.getByText(new RegExp(`^${copy.columns.paid}: Rs\\.`));
    await expect(revenue.filter({ visible: true })).toHaveCount(1);
  });
  // The chips count the codes listed, so a search counts what it found; a chip with none says so.
  test("counts the codes a search finds on its chips, and says when the one chosen has none", async ({ page }) => {
    const typo = DISCOUNT_CODES.codes.filter((code) => code.code === "TYPO10");
    await open(page, "/settings/discount-codes", {
      "GET /api/discount-codes": (route) =>
        json(route.request().url().includes("code=") ? { ...DISCOUNT_CODES, codes: typo } : DISCOUNT_CODES)(route),
    });
    await page.getByRole("search", { name: copy.find }).getByRole("searchbox", { name: copy.find }).fill("TYP");
    const views = page.getByRole("radiogroup", { name: copy.views.label });
    const chip = (name: string) => views.getByRole("radio").filter({ hasText: name });
    await expect(chip(copy.views.all)).toContainText("1");
    await expect(chip(copy.views.live)).toContainText("0");
    await expect(chip(copy.views.done)).toContainText("1");
    await expect(page.getByText(copy.noneShown, { exact: true })).toBeVisible();
    await chip(copy.views.done).click();
    await expect(row(page, "TYPO10")).toBeVisible();
  });
  const made = (codes: string[]) => json({ codes }, 201);
  const row = (page: Page, code: string) =>
    page.getByRole("row").filter({ has: page.getByRole("button", { name: copy.open(code), exact: true }) });
  const recordOf = async (page: Page, code: string) => {
    await page.getByRole("button", { name: copy.open(code), exact: true }).click();
    return page.getByRole("dialog", { name: code });
  };
  /** A view of the list, by its chip: the codes a booking may take, those ended or switched off, or every one. */
  const view = (page: Page, name: string) =>
    page.getByRole("radiogroup", { name: copy.views.label }).getByRole("radio").filter({ hasText: name });
  /** Make codes is shut until asked for. */
  const makeForm = async (page: Page) => {
    await page.getByRole("button", { name: settingsCopy.discountCodes.make }).click();
    return page.getByRole("group", { name: settingsCopy.discountCodes.make });
  };

  // Made with nothing ticked under Applies to, the refusal is said at Applies to, where the fix is.
  test("says at Applies to that a code must apply to something", async ({ page }) => {
    await open(page, "/settings/discount-codes", {
      "POST /api/discount-codes": json(
        { error: { code: "invalid_request", request_id: "r", fields: ["covers"] } },
        400,
      ),
    });
    const form = await makeForm(page);
    await form.getByLabel(settingsCopy.discountCodes.code, { exact: true }).fill("diwali");
    await form.getByLabel(settingsCopy.discountCodes.value).fill("10");
    await page.getByRole("dialog").getByRole("button", { name: copy.makeButton, exact: true }).click();
    const covers = form.getByRole("group", { name: copy.covers });
    await expect(covers.getByText(copy.errors.covers)).toBeVisible();
    await expect(covers.getByText(copy.errors.covers)).toBeInViewport();
  });

  // The figures stand as the console's figure tiles, each its name over its value.
  test("heads the page with what every code has come to", async ({ page }) => {
    await open(page, "/settings/discount-codes");
    const figures = settingsCopy.discountCodes.figures;
    for (const [label, value] of [
      [figures.live, "1"],
      [figures.uses, "4"],
      [figures.clients, "4"],
      [figures.given, "Rs. 14,000"],
      [figures.paid, "Rs. 77,000"],
    ] as const) {
      await expect(page.getByRole("main").getByText(label, { exact: true }).first().locator("..")).toContainText(value);
    }
  });

  // A client may have used two codes, so Clients has no total.
  test("adds up the codes' uses, what they gave and their revenue, where every code is listed", async ({ page }) => {
    const [used, typo] = DISCOUNT_CODES.codes;
    if (used === undefined || typo === undefined) throw new Error("there are two codes to add up");
    const codes = [used, { ...typo, uses: 1200, clients: 900, given: 340_000, paid: 12_500_000 }];
    let most = DISCOUNT_CODES.listed_most;
    await open(page, "/settings/discount-codes", {
      "GET /api/discount-codes": (route) => json({ ...DISCOUNT_CODES, codes, listed_most: most })(route),
    });
    const table = page.getByRole("table").filter({ has: page.getByRole("button", { name: copy.open("WEDDNG25") }) });
    await expectTotals(page, table, [tables.total, "3", "Rs. 12,000", "Rs. 64,000"]);
    await view(page, copy.views.all).click();
    await expectTotals(page, table, [tables.total, "1,203", "Rs. 15,400", "Rs. 1,89,000"]);

    // The API lists so many and no more: a total of those would leave out the rest.
    most = codes.length;
    await page.reload();
    await expect(table.locator("tbody tr")).not.toHaveCount(0);
    await expectTotals(page, table, []);
  });

  test("lists each code in a row: its terms, uses, clients, what it gave, what was paid and when last used", async ({
    page,
  }) => {
    await open(page, "/settings/discount-codes");
    const terms = [
      "25% (max Rs. 5,000)",
      "First fit, Service visit",
      "Fri 31 Dec 2027",
      settingsCopy.discountCodes.states.live,
      "3 of 50",
      "3",
      "Rs. 12,000",
      "Rs. 64,000",
      "Sat 18 Sep 2027",
    ];
    // The first cell is the box that chooses it. As read, not as held: a column's value has a line beneath another's
    // for a narrower window.
    await expect(row(page, "WEDDNG25").getByRole("cell")).toHaveText(["", ...terms], { useInnerText: true });
    await view(page, copy.views.all).click();
    await expect(row(page, "TYPO10")).toContainText("Ended Wed 1 Sep");
    const typo = await recordOf(page, "TYPO10");
    await expect(typo.getByRole("button", { name: deleting.label("TYPO10") })).toBeVisible();
    await expect(typo.getByRole("button", { name: copy.change, exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    // A code a booking has used is switched off, never deleted.
    const wedding = await recordOf(page, "WEDDNG25");
    await expect(wedding).toContainText("Rs. 64,000");
    await expect(wedding.getByRole("button", { name: deleting.label("WEDDNG25") })).toHaveCount(0);
    await expect(wedding.getByRole("button", { name: copy.change, exact: true })).toHaveCount(0);
  });

  // Codes ended or switched off ran among the live; they sit under a chip of their own, as the redesign draws them.
  test("lists the live codes first, and those ended or switched off under their own chip, figures kept", async ({
    page,
  }) => {
    await open(page, "/settings/discount-codes");
    await expect(view(page, copy.views.live)).toBeChecked();
    await expect(view(page, copy.views.live)).toContainText("1");
    await expect(view(page, copy.views.done)).toContainText("2");
    await expect(view(page, copy.views.all)).toContainText("3");
    await expect(row(page, "RPLC2K")).toHaveCount(0);
    await expect(row(page, "TYPO10")).toHaveCount(0);
    await view(page, copy.views.done).click();
    await expect(row(page, "WEDDNG25")).toHaveCount(0);
    await expect(row(page, "TYPO10")).toContainText(settingsCopy.discountCodes.states.ended);
    await expect(row(page, "RPLC2K")).toContainText(settingsCopy.discountCodes.states.off);
    await expect(row(page, "RPLC2K")).toContainText("Rs. 13,000");
    await expect(row(page, "RPLC2K")).toContainText("Fri 10 Sep");
    const off = await recordOf(page, "RPLC2K");
    await expect(off.getByRole("button", { name: copy.switching.label("RPLC2K") })).toHaveCount(0);
  });

  test("sorts the codes by what was paid, and narrows them to what they apply to", async ({ page }) => {
    await open(page, "/settings/discount-codes");
    await view(page, copy.views.all).click();
    const rows = page.getByRole("table").first().locator("tbody tr");
    await page.getByRole("button", { name: settingsCopy.discountCodes.figures.paid, exact: true }).click();
    await expect(rows.first()).toContainText("TYPO10");
    await page.getByRole("button", { name: settingsCopy.discountCodes.figures.paid, exact: true }).click();
    await expect(rows.first()).toContainText("WEDDNG25");
    await page.getByLabel(settingsCopy.discountCodes.covers).selectOption("Service visit");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("TYPO10");
  });

  test("deletes a code no booking has used, once asked", async ({ page }) => {
    const typo = DISCOUNT_CODES.codes.find((code) => code.code === "TYPO10");
    if (typo === undefined) throw new Error("the fixture has no unused code");
    const left = { ...DISCOUNT_CODES, codes: DISCOUNT_CODES.codes.filter((code) => code.id !== typo.id) };
    let deleted = false;
    await open(page, "/settings/discount-codes", {
      [`POST /api/discount-codes/${typo.id}/delete` as const]: (route) => {
        deleted = true;
        return empty()(route);
      },
      "GET /api/discount-codes": (route) => json(deleted ? left : DISCOUNT_CODES)(route),
    });
    await view(page, copy.views.all).click();
    const record = await recordOf(page, "TYPO10");
    await record.getByRole("button", { name: deleting.label("TYPO10") }).click();
    for (const said of askedIn(deleting.warning("TYPO10"))) {
      await expect(record.locator("[data-question]")).toContainText(said ?? "");
    }
    await record.getByRole("button", { name: deleting.confirm, exact: true }).click();

    await expect(page.getByRole("status").filter({ hasText: settingsCopy.discountCodes.deleted })).toBeVisible();
    await expect(row(page, "TYPO10")).toHaveCount(0);
  });

  test("shows the whole of a refused delete above the foot, on a phone", async ({ page }) => {
    const id = DISCOUNT_CODES.codes.find((code) => code.code === "TYPO10")?.id ?? "";
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, "/settings/discount-codes", {
      [`POST /api/discount-codes/${id}/delete` as const]: fails(409, "in_use"),
    });
    await view(page, copy.views.all).click();
    const record = await recordOf(page, "TYPO10");
    await record.getByRole("button", { name: deleting.label("TYPO10") }).click();
    await record.getByRole("button", { name: deleting.confirm, exact: true }).click();
    await expect(record.getByRole("alert")).toBeVisible();
    const clear = () =>
      record.locator("[data-question]").evaluate((question) => {
        const foot = question.closest("dialog")?.querySelector("[data-panel-foot]")?.getBoundingClientRect().top ?? 0;
        return Math.round(foot - question.getBoundingClientRect().bottom);
      });
    await expect.poll(clear).toBeGreaterThanOrEqual(16);
  });

  test("says a code is being deleted in one line, at a desk and on a phone, the button no taller", async ({ page }) => {
    const id = DISCOUNT_CODES.codes.find((code) => code.code === "TYPO10")?.id ?? "";
    await open(page, "/settings/discount-codes", {
      [`POST /api/discount-codes/${id}/delete` as const]: () => new Promise<never>(() => undefined),
    });
    await view(page, copy.views.all).click();
    const record = await recordOf(page, "TYPO10");
    await record.getByRole("button", { name: deleting.label("TYPO10") }).click();
    const yes = record.getByRole("button", { name: deleting.confirm, exact: true });
    const before = await yes.boundingBox();
    await yes.click();
    const busy = record.getByRole("button", { name: deleting.sending });
    await expect(busy).toBeVisible();
    expect(await busy.boundingBox()).toEqual(before);
    const wrapped = async () => (await wrappedButtons(page)).filter((each) => each.includes(deleting.sending));
    expect(await wrapped()).toEqual([]);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await wrapped()).toEqual([]);
  });

  test("changes the terms of a code no booking has used, in its record, its text kept", async ({ page }) => {
    const typo = DISCOUNT_CODES.codes.find((code) => code.code === "TYPO10");
    if (typo === undefined) throw new Error("the fixture has no unused code");
    const path = `/api/discount-codes/${typo.id}`;
    await open(page, "/settings/discount-codes", { [`PATCH ${path}` as const]: empty() });
    await view(page, copy.views.all).click();
    const record = await recordOf(page, "TYPO10");
    await record.getByRole("button", { name: copy.change, exact: true }).click();
    const form = page.getByRole("dialog").getByRole("group", { name: copy.changeTitle("TYPO10") });
    await expect(form.getByLabel(copy.value)).toHaveValue("10");
    await expect(form.getByLabel(copy.code, { exact: true })).toHaveCount(0);
    await form.getByLabel(copy.value).fill("15");
    // Its last day has passed: cleared, it runs on.
    await form.getByLabel(copy.expires).fill("");
    const request = page.waitForRequest((sent) => sent.url().endsWith(path) && sent.method() === "PATCH");
    await page.getByRole("dialog").getByRole("button", { name: copy.save, exact: true }).click();
    expect((await request).postDataJSON()).toEqual({
      kind: "percent",
      value: 15,
      covers: ["service"],
      once_per_client: true,
    });
    await expect(page.getByRole("status").filter({ hasText: copy.changed })).toBeVisible();
  });

  test("makes a code ops typed, saying what it takes off beneath the boxes before it is made", async ({ page }) => {
    await open(page, "/settings/discount-codes", { "POST /api/discount-codes": made(["DIWALI"]) });
    const form = await makeForm(page);
    const summary = form.getByRole("list", { name: copy.summary });
    await expect(summary).toHaveCount(0);
    await form.getByLabel(settingsCopy.discountCodes.code, { exact: true }).fill("diwali");
    await form.getByLabel(settingsCopy.discountCodes.value).fill("10");
    await form.getByLabel("Cap, Rs.").fill("1500");
    await form.getByLabel(settingsCopy.discountCodes.coverNames.service).check();

    await expect(summary).toContainText("Code DIWALI");
    await expect(summary).toContainText("10% (max Rs. 1,500) off before GST");
    await expect(summary).toContainText("On Service visits");
    await expect(summary).toContainText("Unlimited uses, once per client");
    const request = posted(page, "/api/discount-codes");
    await page.getByRole("dialog").getByRole("button", { name: copy.makeButton, exact: true }).click();
    expect((await request).postDataJSON()).toEqual({
      code: "diwali",
      kind: "percent",
      value: 10,
      cap: 150_000,
      covers: ["service"],
      once_per_client: true,
    });
    await expect(page.getByRole("status").filter({ hasText: "Created DIWALI." })).toBeVisible();
  });

  test("generates a batch of single-use codes, an amount off each", async ({ page }) => {
    await open(page, "/settings/discount-codes", { "POST /api/discount-codes": made(["A2B3C4D5", "E6F7G8H9"]) });
    const form = await makeForm(page);
    // Both ways in view, each with its box: a count typed chooses a batch.
    await expect(form.getByLabel(settingsCopy.discountCodes.code, { exact: true })).toBeVisible();
    await form.getByLabel(settingsCopy.discountCodes.count).fill("2");
    await expect(form.getByRole("radio", { name: settingsCopy.discountCodes.generated })).toBeChecked();
    await form.getByLabel(settingsCopy.discountCodes.takesOff).selectOption({ label: "Amount" });
    await form.getByLabel(settingsCopy.discountCodes.rupeesOff).fill("1000");
    await form.getByLabel(settingsCopy.discountCodes.coverNames.first_fit).check();
    // A batch's codes are single-use: the total is in view, greyed, saying why; and the cap, for an amount off.
    await expect(form.getByLabel(settingsCopy.discountCodes.maxUses)).toBeDisabled();
    await expect(form.getByText(settingsCopy.discountCodes.maxUsesBatch)).toBeVisible();
    await expect(form.getByLabel(settingsCopy.discountCodes.cap)).toBeDisabled();
    await expect(form.getByText(settingsCopy.discountCodes.capOnlyPercent)).toBeVisible();
    const summary = form.getByRole("list", { name: copy.summary });
    await expect(summary).toContainText("2 single-use codes");
    await expect(summary).toContainText("Rs. 1,000 off before GST");
    const request = posted(page, "/api/discount-codes");
    await page.getByRole("dialog").getByRole("button", { name: copy.makeButton, exact: true }).click();
    expect((await request).postDataJSON()).toEqual({
      count: 2,
      kind: "amount",
      value: 100_000,
      covers: ["first_fit"],
      max_uses: 1,
      once_per_client: true,
    });
    await expect(spokenOn(page)).toHaveText("Created A2B3C4D5, E6F7G8H9.");
  });

  test("says why the API refused a code, of the box it refused", async ({ page }) => {
    await open(page, "/settings/discount-codes", {
      "POST /api/discount-codes": fails(400, "invalid_request", ["code"]),
    });
    const form = await makeForm(page);
    await form.getByLabel(settingsCopy.discountCodes.code, { exact: true }).fill("WELCOME");
    await form.getByLabel(settingsCopy.discountCodes.value).fill("10");
    await form.getByLabel(settingsCopy.discountCodes.coverNames.service).check();
    await page.getByRole("dialog").getByRole("button", { name: copy.makeButton, exact: true }).click();
    await expect(page.getByRole("alert")).toHaveText(settingsCopy.discountCodes.errors.code);
  });

  test("says beside the box when a typed code cannot be one, before anything is sent", async ({ page }) => {
    await open(page, "/settings/discount-codes");
    const form = await makeForm(page);
    const code = form.getByLabel(settingsCopy.discountCodes.code, { exact: true });
    await code.fill("WEDDING-25");
    await form.getByLabel(settingsCopy.discountCodes.value).fill("10");
    await form.getByLabel(settingsCopy.discountCodes.coverNames.service).check();
    await expect(code).toHaveAttribute("aria-invalid", "true");
    await expect(code).toHaveAccessibleDescription(settingsCopy.discountCodes.errors.code);
    await expect(form.getByRole("list", { name: copy.summary })).toHaveCount(0);
    // Ordinary words are codes: I, L and O are allowed in a code ops type.
    await code.fill("WEDDING25");
    await expect(code).not.toHaveAttribute("aria-invalid", "true");
    await expect(form.getByRole("list", { name: copy.summary })).toBeVisible();
  });

  test("switches a code off with one press, and back on with Undo", async ({ page }) => {
    const [wedding] = DISCOUNT_CODES.codes;
    if (wedding === undefined) throw new Error("the fixture has no code");
    const only = { ...DISCOUNT_CODES, codes: [wedding] };
    const off = { ...wedding, switched_off: { by: "owner@maneman.in", at: "2027-09-10T06:00:00.000Z" } };
    const codes = keeping(only);
    await open(page, "/settings/discount-codes", {
      "GET /api/discount-codes": codes.read,
      [`POST /api/discount-codes/${wedding.id}/off`]: codes.to({ ...only, codes: [off] }, empty()),
      [`POST /api/discount-codes/${wedding.id}/on`]: codes.to(only, empty()),
    });
    const record = await recordOf(page, "WEDDNG25");
    await record.getByRole("button", { name: copy.switching.label("WEDDNG25") }).click();
    await expect(record).toBeHidden();
    await expect(row(page, "WEDDNG25")).toBeHidden();
    const said = page.locator("[data-messages]");
    await expect(said).toContainText(copy.switchedOff);
    await said.getByRole("button", { name: SAID.undo }).click();
    await expect(row(page, "WEDDNG25")).toBeVisible();
    await expect(said.getByRole("button", { name: SAID.undo })).toHaveCount(0);
  });

  // The list read again after a change stood over every read after it, until the page was left.
  test("shows the codes as next read after one is switched off here, a colleague's since among them", async ({
    page,
  }) => {
    const [wedding] = DISCOUNT_CODES.codes;
    if (wedding === undefined) throw new Error("the fixture has no code");
    const codes = keeping({ ...DISCOUNT_CODES, codes: [wedding] });
    let reads = 0;
    const off = { ...wedding, switched_off: { by: "owner@maneman.in", at: "2027-09-10T06:00:00.000Z" } };
    const theirs = { ...wedding, id: "aa000000-0000-4000-8000-000000000009", code: "DIWALI26" };
    await open(page, "/settings/discount-codes", {
      "GET /api/discount-codes": (route) => {
        reads += 1;
        // The page's own read waits for its drawer's, and a colleague has made a code between the two.
        if (reads === 3) return codes.to({ ...DISCOUNT_CODES, codes: [theirs, off] })(route);
        return codes.read(route);
      },
      [`POST /api/discount-codes/${wedding.id}/off`]: codes.to({ ...DISCOUNT_CODES, codes: [off] }, empty()),
    });
    const record = await recordOf(page, "WEDDNG25");
    await record.getByRole("button", { name: copy.switching.label("WEDDNG25") }).click();
    await expect(record).toBeHidden();
    await expect(row(page, "DIWALI26")).toBeVisible();
  });
});
