// Rows ticked in a list and acted on together (docs/decisions/0392-rows-deleted-together-totals-and-periods.md): each
// list that offers it, what its question says, that nothing goes until it is answered, and what is said of a row the API
// refuses. Spend's is in ./spend.e2e.ts.

import type { Locator, Page, Request } from "@playwright/test";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { answer, BLACKOUTS, DISCOUNT_CODES, empty, fails, json, QC_POINTS, SERVICE_AREA } from "./fixtures.ts";
import type { Answers, OpsReply } from "./fixtures.ts";
import { KITS } from "./fixtures/kits.ts";
import { open } from "./settings-fixtures.ts";
import { campaignLinks } from "../../apps/ops/src/content/campaign-links.ts";
import { areas } from "../../apps/ops/src/content/areas.ts";
import { care } from "../../apps/ops/src/content/care.ts";
import { kits } from "../../apps/ops/src/content/kits.ts";
import { purchasing } from "../../apps/ops/src/content/purchasing.ts";
import { settings } from "../../apps/ops/src/content/settings.ts";
import { deleting, tables } from "../../packages/ui/words.ts";

const box = (page: Page, name: string) => page.getByRole("checkbox", { name: tables.choose(name), exact: true });

/** The bar over the rows, once so many are chosen. */
const bar = (page: Page, count: number) => page.getByRole("group", { name: tables.chosen(count) });

/** Ticks the rows named, presses the action that reaches so many of them, and answers the bar, its question open. */
async function ask(page: Page, names: readonly string[], action: string, reaches = names.length): Promise<Locator> {
  for (const name of names) await box(page, name).check();
  const chosen = bar(page, names.length);
  await chosen.getByRole("button", { name: tables.onChosen(action, reaches) }).click();
  return chosen;
}

/** Every change the page sends, as "DELETE /api/qc-points/q-knots", in the order sent. */
function changes(page: Page): readonly string[] {
  const sent: string[] = [];
  page.on("request", (request: Request) => {
    const { pathname } = new URL(request.url());
    if (request.method() !== "GET" && pathname.startsWith("/api/")) sent.push(`${request.method()} ${pathname}`);
  });
  return sent;
}

const toast = (page: Page, words: string) => page.getByRole("status").filter({ hasText: words });

const FIRST_CODE = DISCOUNT_CODES.codes[0];
if (FIRST_CODE === undefined) throw new Error("there is no code to copy");

/** A code as the first, under another name, id and terms of use. */
const codeLike = (code: string, id: string, change: Partial<typeof FIRST_CODE>) => ({
  ...FIRST_CODE,
  code,
  id,
  ...change,
});

