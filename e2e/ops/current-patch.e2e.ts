// The hair patch a client wears (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md): the first card at the
// right of their page, theirs recorded and changed from it until we have fitted them, the Hair patches tab, and the call
// two weeks before theirs ends, on Tasks.

import { PATCH_NAMES } from "../../src/config/patch-kinds.ts";
import type { Page } from "@playwright/test";
import { clients, tasks } from "../../apps/ops/src/content.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { currentPatch as copy } from "../../apps/ops/src/content/current-patch.ts";
import { serviceEvery } from "../../apps/ops/src/content/service-every.ts";
import { axeViolations } from "../a11y.ts";
import { DATES } from "../../packages/ui/date-words.ts";
import { ownPatchList } from "../../apps/ops/src/content/own-patch-list.ts";
import { expect, test } from "../support.ts";
import { openClient, READ_RECORD, RECORD_PATH } from "./clients-fixtures.ts";
import { changedBy, CLIENT, fails, json, RECORD, type Answers, type Call, type OpsReply } from "./fixtures.ts";
import { NEW_RECORD, PIECES } from "./fixtures/clients.ts";
import { allBut, signedInLocally } from "./fixtures/whoami.ts";
import { expectNoPanel } from "./panel-leaving.ts";
import { CLOSABLE, detail, open, row } from "./tasks-fixtures.ts";

const SAVE = `POST ${RECORD_PATH}/current-patch` as const satisfies Call;

type Current = NonNullable<OpsReply<"/api/clients/{id}/current-patch", "post">>;
/** What the drawer sends of it. */
const SAID = {
  brand: "Norvane",
  kind: "french_lace",
  fitted_month: "2027-09",
  last_service_date: "2027-09-05",
} as const;
const WORN = {
  patch: { ...SAID, ends_month: "2028-03" },
  calls_stopped: false,
  no_contact: false,
  call_on: "2028-02-02",
  months_worn: NEW_RECORD.current_patch.months_worn,
  last_service_on: "2027-09-05",
  service_days: 30,
  next_service_on: "2027-10-05",
  welcome: null,
} satisfies Current;

const card = (page: Page) => page.getByRole("region", { name: copy.title, exact: true });
const drawer = (page: Page) => page.getByRole("dialog");
const mark = (page: Page) => card(page).getByRole("button", { name: copy.mark, exact: true });
const change = (page: Page) => card(page).getByRole("button", { name: copy.change, exact: true });
const save = (page: Page) => drawer(page).getByRole("button", { name: copy.save, exact: true });

/** The record of a client we have not fitted, whatever they are recorded to wear. */
const wearing = (current: Current | null) => ({ ...NEW_RECORD, current_patch: current });

/** Their page, on a day after those they are recorded to have worn it on, as none to come may be typed. */
async function openWearing(page: Page, current: Current | null, over: Answers = {}): Promise<void> {
  await page.clock.setFixedTime("2027-09-24T06:00:00.000Z");
  await openClient(page, `/clients/${CLIENT.id}/visits`, { [READ_RECORD]: json(wearing(current)), ...over });
}

/** Their page, where a save leaves them wearing `after`, the reads that follow it included. */
async function openToSave(page: Page, before: Current | null, after: Current): Promise<void> {
  const record = changedBy(wearing(before), wearing(after), json(after));
  await openWearing(page, before, { [READ_RECORD]: record.read, [SAVE]: record.write });
}

const fact = (page: Page, term: string) =>
  card(page).getByText(term, { exact: true }).locator("xpath=following-sibling::*[1]");

test("is the same card for one of ours, from its piece, with nothing to change but how often it is serviced", async ({
  page,
}) => {
  await openClient(page, `/clients/${CLIENT.id}/visits`);
  await expect(card(page)).toContainText(
    [
      ...[copy.title, copy.brand, copy.ours, copy.kind, PATCH_NAMES.mono, copy.fitted, "27 Jun 2027"],
      ...[copy.ends, "1 Mar 2028", copy.lastService, "22 Aug 2027", copy.nextService, "21 Sep 2027"],
    ].join(""),
  );
  await expect(card(page).getByRole("button")).toHaveAccessibleName(`${EDITING.change} ${serviceEvery.label}`);
  await expect(page.getByText(clients.ownHairPatch, { exact: true })).toHaveCount(0);
});

