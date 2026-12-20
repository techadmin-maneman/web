// Growth › Cohorts and a client's use of the site and the app (ADR 0366), at a desk and on a phone: the people who have
// not booked yet, by how far they got (ADR 0391), and the PostHog cohorts beneath; a cohort's name opens its people
// beside the list, each a way to their page and how they are reached, with a WhatsApp message to those who take one and
// the list of those to call (ADR 0367); the client's page gives their cohorts and newest
// actions, a recording and their PostHog page opening beside it; and Care's panel beside their chat gives them under its
// own title.

import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { allBut } from "./fixtures/whoami.ts";
import { answer, CLIENT, fails, json, type Answer, type OpsReply } from "./fixtures.ts";
import { clientRoutes, openClient } from "./clients-fixtures.ts";
import { care } from "../../apps/ops/src/content/care.ts";
import { cohorts as copy } from "../../apps/ops/src/content/cohorts.ts";
import { siteUse } from "../../apps/ops/src/content/site-use.ts";
import { leadStages } from "../../apps/ops/src/content/lead-stages.ts";
import { CLOSE, DISMISS, review } from "../../packages/ui/words.ts";
import { channelNamed } from "../../src/policy/channels.ts";
import { LEAD_GROUPS } from "../../src/policy/lead-groups.ts";
import { clientInvite } from "../../apps/ops/src/content/client-invite.ts";

const ASHA = "11111111-1111-4111-8111-111111111111";
const SYNCED = "2026-09-21T05:41:00.000Z";
const RECORDING = "https://eu.posthog.com/project/384810/replay/0193a7f0-0000-7000-8000-000000000001";
const PERSON = "https://eu.posthog.com/project/384810/person/0123456789abcdef0123456789abcdef";

const COHORTS = {
  cohorts: [
    { id: 41, name: "Booked, never paid", posthog_count: 14, synced_at: SYNCED, members: 2, joined_today: 1 },
    { id: 42, name: "Paid, never fitted", posthog_count: 3, synced_at: null, members: 0, joined_today: 0 },
  ],
} satisfies OpsReply<"/api/cohorts">;

/** The people who have not booked yet: three saw the times, and five live where we do not go. */
const NOT_BOOKED = {
  groups: [
    { id: "times", leads: 3, joined_today: 1, newest_at: SYNCED },
    { id: "pincode", leads: 0, joined_today: 0, newest_at: null },
    { id: "code", leads: 0, joined_today: 0, newest_at: null },
    { id: "outside", leads: 5, joined_today: 0, newest_at: "2026-09-18T05:41:00.000Z" },
    { id: "look", leads: 0, joined_today: 0, newest_at: null },
    { id: "wrote", leads: 0, joined_today: 0, newest_at: null },
    { id: "met", leads: 0, joined_today: 0, newest_at: null },
  ],
} satisfies OpsReply<"/api/lead-groups">;
const SAW_TIMES = "Saw the times, picked none";

const LEADS = {
  leads: [
    {
      id: ASHA,
      name: "Asha Rao",
      mobile: "+919810000001",
      place: "Gurgaon",
      channel: "meta_ads",
      at: SYNCED,
      reach: "whatsapp",
    },
    {
      id: "22222222-2222-4222-8222-222222222222",
      name: "",
      mobile: "+919810000002",
      place: "Gurgaon",
      channel: "whatsapp",
      at: "2026-09-18T05:41:00.000Z",
      reach: "call",
    },
    {
      id: "33333333-3333-4333-8333-333333333333",
      name: "Meera Shah",
      mobile: "+919810000003",
      place: "Delhi",
      channel: "organic_search",
      at: "2026-09-17T05:41:00.000Z",
      reach: "none",
    },
  ],
} satisfies OpsReply<"/api/lead-groups/{id}">;

const LEAD_CALLS = {
  calls: [{ id: "22222222-2222-4222-8222-222222222222", name: "", city: "Gurgaon", mobile: "+919810000002" }],
} satisfies OpsReply<"/api/lead-groups/{id}/calls">;

const BOTH = { "GET /api/lead-groups": json(NOT_BOOKED), "GET /api/cohorts": json(COHORTS) };

const MEMBERS = {
  cohort: { id: 41, name: "Booked, never paid", posthog_count: 14, synced_at: SYNCED },
  members: [
    { id: ASHA, name: "Asha Rao", city: "Gurgaon", stage: "lead", joined_at: SYNCED, reach: "whatsapp" },
    {
      id: "22222222-2222-4222-8222-222222222222",
      name: "Ravi Kumar",
      city: null,
      stage: "consulted",
      joined_at: "2026-09-18T05:41:00.000Z",
      reach: "call",
    },
    {
      id: "33333333-3333-4333-8333-333333333333",
      name: "Meera Shah",
      city: "Pune",
      stage: "lead",
      joined_at: "2026-09-17T05:41:00.000Z",
      reach: "none",
    },
  ],
} satisfies OpsReply<"/api/cohorts/{id}">;

