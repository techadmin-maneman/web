// Leads, Clients and Technicians, an entry each under People: a person is in Leads until their first fit is done and in
// Clients from then on, on one page either way, which stands under the list they are in.

import type { Page } from "@playwright/test";
import { clients, shell } from "../../apps/ops/src/content.ts";
import { phoneWords } from "../../apps/ops/src/lib/phone.ts";
import { expect, test } from "../support.ts";
import { FIND, FOUND, openClient, NOBODY_LISTED, READ_RECORD } from "./clients-fixtures.ts";
import { answer, json, signedInLocally, type Answers } from "./fixtures.ts";
import { CLIENT, NEW_RECORD, RECORD } from "./fixtures/clients.ts";
import { KARAN, LEADS_READ_AT, leadsFound, OPEN_LEADS } from "./fixtures/leads.ts";

const FIND_LEADS = "POST /api/leads/find";
const entry = (page: Page, name: string) =>
  page.getByRole("navigation", { name: shell.title }).getByRole("link", { name, exact: true });
const trail = (page: Page) => page.getByRole("navigation", { name: shell.crumbs });

/** The menu marks this entry and not the other. */
async function standsUnder(page: Page, list: "leads" | "clients"): Promise<void> {
  const other = list === "leads" ? "clients" : "leads";
  await expect(entry(page, shell.nav[list])).toHaveAttribute("aria-current", /^(page|true)$/);
  await expect(entry(page, shell.nav[other])).not.toHaveAttribute("aria-current", /.*/);
}

async function openLeads(page: Page, over: Answers = {}): Promise<void> {
  await page.clock.setFixedTime(LEADS_READ_AT);
  await answer(page, {
    "GET /api/whoami": signedInLocally(["Gurgaon", "Delhi"]),
    "GET /api/clients": json(NOBODY_LISTED),
    [FIND_LEADS]: json(leadsFound(OPEN_LEADS)),
    ...over,
  });
}

test("gives each list an entry of its own, with no pages beneath either", async ({ page }) => {
  await openLeads(page);
  await page.goto("/leads");
  await expect(page.getByRole("heading", { level: 1, name: shell.sections.leads })).toBeVisible();
  await standsUnder(page, "leads");
  await entry(page, shell.nav.clients).click();
  await expect(page.getByRole("heading", { level: 1, name: shell.sections.clients })).toBeVisible();
  await standsUnder(page, "clients");
  await expect(page.getByRole("main").getByRole("link", { name: shell.nav.leads, exact: true })).toHaveCount(0);
});

test("lists both on a phone's More", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLeads(page);
  await page.goto("/more");
  const people = page.getByRole("region", { name: shell.navGroups.people });
  await expect(people.getByRole("link")).toHaveText([shell.nav.leads, shell.nav.clients, shell.nav.technicians]);
});

test("marks Leads from the press on a lead to their page, before it is read and after", async ({ page }) => {
  const read = Promise.withResolvers<undefined>();
  await openLeads(page, {
    "GET /api/clients/{id}": async (route) => {
      await read.promise;
      return json({ ...NEW_RECORD, id: KARAN.id, name: KARAN.name })(route);
    },
  });
  await page.goto("/leads");
  await page.getByRole("link", { name: KARAN.name }).first().click();
  await expect(page).toHaveURL(new RegExp(`/clients/${KARAN.id}/timeline$`));
  await standsUnder(page, "leads");
  read.resolve(undefined);
  await expect(page.getByRole("heading", { level: 1, name: KARAN.name })).toBeVisible();
  await standsUnder(page, "leads");
  await expect(trail(page).getByRole("link", { name: shell.sections.leads })).toHaveAttribute("href", "/leads");
});

test("marks the list the person is in for a page opened by its address", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/visits`, { [READ_RECORD]: json(NEW_RECORD) });
  await standsUnder(page, "leads");
  await openClient(page, `/clients/${CLIENT.id}/visits`, { [READ_RECORD]: json(RECORD) });
  await standsUnder(page, "clients");
  await expect(trail(page).getByRole("link", { name: shell.sections.clients })).toHaveAttribute("href", "/clients");
});

test("opens Leads for an old address that asked Clients for the leads, narrowed as it was", async ({ page }) => {
  await openLeads(page);
  await page.goto("/clients?view=lead&source=meta_ads");
  await expect(page).toHaveURL(/\/leads\?source=meta_ads$/);
  await expect(page.getByRole("heading", { level: 1, name: shell.sections.leads })).toBeVisible();
  await standsUnder(page, "leads");
});

test("finds everyone from the header, and says whether each is a lead, a client or neither", async ({ page }) => {
  const found = [
    { ...FOUND, name: "Rohit Malhotra" },
    { ...FOUND, id: KARAN.id, name: "Rohit Bhatia", stage: "lead" as const, in_clients: false },
    { ...FOUND, id: "22000000-0000-4000-8000-000000000077", name: "", in_clients: false, not_a_client: true },
  ];
  await openLeads(page, { [FIND]: json({ clients: found, more: false }) });
  await page.goto("/leads");
  await page.getByRole("combobox", { name: shell.palette.label }).fill("rohit");
  const number = phoneWords(FOUND.mobile);
  const group = (name: string) => page.getByRole("group", { name, exact: true }).getByRole("option");
  await expect(group(shell.palette.clients)).toHaveText([`Rohit Malhotra${number}`]);
  await expect(group(shell.palette.leads)).toHaveText([`Rohit Bhatia${number}`]);
  await expect(group(shell.palette.neither)).toHaveText([number]);
});

test("offers among the recently opened the clients alone on Clients, and everyone in the header", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/visits`, { [READ_RECORD]: json(NEW_RECORD) });
  await expect(page.getByRole("heading", { level: 1, name: NEW_RECORD.name })).toBeVisible();
  await answer(page, { "GET /api/clients": json(NOBODY_LISTED) });
  await page.goto("/clients");
  await expect(page.getByRole("radiogroup", { name: clients.list.view })).toBeVisible();
  await expect(page.getByRole("region", { name: clients.find.recent })).toHaveCount(0);
  await page.getByRole("combobox", { name: shell.palette.label }).click();
  const leads = page.getByRole("group", { name: shell.palette.leads, exact: true });
  await expect(leads.getByRole("option")).toHaveText([NEW_RECORD.name]);
});