test("says so where a fit recorded no hair patch, and nothing has been serviced yet", async ({ page }) => {
  const none = { base: null, fitted_on: null, due_on: null, last_service_on: null, next_service_on: null };
  await openClient(page, `/clients/${CLIENT.id}/visits`, { [READ_RECORD]: json({ ...RECORD, our_patch: none }) });
  await expect(fact(page, copy.kind)).toHaveText(copy.notRecorded);
  await expect(fact(page, copy.lastService)).toHaveText(copy.noneYet);
});

test("names whoever wears another brand's by their name, and a client for it by their first service", async ({
  page,
}) => {
  const serviced = { ...wearing(WORN), stage: "fitted", is_lead: false } as const;
  await openClient(page, `/clients/${CLIENT.id}/visits`, { [READ_RECORD]: json(serviced) });
  await expect(page.getByText(clients.ownHairPatch, { exact: true })).toBeVisible();
  await expect(page.getByText(clients.serviced, { exact: true })).toBeVisible();
  await expect(page.getByRole("list", { name: clients.journey.label })).toContainText(clients.journey.serviced);
});

test("is listed with ours on the Hair patches tab, the newest first", async ({ page }) => {
  const theirs = [
    {
      ...{ id: "66000000-0000-4000-8000-000000000001", brand: "Norvane", kind: "french_lace" },
      ...{ fitted_month: "2026-05", ends_month: "2026-11", came_off: "2026-11-14" },
    },
    {
      ...{ id: "66000000-0000-4000-8000-000000000002", brand: null, kind: "not_known" },
      ...{ fitted_month: "2025-11", ends_month: null, came_off: "2026-05" },
    },
  ] as const satisfies OpsReply<"/api/clients/{id}/pieces">["theirs"];
  await openClient(page, `/clients/${CLIENT.id}/pieces`, {
    [`GET ${RECORD_PATH}/pieces`]: json({ ...PIECES, pieces: PIECES.pieces.slice(0, 1), theirs: [...theirs] }),
  });
  const rows = page.getByRole("group", { name: clients.pieces.title }).getByRole("row");
  await expect(rows.nth(1)).toContainText(`${copy.ours}MM-STD-4417-C`);
  await expect(rows.nth(1)).toContainText(PATCH_NAMES.mono);
  await expect(rows.nth(2)).toContainText("NorvaneActiveMay 2026");
  await expect(rows.nth(2)).toContainText("14 Nov 2026Replaced");
  await expect(rows.nth(3)).toContainText(ownPatchList.brandNotKnown);
  await expect(rows.nth(3)).toContainText("May 2026Replaced");
});

