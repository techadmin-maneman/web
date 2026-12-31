// Leads (docs/decisions/0413-leads-for-growth.md): the list, the next to contact first, narrowed and searched; a contact
// logged with what it told us of them; one lost, and reopened.

import type { Locator, Page, Request } from "@playwright/test";
import { listFilters } from "../../apps/ops/src/content/client-city.ts";
import { currentPatch } from "../../apps/ops/src/content/current-patch.ts";
import { leads as copy } from "../../apps/ops/src/content/leads.ts";
import { ownPatchList as own } from "../../apps/ops/src/content/own-patch-list.ts";
import { phoneWords } from "../../apps/ops/src/lib/phone.ts";
import { DATES } from "../../packages/ui/date-words.ts";
import { daysButton } from "./period.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { answer, chooseCity, empty, fails, json, signedInLocally, type Answers } from "./fixtures.ts";
import {
  GAURAV,
  KARAN,
  LEADS_READ_AT,
  leadsFound,
  LOST_LEADS,
  NEW_LEAD,
  NO_LEADS,
  OPEN_LEADS,
  OWN_PATCH_LEADS,
  RAJAT,
  VIVEK,
} from "./fixtures/leads.ts";
import { linesOf } from "./lines-of.ts";
import { pageWidth } from "./page-width.ts";
import { expectTableFits } from "./table-fits.ts";
import { LIST_TOOLS, states, withoutRetry } from "../../packages/ui/words.ts";

const FIND = "POST /api/leads/find";
const LOG = "POST /api/leads/{id}/contacts";

const isFind = (request: Request) => new URL(request.url()).pathname === "/api/leads/find";

/** The page with the leads it lists, and what each read asked for. */
async function open(page: Page, over: Answers = {}, path = "/leads"): Promise<unknown[]> {
  const asked: unknown[] = [];
  page.on("request", (request) => {
    if (isFind(request)) asked.push(request.postDataJSON());
  });
  await page.clock.setFixedTime(LEADS_READ_AT);
  await answer(page, {
    "GET /api/whoami": signedInLocally(["Gurgaon", "Delhi"]),
    [FIND]: json(leadsFound(OPEN_LEADS)),
    ...over,
  });
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1, name: copy.title })).toBeVisible();
  return asked;
}

const list = (page: Page) => page.getByRole("region", { name: copy.title, exact: true });
const row = (page: Page, name: string) => list(page).getByRole("row").filter({ hasText: name });
const step = (page: Page, name: string) =>
  page.getByRole("radiogroup", { name: copy.view }).getByRole("radio", { name: new RegExp(`^${name}`) });
const logButton = (page: Page, name: string) => page.getByRole("button", { name: copy.log.title(name), exact: true });
const form = (page: Page, name: string) => page.getByRole("dialog", { name: copy.log.title(name) });
const happened = (page: Page, outcome: keyof typeof copy.log.outcomes) =>
  page.getByRole("radio", { name: copy.log.outcomes[outcome], exact: true });