test.describe("discount codes", () => {
  const copy = settings.discountCodes;
  const USED = "51000000-0000-4000-8000-0000000000a1";
  const NEW = "51000000-0000-4000-8000-0000000000a2";
  const OTHER = "51000000-0000-4000-8000-0000000000a3";
  const codes = {
    ...DISCOUNT_CODES,
    codes: [
      codeLike("DIWALI", USED, { uses: 3, deletable: false }),
      codeLike("TEST1", NEW, { uses: 0, clients: 0, deletable: true }),
      codeLike("TEST2", OTHER, { uses: 0, clients: 0, deletable: true }),
    ],
  } satisfies OpsReply<"/api/discount-codes">;

  test("deletes those never used and switches off one that was, each with a question of its own", async ({ page }) => {
    let listed = codes;
    const left = (id: string) => {
      listed = { ...listed, codes: listed.codes.filter((code) => code.id !== id) };
    };
    await open(page, "/settings/discount-codes", {
      "GET /api/discount-codes": (route) => json(listed)(route),
      [`POST /api/discount-codes/${NEW}/delete`]: (route) => {
        left(NEW);
        return empty()(route);
      },
      [`POST /api/discount-codes/${OTHER}/delete`]: (route) => {
        left(OTHER);
        return empty()(route);
      },
    });
    const sent = changes(page);
    const chosen = await ask(page, ["DIWALI", "TEST1", "TEST2"], deleting.open, 2);
    await expect(chosen).toContainText(deleting.several(["TEST1", "TEST2"]));
    expect(sent).toEqual([]);
    expect(await axeViolations(page)).toEqual([]);
    await chosen.getByRole("button", { name: deleting.open, exact: true }).click();
    await expect(toast(page, deleting.done(2))).toBeVisible();
    expect(sent).toEqual([`POST /api/discount-codes/${NEW}/delete`, `POST /api/discount-codes/${OTHER}/delete`]);

    // The one a client has used is still chosen: it can only be switched off, and its bookings keep it.
    const rest = bar(page, 1);
    await expect(rest.getByRole("button", { name: tables.onChosen(deleting.open, 1) })).toHaveCount(0);
    await rest.getByRole("button", { name: tables.onChosen(copy.switchingSeveral.open, 1) }).click();
    await expect(rest).toContainText(copy.switchingSeveral.ask(["DIWALI"], 3));
  });

  test("keeps a code the API refused chosen, with why, the others gone", async ({ page }) => {
    await open(page, "/settings/discount-codes", {
      "GET /api/discount-codes": json(codes),
      [`POST /api/discount-codes/${NEW}/delete`]: fails(403, "not_permitted"),
      [`POST /api/discount-codes/${OTHER}/delete`]: empty(),
    });
    const chosen = await ask(page, ["TEST1", "TEST2"], deleting.open);
    await chosen.getByRole("button", { name: deleting.open, exact: true }).click();
    await expect(page.getByRole("main")).toContainText(
      `${deleting.done(1)} ${deleting.notDone(1)} ${copy.errors.not_permitted}`,
    );
    await expect(box(page, "TEST1")).toBeChecked();
    await expect(box(page, "TEST2")).not.toBeChecked();
  });

  test("takes every row shown from the head's box, and lets them all go", async ({ page }) => {
    await open(page, "/settings/discount-codes", { "GET /api/discount-codes": json(codes) });
    await page.getByRole("checkbox", { name: tables.chooseAll }).check();
    await expect(bar(page, 3)).toBeVisible();
    await page.getByRole("checkbox", { name: tables.chooseAll }).uncheck();
    await expect(bar(page, 3)).toHaveCount(0);
  });

  test("offers no boxes on a phone, where a code is deleted from its record", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, "/settings/discount-codes", { "GET /api/discount-codes": json(codes) });
    await expect(page.getByRole("button", { name: copy.open("TEST1") })).toBeVisible();
    await expect(page.getByRole("main").getByRole("checkbox")).toHaveCount(0);
  });
});

test("deletes campaign links nobody came through for good, and retires one they did", async ({ page }) => {
  const link = {
    id: "33333333-3333-4333-8333-333333333331",
    kind: "offer",
    slug: "reel",
    code: "GV2345",
    name: "Reel",
    utm_source: "google",
    utm_medium: "cpc",
    utm_campaign: "reel",
    landing: "book",
    city: null,
    pincode: null,
    held_date: null,
    discount_code: null,
    short_link: "https://maneman.in/o/reel",
    created_by: "growth@maneman.in",
    created_at: "2026-09-21T06:30:00.000Z",
    retired_at: null,
    spent: 0,
    touches: 4,
    people: 0,
    deletable: true,
  } as const;
  const diwali = { ...link, id: "33333333-3333-4333-8333-333333333332", name: "Diwali", touches: 2 };
  const stall = { ...link, id: "33333333-3333-4333-8333-333333333333", name: "Stall", people: 3, deletable: false };
  const list = { discount_codes: [], sources: ["google"], mediums: ["cpc"], cities: [] };
  await answer(page, {
    "GET /api/campaign-links": json({ ...list, links: [link, diwali, stall] }),
    "DELETE /api/campaign-links/{id}": empty(),
    "POST /api/campaign-links/{id}/retire": empty(),
  });
  await page.goto("/campaign-links");
  const sent = changes(page);
  const chosen = await ask(page, ["Reel", "Diwali", "Stall"], deleting.open, 2);
  // Their six visits stay, with no link to say where they came from.
  await expect(chosen).toContainText(campaignLinks.deletingSeveral(["Reel", "Diwali"], 6));
  await chosen.getByRole("button", { name: deleting.open, exact: true }).click();
  await expect(toast(page, deleting.done(2))).toBeVisible();
  expect(sent).toEqual([`DELETE /api/campaign-links/${link.id}`, `DELETE /api/campaign-links/${diwali.id}`]);

  const retiring = campaignLinks.retiringSeveral;
  await bar(page, 1)
    .getByRole("button", { name: tables.onChosen(retiring.open, 1) })
    .click();
  await expect(bar(page, 1)).toContainText(retiring.ask(["Stall"]));
  await bar(page, 1).getByRole("button", { name: retiring.open, exact: true }).click();
  await expect(toast(page, retiring.done(1))).toBeVisible();
  expect(sent.at(-1)).toBe(`POST /api/campaign-links/${stall.id}/retire`);
});

