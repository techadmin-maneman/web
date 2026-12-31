// The Marketing page's figures (src/domain/analytics/marketing.ts, src/domain/analytics/marketing-people.ts,
// src/routes/ops/marketing.ts; ADR 0426): people whose first lead came in the days, under the ad their first touch
// names, by its ID or a name no other ad has, or under the campaign link they were tagged to; each ad's spend adding up
// to its campaign's; the sources side by side; revenue only for who sees money; and a count opening to its people by
// name. Every name and figure is invented. NOW is Monday 21 September 2026; the days asked for are 14 to 20 September,
// against 7 to 13 September.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { sourcesByDay } from "../../../src/domain/analytics/marketing-sources.ts";
import type { App } from "../../../src/http/context.ts";
import { appFor, fakeDependencies, markDatabase, request } from "../helpers.ts";
import { aPerson } from "../fixtures/index.ts";
import { writeRow, type RowOf } from "../fixtures/rows.ts";
import { enforce, listStaff, opsAs, person } from "../ops/staff-fixtures.ts";

const READ = "2026-09-21T00:00:00.000Z";

const anAdDay = (row: RowOf<"ad_days">) => writeRow("ad_days", { read_at: READ }, row);

const aSpend = (row: RowOf<"spend_entries">) =>
  writeRow(
    "spend_entries",
    { id: crypto.randomUUID(), source: "api", entered_by: "ad accounts", entered_at: READ },
    row,
  );

/** Someone whose first touch and first lead came at `at`, carrying `tags`, under `channel`. */
async function aLead(
  at: string,
  channel: string,
  tags: Partial<RowOf<"touches">>,
  tagged?: Partial<RowOf<"person_attribution">>,
): Promise<string> {
  const id = crypto.randomUUID();
  await aPerson({ id });
  const touch = crypto.randomUUID();
  await writeRow("touches", {}, { id: touch, at, via: "site", person_id: id, channel, campaign_signal: 1, ...tags });
  await writeRow(
    "person_attribution",
    {},
    {
      person_id: id,
      first_touch_id: touch,
      last_touch_id: touch,
      attributed_channel: channel,
      last_touch_channel: channel,
      updated_at: at,
      ...tagged,
    },
  );
  await writeRow(
    "leads",
    { id: crypto.randomUUID(), request_id: "request" },
    { person_id: id, created_at: at, touch_id: touch },
  );
  return id;
}

/** That the person has booked a demo. */
const aBooking = (personId: string) =>
  writeRow(
    "conversions",
    { event_id: crypto.randomUUID(), meta_state: "sent", google_state: "sent", created_at: READ },
    {
      person_id: personId,
      event: "consult_booked",
      subject_id: crypto.randomUUID(),
      occurred_at: READ,
      attributed_channel: "meta_ads",
      last_touch_channel: "meta_ads",
    },
  );

/** A captured payment of `net` paise before GST, at 18% GST; a first fit's where `fit`. */
async function aPayment(personId: string, net: number, fit: boolean) {
  const id = crypto.randomUUID();
  const at = "2026-09-19T08:00:00.000Z";
  await writeRow(
    "payments",
    {},
    {
      id,
      reference: `MM-TEST-${id.slice(0, 6)}`,
      person_id: personId,
      razorpay_payment_id: `pay_${id}`,
      amount: (net * 118) / 100,
      amount_ex_gst: net,
      currency: "INR",
      method: "upi",
      status: "captured",
      captured_at: at,
      created_at: at,
      updated_at: at,
    },
  );
  if (!fit) return;
  await writeRow(
    "conversions",
    { event_id: crypto.randomUUID(), meta_state: "sent", google_state: "sent", created_at: at },
    {
      person_id: personId,
      event: "first_fit_paid",
      subject_id: id,
      occurred_at: at,
      attributed_channel: "google_ads",
      last_touch_channel: "google_ads",
    },
  );
}

