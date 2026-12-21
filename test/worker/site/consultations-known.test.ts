// Booking from the public site (docs/decisions/0051-booking-from-the-site.md): the same path the
// referral landing takes, without an invite. NOW is Monday 21 September 2026, noon in India.
// Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { fileInbound } from "../../../src/domain/care/file-inbound.ts";
import { leadFromMessage } from "../../../src/domain/care/leads-from-chats.ts";
import { stopBeforeKnown } from "../../../src/domain/messages/stop-messages.ts";
import { fakeQueue, leaseRefused, markDatabase, NOW, request, withProof } from "../helpers.ts";
import { aLead } from "../fixtures/index.ts";
import {
  ADDRESS,
  pincode,
  VISITOR,
  post,
  site,
  ALL_QUESTIONS,
  BOOKED_MORNING,
  PERSON_KEY,
} from "./consultations-fixtures.ts";

beforeEach(async () => {
  await markDatabase();
  await env.DB.prepare(
    "INSERT INTO technicians (id, fsm_id, name, initials, active, updated_at, city, fits_trained) VALUES ('t1', 't1', 'Imran Qureshi', 'IQ', 1, ?1, 'Gurgaon', 1)",
  )
    .bind(NOW.toISOString())
    .run();
});

// A friend who opened an invite, left, and booked later on /book: the site remembers the invite's code for 30 days,
// says who is told of the fit beside it, and sends it, and the booking is attributed as the landing's is
// (docs/decisions/0089-an-invite-is-not-lost.md).
describe("an invite the browser remembered", () => {
  const REFERRER = "11111111-1111-4111-8111-111111111111";
  const bindings = () => ({ CRM_QUEUE: fakeQueue(), MESSAGE_QUEUE: fakeQueue() });
  const book = async (inviteCode: string, told: object = { invite_told: true }) =>
    request(
      site(),
      "/api/consultation",
      post(
        await withProof({
          ...VISITOR,
          pincode: "122018",
          date: "2026-09-23",
          window: "morning",
          consent: true,
          terms: true,
          address: ADDRESS,
          invite_code: inviteCode,
          ...told,
        }),
      ),
      bindings(),
    );
  const attributions = () =>
    env.DB.prepare("SELECT code, via, pincode, grant_state, told_notice FROM referral_attributions").all();

  beforeEach(async () => {
    await pincode("122018", "Gurgaon South City II", "Gurgaon", true);
    await env.DB.prepare(
      "INSERT INTO people (id, created_at, mobile_e164, name) VALUES (?1, ?2, '+919810000001', 'Rohit Malhotra')",
    )
      .bind(REFERRER, NOW.toISOString())
      .run();
    await env.DB.prepare(
      "INSERT INTO referral_codes (code, person_id, created_at, updated_at) VALUES ('RM4K7P', ?1, ?2, ?2)",
    )
      .bind(REFERRER, NOW.toISOString())
      .run();
  });

  it("attributes the consultation to the invite, whose credits then apply", async () => {
    const answer = await book("rm4k7p");
    expect(answer.status).toBe(201);
    expect(await answer.json()).toEqual({
      state: "booked",
      date: "2026-09-23",
      window: "morning",
      hours: { start: "09:00", end: "12:00" },
      starts_at: "2026-09-23T03:30:00.000Z",
      arrives_by: "2026-09-23T04:00:00.000Z",
      area: "Gurgaon South City II",
      credits: true,
      invite: "valid",
      one_visit: false,
      pay_url: null,
      hold_id: null,
      discount_code: null,
      questions: ALL_QUESTIONS,
      person_key: PERSON_KEY,
    });
    expect((await attributions()).results).toEqual([
      {
        code: "RM4K7P",
        via: "consultation",
        pincode: "122018",
        grant_state: "pending",
        told_notice: "invite-told-book-v1",
      },
    ]);
  });

  // docs/decisions/0396-whoever-writes-is-a-lead.md: a message makes a person, and no client.
  it("counts for someone who had only written to us, who takes the name they book under", async () => {
    const mobileE164 = `+91${VISITOR.mobile}`;
    await fileInbound(env.DB, { mobileE164, text: "Hello", providerMessageId: "wa-1", at: NOW });
    const making = { environment: "local", requestId: "r", now: NOW, stopBeforeKnown } as const;
    await leadFromMessage(env.DB, { ...making, mobileE164, name: "KB" });

    expect(await (await book("RM4K7P")).json()).toMatchObject({ state: "booked", credits: true, invite: "valid" });
    const friend = env.DB.prepare("SELECT name, name_unproved, contactable FROM people WHERE mobile_e164 = ?1");
    expect(await friend.bind(mobileE164).first()).toEqual({
      name: VISITOR.name,
      name_unproved: 0,
      contactable: 1,
    });
  });

  // A booking that failed after the hold was written answered 500, and the invite
  // and the lead were never recorded. The cron books the hold half an hour on.
  it("attributes the invite and leaves the lead when the booking fails after the hold is written", async () => {
    const crm = fakeQueue();
    const answer = await request(
      site(),
      "/api/consultation",
      post(
        await withProof({
          ...VISITOR,
          pincode: "122018",
          date: "2026-09-23",
          window: "morning",
          consent: true,
          terms: true,
          address: ADDRESS,
          invite_code: "RM4K7P",
          invite_told: true,
        }),
      ),
      { DB: leaseRefused(env.DB), CRM_QUEUE: crm, MESSAGE_QUEUE: fakeQueue() },
    );

    expect(answer.status).toBe(201);
    expect(await answer.json()).toMatchObject({ state: "booked", credits: true, invite: "valid" });
    expect((await attributions()).results).toEqual([expect.objectContaining({ code: "RM4K7P", via: "consultation" })]);
    expect(crm.sent).toEqual([{ lead_id: expect.any(String) as string, request_id: expect.any(String) as string }]);
    // Held and confirmed: what the cron books once the half hour has passed.
    const hold = await env.DB.prepare("SELECT state, confirmed_at IS NOT NULL AS confirmed FROM slot_holds").first();
    expect(hold).toEqual({ state: "held", confirmed: 1 });
  });

  // The friend is told who hears of their fit before /book sends the invite, or the invite is not sent.
  it("books without the invite when the form did not say who is told of the fit", async () => {
    const answer = await book("RM4K7P", {});
    expect(answer.status).toBe(201);
    expect(await answer.json()).toMatchObject({ state: "booked", credits: false, invite: "unknown" });
    expect((await attributions()).results).toEqual([]);
  });

  it.each([
    ["a code we do not have", "ZZ9999"],
    ["something not shaped like a code", "not a code!"],
  ])("books without an invite for %s, never refusing the booking", async (_, inviteCode) => {
    const answer = await book(inviteCode);
    expect(answer.status).toBe(201);
    expect(await answer.json()).toMatchObject({ state: "booked", credits: false, invite: "unknown" });
    expect((await attributions()).results).toEqual([]);
  });

  it("holds the invite for someone who joins a waitlist instead", async () => {
    await pincode("400050", "Bandra", "Mumbai", false);
    const answer = await request(
      site(),
      "/api/waitlist",
      post({
        ...VISITOR,
        pincode: "400050",
        contact_consent: true,
        launch_alert: false,
        invite_code: "RM4K7P",
        invite_told: true,
      }),
      bindings(),
    );
    expect(answer.status).toBe(201);
    expect(await answer.json()).toEqual({ area: "Bandra", credits: true, invite: "valid" });
    expect((await attributions()).results).toEqual([
      {
        code: "RM4K7P",
        via: "waitlist",
        pincode: "400050",
        grant_state: "pending",
        told_notice: "invite-told-book-v1",
      },
    ]);
    const entry = await env.DB.prepare("SELECT referral_code FROM waitlist_entries").first();
    expect(entry).toEqual({ referral_code: "RM4K7P" });
  });

  it("gives the referrer no credits for their own invite", async () => {
    const answer = await request(
      site(),
      "/api/consultation",
      post(
        await withProof({
          ...VISITOR,
          mobile: "9810000001",
          pincode: "122018",
          date: "2026-09-23",
          window: "morning",
          consent: true,
          terms: true,
          address: ADDRESS,
          invite_code: "RM4K7P",
          invite_told: true,
        }),
      ),
      bindings(),
    );
    expect(answer.status).toBe(201);
    expect(await answer.json()).toMatchObject({ credits: false, invite: "valid" });
    expect((await attributions()).results).toEqual([]);
  });
});

