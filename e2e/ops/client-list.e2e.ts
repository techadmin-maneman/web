// Clients lists everyone fitted beneath the search (GET /api/clients): the soonest next visit first, each at their stage,
// narrowed to a view and the header's city, the view kept in the address, a page at a time
// (docs/decisions/0307-the-people-rulings.md). Every name and number is made up.

import type { Page, Request } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, chooseCity, fails, json, signedInLocally, type OpsReply } from "./fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { ownPatchList as own } from "../../apps/ops/src/content/own-patch-list.ts";
import { linesOf } from "./lines-of.ts";
import { pageWidth } from "./page-width.ts";
import { expectTableFits } from "./table-fits.ts";
import { LIST_TOOLS, states } from "../../packages/ui/words.ts";

const words = opsCopy.clients.list;

const ROHIT = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Rohit Malhotra",
  mobile: "+919810004417",
  stage: "active" as const,
  city: "Gurgaon",
  next_visit: "2027-09-25T05:00:00.000Z",
  under_way: false,
  package: "Natural hair patch",
  paid: 3540000,
  own_patch: null,
};
const KABIR = {
  id: "11111111-1111-4111-8111-111111111113",
  name: "Kabir Suri",
  mobile: "+919810004418",
  stage: "fitted" as const,
  city: null,
  next_visit: null,
  under_way: false,
  package: null,
  paid: 0,
  own_patch: null,
};
const LISTED = {
  clients: [ROHIT, KABIR],
  counts: { all: 62, booked: 1, nothing_booked: 61, needs: 7 },
  next_cursor: "MQ",
  cities: ["Gurgaon", "Noida"],
  packages: [{ code: "essential", name: "Mane Man Essential" }],
  care_people: ["asha@maneman.test"],
  links: [{ id: "6f1d6a3e-2b7c-4c1e-9d55-0b8f1f3a7c21", name: "Diwali offer, Gurgaon" }],
} satisfies OpsReply<"/api/clients">;

const listed = (request: Request) => new URL(request.url()).pathname === "/api/clients";

test("lists every client beneath the search, narrowed to a view and the header's city, the view in the address", async ({
  page,
}) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (listed(request)) asked.push(new URL(request.url()).search);
  });
  await answer(page, { "GET /api/clients": json(LISTED), "GET /api/whoami": signedInLocally(["Gurgaon", "Noida"]) });
  await page.goto("/clients");

  const list = page.getByRole("region", { name: opsCopy.clients.title, exact: true });
  const views = page.getByRole("radiogroup", { name: words.view });
  await expect(list.getByRole("row")).toHaveCount(3);
  await expect(list.getByRole("row").nth(1)).toContainText("Rohit Malhotra");
  await expect(list.getByRole("row").nth(1)).toContainText("Sat 25 Sep");
  // Their stage, as a pill with their package beneath it, and what they have paid.
  const stage = list.getByRole("row").nth(1).getByRole("cell").nth(1);
  await expect(stage).toContainText(opsCopy.clients.stages.active);
  await expect(stage).toContainText("Natural hair patch");
  await expect(list.getByRole("row").nth(1)).toContainText("Rs. 35,400");
  await expect(list.getByRole("row").nth(2).getByRole("cell").nth(1)).toContainText(opsCopy.clients.stages.fitted);
  // No city and no visit booked: each a gap, said aloud as None, never words of the list's own.
  await expect(list.getByRole("row").nth(2).getByRole("cell").nth(0)).toHaveText("—None");
  await expect(list.getByRole("row").nth(2).getByRole("cell").nth(2)).toHaveText("—None");
  // Each view carries how many it holds, those a task waits on too; everyone is counted beside the title.
  await expect(page.getByText(words.sub(62, 7))).toBeVisible();
  await expect(views.getByRole("radio")).toHaveText([/^All$/, /^Visit booked/, /^Nothing booked/, /^Needs something/]);
  await expect(views.getByRole("radio", { name: new RegExp(`^${words.views.booked}`) })).toContainText("1");
  await expect(views.getByRole("radio", { name: new RegExp(`^${words.views.needs}`) })).toContainText("7");
  expect(await axeViolations(page)).toEqual([]);

  await views.getByRole("radio", { name: new RegExp(`^${words.views.nothing_booked}`) }).click();
  await expect.poll(() => asked.at(-1)).toBe("?view=nothing_booked");
  // The city is the header's, for every page (ADR 0225): the list starts again from its first page.
  await chooseCity(page, "Noida");
  await expect.poll(() => asked.at(-1)).toBe("?view=nothing_booked&city=Noida");
  expect(new URL(page.url()).search).toBe("?view=nothing_booked");

  await list.getByRole("button", { name: LIST_TOOLS.pages.next }).click();
  await expect.poll(() => asked.at(-1)).toBe("?view=nothing_booked&city=Noida&cursor=MQ");
  await expect(list.getByText("51–52 of 61")).toBeVisible();

  // The address opens the list narrowed as it was: a bookmark, or a link sent to a colleague.
  await page.reload();
  await expect(views.getByRole("radio", { name: new RegExp(`^${words.views.nothing_booked}`) })).toBeChecked();
  await expect(page.getByRole("banner").getByRole("button", { name: opsCopy.shell.city.label("Noida") })).toBeVisible();
});