test("lists the next to contact first, narrowed by step and filter, the address keeping both", async ({ page }) => {
  const asked = await open(page);
  await expect(list(page).getByRole("row")).toHaveCount(OPEN_LEADS.length + 1);
  for (const words of ["Meta Ads", "Gurgaon hair patch", "3 tries", "Call, no answer", "Today, 11:00 am", "Neha"])
    await expect(row(page, KARAN.name)).toContainText(words);
  await expect(row(page, VIVEK.name)).toContainText(copy.why.patch_ending);
  // One who gave no name goes by the number, and says what is not known yet.
  const nameless = row(page, phoneWords(NEW_LEAD.mobile));
  await expect(nameless).toContainText(copy.never);
  await expect(nameless).toContainText(copy.filters.patches.not_asked);
  await expect(page.getByText(copy.sub(6, 3))).toBeVisible();
  await expect(page.getByRole("search", { name: copy.find })).toBeVisible();
  await expect(page.getByRole("button", { name: new RegExp(`^${listFilters.joined}:? `) })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  await page.getByLabel(copy.filters.owner).selectOption({ label: "Pooja" });
  await page.getByLabel(copy.filters.followUp).selectOption("overdue");
  await step(page, copy.steps.trying).click();
  await expect.poll(() => asked.at(-1)).toEqual({ step: "trying", owner: "pooja@maneman.test", follow_up: "overdue" });
  // One lost has no follow-up to narrow by.
  await step(page, copy.steps.lost).click();
  await expect.poll(() => asked.at(-1)).toEqual({ step: "lost", owner: "pooja@maneman.test" });
  await expect(page.getByLabel(copy.filters.followUp)).toHaveCount(0);
  // The header's city narrows this list as it does every page.
  await chooseCity(page, "Delhi");
  await expect.poll(() => asked.at(-1)).toEqual({ step: "lost", owner: "pooja@maneman.test", city: "Delhi" });
  await expect(page.getByLabel(copy.filters.city, { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(step(page, copy.steps.lost)).toBeChecked();
  await expect(page.getByLabel(copy.filters.owner)).toHaveValue("pooja@maneman.test");
  // A lead opened and left again by Back, the list is as it was.
  await page.getByRole("link", { name: KARAN.name }).click();
  await expect(page).toHaveURL(new RegExp(`/clients/${KARAN.id}/timeline$`));
  await page.goBack();
  await expect(step(page, copy.steps.lost)).toBeChecked();
  await expect.poll(() => asked.at(-1)).toEqual({ step: "lost", owner: "pooja@maneman.test", city: "Delhi" });
});

// The filters' boxes have no room above them, their labels unseen; the calendar one opens shows its own.
test("keeps the calendar's labels clear of its boxes, opened from the filters", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: new RegExp(`^${listFilters.joined}:? `) }).click();
  const box = page.getByRole("group", { name: listFilters.joined }).getByLabel(DATES.from, { exact: true });
  await expect(box).toHaveCSS("margin-top", "6px");
});

// A phone opens the calendar in a sheet, whose own entry in the history took the address with it as it went.
test("keeps the days joined in a phone's address: a quick pick, and a day typed before Back closes the sheet", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const asked = await open(page);
  const filters = page.getByRole("dialog", { name: listFilters.open, exact: true });
  const sheet = page.getByRole("dialog", { name: listFilters.joined, exact: true });
  const openSheet = async () => {
    await page.getByRole("button", { name: new RegExp(`^${listFilters.open}`) }).click();
    await daysButton(filters, listFilters.joined).click();
    await expect(sheet).toBeVisible();
  };
  const joined = (from: string, to: string) => ({ joined_from: from, joined_to: to });
  const kept = async (days: Record<string, string>) => {
    await expect(sheet).toHaveCount(0);
    await expect.poll(() => Object.fromEntries(new URL(page.url()).searchParams)).toEqual(days);
    await page.reload();
    await expect.poll(() => asked.at(-1)).toEqual(days);
  };
  await openSheet();
  await sheet.getByRole("button", { name: DATES.presets.last7 }).click();
  await kept(joined("2026-12-08", "2026-12-14"));

  await openSheet();
  const from = sheet.getByLabel(DATES.from, { exact: true });
  await from.fill("10 Dec 2026");
  await from.press("Enter");
  await page.goBack();
  await kept(joined("2026-12-10", "2026-12-14"));
});

test("says the days joined on its filter, and takes them off by the filter's own cross", async ({ page }) => {
  const asked = await open(page);
  await page.getByRole("button", { name: new RegExp(`^${listFilters.joined}:? `) }).click();
  const panel = page.getByRole("dialog", { name: listFilters.joined });
  await panel.getByRole("button", { name: DATES.presets.last7 }).click();
  const joined = page.getByRole("button", { name: "Joined last 7 days", exact: true });
  await expect(joined).toBeVisible();
  await expect(page).toHaveURL(/joined_from=/);
  expect(asked.at(-1)).toHaveProperty("joined_from");
  await page.getByRole("button", { name: `${DATES.clear}: Joined last 7 days` }).click();
  await expect(page.getByText(listFilters.anyJoined, { exact: true })).toBeFocused();
  await expect(page).not.toHaveURL(/joined_from=/);
});