beforeEach(async () => {
  await markDatabase();
  await writeRow(
    "ads",
    { read_at: READ },
    { channel: "google_ads", ad_id: "1001", account_campaign_id: "g-1", name: "Patch at home", ad_group: "Near me" },
  );
  await writeRow(
    "ads",
    { read_at: READ },
    { channel: "meta_ads", ad_id: "2001", account_campaign_id: "m-1", name: "Wedding day", ad_group: "Men 30 to 45" },
  );
  await anAdDay({
    channel: "google_ads",
    spent_date: "2026-09-15",
    ad_id: "1001",
    account_campaign_id: "g-1",
    amount: 40_000,
    impressions: 1_000,
    clicks: 50,
  });
  await anAdDay({
    channel: "meta_ads",
    spent_date: "2026-09-16",
    ad_id: "2001",
    account_campaign_id: "m-1",
    amount: 30_000,
    impressions: 5_000,
    clicks: 80,
    link_clicks: 70,
    arrived: 50,
  });
  // Google's campaign spent more than its ads: the rest is a line of its own.
  await aSpend({
    channel: "google_ads",
    month: "2026-09",
    spent_date: "2026-09-15",
    account_campaign_id: "g-1",
    campaign: "Hair patch, Delhi",
    amount: 55_000,
  });
  await aSpend({
    channel: "meta_ads",
    month: "2026-09",
    spent_date: "2026-09-16",
    account_campaign_id: "m-1",
    campaign: "Before and after",
    amount: 30_000,
  });
  await aSpend({
    channel: "google_ads",
    month: "2026-09",
    spent_date: "2026-09-10",
    account_campaign_id: "g-1",
    campaign: "Hair patch, Delhi",
    amount: 20_000,
  });

  const fitted = await aLead("2026-09-15T06:00:00.000Z", "google_ads", { utm_content: "1001" });
  await aPayment(fitted, 3_000_000, true);
  await aPayment(fitted, 500_000, false);
  await aLead("2026-09-16T06:00:00.000Z", "meta_ads", { utm_content: "Wedding day" });
  await aLead("2026-09-17T06:00:00.000Z", "meta_ads", { utm_content: "an ad we never read" });
  await writeRow(
    "campaign_links",
    {},
    {
      id: "link-1",
      kind: "society",
      slug: "palm-court",
      code: "PALM",
      name: "Palm Court stall",
      utm_source: "society",
      utm_medium: "offline",
      utm_campaign: "delhi_palm_court",
      created_by: "growth@maneman.test",
      created_at: READ,
    },
  );
  await aLead(
    "2026-09-18T06:00:00.000Z",
    "google_ads",
    { utm_content: "1001" },
    {
      tagged_link_id: "link-1",
      tagged_channel: "society",
      tagged_by: "growth@maneman.test",
      tagged_at: READ,
    },
  );
  // Before the days asked for: one of the days before's leads.
  await aLead("2026-09-12T06:00:00.000Z", "google_ads", { utm_content: "1001" });
});

interface Answer {
  before: { from: string; to: string };
  money: boolean;
  channels: {
    id: string;
    kind: string;
    name: string;
    now: Record<string, number>;
    before: Record<string, number>;
    rows: {
      id: string;
      kind: string;
      name: string;
      group: string | null;
      now: Record<string, number>;
      rows: { id: string; kind: string; name: string; group: string | null; now: Record<string, number> }[];
    }[];
  }[];
  spend_days: { day: string; google_ads: number; meta_ads: number; leads: number; booked: number }[];
  sources: {
    day: string;
    channel: string;
    clicks: number;
    sessions: number | null;
    visitors: number;
    seen: number | null;
  }[];
  meta_places_failing: boolean;
  reads: { source: string; set_up: boolean; failing: boolean }[];
  limits: Record<string, number>;
}

const marketing = async (app: App = appFor("local", fakeDependencies(), {}, "ops")) => {
  const answer = await request(app, "/api/growth/marketing?from=2026-09-14&to=2026-09-20");
  expect(answer.status).toBe(200);
  return answer.json<Answer>();
};

const channel = (figures: Awaited<ReturnType<typeof marketing>>, id: string) => {
  const found = figures.channels.find((each) => each.id === id);
  if (found === undefined) throw new Error(`no ${id}`);
  return found;
};