test("lists those a task waits on, and leaves out their count where the board was read only in part", async ({
  page,
}) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (listed(request)) asked.push(new URL(request.url()).search);
  });
  await answer(page, {
    "GET /api/clients": json({ ...LISTED, counts: { ...LISTED.counts, needs: null } }),
    "GET /api/whoami": signedInLocally(["Gurgaon"]),
  });
  await page.goto("/clients");
  const views = page.getByRole("radiogroup", { name: words.view });
  const needs = views.getByRole("radio", { name: new RegExp(`^${words.views.needs}`) });
  await expect(needs).toHaveText(words.views.needs);
  await expect(page.getByText(words.sub(62, null), { exact: true })).toBeVisible();
  await needs.click();
  await expect.poll(() => asked.at(-1)).toBe("?view=needs");
});

test("keeps an amount in crores on one line", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const paid = [{ ...ROHIT, paid: 1_234_567_800 }, KABIR];
  await answer(page, {
    "GET /api/clients": json({ ...LISTED, clients: paid }),
    "GET /api/whoami": signedInLocally(["Gurgaon", "Noida"]),
  });
  await page.goto("/clients");
  const amount = page.getByRole("cell", { name: "Rs. 1,23,45,678" });
  await expect(amount).toBeVisible();
  const lines = await amount.evaluate((cell) => {
    const words = document.createRange();
    words.selectNodeContents(cell);
    return new Set([...words.getClientRects()].map(({ top }) => Math.round(top))).size;
  });
  expect(lines).toBe(1);
  await expectTableFits(page, page.getByRole("table"), { to: 1180 });
});

// Its rows stood 4 px left of the search over them.
test("starts a phone's rows where the search over them starts", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await answer(page, { "GET /api/clients": json(LISTED) });
  await page.goto("/clients");
  const main = page.getByRole("main");
  const search = await main.getByRole("searchbox").boundingBox();
  const rohit = await main.getByRole("listitem").filter({ hasText: "Rohit Malhotra" }).boundingBox();
  if (search === null || rohit === null) throw new Error("the list is not drawn");
  expect(Math.abs(rohit.x - search.x)).toBeLessThanOrEqual(1);
});

test("opens the page of the row pressed anywhere, its heads in view as the list scrolls", async ({ page }) => {
  const many = Array.from({ length: 40 }, (_, nth) => ({
    ...ROHIT,
    id: `11111111-1111-4111-8111-1111111112${String(nth + 10)}`,
    name: `Rohit Malhotra ${String(nth + 1)}`,
  }));
  await answer(page, { "GET /api/clients": json({ ...LISTED, clients: many }) });
  await page.goto("/clients");
  const table = page.getByRole("region", { name: opsCopy.clients.title, exact: true }).getByRole("table");
  const last = table.getByRole("row").last();
  await last.scrollIntoViewIfNeeded();
  await expect(table.getByRole("columnheader", { name: words.stage })).toBeInViewport({ ratio: 1 });
  await last.getByText("Natural hair patch").click();
  await expect(page).toHaveURL(new RegExp(many.at(-1)?.id ?? ""));
});

test("ends a phone's row with the visit's day over its time, neither cut, down to the narrowest", async ({ page }) => {
  await page.clock.setFixedTime("2027-09-20T06:30:00.000Z");
  await answer(page, { "GET /api/clients": json(LISTED) });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/clients");
  const row = page.getByRole("main").getByRole("listitem").filter({ hasText: ROHIT.name });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await linesOf(row.getByText(/^Sat\s25\sSep/))).toEqual(["Sat 25 Sep,", "10:30 am"]);
    expect(await pageWidth(page)).toBe(width);
  }
});

test("says on a phone, in view, that a search failed, and asks the same words again", async ({ page }) => {
  const FIND = "POST /api/clients/find";
  const asked: unknown[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/clients/find")) asked.push(request.postDataJSON());
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await answer(page, { "GET /api/clients": json(LISTED), [FIND]: fails(503, "unavailable") });
  await page.goto("/clients");
  await page.getByRole("main").getByRole("searchbox").fill("suri");
  const panel = page.getByRole("region", { name: opsCopy.clients.title, exact: true });
  await expect(panel.getByRole("alert")).toBeInViewport({ ratio: 1 });
  await expect(panel.getByText(ROHIT.name)).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);
  await answer(page, { "GET /api/clients": json(LISTED), [FIND]: json({ clients: [], more: false }) });
  await panel.getByRole("button", { name: states.retry }).click();
  await expect(panel.getByText(opsCopy.clients.find.none("suri"))).toBeVisible();
  expect(asked).toEqual(Array.from({ length: 2 }, () => ({ text: "suri", clients_only: true })));
});

