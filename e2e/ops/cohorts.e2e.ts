// Growth › Cohorts and a client's use of the site and the app (ADR 0366), at a desk and on a phone: the people who
// reached us in the days chosen, by how far they got and where each stands (ADR 0391), and the PostHog cohorts beneath;
// a cohort opened beside the list to its people, each a way to their page and how they are reached, with a WhatsApp
// message to those of them chosen who take one and the list of those to call (ADR 0367); the client's page gives their
// cohorts and newest actions, a recording and their PostHog page opening beside it; and Care's panel beside their chat
// gives them under its own title.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { callsOf, lead, leadGroups, member, sendTo, standingOf, type SendAsked } from "./fixtures/cohorts.ts";
import { allBut } from "./fixtures/whoami.ts";
import { answer, CLIENT, fails, json, type Answer, type Answers, type OpsReply } from "./fixtures.ts";
import { clientRoutes, offItsWords, openClient } from "./clients-fixtures.ts";
import { chooseDays } from "./period.ts";
import { care } from "../../apps/ops/src/content/care.ts";
import { cohorts as copy } from "../../apps/ops/src/content/cohorts.ts";
import { shell } from "../../apps/ops/src/content/shell.ts";
import { siteUse } from "../../apps/ops/src/content/site-use.ts";
import { leadStages } from "../../apps/ops/src/content/lead-stages.ts";
import { leads as leadWords } from "../../apps/ops/src/content/leads.ts";
import { CLOSE, DISMISS, review } from "../../packages/ui/words.ts";
import { channelNamed } from "../../src/policy/channels.ts";
import { LEAD_GROUPS } from "../../src/policy/lead-groups.ts";
import { clientInvite } from "../../apps/ops/src/content/client-invite.ts";

/** Wednesday 20 January 2027, 11:30 am in India, so the last 30 days and the 30 before are both since steps were kept. */
const NOW = "2027-01-20T06:00:00.000Z";
const ASHA = "11111111-1111-4111-8111-111111111111";
const SYNCED = "2027-01-20T05:41:00.000Z";
const RECORDING = "https://eu.posthog.com/project/384810/replay/0193a7f0-0000-7000-8000-000000000001";
const PERSON = "https://eu.posthog.com/project/384810/person/0123456789abcdef0123456789abcdef";

const SAW_TIMES = "Saw the times, picked none";
const PAID_LATER = "Booked, never paid";

/** Three saw the times and picked none, one who did has booked, and one lives where we do not go. */
const LEADS = [
  lead({
    id: ASHA,
    name: "Asha Rao",
    mobile: "+919810000001",
    place: "Gurgaon",
    channel: "meta_ads",
    campaign: "Republic Day, everyday looks",
    joined_at: "2027-01-18T05:41:00.000Z",
    reach: "whatsapp",
  }),
  lead({
    id: "22222222-2222-4222-8222-222222222222",
    mobile: "+919810000002",
    status: "contacted",
    step: "trying",
    place: "Gurgaon",
    channel: "whatsapp",
    last: { kind: "contact", at: "2027-01-15T05:41:00.000Z", way: "call", outcome: "no_answer" },
    joined_at: "2027-01-14T05:41:00.000Z",
    reach: "call",
  }),
  lead({
    id: "33333333-3333-4333-8333-333333333333",
    name: "Meera Shah",
    mobile: "+919810000003",
    status: "dont_contact",
    place: "Delhi",
    channel: "organic_search",
    joined_at: "2027-01-11T05:41:00.000Z",
  }),
  lead({
    id: "44444444-4444-4444-8444-444444444444",
    name: "Kabir Sethi",
    mobile: "+919810000004",
    status: "booked",
    step: "booked",
    visit_type: "consultation",
    place: "Delhi",
    joined_at: "2027-01-10T05:41:00.000Z",
    reach: "whatsapp",
  }),
  lead({
    id: "55555555-5555-4555-8555-555555555555",
    name: "Dev Anand Pillai",
    mobile: "+919810000005",
    lead_group: "outside",
    place: "400050",
    joined_at: "2027-01-09T05:41:00.000Z",
    reach: "call",
  }),
];

const CLIENTS = [
  member({
    id: ASHA,
    name: "Asha Rao",
    mobile: "+919810000001",
    city: "Gurgaon",
    joined_at: "2027-01-18T05:41:00.000Z",
    reach: "whatsapp",
  }),
  member({
    id: "22222222-2222-4222-8222-222222222222",
    name: "Ravi Kumar",
    mobile: "+919810000002",
    stage: "consulted",
    joined_at: "2027-01-14T05:41:00.000Z",
    reach: "call",
  }),
  member({
    id: "33333333-3333-4333-8333-333333333333",
    name: "Meera Shah",
    mobile: "+919810000003",
    status: "dont_contact",
    city: "Pune",
    joined_at: "2027-01-11T05:41:00.000Z",
  }),
];