test("reopens several closed days together, a run of days at a time", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-10-04T06:00:00.000Z"));
  const sent: unknown[] = [];
  await open(page, "/settings/closed-days", {
    "POST /api/blackouts/remove": (route) => {
      sent.push(route.request().postDataJSON());
      return json({ ...BLACKOUTS, blackouts: [] })(route);
    },
  });
  const copy = settings.blackouts.reopeningSeveral;
  const runs = page.getByRole("main").getByRole("listitem");
  await runs.filter({ hasText: "Diwali" }).getByRole("checkbox").check();
  await runs.filter({ hasText: "Staff training" }).getByRole("checkbox").check();
  await bar(page, 2)
    .getByRole("button", { name: tables.onChosen(copy.open, 2) })
    .click();
  await expect(bar(page, 2)).toContainText(copy.ask(["29 to 30 Oct 2027", "Mon 15 Nov 2027"]));
  expect(sent).toEqual([]);
  await bar(page, 2).getByRole("button", { name: copy.open, exact: true }).click();
  await expect(toast(page, copy.done(2))).toBeVisible();
  expect(sent).toEqual([
    { from: "2027-10-29", to: "2027-10-30" },
    { from: "2027-11-15", to: "2027-11-15" },
  ]);
});

test("retires several quick replies together", async ({ page }) => {
  const reply = (id: string, title: string) => ({ id, title, text: "We will call you today." });
  let replies = [
    reply("a1000000-0000-4000-8000-000000000001", "Call back"),
    reply("a1000000-0000-4000-8000-000000000002", "On the way"),
    reply("a1000000-0000-4000-8000-000000000003", "Aftercare"),
  ];
  const retiring: Answers = {
    "GET /api/quick-replies": (route) => json({ replies })(route),
    "POST /api/quick-replies/{id}/retire": (route) => {
      const id = new URL(route.request().url()).pathname.split("/").at(-2);
      replies = replies.filter((each) => each.id !== id);
      return json({ ok: true })(route);
    },
  };
  await open(page, "/settings/quick-replies", retiring);
  const copy = care.quick.retiringSeveral;
  const chosen = await ask(page, ["Call back", "On the way"], copy.open);
  await expect(chosen).toContainText(copy.ask(["Call back", "On the way"]));
  await chosen.getByRole("button", { name: copy.open, exact: true }).click();
  await expect(toast(page, copy.done(2))).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText("On the way");
  await expect(page.getByRole("main")).toContainText("Aftercare");
});

test("deletes several kit templates together", async ({ page }) => {
  await answer(page, { "GET /api/kit-templates": json(KITS), "DELETE /api/kit-templates/{id}": empty() });
  await page.goto("/kit-templates");
  const names = KITS.templates.slice(0, 2).map((template) => template.name);
  const chosen = await ask(page, names, deleting.open);
  await expect(chosen).toContainText(deleting.several(names));
  await chosen.getByRole("button", { name: deleting.open, exact: true }).click();
  await expect(toast(page, deleting.done(2))).toBeVisible();
  await expect(page.getByRole("button", { name: kits.templates.open(names[0] ?? "") })).toHaveCount(0);
});