// The narrowest window that has two months, just past a phone's.
test("draws both months whole, and Done, in a narrow window", async ({ page }) => {
  await page.setViewportSize({ width: 601, height: 900 });
  await open(page);
  await page.getByRole("button", { name: new RegExp(`^${listFilters.joined}:? `) }).click();
  const panel = page.getByRole("dialog", { name: listFilters.joined });
  await expect(panel.getByRole("grid")).toHaveCount(2);
  for (const end of [panel.getByRole("grid").last(), panel.getByRole("button", { name: DATES.done })])
    await expect(end).toBeInViewport({ ratio: 0.99 });
});

test("searches every page by name or number, the words never in the address", async ({ page }) => {
  const asked = await open(page, { [FIND]: json(leadsFound(OPEN_LEADS, { next_cursor: "MQ" })) });
  await list(page).getByRole("button", { name: LIST_TOOLS.pages.next }).click();
  await expect.poll(() => asked.at(-1)).toEqual({ cursor: "MQ" });
  await page.getByRole("main").getByRole("searchbox", { name: copy.search }).fill("karan");
  await expect.poll(() => asked.at(-1)).toEqual({ text: "karan" });
  expect(page.url()).not.toContain("karan");
  await expect(list(page).getByRole("button", { name: LIST_TOOLS.pages.next })).toHaveCount(0);
});

test("says there are none yet, none open, and none that match", async ({ page }) => {
  await open(page, { [FIND]: json(NO_LEADS) });
  await expect(list(page).getByText(copy.noneYet)).toBeVisible();
  await page.unrouteAll();
  const lostAlone = { ...NO_LEADS, counts: { ...NO_LEADS.counts, lost: 3 } };
  await open(page, { [FIND]: json(lostAlone) });
  await expect(list(page).getByText(copy.noneOpen)).toBeVisible();
  await step(page, copy.steps.talking).click();
  await expect(list(page).getByText(copy.none)).toBeVisible();
});

test("keeps each table to its panel from a desk down to a tablet", async ({ page }) => {
  await open(page);
  await expectTableFits(page, list(page).getByRole("table"));
  await page.unrouteAll();
  await open(page, { [FIND]: json(leadsFound(LOST_LEADS)) }, "/leads?step=lost");
  await expectTableFits(page, list(page).getByRole("table"));
});

test("keeps the search on the steps' row, narrower, while there is room for a name", async ({ page }) => {
  await open(page);
  const find = page.getByRole("main").getByRole("searchbox", { name: copy.search });
  const centre = async (target: Locator) => {
    const box = await target.boundingBox();
    return (box?.y ?? 0) + (box?.height ?? 0) / 2;
  };
  for (const width of [1440, 1366, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect([width, Math.abs((await centre(find)) - (await centre(step(page, copy.steps.open)))) < 2]).toEqual([
      width,
      true,
    ]);
    expect((await find.boundingBox())?.width ?? 0).toBeGreaterThan(180);
  }
});

test("lists a phone's rows beneath the step chosen, the filters in a drawer that says they are on", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, { [FIND]: json(leadsFound(LOST_LEADS)) }, "/leads?step=lost");
  const gaurav = list(page).getByRole("listitem").filter({ hasText: GAURAV.name });
  await expect(gaurav).toContainText("Sat 12 Dec");
  // The steps run past the edge, and the one chosen is in sight.
  await expect(step(page, copy.steps.lost)).toBeInViewport({ ratio: 0.9 });
  expect(await pageWidth(page)).toBe(390);
  expect(await axeViolations(page)).toEqual([]);

  await page.getByRole("button", { name: listFilters.open, exact: true }).click();
  await expect(page.getByRole("dialog").getByText(listFilters.anyJoined, { exact: true })).toBeVisible();
  await page.getByLabel(copy.filters.patch).selectOption("wears");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: listFilters.on(1), exact: true })).toBeFocused();
});