const MARKED = { id: 41, name: PAID_LATER, posthog_count: 14, synced_at: SYNCED };
const UNREAD = {
  id: 42,
  name: "Paid, never fitted",
  posthog_count: 3,
  our_count: 0,
  synced_at: null,
  members: 0,
  not_contacted: 0,
  been: 0,
  booked_or_paid: 0,
};

/** The page's answers as its people stand: a message sent changes where they do, and what is read after it. */
function standing({ leads = LEADS, clients = CLIENTS } = {}) {
  let [came, members]: [readonly (typeof leads)[number][], readonly (typeof clients)[number][]] = [leads, clients];
  /** Who had each message lately: Asha the app's, and whoever is sent one. */
  const had = {
    leads: new Map<string, readonly string[]>(),
    clients: new Map<string, readonly string[]>([["cohort_app_v1", [ASHA]]]),
  };
  const inCohort = (id: string) =>
    came.filter((each) => (id === "not_contacted" ? each.status === id : each.lead_group === id));
  const idIn: (...given: Parameters<Answer>) => string = (route) =>
    new URL(route.request().url()).pathname.split("/")[3] ?? "";
  const askedOf: (...given: Parameters<Answer>) => SendAsked = (route) => route.request().postDataJSON() as SendAsked;
  const routes = {
    "GET /api/lead-groups": (route) =>
      json(
        leadGroups(
          {
            times: { ...standingOf(inCohort("times")), before: { came: 3, booked: 1 } },
            outside: { ...standingOf(inCohort("outside")), before: { came: 0, booked: 0 } },
          },
          { from: "2026-11-22", to: "2026-12-21", stood_on: "2026-12-21", came: 3, booked: 1 },
        ) satisfies OpsReply<"/api/lead-groups">,
      )(route),
    "GET /api/lead-groups/{id}": (route) => json({ leads: inCohort(idIn(route)) })(route),
    "GET /api/lead-groups/{id}/calls": (route) => json(callsOf(inCohort(idIn(route)), ({ place }) => place))(route),
    "POST /api/lead-groups/{id}/sends": (route) => {
      const { reply, after } = sendTo(inCohort(idIn(route)), askedOf(route), had.leads, NOW);
      came = came.map((each) => after.find(({ id }) => id === each.id) ?? each);
      return json(reply)(route);
    },
    "GET /api/cohorts": (route) =>
      json({
        cohorts: [
          {
            ...MARKED,
            our_count: members.length,
            members: members.length,
            not_contacted: standingOf(members).not_contacted,
            been: 4,
            booked_or_paid: 1,
          },
          UNREAD,
        ],
      } satisfies OpsReply<"/api/cohorts">)(route),
    "GET /api/cohorts/{id}": (route) => json({ cohort: MARKED, members })(route),
    "GET /api/cohorts/{id}/calls": (route) => json(callsOf(members, ({ city }) => city))(route),
    // Asha takes the consultation's message; Ravi is to call.
    "POST /api/cohorts/{id}/sends": (route) => {
      const { reply, after } = sendTo(members, askedOf(route), had.clients, NOW);
      members = after;
      return json(reply)(route);
    },
  } satisfies Answers;
  return routes;
}

/** The Cohorts page, its answers those above but for the ones given. */
async function openPage(page: Page, given: Answers = {}, people?: Parameters<typeof standing>[0]) {
  await page.clock.setFixedTime(NOW);
  await answer(page, { ...standing(people), ...given });
  await page.goto("/cohorts");
  await expect(page.getByRole("region", { name: copy.leads.title })).toBeVisible();
}

const opens = (page: Page, name: string) => page.getByRole("button", { name: copy.open(name) });
const person = (drawer: Locator, name: string) => drawer.getByRole("link", { name });
const choice = (drawer: Locator, words: string) => drawer.getByRole("radio", { name: new RegExp(`^${words}`) });
const way = (drawer: Locator, words: string) => drawer.getByRole("button", { name: words, exact: true });
/** What the question about a cohort's message says and offers, above its two answers. */
const asking = (drawer: Locator) => drawer.locator("[data-question]");
/** One of its two answers, at the drawer's foot. */
const answerTo = (drawer: Locator, name: string) =>
  drawer.getByRole("group", { name: copy.send.question }).getByRole("button", { name });