test("is marked from its card, what is due worked out, and says when Care call", async ({ page }) => {
  await openToSave(page, { ...NEW_RECORD.current_patch, welcome: "goes" }, WORN);
  await expect(card(page)).toContainText(copy.none);
  await mark(page).click();
  const marks = drawer(page).getByRole("button", { name: copy.mark, exact: true });
  // Nothing is picked for them, and someone marked wears one: pressed so, it goes to the kind.
  await marks.click();
  await expect(drawer(page).getByLabel(copy.kind)).toBeFocused();
  await expect(drawer(page).getByRole("option", { name: copy.kinds.none })).toHaveCount(0);
  await expect(drawer(page)).not.toContainText(copy.welcome.goes);
  await drawer(page).getByLabel(copy.brand).fill(" Norvane ");
  await drawer(page).getByLabel(copy.kind).selectOption("french_lace");
  await expect(drawer(page)).toContainText(copy.welcome.goes);
  const serviced = drawer(page).getByRole("combobox", { name: copy.lastService });
  await serviced.fill("2027-09-05");
  await serviced.blur();
  await expect(drawer(page).getByText(copy.serviceAlone("5 Oct 2027"), { exact: true })).toBeVisible();
  await serviced.fill("");
  const fitted = drawer(page).getByRole("combobox", { name: copy.fitted });
  await fitted.fill("2027-09");
  await fitted.blur();
  await expect(drawer(page)).toContainText(copy.endsIn("Mar 2028"));
  await serviced.fill("2027-09-05");
  await serviced.blur();
  await expect(drawer(page)).toContainText(copy.serviceOn("5 Oct 2027"));
  expect(await axeViolations(page)).toEqual([]);
  // Another type is worn another length.
  await drawer(page).getByLabel(copy.kind).selectOption("skin");
  await expect(drawer(page)).toContainText(copy.endsIn("Jan 2028"));
  await drawer(page).getByLabel(copy.kind).selectOption("french_lace");
  const sent = page.waitForRequest((request) => request.url().endsWith("/current-patch"));
  await marks.click();

  await expect(drawer(page)).toHaveCount(0);
  expect((await sent).postDataJSON()).toEqual({ ...SAID, calls_stopped: false });
  await expect(page.getByText(copy.welcomed)).toBeVisible();
  await expect(change(page)).toBeFocused();
  for (const line of [
    ...[`${copy.brand}Norvane`, `${copy.kind}Active`, `${copy.fitted}Sep 2027`, `${copy.ends}Mar 2028`],
    ...[`${copy.lastService}5 Sep 2027`, `${copy.nextService}5 Oct 2027`, `${copy.call}2 Feb 2028`],
  ])
    await expect(card(page)).toContainText(line);
  expect(await axeViolations(page)).toEqual([]);
});

test("says no welcome goes to one who hasn't agreed to messages, and nothing of it where none is due", async ({
  page,
}) => {
  await openToSave(page, { ...NEW_RECORD.current_patch, welcome: "no_consent" }, WORN);
  await mark(page).click();
  await drawer(page).getByLabel(copy.kind).selectOption("french_lace");
  await expect(drawer(page)).toContainText(copy.welcome.no_consent);
  await drawer(page).getByRole("button", { name: copy.mark, exact: true }).click();
  await expect(page.getByText(copy.saved)).toBeVisible();
  await change(page).click();
  await expect(drawer(page).getByLabel(copy.kind)).toHaveValue("french_lace");
  await expect(drawer(page)).not.toContainText(copy.welcome.no_consent);
});

// Typed before ends were worked out, it is theirs until the hair patch is changed.
test("keeps an end typed before, until its type or its month is changed", async ({ page }) => {
  await openWearing(page, { ...WORN, patch: { ...WORN.patch, ends_month: "2028-05" } });
  await change(page).click();
  await expect(drawer(page)).toContainText(copy.endsIn("May 2028"));
  await drawer(page).getByLabel(copy.kind).selectOption("silk");
  await expect(drawer(page)).toContainText(copy.endsIn("Mar 2028"));
  await drawer(page).getByLabel(copy.kind).selectOption("not_known");
  await expect(drawer(page)).not.toContainText(copy.ends);
});

// Words for no month leave the box holding none, which would be saved as no month at all.
test("asks for a month typed in part, and sends none of it", async ({ page }) => {
  let sent = 0;
  await openWearing(page, WORN, {
    [SAVE]: (route) => {
      sent += 1;
      return json(WORN)(route);
    },
  });
  await change(page).click();
  const fitted = drawer(page).getByRole("combobox", { name: copy.fitted });
  await fitted.fill("2027-");
  // Its calendar may stand over Save.
  await fitted.press("Escape");
  await save(page).click();
  await expect(fitted).toHaveAccessibleDescription(DATES.unreadMonth);
  await expect(fitted).toBeFocused();
  expect(sent).toBe(0);
  // One press saves a month just typed, though a line comes beneath as its box is left.
  await fitted.fill("2027-08");
  await fitted.press("Escape");
  await save(page).click();
  await expect(drawer(page)).toHaveCount(0);
  expect(sent).toBe(1);
});

test("says nothing of calls for someone who wears none", async ({ page }) => {
  const none = { brand: null, kind: "none", fitted_month: null, ends_month: null, last_service_date: null } as const;
  await openWearing(page, { ...WORN, patch: none, calls_stopped: true, call_on: null });
  await expect(card(page)).toContainText(`${copy.kind}${copy.kinds.none}`);
  await expect(card(page)).not.toContainText(copy.call);
});