const CALLS = {
  calls: [{ id: "22222222-2222-4222-8222-222222222222", name: "Ravi Kumar", city: null, mobile: "+919810000002" }],
} satisfies OpsReply<"/api/cohorts/{id}/calls">;

/** What a send would do, or did: Asha takes the consultation's message, and had the app's lately; Ravi is to call. */
const sending: Answer = (route) => {
  const asked = route.request().postDataJSON() as { template: string; confirm: boolean };
  const app = asked.template === "cohort_app_v1";
  return json({ members: 3, sending: app ? 0 : 1, to_call: 1, had_it: app ? 1 : 0, sent: asked.confirm })(route);
};

const USAGE = {
  measured: true,
  cohorts: [{ id: 41, name: "Booked, never paid", joined_at: SYNCED }],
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
  test(`opens a cohort from its name to its members, each a way to their page, at ${String(size.width)}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await answer(page, { ...BOTH, "GET /api/cohorts/{id}": json(MEMBERS) });
    await page.goto("/cohorts");
    await expect(page.getByRole("row").filter({ hasText: "Booked, never paid" })).toContainText("14");

    await page.getByRole("button", { name: copy.open("Booked, never paid") }).click();
    const drawer = page.getByRole("dialog");
    await expect(drawer.getByRole("heading", { name: "Booked, never paid" })).toBeVisible();
    await expect(drawer.getByRole("row").filter({ hasText: "Asha Rao" })).toContainText(copy.members.reach.whatsapp);
    await expect(drawer.getByRole("row").filter({ hasText: "Ravi Kumar" })).toContainText(copy.members.reach.call);
    await expect(drawer.getByRole("row").filter({ hasText: "Meera Shah" })).toContainText(copy.members.reach.none);
    const asha = drawer.getByRole("link", { name: "Asha Rao" });
    await expect(asha).toHaveAttribute("href", `/clients/${ASHA}/timeline`);
    expect(await axeViolations(page)).toEqual([]);

    // Their city under their name, and still a way to narrow them.
    const name = await asha.boundingBox();
    const city = await drawer.getByRole("row").getByText("Gurgaon").boundingBox();
    if (name === null || city === null) throw new Error("the member is not drawn");
    expect(city.x).toBeCloseTo(name.x, 0);
    expect(city.y).toBeGreaterThan(name.y);
    await drawer.getByRole("combobox", { name: copy.members.columns.city }).selectOption("Gurgaon");
    await expect(drawer.getByRole("row").filter({ hasText: "Meera Shah" })).toHaveCount(0);
    await expect(asha).toBeVisible();
  });

  test(`sends a cohort a WhatsApp message once its check is confirmed, and lists who to call, at ${String(size.width)}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await answer(page, {
      ...BOTH,
      "GET /api/cohorts/{id}": json(MEMBERS),
      "POST /api/cohorts/{id}/sends": sending,
      "GET /api/cohorts/{id}/calls": json(CALLS),
    });
    await page.goto("/cohorts");
    await page.getByRole("button", { name: copy.open("Booked, never paid") }).click();
    const drawer = page.getByRole("dialog");
    const message = drawer.getByRole("button", { name: copy.send.open });
    await message.click();

    const check = drawer.getByRole("group", { name: copy.send.question });
    await expect(check).toBeFocused();
    await expect(check).toContainText(copy.send.reach(1, 3, 1));
    await expect(check).toContainText("Hi {first name}, still thinking it over?");
    expect(await axeViolations(page)).toEqual([]);

    // Picking a template changes what it reaches, never where the choices stand: a second tap would pick the other.
    const choice = check.getByRole("radio", { name: "Book a free demo" });
    const stood = await choice.boundingBox();
    await check.getByRole("radio", { name: "Back to the app" }).check();
    await expect(check).toContainText(copy.send.reach(0, 3, 1));
    await expect(check).toContainText(copy.send.hadIt(1));
    expect(await choice.boundingBox()).toEqual(stood);
    await expect(check.getByRole("button", { name: review.send })).toBeDisabled();

    await choice.check();
    const confirmed = page.waitForRequest((request) => request.method() === "POST");
    await check.getByRole("button", { name: review.send }).click();
    expect((await confirmed).postDataJSON()).toEqual({ template: "cohort_consultation_v1", confirm: true });
    await expect(drawer.getByRole("status")).toHaveText(copy.send.done(1));
    await expect(message).toBeFocused();

    const calls = drawer.getByRole("button", { name: copy.calls.open });
    await calls.click();
    await expect(drawer.getByRole("heading", { name: copy.calls.open })).toBeFocused();
    await expect(drawer.getByText(copy.calls.rule)).toBeVisible();
    await expect(drawer.getByRole("link", { name: "Call Ravi Kumar on +91 98100 00002" })).toHaveAttribute(
      "href",
      "tel:+919810000002",
    );
    expect(await axeViolations(page)).toEqual([]);
    await drawer.getByRole("button", { name: DISMISS.back }).click();
    await expect(calls).toBeFocused();
  });

  test(`lists the people who have not booked yet, and opens those who stopped at a step, at ${String(size.width)}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await answer(page, {
      ...BOTH,
      "GET /api/lead-groups/{id}": json(LEADS),
      "POST /api/lead-groups/{id}/sends": sending,
      "GET /api/lead-groups/{id}/calls": json(LEAD_CALLS),
    });
    await page.goto("/cohorts");
    await expect(page.getByRole("main").getByText(copy.leads.count(8), { exact: true })).toBeVisible();
    const notBooked = page.getByRole("region", { name: copy.leads.title });
    await expect(notBooked.getByRole("rowheader")).toHaveText(LEAD_GROUPS.map((group) => group.name));
    await expect(page.getByRole("region", { name: copy.title })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);

    await page.getByRole("button", { name: copy.open(SAW_TIMES) }).click();
    const drawer = page.getByRole("dialog");
    await expect(drawer.getByRole("heading", { name: SAW_TIMES })).toBeVisible();
    const asha = drawer.getByRole("link", { name: "Asha Rao" });
    await expect(asha).toHaveAttribute("href", `/clients/${ASHA}/timeline`);
    await expect(drawer.getByRole("row").filter({ hasText: "Asha Rao" })).toContainText(channelNamed("meta_ads"));
    // Someone who has given no name goes by their number.
    await expect(drawer.getByRole("link", { name: "+91 98100 00002" })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    await drawer.getByRole("combobox", { name: copy.leads.people.source }).selectOption(channelNamed("whatsapp"));
    await expect(asha).toHaveCount(0);

    // One message, so nothing to choose; the people come back as they were narrowed.
    const message = drawer.getByRole("button", { name: copy.send.open });
    await message.click();
    const check = drawer.getByRole("group", { name: copy.send.question });
    await expect(check).toBeFocused();
    await expect(check).toContainText("Hi {first name}, still thinking it over?");
    await expect(check.getByRole("radio")).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
    const confirmed = page.waitForRequest((request) => request.method() === "POST");
    await check.getByRole("button", { name: review.send }).click();
    expect((await confirmed).postDataJSON()).toEqual({ template: "cohort_consultation_v1", confirm: true });
    await expect(drawer.getByRole("status")).toHaveText(copy.send.done(1));
    await expect(message).toBeFocused();
    await expect(asha).toHaveCount(0);

    const calls = drawer.getByRole("button", { name: copy.calls.open });
    await calls.click();
    await expect(drawer.getByRole("heading", { name: copy.calls.open })).toBeFocused();
    await expect(drawer.getByRole("link", { name: copy.calls.call("+91 98100 00002") })).toHaveAttribute(
      "href",
      "tel:+919810000002",
    );
    expect(await axeViolations(page)).toEqual([]);
    await drawer.getByRole("button", { name: DISMISS.back }).click();
    await expect(calls).toBeFocused();
  });

  test(`keeps a full cohort's message, its call list and the way back in view, at ${String(size.width)}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    const ids = Array.from({ length: 50 }, (_each, at) => `55555555-5555-4555-8555-${String(at).padStart(12, "0")}`);
    const members = ids.map((id) => ({ ...MEMBERS.members[0], id }));
    const calls = ids.map((id) => ({ ...CALLS.calls[0], id }));
    await answer(page, {
      ...BOTH,
      "GET /api/cohorts/{id}": json({ ...MEMBERS, members }),
      "GET /api/cohorts/{id}/calls": json({ calls }),
    });
    await page.goto("/cohorts");
    await page.getByRole("button", { name: copy.open("Booked, never paid") }).click();
    const drawer = page.getByRole("dialog");
    await expect(drawer.getByRole("link")).toHaveCount(50);
    await expect(drawer.getByRole("button", { name: copy.send.open })).toBeInViewport({ ratio: 1 });
    await drawer.getByRole("button", { name: copy.calls.open }).click();
    await expect(drawer.getByRole("link")).toHaveCount(100);
    await expect(drawer.getByRole("button", { name: DISMISS.back })).toBeInViewport({ ratio: 1 });
  });

  // The cross goes while a message is sent, and took its head's height with it: the check jumped up under the finger.
  test(`holds a cohort's message still and open while it is sent, at ${String(size.width)}`, async ({ page }) => {
    await page.setViewportSize(size);
    const { promise: sent, resolve: letGo } = Promise.withResolvers<undefined>();
    await answer(page, {
      ...BOTH,
      "GET /api/cohorts/{id}": json(MEMBERS),
      "POST /api/cohorts/{id}/sends": async (route) => {
        if ((route.request().postDataJSON() as { confirm: boolean }).confirm) await sent;
        await sending(route);
      },
    });
    await page.goto("/cohorts");
    await page.getByRole("button", { name: copy.open("Booked, never paid") }).click();
    const drawer = page.getByRole("dialog");
    await drawer.getByRole("button", { name: copy.send.open }).click();
    const check = drawer.getByRole("group", { name: copy.send.question });
    await expect(check).toBeFocused();
    const before = await check.boundingBox();

    await check.getByRole("button", { name: review.send }).click();
    await expect(check.getByRole("button", { name: review.sending })).toBeDisabled();
    await expect(drawer.getByRole("button", { name: CLOSE })).toHaveCount(0);
    expect(await check.boundingBox()).toEqual(before);
    await page.keyboard.press("Escape");
    await expect(check).toBeVisible();

    letGo(undefined);
    await expect(drawer.getByRole("status")).toHaveText(copy.send.done(1));
    await expect(drawer.getByRole("button", { name: CLOSE })).toBeVisible();
  });

  test(`gives a client's site and app use on How they found us, at ${String(size.width)}`, async ({ page }) => {
    await page.setViewportSize(size);
    await openClient(page, `/clients/${CLIENT.id}/referrals`, { "GET /api/clients/{id}/usage": json(USAGE) });
    await expect(page.getByRole("heading", { name: siteUse.title })).toBeVisible();
    await expect(page.getByText("Entered a pincode", { exact: true })).toBeVisible();
    // Told from the others by its action and time, which the page writes in its own year.
    const named = `${siteUse.recording}${siteUse.recordingOf("Entered a pincode", "")}`.trimEnd();
    const recording = page.getByRole("link", { name: named });
    await expect(recording).toHaveAttribute("href", RECORDING);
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

  test(`gives a client's use beside their chat, its title on it as a field's label on its box, at ${String(size.width)}`, async ({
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
  await answer(page, { ...BOTH, "GET /api/cohorts": json({ cohorts: [] }) });
  const read = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/cohorts");
  await page.goto("/cohorts");
  await read;
  await expect(page.getByRole("button", { name: copy.open(SAW_TIMES) })).toBeVisible();
  await expect(page.getByRole("region", { name: copy.title })).toHaveCount(0);
});

for (const [who, cohort, refused] of [
  ["those outside our area", "Outside our area", ""],
  ["the rest by someone who may only look", SAW_TIMES, "POST /api/lead-groups/{id}/sends"],
] as const) {
  test(`offers no message to ${who}, only the call list`, async ({ page }) => {
    await answer(page, {
      ...BOTH,
      "GET /api/lead-groups/{id}": json(LEADS),
      "GET /api/whoami": allBut((call) => call === refused),
    });
    await page.goto("/cohorts");
    await page.getByRole("button", { name: copy.open(cohort) }).click();
    const drawer = page.getByRole("dialog");
    await expect(drawer.getByRole("button", { name: copy.calls.open })).toBeVisible();
    await expect(drawer.getByRole("button", { name: copy.send.open })).toHaveCount(0);
  });
}

test("says a template WhatsApp has not approved cannot go yet", async ({ page }) => {
  await answer(page, {
    ...BOTH,
    "GET /api/cohorts/{id}": json(MEMBERS),
    "POST /api/cohorts/{id}/sends": fails(409, "template_awaiting"),
  });
  await page.goto("/cohorts");
  await page.getByRole("button", { name: copy.open("Booked, never paid") }).click();
  await page.getByRole("dialog").getByRole("button", { name: copy.send.open }).click();
  const check = page.getByRole("group", { name: copy.send.question });
  await expect(check).toContainText(copy.send.errors.template_awaiting);
  await expect(check.getByRole("button", { name: review.send })).toBeDisabled();
});