// A form anyone can fill in with a number (docs/decisions/0068-a-paid-hold-is-kept.md). Every booking proves its
// number with a WhatsApp code first, so a number we know is told why nothing was booked, on the page and on WhatsApp
// (docs/decisions/0285-every-site-booking-is-a-sign-in.md).
describe("a number the site already knows", () => {
  const book = async (body: object, settings = {}) =>
    request(
      site(settings),
      "/api/consultation",
      post(await withProof({ ...VISITOR, pincode: "122018", consent: true, terms: true, address: ADDRESS, ...body })),
      { CRM_QUEUE: fakeQueue() },
    );
  const count = async (sql: string) => (await env.DB.prepare(sql).first<{ n: number }>())?.n;
  const karans = "(SELECT id FROM people WHERE mobile_e164 = '+919810000002')";
  /** What the number's owner was told on WhatsApp, oldest first. */
  const told = async () => {
    const rows = await env.DB.prepare(
      `SELECT kind FROM outbound_messages WHERE person_id = ${karans} ORDER BY created_at, rowid`,
    ).all<{ kind: string }>();
    return rows.results.map((row) => row.kind);
  };

  /** What a client past their consultation is answered: their visits are booked in the app. */
  const IN_THE_APP = { state: "not_booked", reason: "book_in_app", consultation: null, person_key: PERSON_KEY };

  async function fittedClient() {
    await env.DB.prepare(
      "INSERT INTO people (id, created_at, mobile_e164, name) VALUES ('p-fitted', ?1, '+919810000002', 'Karan Bhatia')",
    )
      .bind(NOW.toISOString())
      .run();
    await env.DB.prepare(
      `INSERT INTO appointments (id, fsm_id, person_id, type, status, window_start, window_end, synced_at)
       VALUES ('fit', 'fit', 'p-fitted', 'first_fit', 'completed', '2026-08-01T03:30:00.000Z',
         '2026-08-01T06:30:00.000Z', ?1)`,
    )
      .bind(NOW.toISOString())
      .run();
  }

  beforeEach(async () => {
    await pincode("122018", "Gurgaon South City II", "Gurgaon", true);
  });

  it("with a consultation to come is told it, books nothing more, and is told on WhatsApp too", async () => {
    expect((await book({ date: "2026-09-23", window: "morning" })).status).toBe(201);
    const again = await book({ name: "Somebody Else", date: "2026-09-24", window: "evening" });

    expect(again.status).toBe(201);
    const { date, window, hours, starts_at: startsAt, arrives_by: arrivesBy } = BOOKED_MORNING;
    expect(await again.json()).toEqual({
      state: "not_booked",
      reason: "consultation_exists",
      consultation: { date, window, hours, starts_at: startsAt, arrives_by: arrivesBy },
      person_key: PERSON_KEY,
    });
    expect(await count(`SELECT COUNT(*) AS n FROM slot_holds WHERE person_id = ${karans}`)).toBe(1);
    expect(await count(`SELECT COUNT(*) AS n FROM consents WHERE person_id = ${karans}`)).toBe(1);
    expect(await count(`SELECT COUNT(*) AS n FROM leads WHERE person_id = ${karans}`)).toBe(1);
    expect(await told()).toEqual(["consultation_confirmation", "consultation_exists"]);
  });

  // Its WhatsApp code proved the number, so the page may measure it as the person it is (docs/posthog/DESIGN.md).
  it("is answered with the key PostHog measures it under, booked or not", async () => {
    const first = await (await book({ date: "2026-09-23", window: "morning" })).json<{ person_key: string }>();
    expect(first.person_key).toMatch(/^[0-9a-f]{32}$/);
    const again = await book({ date: "2026-09-24", window: "evening" });
    expect(await again.json()).toMatchObject({ state: "not_booked", person_key: first.person_key });
  });

  it("is told why whatever start it asked for, today's included", async () => {
    await fittedClient();
    const answer = await book({ date: "2026-09-21", window: "evening", starts_at: "2026-09-21T10:30:00.000Z" });
    expect(answer.status).toBe(201);
    expect(await answer.json()).toEqual(IN_THE_APP);
  });

  // A known number's answer named the window asked for, a new number's the window its start fell in.
  it("is refused a start outside its window on any day, as a new number is", async () => {
    await fittedClient();
    const mismatched = { date: "2026-09-24", window: "evening", starts_at: "2026-09-24T03:30:00.000Z" };
    for (const answer of [await book(mismatched), await book({ ...mismatched, mobile: "9810000003" })]) {
      expect(answer.status).toBe(400);
      expect(await answer.json()).toMatchObject({ error: { code: "invalid_request", fields: ["starts_at"] } });
    }
  });

  it("takes the call it was owed as a lead off the board as booked, by the client", async () => {
    await env.DB.prepare(
      "INSERT INTO people (id, created_at, mobile_e164, name, contactable) VALUES ('p-lead', ?1, '+919810000002', 'Karan Bhatia', 1)",
    )
      .bind(NOW.toISOString())
      .run();
    await aLead("p-lead", { source: "form", created_at: new Date(NOW.getTime() - 5 * 60_000).toISOString() });
    expect(await (await book({ date: "2026-09-23", window: "morning" })).json()).toMatchObject({ state: "booked" });

    const exits = await env.DB.prepare("SELECT task_group, subject_id, how, closed_by FROM task_exits").all();
    expect(exits.results).toEqual([
      { task_group: "lead_to_contact", subject_id: "p-lead", how: "visit_booked", closed_by: "client" },
    ]);
  });

  it("is never renamed by the form", async () => {
    await book({ date: "2026-09-23", window: "morning" });
    await request(
      site(),
      "/api/waitlist",
      post({ ...VISITOR, name: "Somebody Else", pincode: "400050", contact_consent: true, launch_alert: false }),
    );
    expect(await env.DB.prepare("SELECT name FROM people").all()).toMatchObject({
      results: [{ name: "Karan Bhatia" }],
    });
  });

  it("books no consultation for a client past them, and tells them on the page and WhatsApp to book in the app", async () => {
    await fittedClient();
    const answer = await book({ date: "2026-09-23", window: "morning" });
    expect(answer.status).toBe(201);
    expect(await answer.json()).toEqual(IN_THE_APP);
    expect(await count("SELECT COUNT(*) AS n FROM slot_holds")).toBe(0);
    expect(await count("SELECT COUNT(*) AS n FROM consents")).toBe(0);
    expect(await told()).toEqual(["book_in_app"]);
  });

  it("is told why when nobody is free as well, since nothing would be booked for it anyway", async () => {
    await fittedClient();
    await env.DB.prepare("UPDATE technicians SET active = 0").run();
    const answer = await book({ date: "2026-09-23", window: "morning" });
    expect(answer.status).toBe(201);
    expect(await answer.json()).toEqual(IN_THE_APP);
    expect(await told()).toEqual(["book_in_app"]);
  });

  it("is told why while self-serve booking is off too, and leaves ops nothing", async () => {
    await fittedClient();
    const answer = await book(
      { date: "2026-09-23", window: "morning" },
      { selfServeBooking: false, selfServeConsultations: false },
    );
    expect(await answer.json()).toEqual(IN_THE_APP);
    expect(await count("SELECT COUNT(*) AS n FROM consultation_requests")).toBe(0);
    expect(await told()).toEqual(["book_in_app"]);
  });

  it("leaves no person, consent or address behind when the window has gone", async () => {
    await env.DB.prepare("UPDATE technicians SET active = 0").run();
    const answer = await book({ date: "2026-09-23", window: "morning" });
    expect(answer.status).toBe(409);
    expect(await count("SELECT COUNT(*) AS n FROM people")).toBe(0);
    expect(await count("SELECT COUNT(*) AS n FROM consents")).toBe(0);
    expect(await count("SELECT COUNT(*) AS n FROM addresses")).toBe(0);
  });

  it("asks ops instead, holding nothing, on a day the price book charges for a consultation", async () => {
    await env.DB.prepare(
      "INSERT INTO price_book (item, tier, amount_ex_gst, gst_percent, valid_from) VALUES ('consultation', 'standard', 50000, 0, '2026-09-23')",
    ).run();
    const answer = await book({ date: "2026-09-23", window: "morning" });
    expect(await answer.json()).toMatchObject({ state: "requested" });
    expect(await count("SELECT COUNT(*) AS n FROM appointments")).toBe(0);
    expect(await count("SELECT COUNT(*) AS n FROM consultation_requests")).toBe(1);
  });

  it("holds nothing on a day ops blacked out", async () => {
    await env.DB.prepare("INSERT INTO visit_blackouts (date, reason) VALUES ('2026-09-23', 'Dussehra')").run();
    const answer = await book({ date: "2026-09-23", window: "morning" });
    expect(answer.status).toBe(409);
    expect(await count("SELECT COUNT(*) AS n FROM slot_holds")).toBe(0);
  });
});