test("logs a call unanswered, and offers to mark lost once ops’ number of tries is reached", async ({ page }) => {
  const sent: unknown[] = [];
  await open(page, {
    [LOG]: (route) => {
      sent.push(route.request().postDataJSON());
      return json({ ...KARAN, tries: 4 })(route);
    },
  });
  await logButton(page, KARAN.name).click();
  const contact = form(page, KARAN.name);
  const save = contact.getByRole("button", { name: copy.log.save, exact: true });
  // Nothing is picked for them: saved so, it goes to what happened and sends nothing.
  await save.click();
  await expect(happened(page, "spoke")).toBeFocused();
  expect(sent).toEqual([]);
  await happened(page, "later").click();
  await expect(contact.getByLabel(copy.lost.open)).toHaveCount(0);
  await happened(page, "no_answer").click();
  await expect(contact.getByText(copy.log.tried(3))).toBeVisible();
  await expect(contact.getByLabel(copy.lost.open)).toBeVisible();
  await contact.getByLabel(copy.log.note).fill("Rings out.");
  // A day with no time is half an answer.
  await contact.getByLabel(copy.log.time, { exact: true }).fill("");
  await save.click();
  await expect(contact.getByRole("alert")).toHaveText(copy.log.errors.time);
  await expect(contact.getByLabel(copy.log.time, { exact: true })).toHaveAttribute("aria-invalid", "true");
  await expect(contact.getByLabel(copy.log.followUp)).not.toHaveAttribute("aria-invalid", "true");
  expect(sent).toEqual([]);
  await contact.getByLabel(copy.log.time, { exact: true }).fill("18:30");
  // The times offered stand over Save until the box is left.
  await page.keyboard.press("Tab");
  expect(await axeViolations(page)).toEqual([]);
  await save.click();
  await expect(contact).toHaveCount(0);
  expect(sent).toEqual([
    { way: "call", outcome: "no_answer", note: "Rings out.", follow_up_at: "2026-12-15T13:00:00.000Z" },
  ]);
  await expect(page.getByText(copy.log.saved)).toBeVisible();
  await expect(logButton(page, KARAN.name)).toBeFocused();
});

test("asks one spoken to for their patch, until it is known", async ({ page }) => {
  const called = phoneWords(NEW_LEAD.mobile);
  await open(page, { [LOG]: json(NEW_LEAD) });
  await logButton(page, VIVEK.name).click();
  await happened(page, "spoke").click();
  await expect(form(page, VIVEK.name).getByText(copy.log.wears)).toHaveCount(0);
  await page.keyboard.press("Escape");

  await logButton(page, called).click();
  const contact = form(page, called);
  await contact.getByText(copy.log.ways.whatsapp, { exact: true }).click();
  await happened(page, "spoke").click();
  await contact.getByRole("radio", { name: copy.log.yes }).click();
  await contact.getByRole("button", { name: copy.log.save, exact: true }).click();
  // That they wear one, and nothing of which, is not saved as though it were never said.
  await expect(contact.getByRole("alert")).toHaveText(currentPatch.errors.kind);
  await contact.getByLabel(currentPatch.kind).selectOption("french_lace");
  await contact.getByLabel(currentPatch.fitted).fill("2026-10");
  await contact.getByLabel(currentPatch.brand).fill("Norvane");
  await expect(contact).toContainText(currentPatch.endsIn("Apr 2027"));
  await contact.getByLabel(copy.log.followUp).fill("");
  await contact.getByLabel(copy.log.time, { exact: true }).fill("");
  const sent = page.waitForRequest((request) => request.url().endsWith("/contacts"));
  await contact.getByRole("button", { name: copy.log.save, exact: true }).click();
  expect((await sent).postDataJSON()).toEqual({
    way: "whatsapp",
    outcome: "spoke",
    patch: { brand: "Norvane", kind: "french_lace", fitted_month: "2026-10", last_service_date: null },
  });
});

