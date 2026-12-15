// A lead's Follow-up tab (docs/decisions/0413-leads-for-growth.md), the first of their page until they are fitted: where
// they stand, what has passed between us, and the way to log a contact, mark them lost, reopen them or hand them on.

import type { Page } from "@playwright/test";
import { clients, states } from "../../apps/ops/src/content.ts";
import { leads as copy } from "../../apps/ops/src/content/leads.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { openClient, READ_RECORD, RECORD_PATH } from "./clients-fixtures.ts";
import { changedBy, empty, fails, json, RECORD, type Answers } from "./fixtures.ts";
import { chats, LEAD } from "./fixtures/chats.ts";
import { CLIENT, NEW_RECORD } from "./fixtures/clients.ts";
import { GAURAV, KARAN, leadRecord, LEADS_READ_AT } from "./fixtures/leads.ts";
import { holding, signedInLocally } from "./fixtures/whoami.ts";

const READ_LEAD = "GET /api/leads/{id}";
const PATH = `/clients/${CLIENT.id}/follow-up`;

/** The lead, at their page's own ID and name. */
const here = <Lead extends typeof KARAN>(lead: Lead): Lead => ({ ...lead, ...CLIENT });
const OPEN = leadRecord(here(KARAN));
const LOST_FOR = { reason: "price", label: "The price", objection: null, at: "2026-12-12T07:00:00.000Z" };
const LOST = leadRecord(here(GAURAV), {
  log: [
    {
      ...{ id: "6", at: "2026-12-12T07:00:00.000Z", kind: "lost", by: "neha@maneman.test" },
      ...{
        text: "Waiting for my bonus in March",
        wrote_on: null,
        way: null,
        outcome: null,
        source: null,
        channel: null,
        campaign: null,
      },
    },
    ...OPEN.log,
  ],
});

async function openLead(page: Page, over: Answers = {}): Promise<void> {
  await page.clock.setFixedTime(LEADS_READ_AT);
  await openClient(page, PATH, {
    "GET /api/whoami": signedInLocally(["Gurgaon", "Delhi"]),
    [READ_RECORD]: json(NEW_RECORD),
    [READ_LEAD]: json(OPEN),
    ...over,
  });
}

const standing = (page: Page) => page.getByRole("region", { name: copy.page.title, exact: true });
const contacts = (page: Page) => page.getByRole("region", { name: copy.page.contacts, exact: true });
const act = (page: Page, name: string) => standing(page).getByRole("button", { name, exact: true });

test("opens on where they stand and all that has passed, the newest first", async ({ page }) => {
  await openLead(page);
  for (const words of ["Trying to reach", "Meta Ads · Gurgaon hair patch", "Today, 11 am", "Neha"])
    await expect(standing(page)).toContainText(words);
  const lines = contacts(page).getByRole("listitem");
  await expect(lines).toHaveCount(OPEN.log.length + 1);
  await expect(lines.nth(0)).toContainText(copy.page.toCome("Neha", null));
  await expect(lines.nth(1)).toContainText("Yesterday, 6:10 pm");
  await expect(lines.nth(2)).toContainText("Rings out. Try after 6 pm.");
  await expect(lines.nth(3)).toContainText(copy.page.replied.whatsapp);
  await expect(lines.last()).toContainText(copy.page.reached.form);
  // Opening the page takes the keyboard nowhere, so no button's name stands over it.
  await expect(act(page, copy.log.open)).not.toBeFocused();
  expect(await axeViolations(page)).toEqual([]);
});

test("is a lead’s alone: a client’s page has no such tab", async ({ page }) => {
  await openLead(page, { [READ_RECORD]: json(RECORD), [READ_LEAD]: fails(404, "not_found") });
  const tabs = page.getByRole("navigation", { name: CLIENT.name });
  await expect(tabs.getByRole("link", { name: /^Visits/ })).toBeVisible();
  await expect(tabs.getByRole("link", { name: copy.page.title })).toHaveCount(0);
});

test("marks them lost without a contact, the page then says why, and reopens them", async ({ page }) => {
  const lost = changedBy(OPEN, LOST, empty());
  let read = lost.read;
  await openLead(page, {
    [READ_LEAD]: (route) => read(route),
    [`POST ${RECORD_PATH}/lost`]: lost.write,
  });
  await act(page, copy.lost.open).click();
  const form = page.getByRole("dialog", { name: copy.lost.title(CLIENT.name) });
  await expect(form.getByRole("button", { name: copy.lost.save, exact: true })).toBeDisabled();
  await form.getByLabel(copy.lost.reason).selectOption("price");
  await form.getByLabel(copy.lost.objection).fill("Waiting for my bonus in March");
  await form.getByLabel(copy.lost.again).fill("2027-03-15");
  expect(await axeViolations(page)).toEqual([]);
  const sent = page.waitForRequest((request) => request.url().endsWith("/lost"));
  await form.getByRole("button", { name: copy.lost.save, exact: true }).click();
  expect((await sent).postDataJSON()).toEqual({
    lost_reason: "price",
    lost_objection: "Waiting for my bonus in March",
    try_on: "2027-03-15",
  });
  await expect(page.getByText(copy.lost.saved)).toBeVisible();
  for (const words of ["The price", "Sat 12 Dec", "Mon 15 Mar"]) await expect(standing(page)).toContainText(words);
  await expect(contacts(page).getByRole("listitem").first()).toContainText(copy.page.lost("The price"));
  // The button pressed has gone with the step it was for.
  const reopen = act(page, copy.lost.reopenLabel(CLIENT.name));
  await expect(reopen).toBeFocused();
  read = json(OPEN);
  await reopen.click();
  await expect(page.getByText(copy.lost.reopened)).toBeVisible();
  await expect(act(page, copy.log.open)).toBeVisible();
});