const sendsConfirmed = (page: Page) =>
  page.waitForRequest((request) => request.url().endsWith("/sends") && (request.postDataJSON() as SendAsked).confirm);
const DAYS = { joined_from: "2026-12-22", joined_to: "2027-01-20" };

const USAGE = {
  measured: true,
  cohorts: [{ id: 41, name: PAID_LATER, joined_at: "2026-09-21T05:41:00.000Z" }],
  actions: [
    { name: "Entered a pincode", at: "2026-09-21T04:45:00.000Z", recording_url: RECORDING },
    { name: "Opened a city page", at: "2026-09-21T04:44:00.000Z", recording_url: null },
  ],
  person_url: PERSON,
} satisfies OpsReply<"/api/clients/{id}/usage">;

/** A chat with the client, and the Care team to move them to. */
const CHAT: OpsReply<"/api/conversations">["conversations"][number] = {
  id: "8c1d9f4b-5e6a-4b7c-9d8e-3f4a5b6c7d8e",
  person: { id: CLIENT.id, name: CLIENT.name },
  mobile: "+919810000001",
  state: "open",
  care_person: "asha@maneman.test",
  care_name: null,
  instagram: null,
  lead: false,
  covered_by: null,
  technician: null,
  last_message_at: "2026-09-21T05:12:00.000Z",
  priority: null,
  never_wrote: false,
  no_contact: false,
  second_number: false,
  not_a_client: null,
  last_line: "Can I move tomorrow’s visit to the evening?",
  last_message: null,
  waiting_since: "2026-09-21T05:12:00.000Z",
  reply_by: "2026-09-21T06:12:00.000Z",
};
const TEAM = {
  team: [
    {
      email: "asha@maneman.test",
      on_team: true,
      name: "Asha",
      clients: 12,
      weekly_off: [0],
      leave: [],
      off_today: false,
      covered_by: null,
      on_shift_since: "2026-09-21T03:30:00.000Z",
      day_off: false,
      open_chats: 1,
      alert_devices: 1,
    },
  ],
  me: "asha@maneman.test",
} satisfies OpsReply<"/api/care-team">;