test("asks why of one not interested, and marks the box the API refuses", async ({ page }) => {
  await open(page, { [LOG]: fails(400, "invalid_request", ["lost.try_on"]) });
  await logButton(page, KARAN.name).click();
  const contact = form(page, KARAN.name);
  const save = contact.getByRole("button", { name: copy.log.save, exact: true });
  await happened(page, "not_interested").click();
  await expect(contact.getByLabel(copy.log.followUp)).toHaveCount(0);
  await save.click();
  await expect(contact.getByLabel(copy.lost.reason)).toBeFocused();
  await expect(contact.getByLabel(copy.lost.reason)).toHaveAttribute("aria-invalid", "true");
  await contact.getByLabel(copy.lost.reason).selectOption("price");
  await contact.getByLabel(copy.lost.objection).fill("Waiting for my bonus");
  await contact.getByLabel(copy.lost.again).fill("2027-03-15");
  await contact.getByLabel(copy.lost.again).press("Tab");
  const sent = page.waitForRequest((request) => request.url().endsWith("/contacts"));
  await save.click();
  expect((await sent).postDataJSON()).toEqual({
    way: "call",
    outcome: "not_interested",
    lost: { reason: "price", objection: "Waiting for my bonus", try_on: "2027-03-15" },
  });
  await expect(contact.getByRole("alert")).toHaveText(copy.lost.errors.try_on);
  // One who asked to be left alone is not tried again.
  await contact.getByLabel(copy.lost.never).check();
  await expect(contact.getByLabel(copy.lost.again)).toBeDisabled();
  // A wrong number says why by itself.
  await happened(page, "wrong").click();
  await expect(contact.getByLabel(copy.lost.reason)).toHaveValue("wrong_number");
  await expect(contact.getByLabel(copy.lost.objection)).toHaveCount(0);
  await expect(save).toBeEnabled();
});

test("reopens one lost, and says why one could not be", async ({ page }) => {
  let now = LOST_LEADS;
  let taken = false;
  await open(
    page,
    {
      [FIND]: (route) => json(leadsFound(now))(route),
      "POST /api/clients/{id}/lost": (route) => {
        if (!taken) return fails(503, "unavailable")(route);
        now = LOST_LEADS.filter(({ id }) => id !== GAURAV.id);
        return empty()(route);
      },
    },
    "/leads?step=lost",
  );
  await expect(row(page, GAURAV.name)).toContainText("Waiting for my bonus in March");
  await expect(row(page, GAURAV.name)).toContainText("Mon 15 Mar");
  expect(await axeViolations(page)).toEqual([]);
  const reopen = row(page, GAURAV.name).getByRole("button", { name: copy.lost.reopenLabel(GAURAV.name) });
  await reopen.click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: withoutRetry(`${GAURAV.name}: ${copy.lost.errors.unknown}`, states.retry) }),
  ).toBeVisible();
  taken = true;
  await reopen.click();
  await expect(page.getByText(copy.lost.reopened)).toBeVisible();
  await expect(row(page, GAURAV.name)).toHaveCount(0);
  await expect(list(page).getByRole("heading", { name: copy.title })).toBeFocused();
});

test("says nobody has a lead yet in the Owner column, in every open step and of those who wear another brand's", async ({
  page,
}) => {
  const owners = ["Neha", copy.page.owner.none];
  const column = list(page).locator(`td[data-label="${copy.columns.owner}"]`);
  await open(page, { [FIND]: json(leadsFound([KARAN, { ...VIVEK, owner: null }])) });
  for (const each of ["open", "new", "trying", "talking", "booked", "deciding"] as const) {
    await step(page, copy.steps[each]).click();
    await expect(step(page, copy.steps[each])).toBeChecked();
    await expect(column).toHaveText(owners);
  }
  await page.unrouteAll();
  const worn = OWN_PATCH_LEADS.slice(0, 2).map((lead, nth) => ({ ...lead, owner: nth === 0 ? KARAN.owner : null }));
  await open(page, { [FIND]: json(leadsFound(worn)) }, "/leads?patch=wears");
  await expect(column).toHaveText(owners);
});

test("keeps that nobody has a lead yet on one line, beside the longest name", async ({ page }) => {
  const name = "Balasubramaniam Venkataraghavan";
  await open(page, { [FIND]: json(leadsFound([{ ...KARAN, name, owner: null }, ...OPEN_LEADS])) });
  const none = row(page, name).locator(`td[data-label="${copy.columns.owner}"]`);
  await expect(none).toHaveText(copy.page.owner.none);
  expect(await linesOf(none)).toEqual([copy.page.owner.none]);
});