test("gives the keyboard back to the button whose form was closed", async ({ page }) => {
  await openLead(page);
  for (const name of [copy.lost.open, copy.log.open]) {
    await act(page, name).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(act(page, name)).toBeFocused();
  }
});

test("says they asked us not to contact them, lost or open again", async ({ page }) => {
  const never = { ...here(GAURAV), no_contact: true, lost: { ...LOST_FOR, try_on: null } };
  await openLead(page, { [READ_LEAD]: json({ ...LOST, lead: never }) });
  await expect(standing(page)).toContainText(copy.askedNot);
  await expect(contacts(page).getByRole("listitem").first()).toContainText(copy.neverContact);
  await page.unrouteAll();
  await openLead(page, { [READ_LEAD]: json(leadRecord({ ...here(KARAN), next: null, no_contact: true })) });
  await expect(standing(page)).toContainText(copy.neverContact);
  await expect(standing(page)).not.toContainText(copy.page.noFollowUp);
  expect(await axeViolations(page)).toEqual([]);
});

// The box stands ticked for whoever asked before: sent again, a STOP of theirs became staff's own note, which nothing ends.
test("sends nothing of an ask made before, its box ticked and shut", async ({ page }) => {
  const asked = leadRecord({ ...here(KARAN), next: null, no_contact: true });
  await openLead(page, { [READ_LEAD]: json(asked), [`POST ${RECORD_PATH}/lost`]: empty() });
  await act(page, copy.lost.open).click();
  const form = page.getByRole("dialog", { name: copy.lost.title(CLIENT.name) });
  await expect(form.getByLabel(copy.lost.never)).toBeChecked();
  await expect(form.getByLabel(copy.lost.never)).toBeDisabled();
  await form.getByLabel(copy.lost.reason).selectOption("price");
  const sent = page.waitForRequest((request) => request.url().endsWith("/lost"));
  await form.getByRole("button", { name: copy.lost.save, exact: true }).click();
  expect((await sent).postDataJSON()).toEqual({ lost_reason: "price" });
});

test("says a contact was not logged where someone marked them lost first, and shows them lost", async ({ page }) => {
  let read = json(OPEN);
  await openLead(page, {
    [READ_LEAD]: (route) => read(route),
    "POST /api/leads/{id}/contacts": fails(409, "superseded"),
  });
  await act(page, copy.log.open).click();
  const form = page.getByRole("dialog", { name: copy.log.title(CLIENT.name) });
  await form.getByRole("radio", { name: copy.log.outcomes.later, exact: true }).click();
  read = json(LOST);
  await form.getByRole("button", { name: copy.log.save, exact: true }).click();
  await expect(page.getByText(copy.log.errors.superseded).first()).toBeVisible();
  await expect(standing(page)).toContainText("The price");
});

test("heads their page with who answers them: their owner in Growth, or Care until they have one", async ({ page }) => {
  const theirs = {
    ...LEAD,
    person: { id: CLIENT.id, name: CLIENT.name },
    care_person: "neha@maneman.test",
    care_name: "Neha",
  };
  for (const [lead, says] of [
    [true, clients.head.owner("Neha")],
    [false, clients.head.care("Neha")],
  ] as const) {
    await page.unrouteAll();
    await openLead(page, { "GET /api/conversations": json(chats([{ ...theirs, lead }])) });
    await expect(page.getByRole("main").getByText(says)).toBeVisible();
  }
});

test("is handed to another of Growth by whoever manages it, and by nobody else", async ({ page }) => {
  const hers = { ...here(KARAN), owner: "pooja@maneman.test" };
  const moved = changedBy(OPEN, leadRecord(hers), json(hers));
  await openLead(page, { [READ_LEAD]: moved.read, "POST /api/leads/{id}/owner": moved.write });
  await page.getByRole("button", { name: new RegExp(copy.columns.owner) }).click();
  const owner = page.getByRole("dialog", { name: copy.columns.owner });
  await owner.getByRole("combobox").selectOption({ label: "Pooja" });
  const sent = page.waitForRequest((request) => request.url().endsWith("/owner"));
  await owner.getByRole("button", { name: /^(Save|Update)/ }).click();
  expect((await sent).postDataJSON()).toEqual({ email: "pooja@maneman.test" });
  await expect(standing(page)).toContainText("Pooja");

  await page.unrouteAll();
  await openLead(page, { "GET /api/whoami": holding("care_agent") });
  await expect(standing(page)).toContainText("Neha");
  await expect(page.getByRole("button", { name: new RegExp(copy.columns.owner) })).toHaveCount(0);
});

test("lets Growth book a lead’s visit, and not a client’s", async ({ page }) => {
  await openLead(page, { "GET /api/whoami": holding("growth") });
  const book = page.getByRole("main").getByRole("button", { name: clients.visits.book.open, exact: true });
  await expect(book.first()).toBeVisible();
  await page.unrouteAll();
  await openClient(page, `/clients/${CLIENT.id}/visits`, { "GET /api/whoami": holding("growth") });
  await expect(page.getByRole("heading", { level: 1, name: CLIENT.name })).toBeVisible();
  await expect(book).toHaveCount(0);
});

test("says it could not be read, and reads it again", async ({ page }) => {
  let read = fails(500, "internal_error");
  await openLead(page, { [READ_LEAD]: (route) => read(route) });
  const again = standing(page).getByRole("button", { name: states.retry });
  await expect(again).toBeVisible();
  read = json(OPEN);
  await again.click();
  await expect(contacts(page)).toBeVisible();
});