test("stops the calls for someone who asks, and says so in the day's place", async ({ page }) => {
  await openToSave(page, WORN, { ...WORN, calls_stopped: true, call_on: null });
  await change(page).click();
  await drawer(page).getByRole("checkbox", { name: copy.stop }).check();
  await save(page).click();
  await expect(card(page)).toContainText(`${copy.call}${copy.stopped}`);
  await expect(card(page)).not.toContainText("2 Feb 2028");
});

test("holds the ask of someone who asked us not to contact them at all, which is not the patch’s to take back", async ({
  page,
}) => {
  const asked = { ...WORN, no_contact: true, call_on: null };
  await openToSave(page, asked, asked);
  await expect(card(page)).toContainText(`${copy.call}${copy.stopped}`);
  await change(page).click();
  const stop = drawer(page).getByRole("checkbox", { name: copy.stop });
  await expect(stop).toBeChecked();
  await expect(stop).toBeDisabled();
  const sent = page.waitForRequest((request) => request.url().endsWith("/current-patch"));
  await save(page).click();
  expect((await sent).postDataJSON()).toEqual({ ...SAID, calls_stopped: false });
});

test("says beside its box what could not be saved, and keeps what was picked", async ({ page }) => {
  await openWearing(page, WORN, { [SAVE]: fails(400, "invalid_request", ["last_service_date"]) });
  await change(page).click();
  const serviced = drawer(page).getByRole("combobox", { name: copy.lastService });
  await serviced.fill("2027-09-20");
  await serviced.press("Tab");
  await save(page).click();
  await expect(drawer(page).getByRole("alert")).toHaveText(copy.errors.last_service_date);
  await expect(serviced).toHaveAccessibleDescription(copy.errors.last_service_date);
  await expect(serviced).toHaveValue("Mon 20 Sep");
  expect(await axeViolations(page)).toEqual([]);
});

// Fitted, erased or merged while the drawer was open: the page is read again in place, with no such card, and its frame
// says why.
test("goes where they are ours by now, the page saying so above what it has", async ({ page }) => {
  const record = changedBy(wearing(WORN), wearing(null), fails(404, "not_found"));
  await openWearing(page, WORN, { [READ_RECORD]: record.read, [SAVE]: record.write });
  await change(page).click();
  await drawer(page).getByLabel(copy.kind).selectOption("silk");
  await save(page).click();
  await expectNoPanel(page);
  await expect(page.getByText(copy.errors.not_found)).toBeVisible();
  await expect(page.getByRole("region", { name: clients.glance.title })).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  expect(await axeViolations(page)).toEqual([]);
});

test("is read and not changed by someone who may only look", async ({ page }) => {
  await openWearing(page, WORN, { "GET /api/whoami": allBut((call) => call.endsWith("/current-patch")) });
  await expect(card(page)).toContainText("2 Feb 2028");
  await expect(change(page)).toHaveCount(0);
});

const DEV = { id: "22000000-0000-4000-8000-000000000021", name: "Dev Malhotra", mobile: "+919810000021" };

/** The Tasks board with one call to make. */
const toCall = (person: typeof DEV): OpsReply<"/api/tasks"> => ({
  ...{ overdue: 0, truncated: false, low_stock_places: 0, stock_to_send: 0, snoozed: [], lapsed: 0, staff: [] },
  groups: [
    {
      group: "patch_ending",
      count: 1,
      ...CLOSABLE,
      tasks: [
        {
          id: "96000000-0000-4000-8000-000000000021",
          person,
          facts: { group: "patch_ending", kind: "french_lace", ends_month: "2027-10" },
          detail: "french_lace 2027-10",
          since: "2027-09-21T18:30:00.000Z",
          due: "2027-09-23T18:30:00.000Z",
          owner: null,
        },
      ],
    },
  ],
});