describe("the Marketing page's figures", () => {
  it("adds each ad's spend up to its campaign's, Google's unsplit spend on a line of its own", async () => {
    const figures = await marketing();
    const google = channel(figures, "google_ads");
    const [campaign] = google.rows;
    expect(campaign).toMatchObject({ id: "campaign:g-1", name: "Hair patch, Delhi" });
    expect(campaign?.now.spend).toBe(55_000);
    expect(campaign?.rows.map((row) => [row.kind, row.name, row.group, row.now.spend])).toEqual([
      ["ad", "Patch at home", "Near me", 40_000],
      ["unsplit", "", null, 15_000],
    ]);
    expect(google.now).toMatchObject({ spend: 55_000, views: 1_000, clicks: 50, leads: 1, fits: 1 });
    expect(google.before.spend).toBe(20_000);
    expect(figures.before).toEqual({ from: "2026-09-07", to: "2026-09-13" });
  });

  it("draws no unsplit line for a paisa an ad-day of rounding", async () => {
    await env.DB.prepare("UPDATE spend_entries SET amount = 30001 WHERE account_campaign_id = 'm-1'").run();
    const [campaign] = channel(await marketing(), "meta_ads").rows;
    expect(campaign?.rows.map((row) => [row.kind, row.now.spend])).toEqual([["ad", 30_000]]);
  });

  it("counts no ad's spend on a day whose campaign's entry was taken away", async () => {
    await env.DB.prepare(
      `UPDATE spend_entries SET removed_at = ?1, removed_by = 'growth@maneman.test'
       WHERE account_campaign_id = 'g-1' AND spent_date = '2026-09-15'`,
    )
      .bind(READ)
      .run();
    const google = channel(await marketing(), "google_ads");
    expect(google.now).toMatchObject({ spend: 0, views: 0, clicks: 0 });
  });

  it("names a campaign with no spend in the days by the name its ad account last gave it", async () => {
    await writeRow(
      "ads",
      { read_at: READ },
      { channel: "meta_ads", ad_id: "3001", account_campaign_id: "m-2", name: "Office party", ad_group: null },
    );
    const entry = { channel: "meta_ads", month: "2026-08", account_campaign_id: "m-2", amount: 10_000 };
    await aSpend({ ...entry, spent_date: "2026-08-01", campaign: "Summer looks" });
    await aSpend({ ...entry, spent_date: "2026-08-20", campaign: "Autumn looks" });
    await aLead("2026-09-18T06:00:00.000Z", "meta_ads", { utm_content: "3001" });
    const campaign = channel(await marketing(), "meta_ads").rows.find((row) => row.id === "campaign:m-2");
    expect(campaign?.name).toBe("Autumn looks");
    expect(campaign?.now).toMatchObject({ leads: 1, spend: 0 });
  });

  it("refuses days whose first comes after their last, for the figures and the people alike", async () => {
    const app = appFor("local", fakeDependencies(), {}, "ops");
    for (const path of ["/api/growth/marketing?", "/api/growth/marketing/people?row=meta_ads&step=leads&"]) {
      const answer = await request(app, `${path}from=2026-09-20&to=2026-09-14`);
      expect(answer.status).toBe(400);
      expect(await answer.json()).toMatchObject({ error: { code: "invalid_request", fields: ["from"] } });
    }
  });

  it("matches an ad by its ID or its name, and keeps the people no ad matched on a line of their own", async () => {
    const meta = channel(await marketing(), "meta_ads");
    expect(meta.rows.map((row) => [row.kind, row.now.leads, row.rows.map((ad) => ad.name)])).toEqual([
      ["campaign", 1, ["Wedding day"]],
      ["unmatched", 1, []],
    ]);
    expect(meta.now).toMatchObject({ spend: 30_000, leads: 2, visitors: 2 });
  });

  it("puts a person tagged to a campaign link under that link", async () => {
    const society = channel(await marketing(), "society");
    expect(society.rows.map((row) => [row.kind, row.name, row.now.leads])).toEqual([["link", "Palm Court stall", 1]]);
  });

  it("counts all a person has paid to date, before GST, less refunds, the first fit's apart", async () => {
    const google = channel(await marketing(), "google_ads");
    expect(google.now).toMatchObject({ revenue: 3_500_000, fit_revenue: 3_000_000, service_revenue: 500_000 });
  });

  it("sends no revenue to a login that may not see money", async () => {
    await enforce();
    await listStaff("growth@maneman.in", ["growth:view:national"]);
    const figures = await marketing(opsAs(person("growth@maneman.in")));
    expect(figures.money).toBe(false);
    const google = channel(figures, "google_ads");
    expect(Object.keys(google.now)).not.toContain("revenue");
    expect(Object.keys(google.rows[0]?.rows[0]?.now ?? {})).not.toContain("fit_revenue");
    expect(google.now.leads).toBe(1);
  });

  it("sets the ad accounts' clicks beside our own visitors, and GA4 as not read where no property is named", async () => {
    await aBooking(await aLead("2026-09-17T09:00:00.000Z", "meta_ads", { utm_content: "Wedding day" }));
    const figures = await marketing();
    // The lead tagged to a campaign link on the 18th counts under that link's channel, not an ad's.
    expect(figures.spend_days).toEqual([
      { day: "2026-09-15", google_ads: 55_000, meta_ads: 0, leads: 1, booked: 0 },
      { day: "2026-09-16", google_ads: 0, meta_ads: 30_000, leads: 1, booked: 0 },
      { day: "2026-09-17", google_ads: 0, meta_ads: 0, leads: 2, booked: 1 },
    ]);
    expect(figures.sources).toContainEqual({
      day: "2026-09-15",
      channel: "google_ads",
      clicks: 50,
      sessions: null,
      visitors: 1,
      seen: null,
    });
    // Meta's clicks beside the visits are those on the ad's link, not every click on the ad.
    expect(figures.sources).toContainEqual(
      expect.objectContaining({ day: "2026-09-16", channel: "meta_ads", clicks: 70 }),
    );
    expect(figures.reads.find((read) => read.source === "ga4")?.set_up).toBe(false);
  });

  it("gives GA4 no count, not a count of none, for the days before its first day kept", async () => {
    await writeRow(
      "site_session_days",
      { read_at: READ },
      {
        session_date: "2026-09-16",
        source: "google",
        medium: "cpc",
        campaign: "delhi",
        sessions: 7,
        engaged_sessions: 3,
      },
    );
    const days = {
      since: "2026-09-13T18:30:00.000Z",
      until: "2026-09-20T18:30:00.000Z",
      fromDate: "2026-09-14",
      toDate: "2026-09-21",
    };
    const sources = await sourcesByDay(env.DB, days, true);
    expect(sources.map((day) => [day.day, day.channel, day.sessions])).toEqual([
      ["2026-09-18", "google_ads", 0],
      ["2026-09-17", "meta_ads", 0],
      ["2026-09-16", "google_ads", 7],
      ["2026-09-16", "meta_ads", 0],
      ["2026-09-15", "google_ads", null],
    ]);
  });

  it("counts the visitors whose page was on screen apart, none until the day after a landing first said so", async () => {
    const landing = (visitor: string, at: string, on_screen: number | null) =>
      writeRow(
        "touches",
        { campaign_signal: 1 },
        { id: crypto.randomUUID(), at, via: "site", visitor_id: visitor, channel: "meta_ads", on_screen },
      );
    for (const id of ["v-1", "v-2", "v-3"]) {
      await writeRow("visitors", {}, { id, ref: `REF${id}`, created_at: READ, seen_at: READ });
    }
    await landing("v-1", "2026-09-16T07:00:00.000Z", null);
    await landing("v-1", "2026-09-17T07:00:00.000Z", 0);
    await landing("v-1", "2026-09-17T08:00:00.000Z", 1);
    await landing("v-1", "2026-09-18T01:00:00.000Z", 0);
    await landing("v-1", "2026-09-18T02:00:00.000Z", 1);
    await landing("v-1", "2026-09-18T03:00:00.000Z", 1);
    await landing("v-2", "2026-09-18T01:00:00.000Z", 0);
    await landing("v-2", "2026-09-17T07:00:00.000Z", 0);
    await landing("v-3", "2026-09-17T07:00:00.000Z", null);

    const { sources } = await marketing();
    expect(sources.map((day) => [day.day, day.channel, day.visitors, day.seen])).toEqual([
      ["2026-09-18", "google_ads", 1, 0],
      ["2026-09-18", "meta_ads", 2, 1],
      // The three, and the lead the fixture has that day: only part of it was told.
      ["2026-09-17", "meta_ads", 4, null],
      ["2026-09-16", "meta_ads", 2, null],
      ["2026-09-15", "google_ads", 1, null],
    ]);
  });

  it.each([
    ["ad_spend:google", "google_ads"],
    ["ad_figures:google", "google_ads"],
    ["ad_spend:meta", "meta_ads"],
    ["ad_figures:meta", "meta_ads"],
    ["site_sessions:ga4", "ga4"],
  ])("marks a source failing on its open alert %s, the cost read's included", async (key, source) => {
    await env.DB.prepare(
      `INSERT INTO alerts (id, key, message, count, first_seen_at, last_seen_at)
       VALUES (?1, ?2, 'Not read', 3, ?3, ?3)`,
    )
      .bind(crypto.randomUUID(), key, READ)
      .run();
    const reads = (await marketing()).reads;
    expect(reads.filter((read) => read.failing).map((read) => read.source)).toEqual([source]);
  });

  it("says where Meta's ads ran is as last read while its read's alert is open, Meta's other figures read well", async () => {
    expect((await marketing()).meta_places_failing).toBe(false);
    await env.DB.prepare(
      `INSERT INTO alerts (id, key, message, count, first_seen_at, last_seen_at)
       VALUES (?1, 'ad_places:meta', 'Not read', 6, ?2, ?2)`,
    )
      .bind(crypto.randomUUID(), READ)
      .run();
    const figures = await marketing();
    expect(figures.meta_places_failing).toBe(true);
    expect(figures.reads.filter((read) => read.failing)).toEqual([]);
  });

  it("sends the limits that mark an ad held back, as Settings hold them", async () => {
    expect((await marketing()).limits).toEqual({
      budget_lost: 20,
      rank_lost: 50,
      seen_often: 4,
      weak_opening: 25,
      few_arrive: 60,
    });
    await env.DB.prepare(
      "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('ad_limits', ?1, 'ops@localhost', '2026-09-21T00:00:00.000Z')",
    )
      .bind(JSON.stringify({ budget_lost: 10, rank_lost: 40, seen_often: 3, weak_opening: 30, few_arrive: 70 }))
      .run();
    expect((await marketing()).limits.seen_often).toBe(3);
  });
});