test("opens the page of the row pressed anywhere but its button, its heads in view as the list scrolls", async ({
  page,
}) => {
  const many = Array.from({ length: 40 }, (_, nth) => ({
    ...KARAN,
    id: `55000000-0000-4000-8000-0000000000${String(nth + 10)}`,
    name: `Karan Bhatia ${String(nth + 1)}`,
  }));
  await open(page, { [FIND]: json(leadsFound(many)) });
  const last = list(page).getByRole("row").last();
  await last.scrollIntoViewIfNeeded();
  await expect(list(page).getByRole("columnheader", { name: copy.columns.step })).toBeInViewport({ ratio: 1 });
  await last.getByRole("button").click();
  await expect(form(page, "Karan Bhatia 40")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/leads");
  await page.keyboard.press("Escape");
  await expect(form(page, "Karan Bhatia 40")).toHaveCount(0);
  await last.getByText("Call, no answer").last().click();
  await expect(page).toHaveURL(new RegExp(many.at(-1)?.id ?? ""));
});

test("ends a phone's row with the day over the time, neither cut, down to the narrowest", async ({ page }) => {
  const nextYear = { ...VIVEK, next: { at: "2027-03-15T05:30:00.000Z", why: "follow_up", late: false } } as const;
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, { [FIND]: json(leadsFound([KARAN, nextYear])) });
  const end = (name: string, day: RegExp) => list(page).getByRole("listitem").filter({ hasText: name }).getByText(day);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await linesOf(end(KARAN.name, /^Today,/))).toEqual(["Today,", "11:00 am"]);
    expect(await linesOf(end(VIVEK.name, /^Mon\s15\sMar/))).toEqual(["Mon 15 Mar 2027,", "11:00 am"]);
    expect(await pageWidth(page)).toBe(width);
  }
});

test("gives those who wear another brand's hair patch their last service and next due", async ({ page }) => {
  await open(page, { [FIND]: json(leadsFound(OWN_PATCH_LEADS)) }, "/leads?patch=wears");
  const heads = list(page).getByRole("columnheader");
  for (const head of [own.patch, own.lastService, own.nextDue])
    await expect(heads.filter({ hasText: head })).toHaveCount(1);
  await expect(heads.filter({ hasText: copy.columns.source })).toHaveCount(0);
  for (const told of ["Marrowby Hair", "30 Oct", "Sun 29 Nov"]) await expect(row(page, KARAN.name)).toContainText(told);
  await expect(row(page, VIVEK.name)).toContainText("Active, replace due Jan 2027");
  await expect(row(page, RAJAT.name)).toContainText(own.brandNotKnown);
  await expect(row(page, RAJAT.name)).toContainText(copy.booked.service);
  expect(await axeViolations(page)).toEqual([]);
  await expectTableFits(page, list(page).getByRole("table"));

  await page.setViewportSize({ width: 390, height: 844 });
  const karan = list(page).getByRole("listitem").filter({ hasText: KARAN.name });
  await expect(karan).toContainText("Service due Sun 29 Nov");
  expect(await pageWidth(page)).toBe(390);
});

test("marks a service past due on a phone too, though the next contact is still to come", async ({ page }) => {
  const next = { at: "2026-12-16T12:20:00.000Z", why: "new", late: false } as const;
  const overdue = { ...KARAN, ...OWN_PATCH_LEADS[0], next };
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, { [FIND]: json(leadsFound([overdue, VIVEK])) }, "/leads?patch=wears");
  const said = (name: string) =>
    list(page)
      .getByRole("listitem")
      .filter({ hasText: name })
      .getByText(/^Service due/);
  const red = await said(KARAN.name).evaluate((words) => getComputedStyle(words).color);
  const muted = await list(page)
    .getByRole("listitem")
    .filter({ hasText: VIVEK.name })
    .getByText(/Service due/)
    .evaluate((words) => getComputedStyle(words).color);
  expect(red).not.toBe(muted);
  expect(await axeViolations(page)).toEqual([]);
});
