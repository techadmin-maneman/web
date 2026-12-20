// The acquisition figures for the console's Funnel page (src/domain/analytics/acquisition.ts, src/routes/ops/funnel.ts;
// ADR 0288): for a week or a month, by channel, first touch or last, each client's first lead, their consultation
// booked and done, their first fit paid and its revenue, the spend, what clients told ops against their channel, and
// first try-ons. A test record counts for nothing. NOW is Monday 21 September 2026, 12 noon in India; the week asked
// for is the one before, Monday 14 to Sunday 20 September.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { removeLinkTag, tagToLink } from "../../../src/domain/attribution/link-tag.ts";
import { appFor, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { aPerson } from "../fixtures/index.ts";
import { writeRow, type RowOf } from "../fixtures/rows.ts";
import { insertJob } from "../tryon-fixtures.ts";
import { enforce, listStaff, opsAs, person } from "./staff-fixtures.ts";

const aLead = (row: RowOf<"leads">) => writeRow("leads", { id: crypto.randomUUID(), request_id: "request" }, row);

const aConversion = (row: RowOf<"conversions">) =>
  writeRow(
    "conversions",
    {
      event_id: crypto.randomUUID(),
      subject_id: crypto.randomUUID(),
      meta_state: "sent",
      google_state: "sent",
      created_at: "2026-09-20T00:00:00.000Z",
    },
    row,
  );

const aSpend = (row: RowOf<"spend_entries">) =>
  writeRow(
    "spend_entries",
    {
      id: crypto.randomUUID(),
      city: null,
      source: "manual",
      entered_by: "growth@maneman.test",
      entered_at: "2026-09-20T00:00:00.000Z",
    },
    row,
  );

/** A client by Google's ad, last touched by Meta's: a lead, a consultation booked and done, and a first fit paid. */
async function fromGoogle() {
  const { id } = await aPerson();
  const touch = "touch-meta";
  await writeRow(
    "touches",
    {},
    { id: touch, at: "2026-09-15T06:00:00.000Z", via: "site", person_id: id, channel: "meta_ads", campaign_signal: 1 },
  );
  await writeRow(
    "person_attribution",
    {},
    {
      person_id: id,
      first_touch_id: touch,
      last_touch_id: touch,
      attributed_channel: "google_ads",
      last_touch_channel: "meta_ads",
      heard_from: "google",
      updated_at: "2026-09-15T06:00:00.000Z",
    },
  );
  await aLead({ person_id: id, created_at: "2026-09-15T06:00:00.000Z", touch_id: touch });
  const channels = { person_id: id, attributed_channel: "google_ads", last_touch_channel: "meta_ads" } as const;
  await aConversion({ ...channels, event: "consult_booked", occurred_at: "2026-09-15T06:05:00.000Z" });
  await aConversion({ ...channels, event: "consult_done", occurred_at: "2026-09-17T05:00:00.000Z" });
  const payment = crypto.randomUUID();
  await writeRow(
    "payments",
    {},
    {
      id: payment,
      reference: "MM-TEST-0001",
      person_id: id,
      razorpay_payment_id: "pay_fit",
      amount: 3_540_000,
      amount_ex_gst: 3_000_000,
      currency: "INR",
      method: "upi",
      status: "captured",
      captured_at: "2026-09-18T08:00:00.000Z",
      created_at: "2026-09-18T08:00:00.000Z",
      updated_at: "2026-09-18T08:00:00.000Z",
    },
  );
  await aConversion({
    ...channels,
    event: "first_fit_paid",
    subject_id: payment,
    occurred_at: "2026-09-18T08:00:00.000Z",
    value_paise: 3_000_000,
  });
}

const figures = (by: "first" | "last", app = appFor("local", fakeDependencies(), {}, "ops")) =>
  request(app, `/api/growth/acquisition?period=week&starting=2026-09-14&by=${by}`);

const NOTHING = {
  spend: 0,
  leads: 0,
  consults_booked: 0,
  consults_done: 0,
  first_fits: 0,
  first_fit_revenue: 0,
  revenue: 0,
};

/** A payment in the week, its GST at 18%; its amount before GST in paise. */
const aPayment = (row: Pick<RowOf<"payments">, "person_id"> & Partial<RowOf<"payments">> & { net: number }) => {
  const { net, ...rest } = row;
  const at = "2026-09-17T08:00:00.000Z";
  const id = crypto.randomUUID();
  return writeRow(
    "payments",
    {
      id,
      razorpay_payment_id: `pay_${id}`,
      currency: "INR",
      method: "upi",
      status: "captured",
      captured_at: at,
      created_at: at,
      updated_at: at,
    },
    { amount: (net * 118) / 100, amount_ex_gst: net, ...rest },
  );
};

beforeEach(async () => {
  await markDatabase();
  await fromGoogle();

  const direct = await aPerson();
  await aLead({ person_id: direct.id, created_at: "2026-09-16T06:00:00.000Z" });
  await aLead({ person_id: direct.id, created_at: "2026-09-16T07:00:00.000Z" });
  await aConversion({
    person_id: direct.id,
    event: "consult_booked",
    occurred_at: "2026-09-16T07:05:00.000Z",
    attributed_channel: "direct",
    last_touch_channel: "direct",
  });

  const before = await aPerson();
  await aLead({ person_id: before.id, created_at: "2026-07-01T06:00:00.000Z" });
  const tester = await aPerson({ test_record: 1 });
  await aLead({ person_id: tester.id, created_at: "2026-09-16T06:00:00.000Z" });

  await aSpend({ month: "2026-09", spent_date: "2026-09-15", channel: "google_ads", amount: 500_000 });
  await aSpend({ month: "2026-09", spent_date: "2026-09-10", channel: "meta_ads", amount: 900_000 });
  await aSpend({ month: "2026-09", spent_date: "2026-09-19", channel: "society", amount: 200_000 });

  await insertJob({ id: "look-1", created_at: "2026-09-16T06:00:00.000Z" });
  await insertJob({ id: "look-2", parent_job_id: "look-1", created_at: "2026-09-16T06:10:00.000Z" });
});

describe("the acquisition figures", () => {
  it("count each client once by their channel, with the week's spend, revenue before GST, and first try-ons", async () => {
    const answer = await figures("first");

    expect(answer.status).toBe(200);
    expect(await answer.json()).toMatchObject({
      period: "week",
      from: "2026-09-14",
      to: "2026-09-20",
      by: "first",
      money: true,
      rows: [
        {
          channel: "google_ads",
          spend: 500_000,
          leads: 1,
          consults_booked: 1,
          consults_done: 1,
          first_fits: 1,
          first_fit_revenue: 3_000_000,
          revenue: 3_000_000,
        },
        { channel: "direct", ...NOTHING, leads: 1, consults_booked: 1 },
        { channel: "society", ...NOTHING, spend: 200_000 },
      ],
      totals: {
        spend: 700_000,
        leads: 2,
        consults_booked: 2,
        consults_done: 1,
        first_fits: 1,
        first_fit_revenue: 3_000_000,
        revenue: 3_000_000,
      },
      cohorts: [{ channel: "google_ads", clients: 1, d30: 3_000_000, d90: 3_000_000, d180: 3_000_000 }],
      cohort_complete: { d30: false, d90: false, d180: false },
      heard: [{ heard_from: "google", channel: "google_ads", clients: 1 }],
      tryons: 1,
    });
  });

  it("tell the first fits' revenue from every payment's, each before GST and less what went back", async () => {
    // A client with no channel of their own: a service visit half refunded, and a late fee.
    const regular = await aPerson();
    await aPayment({ person_id: regular.id, net: 200_000, refunded_amount: 118_000, status: "partially_refunded" });
    await aPayment({ person_id: regular.id, net: 50_000, kind: "late_fee" });
    // None of these count: one that failed, one the week after, and a test record's.
    await aPayment({ person_id: regular.id, net: 900_000, status: "failed", captured_at: null });
    await aPayment({ person_id: regular.id, net: 900_000, captured_at: "2026-09-21T08:00:00.000Z" });
    const tester = await aPerson({ test_record: 1 });
    await aPayment({ person_id: tester.id, net: 900_000 });

    const { rows, totals } = await (
      await figures("first")
    ).json<{ rows: { channel: string }[]; totals: Record<string, number> }>();

    expect(rows.find((row) => row.channel === "google_ads")).toMatchObject({
      first_fit_revenue: 3_000_000,
      revenue: 3_000_000,
    });
    expect(rows.find((row) => row.channel === "direct")).toMatchObject({ first_fit_revenue: 0, revenue: 150_000 });
    expect(totals).toMatchObject({ first_fit_revenue: 3_000_000, revenue: 3_150_000 });
  });

  it("put everything of a client's under the link ops tagged them to, and back when the tag comes off", async () => {
    const link = await writeRow(
      "campaign_links",
      { kind: "society", utm_source: "society", utm_medium: "offline", utm_campaign: "palm-court" },
      {
        id: crypto.randomUUID(),
        name: "Palm Court",
        slug: "palm-court",
        code: "PALM22",
        created_by: "growth@maneman.test",
        created_at: "2026-09-01T00:00:00.000Z",
      },
    );
    const byChannel = async () => {
      const { rows } = await (await figures("first")).json<{ rows: Record<string, unknown>[] }>();
      return rows.find((row) => row.channel === "society");
    };
    const before = await byChannel();
    const fitted = await env.DB.prepare(
      "SELECT person_id FROM conversions WHERE event = 'first_fit_paid' AND attributed_channel = 'google_ads'",
    ).first<string>("person_id");
    const personId = fitted ?? "";
    const change = {
      personId,
      actor: { kind: "staff", id: "asha@maneman.test" },
      requestId: "tag",
      now: NOW,
      reach: null,
    } as const;
    expect(await tagToLink(env.DB, { ...change, linkId: link.id ?? "" })).toBe("tagged");
    expect(await byChannel()).toMatchObject({
      leads: 1,
      consults_booked: 1,
      consults_done: 1,
      first_fits: 1,
      first_fit_revenue: 3_000_000,
      revenue: 3_000_000,
    });
    await removeLinkTag(env.DB, change);
    expect(await byChannel()).toEqual(before);
  });

  it("put a payment's revenue under the channel recorded when it was paid, by last touch too", async () => {
    const { rows } = await (
      await figures("last")
    ).json<{ rows: { channel: string; first_fit_revenue: number; revenue: number }[] }>();

    expect(rows.find((row) => row.channel === "meta_ads")).toMatchObject({
      first_fit_revenue: 3_000_000,
      revenue: 3_000_000,
    });
  });

  it("count as told what a client said on the call that brought them, and not a channel a code settled since", async () => {
    const consultedFrom = async (called: string, channel: string) => {
      const { id = "" } = await aPerson();
      const touch = crypto.randomUUID();
      const at = "2026-09-15T06:00:00.000Z";
      await writeRow("touches", {}, { id: touch, at, via: "call", person_id: id, channel: called, campaign_signal: 1 });
      await writeRow(
        "person_attribution",
        {},
        {
          person_id: id,
          first_touch_id: touch,
          last_touch_id: touch,
          attributed_channel: channel,
          last_touch_channel: called,
          updated_at: at,
        },
      );
      await aConversion({
        person_id: id,
        event: "consult_done",
        occurred_at: "2026-09-17T05:00:00.000Z",
        attributed_channel: channel,
        last_touch_channel: called,
      });
    };
    await consultedFrom("society", "society");
    await consultedFrom("direct", "direct");
    await consultedFrom("phone", "phone");
    await consultedFrom("meta_ads", "referral");

    const { heard } = await (await figures("first")).json<{ heard: object[] }>();
    expect(heard).toHaveLength(5);
    expect(heard).toEqual(
      expect.arrayContaining([
        { heard_from: "society", channel: "society", clients: 1 },
        { heard_from: "other", channel: "direct", clients: 1 },
        { heard_from: "not_asked", channel: "phone", clients: 1 },
        { heard_from: "not_asked", channel: "referral", clients: 1 },
      ]),
    );
  });

  it("count a month's payouts to partners as their channel's spend, on the month's first day", async () => {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO referral_channels (id, name, code, friend_visits, valid_days, commission, created_by, created_at)
         VALUES ('rc1', 'Looks Salon', 'LSK7P2QX', 2, 180, 150000, 'growth@maneman.in', '2026-09-01T00:00:00.000Z')`,
      ),
      env.DB.prepare(
        `INSERT INTO partner_payouts (id, channel_id, month, amount, paid_on, reference, recorded_by, recorded_at)
         VALUES ('pp1', 'rc1', '2026-09', 150000, '2026-09-05', 'UTR0905', 'finance@maneman.in', '2026-09-05T00:00:00.000Z')`,
      ),
    ]);
    const answer = await request(
      appFor("local", fakeDependencies(), {}, "ops"),
      "/api/growth/acquisition?period=month&starting=2026-09-01",
    );
    const { rows } = await answer.json<{ rows: { channel: string; spend: number }[] }>();

    expect(rows.find((row) => row.channel === "partner")?.spend).toBe(150_000);
  });

  it("send no revenue to a login that may not see money", async () => {
    await enforce();
    await listStaff("growth@maneman.in", ["growth:view:national"]);
    const answer = await (
      await figures("first", opsAs(person("growth@maneman.in")))
    ).json<{
      money: boolean;
      rows: Record<string, unknown>[];
      totals: Record<string, unknown>;
      cohorts?: unknown;
    }>();

    expect(answer.money).toBe(false);
    expect(answer.cohorts).toBeUndefined();
    expect(Object.keys(answer.totals)).not.toContain("revenue");
    expect(answer.rows.flatMap(Object.keys)).not.toContain("first_fit_revenue");
    expect(answer.totals).toMatchObject({ leads: 2, spend: 700_000 });
  });

  it("put the same clients under their last touch's channel when asked", async () => {
    const { rows } = await (await figures("last")).json<{ rows: { channel: string; leads: number }[] }>();

    expect(rows.map((row) => [row.channel, row.leads])).toEqual([
      ["google_ads", 0],
      ["meta_ads", 1],
      ["direct", 1],
      ["society", 0],
    ]);
  });
});