interface People {
  people: { id: string; name: string; status: string; step: string; place: string | null }[];
}

const peopleOf = async (row: string, step: string, app: App = appFor("local", fakeDependencies(), {}, "ops")) => {
  const answer = await request(
    app,
    `/api/growth/marketing/people?from=2026-09-14&to=2026-09-20&row=${encodeURIComponent(row)}&step=${step}`,
  );
  expect(answer.status).toBe(200);
  return (await answer.json<People>()).people;
};

describe("the people behind a count", () => {
  it("names each person under exactly the row whose count holds them", async () => {
    const named = await aLead("2026-09-19T06:00:00.000Z", "meta_ads", { utm_content: "2001" });
    await env.DB.prepare("UPDATE people SET name = 'Kabir Sethi' WHERE id = ?1").bind(named).run();
    await aBooking(named);
    expect((await peopleOf("meta_ads>campaign:m-1>ad:2001", "leads")).length).toBe(2);
    expect(await peopleOf("meta_ads>campaign:m-1>ad:2001", "booked")).toEqual([
      expect.objectContaining({ id: named, name: "Kabir Sethi", place: null }),
    ]);
    expect((await peopleOf("meta_ads>unmatched", "leads")).length).toBe(1);
    expect((await peopleOf("meta_ads", "leads")).length).toBe(3);
    // The one tagged to a campaign link is under that link, never under the ad their visit named.
    expect((await peopleOf("google_ads>campaign:g-1>ad:1001", "leads")).length).toBe(1);
    expect((await peopleOf("society>link:link-1", "leads")).length).toBe(1);
    // Nothing reaches the people these tests make, so Cohorts' own mark says so.
    expect((await peopleOf("google_ads", "fits")).map((each) => each.status)).toEqual(["dont_contact"]);
    expect(await peopleOf("google_ads", "done")).toEqual([]);
  });

  it("leaves out someone since erased, as Cohorts' list does", async () => {
    const erased = await aLead("2026-09-19T06:00:00.000Z", "meta_ads", { utm_content: "2001" });
    await env.DB.prepare("UPDATE people SET erased_at = ?1 WHERE id = ?2").bind(READ, erased).run();
    const listed = (await peopleOf("meta_ads", "leads")).map((each) => each.id);
    expect(listed).toHaveLength(2);
    expect(listed).not.toContain(erased);
  });

  it("names nobody to a login without Growth everywhere, as the figures are every city's", async () => {
    await enforce();
    await listStaff("growth@maneman.in", ["growth:view:city:Delhi"]);
    const answer = await request(
      opsAs(person("growth@maneman.in")),
      "/api/growth/marketing/people?from=2026-09-14&to=2026-09-20&row=meta_ads&step=leads",
    );
    expect(answer.status).toBe(403);
  });
});