for (const size of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  const at = `at ${String(size.width)}`;
  // A list is a table at a desk and rows on a phone.
  const row = (drawer: Locator, name: string) =>
    drawer.getByRole(size.width === 390 ? "listitem" : "row").filter({ hasText: name });

  test(`counts the people who reached us by where they stand, and opens those a figure counts, ${at}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await openPage(page);
    const notBooked = page.getByRole("region", { name: copy.leads.title });
    await expect(notBooked.getByRole("rowheader")).toHaveText([
      ...LEAD_GROUPS.map(({ name }) => name),
      copy.leads.total,
    ]);
    const main = page.getByRole("main");
    await expect(main.getByText(copy.leads.count(4))).toBeVisible();
    await expect(notBooked.getByRole("row").filter({ hasText: SAW_TIMES })).toContainText(copy.leads.before(1, 3));
    await expect(notBooked.getByText(copy.leads.daysBefore(30, "22 Nov to 21 Dec 2026", "21 Dec 2026"))).toBeVisible();
    const posthog = page.getByRole("region", { name: copy.title }).getByRole("row").filter({ hasText: PAID_LATER });
    await expect(posthog).toContainText(copy.differs(14, 3));
    await expect(posthog).toContainText(copy.since(1, 4));
    expect(await axeViolations(page)).toEqual([]);

    const drawer = page.getByRole("dialog");
    const figure = page.getByRole("button", { name: copy.openOn(copy.standing(1, "contacted"), SAW_TIMES) });
    await figure.click();
    await expect(choice(drawer, copy.statuses.contacted)).toBeChecked();
    await expect(person(drawer, "+91 98100 00002")).toBeVisible();
    await expect(person(drawer, "Asha Rao")).toHaveCount(0);
    await drawer.getByRole("button", { name: CLOSE }).click();

    await main.getByRole("button", { name: copy.standing(2, "not_contacted"), exact: true }).click();
    await expect(row(drawer, "Asha Rao")).toContainText(SAW_TIMES);
    await expect(row(drawer, "Dev Anand Pillai")).toContainText("Outside our area");
    expect(await axeViolations(page)).toEqual([]);
  });

  test(`counts both tables, and all a cohort opens, by the days chosen, ${at}`, async ({ page }) => {
    await page.setViewportSize(size);
    await openPage(page);
    const asked: string[] = [];
    page.on("request", (request) => {
      const { pathname, search } = new URL(request.url());
      if (/^\/api\/(?:lead-groups|cohorts)/.test(pathname)) asked.push(`${pathname}${search}`);
    });
    await chooseDays(page.getByRole("main"), { from: "14 Jan 2027" }, copy.joined);
    const week = "?joined_from=2027-01-14&joined_to=2027-01-20";
    await expect.poll(() => [...asked].sort()).toEqual([`/api/cohorts${week}`, `/api/lead-groups${week}`]);
    await opens(page, SAW_TIMES).click();
    await expect(page.getByRole("dialog")).toContainText(copy.sub(copy.leads.came(4), `${copy.joined} last 7 days`));
    expect(asked.at(-1)).toBe(`/api/lead-groups/times${week}`);
  });

  test(`keeps the choice of days where it is as the leads are read, and with none to count, ${at}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    const { promise: read, resolve: letGo } = Promise.withResolvers<undefined>();
    const { "GET /api/lead-groups": list } = standing();
    await openPage(page, {
      "GET /api/lead-groups": async (route) => {
        await read;
        // With no days chosen, as though no one had ever joined.
        await (new URL(route.request().url()).search === "" ? json(leadGroups()) : list)(route);
      },
    });
    const main = page.getByRole("main");
    const top = async (words: string) =>
      (await main.getByRole("button", { name: words, exact: true }).boundingBox())?.y;
    const stood = await top(`${copy.joined} last 30 days`);
    expect(stood).toBeGreaterThan(0);
    letGo(undefined);
    await expect(main.getByText(copy.leads.count(4))).toBeVisible();
    expect(await top(`${copy.joined} last 30 days`)).toBe(stood);
    await main.getByRole("button", { name: /^Clear: / }).click();
    await expect(main.getByText(copy.leads.count(4))).toHaveCount(0);
    expect(await top(`${copy.joined}: ${copy.anyDay}`)).toBe(stood);
  });

  test(`opens a cohort to its people, and messages and calls those its list shows, ${at}`, async ({ page }) => {
    await page.setViewportSize(size);
    await openPage(page);
    await opens(page, SAW_TIMES).click();
    const drawer = page.getByRole("dialog");
    await expect(drawer.getByRole("heading", { name: SAW_TIMES })).toBeVisible();
    await expect(person(drawer, "Asha Rao")).toHaveAttribute("href", `/clients/${ASHA}/timeline`);
    const asha = row(drawer, "Asha Rao");
    await expect(asha).toContainText(copy.statuses.not_contacted);
    await expect(asha).toContainText(channelNamed("meta_ads"));
    await expect(asha).toContainText("Republic Day, everyday looks");
    await expect(asha).toContainText(copy.people.reach.whatsapp);
    // Someone who has given no name goes by their number; who has booked is under All.
    await expect(row(drawer, "+91 98100 00002")).toContainText("Call, no answer");
    await expect(person(drawer, "Kabir Sethi")).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
    await choice(drawer, copy.people.all).click();
    await expect(row(drawer, "Kabir Sethi")).toContainText(leadWords.booked.consultation);
    await choice(drawer, copy.people.notBooked).click();

    // Narrowed to one, the message and the call list are for that one; the people come back as they were narrowed.
    await drawer.getByRole("combobox", { name: copy.people.source }).selectOption(channelNamed("meta_ads"));
    await expect(person(drawer, "+91 98100 00002")).toHaveCount(0);
    const message = way(drawer, copy.send.open);
    await message.click();
    const check = asking(drawer);
    await expect(answerTo(drawer, DISMISS.cancel)).toBeFocused();
    await expect(drawer).toContainText(channelNamed("meta_ads"));
    await expect(check).toContainText("Hi {first name}, still thinking it over?");
    await expect(choice(check, copy.statuses.not_contacted)).toBeChecked();
    await expect(choice(check, copy.statuses.contacted)).toBeDisabled();
    expect(await axeViolations(page)).toEqual([]);
    const confirmed = sendsConfirmed(page);
    await answerTo(drawer, review.send).click();
    expect((await confirmed).postDataJSON()).toEqual({
      ...DAYS,
      template: "cohort_consultation_v1",
      whom: "not_contacted",
      among: [ASHA],
      confirm: true,
    });
    await expect(page.getByRole("status").filter({ hasText: copy.send.done(1) })).toBeVisible();
    await expect(message).toBeFocused();
    await expect(asha).toContainText(copy.statuses.contacted);
    await expect(person(drawer, "+91 98100 00002")).toHaveCount(0);
    await drawer.getByRole("combobox", { name: copy.people.source }).selectOption({ index: 0 });

    const calls = way(drawer, copy.calls.open);
    await calls.click();
    await expect(drawer.getByRole("heading", { name: copy.calls.open })).toBeFocused();
    await expect(drawer.getByRole("link", { name: copy.calls.call("+91 98100 00002") })).toHaveAttribute(
      "href",
      "tel:+919810000002",
    );
    expect(await axeViolations(page)).toEqual([]);
    await drawer.getByRole("button", { name: DISMISS.back }).click();
    await expect(calls).toBeFocused();

    // Once it is closed, the page counts her as contacted too.
    await drawer.getByRole("button", { name: CLOSE }).click();
    await expect(
      page.getByRole("button", { name: copy.openOn(copy.standing(2, "contacted"), SAW_TIMES) }),
    ).toBeVisible();
  });

  test(`opens a PostHog cohort, and sends it the message chosen once its check is confirmed, ${at}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await openPage(page);
    await opens(page, PAID_LATER).click();
    const drawer = page.getByRole("dialog");
    await expect(row(drawer, "Asha Rao")).toContainText("Gurgaon");
    await expect(row(drawer, "Asha Rao")).toContainText(copy.people.reach.whatsapp);
    await expect(row(drawer, "Ravi Kumar")).toContainText(copy.people.reach.call);
    await expect(row(drawer, "Meera Shah")).toContainText(copy.statuses.dont_contact);
    await expect(person(drawer, "Asha Rao")).toHaveAttribute("href", `/clients/${ASHA}/timeline`);
    expect(await axeViolations(page)).toEqual([]);

    const message = way(drawer, copy.send.open);
    await message.click();
    const check = asking(drawer);
    await expect(answerTo(drawer, DISMISS.cancel)).toBeFocused();
    await expect(check).toContainText(copy.send.reach(1, 2, 1));
    await expect(check).toContainText("Hi {first name}, still thinking it over?");
    expect(await axeViolations(page)).toEqual([]);

    // Picking a template changes what it reaches, never where the choices stand: a second tap would pick the other.
    const template = check.getByRole("radio", { name: "Book a free demo" });
    const stood = await template.boundingBox();
    await check.getByRole("radio", { name: "Back to the app" }).check();
    await expect(check).toContainText(copy.send.reach(0, 2, 1));
    await expect(check).toContainText(copy.send.hadIt(1));
    expect(await template.boundingBox()).toEqual(stood);
    await expect(answerTo(drawer, review.send)).toBeDisabled();

    await template.check();
    const confirmed = sendsConfirmed(page);
    await answerTo(drawer, review.send).click();
    expect((await confirmed).postDataJSON()).toEqual({
      ...DAYS,
      template: "cohort_consultation_v1",
      whom: "not_contacted",
      confirm: true,
    });
    await expect(page.getByRole("status").filter({ hasText: copy.send.done(1) })).toBeVisible();
    await expect(message).toBeFocused();

    await way(drawer, copy.calls.open).click();
    await expect(drawer.getByText(copy.calls.rule)).toBeVisible();
    await expect(drawer.getByRole("link", { name: "Call Ravi Kumar on +91 98100 00002" })).toHaveAttribute(
      "href",
      "tel:+919810000002",
    );
    expect(await axeViolations(page)).toEqual([]);
  });

  test(`opens a row's message at once, left for the page with the keyboard where it was, ${at}`, async ({ page }) => {
    await page.setViewportSize(size);
    await openPage(page);
    const message = page.getByRole("button", { name: copy.send.openFor(SAW_TIMES) });
    await message.click();
    const drawer = page.getByRole("dialog");
    const check = asking(drawer);
    await expect(answerTo(drawer, DISMISS.cancel)).toBeFocused();
    // Choosing whom changes what it says beneath, never where the choices stand.
    const both = choice(check, copy.whom.both);
    const stood = await both.boundingBox();
    await both.click();
    await expect(check).toContainText(copy.send.reach(1, 2, 1));
    expect(await both.boundingBox()).toEqual(stood);
    await answerTo(drawer, DISMISS.cancel).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(message).toBeFocused();
  });

  test(`keeps a full cohort's message, its call list and the way back in view, ${at}`, async ({ page }) => {
    await page.setViewportSize(size);
    const clients = Array.from({ length: 50 }, (_each, nth) =>
      member({
        id: `55555555-5555-4555-8555-${String(nth).padStart(12, "0")}`,
        name: "Ravi Kumar",
        mobile: "+919810000002",
        reach: "call",
      }),
    );
    await openPage(page, {}, { clients });
    await opens(page, PAID_LATER).click();
    const drawer = page.getByRole("dialog");
    await expect(drawer.getByRole("link")).toHaveCount(50);
    await expect(way(drawer, copy.send.open)).toBeInViewport({ ratio: 1 });
    await way(drawer, copy.calls.open).click();
    await expect(drawer.getByRole("link")).toHaveCount(100);
    await expect(drawer.getByRole("button", { name: DISMISS.back })).toBeInViewport({ ratio: 1 });
  });

  // The cross goes while a message is sent, and took its head's height with it: the check jumped up under the finger.
  test(`holds a cohort's message still and open while it is sent, ${at}`, async ({ page }) => {
    await page.setViewportSize(size);
    const { promise: sent, resolve: letGo } = Promise.withResolvers<undefined>();
    const routes = standing();
    await openPage(page, {
      ...routes,
      "POST /api/cohorts/{id}/sends": async (route) => {
        if ((route.request().postDataJSON() as SendAsked).confirm) await sent;
        await routes["POST /api/cohorts/{id}/sends"](route);
      },
    });
    await opens(page, PAID_LATER).click();
    const drawer = page.getByRole("dialog");
    await way(drawer, copy.send.open).click();
    const check = asking(drawer);
    await expect(answerTo(drawer, DISMISS.cancel)).toBeFocused();
    const before = await check.boundingBox();

    await answerTo(drawer, review.send).click();
    await expect(answerTo(drawer, review.sending)).toHaveAttribute("aria-busy", "true");
    await expect(choice(check, copy.whom.both)).toBeDisabled();
    await expect(drawer.getByRole("button", { name: CLOSE })).toHaveCount(0);
    expect(await check.boundingBox()).toEqual(before);
    await page.keyboard.press("Escape");
    await expect(check).toBeVisible();

    letGo(undefined);
    await expect(page.getByRole("status").filter({ hasText: copy.send.done(1) })).toBeVisible();
    await expect(drawer.getByRole("button", { name: CLOSE })).toBeVisible();
  });

  test(`gives a client's site and app use on How they found us, ${at}`, async ({ page }) => {
    await page.setViewportSize(size);
    await openClient(page, `/clients/${CLIENT.id}/referrals`, { "GET /api/clients/{id}/usage": json(USAGE) });
    await expect(page.getByRole("heading", { name: siteUse.title })).toBeVisible();
    await expect(page.getByText("Entered a pincode", { exact: true })).toBeVisible();
    // Told from the others by its action and time, which the page writes in its own year.
    const named = `${siteUse.recording}${siteUse.recordingOf("Entered a pincode", "")}`.trimEnd();
    const recording = page.getByRole("link", { name: named });
    await expect(recording).toHaveAttribute("href", RECORDING);
    expect(await offItsWords(recording)).toBeLessThanOrEqual(1);
    await expect(recording).toHaveAttribute("target", "_blank");
    await expect(page.getByRole("link", { name: siteUse.posthog, exact: true })).toHaveAttribute("href", PERSON);
    // Last on the tab, after Lead and Invite: it waits on PostHog, so nothing above it moves when it lands.
    const after = await page.evaluate(
      ([use, above]) => {
        const titled = (words: string) =>
          [...document.querySelectorAll("h2")].find((each) => each.textContent === words);
        const last = titled(use);
        return above.map(
          (words) =>
            last !== undefined &&
            ((titled(words)?.compareDocumentPosition(last) ?? 0) & Node.DOCUMENT_POSITION_FOLLOWING) > 0,
        );
      },
      [siteUse.title, [leadStages.title, clientInvite.title]] as const,
    );
    expect(after).toEqual([true, true]);
    expect(await axeViolations(page)).toEqual([]);
  });

  test(`gives a client's use beside their chat, its title on it as a field's label on its box, ${at}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await clientRoutes(page, {
      "GET /api/conversations": json({
        conversations: [CHAT],
        next_cursor: null,
        counts: { open: 0, mine: 0, waiting: 0 },
      }),
      "GET /api/conversations/{id}": json({ conversation: CHAT, items: [], close_reason: null, piece_report: null }),
      "GET /api/care-team": json(TEAM),
      "GET /api/clients/{id}/usage": json(USAGE),
    });
    await page.goto("/messages");
    await page
      .getByRole("list", { name: care.chats })
      .getByRole("button", { name: new RegExp(`^${CLIENT.name}`) })
      .click();
    const side = page.getByRole("complementary", { name: care.panel.title });
    await expect(side.getByRole("heading", { name: siteUse.title })).toBeVisible();
    await expect(side.getByRole("combobox", { name: care.carePerson.moveTo })).toBeVisible();
    // The title sits on its facts as "Move to" sits on its box, nearer them than to what is above.
    const gaps = await side.evaluate(
      (panel, [title, moveTo]) => {
        const heading = [...panel.querySelectorAll("h4")].find((each) => each.textContent === title);
        const facts = heading === undefined ? null : panel.querySelector(`[aria-labelledby="${heading.id}"]`);
        const label = [...panel.querySelectorAll("label")].find((each) => each.textContent.trim() === moveTo);
        const box = label === undefined ? null : document.getElementById(label.htmlFor);
        const between = (above: Element | null | undefined, below: Element | null) =>
          above === null || above === undefined || below === null
            ? null
            : Math.round(below.getBoundingClientRect().top - above.getBoundingClientRect().bottom);
        return { title: between(heading, facts), field: between(label, box) };
      },
      [siteUse.title, care.carePerson.moveTo] as const,
    );
    expect(gaps.field).not.toBeNull();
    expect(gaps.title).toBe(gaps.field);
    expect(await axeViolations(page)).toEqual([]);
  });
}

test("draws no PostHog cohorts while none is marked for the console", async ({ page }) => {
  const read = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/cohorts");
  await openPage(page, { "GET /api/cohorts": json({ cohorts: [] }) });
  await read;
  await expect(opens(page, SAW_TIMES)).toBeVisible();
  await expect(page.getByRole("region", { name: copy.title })).toHaveCount(0);
});

for (const [who, cohort, refused] of [
  ["those outside our area", "Outside our area", ""],
  ["the rest by someone who may only look", SAW_TIMES, "POST /api/lead-groups/{id}/sends"],
] as const) {
  test(`offers no message to ${who}, only the call list`, async ({ page }) => {
    await openPage(page, { "GET /api/whoami": allBut((call) => call === refused) });
    await expect(page.getByRole("button", { name: copy.calls.openFor(cohort) })).toBeVisible();
    await expect(page.getByRole("button", { name: copy.send.openFor(cohort) })).toHaveCount(0);
    await opens(page, cohort).click();
    const drawer = page.getByRole("dialog");
    await expect(way(drawer, copy.calls.open)).toBeVisible();
    await expect(way(drawer, copy.send.open)).toHaveCount(0);
  });
}

test("says a template WhatsApp has not approved cannot go yet", async ({ page }) => {
  await openPage(page, { "POST /api/cohorts/{id}/sends": fails(409, "template_awaiting") });
  await opens(page, PAID_LATER).click();
  const drawer = page.getByRole("dialog");
  await way(drawer, copy.send.open).click();
  await expect(asking(drawer)).toContainText(copy.send.errors.template_awaiting);
  await expect(answerTo(drawer, review.send)).toBeDisabled();
});

test("keeps both tables and a cohort's list on the screen at every width", async ({ page }) => {
  await openPage(page);
  /** How far anything in it runs past its own side, a table's scroll included. */
  const past = (of: Locator) =>
    of.evaluate((whole) =>
      Math.max(
        ...[whole, ...whole.querySelectorAll("table")].map((each) => {
          const box = each === whole ? each : (each.parentElement ?? each);
          return box.scrollWidth - box.clientWidth;
        }),
      ),
    );
  /** How many lines its words take. */
  const linesOf = (of: Locator) =>
    of.evaluate((words) => {
      const range = document.createRange();
      range.selectNodeContents(words);
      return new Set([...range.getClientRects()].map((line) => Math.round(line.top))).size;
    });
  /** In a table's every row, the room between what its last cell in view says and the row's end. */
  const roomAfter = (table: Locator) =>
    table.locator("tbody tr").evaluateAll((rows) =>
      rows.map((row) => {
        const words = document.createRange();
        words.selectNodeContents([...row.children].findLast((cell) => cell.getClientRects().length > 0) ?? row);
        return row.getBoundingClientRect().right - words.getBoundingClientRect().right;
      }),
    );
  for (const width of [1440, 1280, 1024, 768, 761, 720, 601, 600, 390, 360]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await past(page.getByRole("main")), `the page at ${String(width)}`).toBeLessThanOrEqual(0);
    // Heads over figures stand right, as the figures do, on two lines as well; a phone's cards draw none.
    const heads = await page
      .locator("main thead th[data-figure]")
      .evaluateAll((all) => all.map((head) => getComputedStyle(head).textAlign));
    expect(heads.length).toBeGreaterThan(2);
    if (width > 600) expect(heads, `heads over figures at ${String(width)}`).toEqual(heads.map(() => "right"));
    const before = page.getByText(copy.leads.before(1, 3), { exact: true }).filter({ visible: true }).first();
    expect(await linesOf(before), `a share of before at ${String(width)}`).toBe(1);
    if (width > 600) {
      const [figure, words] = [copy.columns.notContacted, copy.columns.since].map((name) =>
        page.getByRole("columnheader", { name, exact: true }).evaluate((head) => {
          const said = document.createRange();
          said.selectNodeContents(head);
          return said.getBoundingClientRect();
        }),
      );
      const apart = ((await words)?.left ?? 0) - ((await figure)?.right ?? 0);
      expect(apart, `between a figure and the words after it at ${String(width)}`).toBeGreaterThanOrEqual(15);
    }
    await opens(page, SAW_TIMES).click();
    const drawer = page.getByRole("dialog");
    await expect(person(drawer, "Asha Rao")).toBeVisible();
    expect(await past(drawer), `its list at ${String(width)}`).toBeLessThanOrEqual(0);
    if (width > 600)
      expect(Math.min(...(await roomAfter(drawer.getByRole("table")))), `at ${String(width)}`).toBeGreaterThan(18);
    const number = drawer.getByText("+91 98100 00002", { exact: true }).filter({ visible: true }).first();
    expect(await linesOf(number), `a number in place of a name at ${String(width)}`).toBe(1);
    await drawer.getByRole("button", { name: CLOSE }).click();
    await expect(drawer).toHaveCount(0);
    await opens(page, PAID_LATER).click();
    await expect(drawer.getByRole("link").first()).toBeVisible();
    expect(await past(drawer), `a PostHog cohort's list at ${String(width)}`).toBeLessThanOrEqual(0);
    await drawer.getByRole("button", { name: CLOSE }).click();
    await expect(drawer).toHaveCount(0);
  }
});