test("opens the whole list at an old address that asked for the fitted alone", async ({ page }) => {
  await answer(page, { "GET /api/clients": json(LISTED) });
  const asked = page.waitForRequest(listed);
  await page.goto("/clients?view=fitted&source=meta_ads");
  expect(new URL((await asked).url()).search).toBe("?source=meta_ads");
  await expect(page.getByRole("radiogroup", { name: words.view }).getByRole("radio", { name: /^All/ })).toBeChecked();
});

/** Those who wear another brand's hair patch: a service past due, the next one booked, and one little is known of. */
const wearer = (nth: number, name: string, over: object, patch: object) => ({
  ...{ ...KABIR, stage: "active" as const, id: `11111111-1111-4111-8111-${String(nth).padStart(12, "0")}` },
  ...{ name, mobile: `+9198100044${String(nth)}`, city: "Delhi", ...over },
  own_patch: {
    ...{ brand: "Quillon Hair", kind: "silk" as const, ends_month: "2027-02", added_at: "2026-10-18T06:00:00.000Z" },
    ...{ added_from: "booking" as const, added_by: null, services_done: 1 },
    ...{ last_service_on: "2026-11-08", next_service_on: "2026-12-08", ...patch },
  },
});
const WEARERS = {
  ...LISTED,
  ...{ counts: { all: 3, booked: 1, nothing_booked: 2, needs: 1 }, next_cursor: null },
  clients: [
    wearer(31, "Imran Qureshi", {}, {}),
    wearer(...([32, "Sameer Anand", { next_visit: "2026-12-23T05:00:00.000Z", city: "Gurgaon" }] as const), {
      brand: "Norvane",
      added_from: "demo",
      services_done: 3,
      last_service_on: "2026-11-23",
    }),
    wearer(...([33, "Dhruv Nair", { city: "Noida" }] as const), {
      brand: null,
      kind: "not_known",
      ends_month: null,
      added_from: "console",
      added_by: "pooja@maneman.test",
    }),
  ],
} satisfies OpsReply<"/api/clients">;

const openWearers = async (page: Page) => {
  await page.clock.setFixedTime("2026-12-15T06:30:00.000Z");
  await answer(page, {
    "GET /api/clients": (route) =>
      json(new URL(route.request().url()).searchParams.get("hair_patch") === "own" ? WEARERS : LISTED)(route),
  });
};

test("narrows to those who wear another brand's hair patch, in columns of their own", async ({ page }) => {
  await openWearers(page);
  await page.goto("/clients");
  await page.getByLabel(own.patch, { exact: true }).selectOption({ label: own.own });
  await expect(page).toHaveURL(/hair_patch=own/);
  const table = page.getByRole("region", { name: opsCopy.clients.title, exact: true }).getByRole("table");
  const row = (name: string) => table.getByRole("row").filter({ hasText: name });
  await expect(table.getByRole("columnheader")).toHaveText([
    ...[words.name, words.city, own.patch, own.added, own.servicesDone, own.lastService, own.nextDue, words.stage],
  ]);
  for (const told of ["Quillon Hair", own.addedFrom.booking, "8 Nov", "Tue 8 Dec"])
    await expect(row("Imran Qureshi")).toContainText(told);
  await expect(row("Sameer Anand")).toContainText("Wed 23 Dec");
  await expect(row("Sameer Anand")).toContainText(own.booked);
  await expect(row("Dhruv Nair")).toContainText(own.brandNotKnown);
  await expect(row("Dhruv Nair")).toContainText("Pooja");
  expect(await axeViolations(page)).toEqual([]);
  await expectTableFits(page, table);

  // Narrower, the day and where it was recorded share a line beneath the patch.
  await page.setViewportSize({ width: 1024, height: 800 });
  await expect(row("Imran Qureshi")).toContainText(own.addedThen.booking);
});

test("says none match, not that there are no clients yet, where nobody wears another brand's", async ({ page }) => {
  const nobody = { ...WEARERS, clients: [], counts: { all: 0, booked: 0, nothing_booked: 0, needs: 0 } };
  await answer(page, { "GET /api/clients": json(nobody) });
  await page.goto("/clients?hair_patch=own");
  await expect(page.getByText(words.none, { exact: true })).toBeVisible();
  await page.goto("/clients");
  await expect(page.getByText(words.noneYet, { exact: true })).toBeVisible();
});

test("lists them on a phone by whose hair patch it is and when they are due", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWearers(page);
  await page.goto("/clients?hair_patch=own");
  const row = (name: string) => page.getByRole("main").getByRole("listitem").filter({ hasText: name });
  await expect(row("Imran Qureshi")).toContainText("Due Tue 8 Dec");
  await expect(row("Sameer Anand")).toContainText("Norvane");
  await expect(row("Sameer Anand")).not.toContainText(own.due("").trim());
  expect(await pageWidth(page)).toBe(390);
});