test("offers no box to an arrival check a claim names, and deletes the others together", async ({ page }) => {
  const [density, knots] = QC_POINTS.points;
  const smell = { id: "q-smell", name: "Smell", checked: true, deletable: true };
  await open(page, "/settings/purchasing", {
    "GET /api/qc-points": json({ points: [density, knots, smell] as OpsReply<"/api/qc-points">["points"] }),
    "DELETE /api/qc-points/{id}": empty(),
  });
  await expect(page.getByRole("region", { name: purchasing.points.panel })).toContainText("Hair density");
  await expect(box(page, "Hair density")).toHaveCount(0);
  const sent = changes(page);
  const chosen = await ask(page, ["Knot bleaching", "Smell"], deleting.open);
  await chosen.getByRole("button", { name: deleting.open, exact: true }).click();
  await expect(toast(page, deleting.done(2))).toBeVisible();
  expect(sent).toEqual(["DELETE /api/qc-points/q-knots", "DELETE /api/qc-points/q-smell"]);
});

/** Gurgaon's pincodes, the three ticked: one served, and two that may be deleted. */
async function threePincodes(page: Page): Promise<void> {
  const [saket, lajpat, sector] = SERVICE_AREA.pincodes;
  if (saket === undefined || lajpat === undefined || sector === undefined) throw new Error("the fixture has three");
  const nearby = { ...sector, pincode: "122019", area: "Sec66" };
  const served = { ...saket, pincode: "122001", city: "Gurgaon" };
  await open(page, "/settings/areas", {
    "GET /api/service-area": json({ ...SERVICE_AREA, pincodes: [lajpat, served, sector, nearby] }),
    "DELETE /api/pincodes/{pin}": empty(),
  });
  await page.getByRole("button", { name: /^Gurgaon/ }).click();
  for (const pincode of ["122001", "122018", "122019"]) {
    await page.getByRole("checkbox", { name: areas.served.chosen.one(pincode), exact: true }).check();
  }
}

// On a phone the button stands at the page's edge: its question once ran off the page, and it past its panel.
test("asks within the page whatever its width, and as the window changes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await threePincodes(page);
  const several = page.getByRole("button", { name: tables.onChosen(deleting.open, 2) });
  const bar = page.getByRole("search", { name: areas.served.chosen.count(3) });
  await several.click();
  const question = page.getByText(deleting.several(["122018", "122019"]), { exact: true });
  for (const width of [390, 360, 320, 601, 700, 768, 844, 1024, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(
      async () => {
        const box = await question.boundingBox();
        expect(box?.x).toBeGreaterThanOrEqual(0);
        expect((box?.x ?? 0) + (box?.width ?? width)).toBeLessThanOrEqual(width);
        const [room, button] = [await bar.boundingBox(), await several.boundingBox()];
        expect((button?.x ?? width) + (button?.width ?? 0)).toBeLessThanOrEqual((room?.x ?? 0) + (room?.width ?? 0));
      },
      `at ${String(width)} px`,
    ).toPass({ timeout: 2000 });
  }
});

test("deletes the pincodes chosen that we do not go to and nothing names, and keeps the rest chosen", async ({
  page,
}) => {
  await threePincodes(page);
  const sent = changes(page);
  await page.getByRole("button", { name: tables.onChosen(deleting.open, 2) }).click();
  await expect(page.getByText(deleting.several(["122018", "122019"]), { exact: true })).toBeVisible();
  await page.getByRole("button", { name: deleting.open, exact: true }).click();
  await expect(toast(page, deleting.done(2))).toBeVisible();
  expect(sent).toEqual(["DELETE /api/pincodes/122018", "DELETE /api/pincodes/122019"]);
  await expect(page.getByRole("rowheader", { name: "122018" })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: areas.served.chosen.one("122001"), exact: true })).toBeChecked();
});