// The key's parts and the figure beside the title each open something else, so a finger has room for the one it means.
test("gives each figure that opens a list a finger's height on a phone, clear of the next", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openPage(page);
  const beside = page.getByRole("button", { name: copy.standing(2, "not_contacted"), exact: true });
  /** Whether a press this far above and below its middle still lands on it. */
  const reached = (of: Locator, by: number) =>
    of.evaluate((button, away) => {
      const { left, top, width, height } = button.getBoundingClientRect();
      return [-away, away].map((off) =>
        button.contains(document.elementFromPoint(left + width / 2, top + height / 2 + off)),
      );
    }, by);
  expect(await reached(beside, 20)).toEqual([true, true]);
  // Its reach stops short of the tabs beneath it.
  const tab = page.getByRole("link", { name: shell.sections.cohorts, exact: true });
  expect(await reached(tab, 18)).toEqual([true, true]);
  const parts = page.getByRole("button", { name: new RegExp(`, ${SAW_TIMES}$`) });
  expect(await parts.count()).toBeGreaterThan(1);
  for (const part of await parts.all()) {
    expect(await reached(part, 20)).toEqual([true, true]);
  }
});

test("draws those not to be contacted alike in a dark theme chosen and in the computer's own", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openPage(page);
  const grey = () =>
    page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--chart-faint").trim());
  const computers = await grey();
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });
  expect(await grey()).not.toBe(computers);
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  expect(await grey()).toBe(computers);
});

test.describe("under a finger on a tablet", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 820, height: 1180 } });

  // A long name takes two lines there, and its number stands clear beneath both.
  test("reaches a person by a finger's press, their number clear beneath a name of two lines", async ({ page }) => {
    const LONG = "Venkataraghavan Subramaniam Krishnamoorthy";
    await openPage(page, {}, { leads: LEADS.map((each) => (each.id === ASHA ? { ...each, name: LONG } : each)) });
    await opens(page, SAW_TIMES).click();
    const drawer = page.getByRole("dialog");
    const name = person(drawer, LONG);
    const said = await name.boundingBox();
    const number = await drawer.getByText("+91 98100 00001", { exact: true }).boundingBox();
    const beneath = (number?.y ?? 0) - (said?.y ?? 0) - (said?.height ?? 0);
    expect(beneath).toBeGreaterThanOrEqual(-1);
    expect(beneath).toBeLessThanOrEqual(8);
    const reach = await person(drawer, "+91 98100 00002").evaluate((link) => {
      const { left, top, height } = link.getBoundingClientRect();
      return [-20, 20].map((off) => link.contains(document.elementFromPoint(left + 8, top + height / 2 + off)));
    });
    expect(reach).toEqual([true, true]);
  });
});