// Their number went with a record merged or a number given up: a call to "released:…" was the row's one action. Taken
// already by a colleague, the page is read again, and took the keyboard from whoever had gone on to the search.
test("offers no call to a number that is theirs no longer, and is taken as any task is", async ({ page }) => {
  const board = toCall({ ...DEV, mobile: "released:22000000-0000-4000-8000-000000000021" });
  const { promise: held, resolve: letGo } = Promise.withResolvers<undefined>();
  const signedIn: Answers = {
    "GET /api/whoami": signedInLocally([]),
    "PUT /api/tasks/{group}/{id}/owner": async (route) => {
      await held;
      await fails(404, "not_found")(route);
    },
  };
  await open(page, { ...board, staff: ["ops@localhost"] }, undefined, signedIn);
  const call = row(page, DEV.name);
  await expect(call).toContainText("Active, replace due Oct 2027");
  await expect(call.getByRole("link", { name: /^Call/ })).toHaveCount(0);
  await call.getByRole("button", { name: new RegExp(`^${tasks.owner.take}`) }).click();
  const search = page.getByRole("banner").getByRole("combobox");
  await search.fill("Roh");
  letGo(undefined);
  await expect(page.getByText(tasks.owner.errors.not_found)).toBeVisible();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("Roh");
});

test("comes up on Tasks to be called about, and closes with what came of it", async ({ page }) => {
  let closed: unknown = null;
  await open(page, toCall(DEV), undefined, {
    "POST /api/tasks/{group}/{id}/close": (route) => {
      closed = { path: new URL(route.request().url()).pathname, body: route.request().postDataJSON() as unknown };
      return route.fulfill({ status: 204 });
    },
  });
  const call = row(page, DEV.name);
  await expect(call).toContainText(tasks.groups.patch_ending);
  await expect(call).toContainText("Active, replace due Oct 2027");
  // The row's one action is the call itself.
  const dial = { name: clients.callLabel(DEV.name, "+91 98100 00021"), exact: true };
  await expect(call.getByRole("link", dial)).toHaveAttribute("href", `tel:${DEV.mobile}`);
  expect(await axeViolations(page)).toEqual([]);
  const task = await detail(page, DEV.name);
  await expect(task.getByRole("link", dial)).toHaveAttribute("href", `tel:${DEV.mobile}`);
  expect(await axeViolations(page)).toEqual([]);
  await task.getByRole("button", { name: tasks.close.patchEnding.open }).click();
  await page.getByLabel(tasks.close.patchEnding.label).fill("Demo booked for Saturday.");
  await page.getByRole("button", { name: tasks.close.confirm, exact: true }).click();
  await expect
    .poll(() => closed)
    .toMatchObject({
      path: "/api/tasks/patch_ending/96000000-0000-4000-8000-000000000021/close",
      body: { reason: "Demo booked for Saturday." },
    });
});

test("comes up on Tasks once its service is past due, settled by the contact logged on their page", async ({
  page,
}) => {
  const [ending] = toCall(DEV).groups;
  const [task] = ending?.tasks ?? [];
  if (ending === undefined || task === undefined) throw new Error("No task to copy");
  const facts = { group: "patch_service_due", last_service_on: "2027-08-10", due_on: "2027-09-09" } as const;
  const due = { ...ending, group: facts.group, closable: false, tasks: [{ ...task, facts, detail: null }] };
  await open(page, { ...toCall(DEV), groups: [due] });
  const call = row(page, DEV.name);
  await expect(call).toContainText(tasks.groups.patch_service_due);
  await expect(call).toContainText("Last serviced Tue 10 Aug · due Thu 9 Sep");
  // The row's one step is their follow-up, where the contact is logged; the call is in the drawer.
  await expect(call.getByRole("link", { name: tasks.decide.patch_service_due })).toHaveAttribute(
    "href",
    new RegExp(`/clients/${DEV.id}.*follow-up`),
  );
  expect(await axeViolations(page)).toEqual([]);
  const opened = await detail(page, DEV.name);
  await expect(opened.getByRole("button", { name: tasks.close.patchEnding.open })).toHaveCount(0);
  const dial = { name: clients.callLabel(DEV.name, "+91 98100 00021"), exact: true };
  await expect(opened.getByRole("link", dial)).toHaveAttribute("href", `tel:${DEV.mobile}`);
});
