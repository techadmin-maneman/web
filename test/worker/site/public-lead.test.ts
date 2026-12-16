// The name and number /book asks for first, kept as a lead before the visit is chosen
// (docs/decisions/0116-book-asks-for-the-name-and-number-first.md). NOW is Monday 21 September 2026, noon in India.
// Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { leadPincode } from "../../../src/domain/booking/public-lead.ts";
import { aHold, aTechnician } from "../fixtures/index.ts";
import { fakeQueue, markDatabase, NOW, provedNumberCode, request } from "../helpers.ts";
import { PERSON_KEY, pincode, post, site, VISITOR } from "./consultations-fixtures.ts";

const LEFT = { name: "Karan Bhatia", mobile: "9810000002", consent: true, terms: true, turnstile_token: "token" };
const MOBILE = "+919810000002";
const EVENT = "5b2f7a1e-0c3d-4e8b-9a6f-2d1c0b9e8a7f";

const leave = (body: object = LEFT, crm = fakeQueue()) =>
  request(site(), "/api/lead", post(body), { CRM_QUEUE: crm, MESSAGE_QUEUE: fakeQueue() });

const serve = (body: object) =>
  request(site(), "/api/lead/served", post(body), { CRM_QUEUE: fakeQueue(), MESSAGE_QUEUE: fakeQueue() });

/** Book pressed for 122018 with a code entered at NOW, unless `over` says otherwise. */
const bookPressed = async (over: object = {}) => ({
  mobile: LEFT.mobile,
  number_code_id: await provedNumberCode(MOBILE),
  pincode: "122018",
  event_id: EVENT,
  ...over,
});

const rows = (sql: string) =>
  env.DB.prepare(sql)
    .all()
    .then((all) => all.results);

beforeEach(async () => {
  await markDatabase();
});

describe("POST /api/lead", () => {
  it("keeps a new number's name, its agreement and a lead with no date yet, and sends the lead to the CRM", async () => {
    const crm = fakeQueue();
    const answer = await leave({ ...LEFT, attribution: { utm_source: "google", utm_campaign: "launch" } }, crm);

    expect(answer.status).toBe(201);
    expect(await answer.json()).toEqual({});
    expect(await rows("SELECT name, mobile_e164, contactable FROM people")).toEqual([
      { name: "Karan Bhatia", mobile_e164: "+919810000002", contactable: 1 },
    ]);
    expect(await rows("SELECT purpose, notice_version, source, granted FROM consents")).toEqual([
      { purpose: "whatsapp_visits", notice_version: "site-consultation-v2", source: "site_booking", granted: 1 },
    ]);
    const leads = await rows("SELECT id, source, city, proposed_visit_date, utm_source, utm_campaign FROM leads");
    expect(leads).toEqual([
      {
        id: expect.any(String) as string,
        source: "form",
        city: null,
        proposed_visit_date: null,
        utm_source: "google",
        utm_campaign: "launch",
      },
    ]);
    expect(crm.sent).toEqual([expect.objectContaining({ lead_id: leads[0]?.id })]);
  });

  it("records one lead_submit conversion with the given event_id when the lead row is saved", async () => {
    await leave({ ...LEFT, event_id: EVENT });
    const [lead] = await rows("SELECT id FROM leads");
    expect(await rows("SELECT event_id, event, subject_id, meta_state FROM conversions")).toEqual([
      { event_id: EVENT, event: "lead_submit", subject_id: lead?.id, meta_state: "pending" },
    ]);
  });

  it("keeps one lead for a number left twice in a day", async () => {
    await leave();
    const again = await leave({ ...LEFT, name: "Karan B" });

    expect(again.status).toBe(201);
    expect(await rows("SELECT COUNT(*) AS n FROM leads")).toEqual([{ n: 1 }]);
    expect(await rows("SELECT name FROM people")).toEqual([{ name: "Karan Bhatia" }]);
  });

  // The form tells nobody whether a number is a client's, and a client is followed up already.
  it("answers a client's number as any other, and writes nothing of them", async () => {
    await env.DB.prepare(
      "INSERT INTO people (id, created_at, mobile_e164, name, contactable) VALUES ('p1', ?1, '+919810000002', 'Karan Bhatia', 0)",
    )
      .bind(NOW.toISOString())
      .run();
    await env.DB.prepare(
      `INSERT INTO consultation_requests (id, person_id, pincode, requested_date, requested_window, created_at)
       VALUES ('r1', 'p1', '122018', '2026-09-25', 'afternoon', ?1)`,
    )
      .bind(NOW.toISOString())
      .run();

    const answer = await leave({ ...LEFT, name: "Someone Else" });

    expect(answer.status).toBe(201);
    expect(await answer.json()).toEqual({});
    expect(await rows("SELECT name, contactable FROM people")).toEqual([{ name: "Karan Bhatia", contactable: 0 }]);
    expect(await rows("SELECT COUNT(*) AS n FROM leads")).toEqual([{ n: 0 }]);
    expect(await rows("SELECT COUNT(*) AS n FROM consents")).toEqual([{ n: 0 }]);
  });

  // No code proved the number, so the page goes on measuring an anonymous visitor (docs/posthog/DESIGN.md).
  it("answers a lead, and a place on the waitlist, with no key for PostHog", async () => {
    expect(await (await leave()).json()).not.toHaveProperty("person_key");
    await pincode("400050", "Bandra", "Mumbai", false);
    const listed = await request(
      site(),
      "/api/waitlist",
      post({ ...VISITOR, pincode: "400050", contact_consent: true, launch_alert: true }),
      { CRM_QUEUE: fakeQueue(), MESSAGE_QUEUE: fakeQueue() },
    );
    expect(listed.status).toBe(201);
    expect(await listed.json()).not.toHaveProperty("person_key");
  });

  it("refuses a number that is not a mobile, and goes nowhere without the agreement", async () => {
    const notMobile = await leave({ ...LEFT, mobile: "5876543210" });
    expect(notMobile.status).toBe(400);
    expect(await notMobile.json()).toMatchObject({ error: { code: "invalid_request", fields: ["mobile"] } });

    const { consent: _consent, ...withoutConsent } = LEFT;
    const unagreed = await leave(withoutConsent);
    expect(unagreed.status).toBe(400);
    expect(await rows("SELECT COUNT(*) AS n FROM people")).toEqual([{ n: 0 }]);
  });

  // A city page's hero form agrees under its one line, not /book's boxes, and the consent says so (ADR 0364).
  it("records a city hero's line as the agreement where the form names it, and refuses any other line", async () => {
    expect((await leave({ ...LEFT, notice: "landing-line-v1" })).status).toBe(201);
    expect(await rows("SELECT notice_version, source FROM consents")).toEqual([
      { notice_version: "landing-line-v1", source: "site_booking" },
    ]);

    const other = await leave({ ...LEFT, mobile: "9810000003", notice: "site-consultation-v2" });
    expect(other.status).toBe(400);
    // The hero shows no ad line, so a lead naming both lines was shown neither as it says.
    const both = await leave({
      ...LEFT,
      mobile: "9810000004",
      notice: "landing-line-v1",
      ad_notice: "ad-measurement-v1",
    });
    expect(both.status).toBe(400);
    expect(await both.json()).toMatchObject({ error: { code: "invalid_request", fields: ["notice"] } });
    expect(await rows("SELECT COUNT(*) AS n FROM people")).toEqual([{ n: 1 }]);
  });

  // /book's first press, before the code: the lead is kept, and the ads hear of it only at Book (ADR 0363).
  it("records a lead_submit conversion even when no event_id is sent", async () => {
    const answer = await leave();

    expect(answer.status).toBe(201);
    expect(await rows("SELECT COUNT(*) AS n FROM leads")).toEqual([{ n: 1 }]);
    expect(await rows("SELECT COUNT(*) AS n FROM conversions")).toEqual([{ n: 1 }]);
  });
});

/** What each lead says of how far its person got. */
const marks = () =>
  rows("SELECT number_proved_at, pincode, pincode_at, pincode_served FROM leads ORDER BY created_at, id");
const UNMARKED = { number_proved_at: null, pincode: null, pincode_at: null, pincode_served: null };
const AT = NOW.toISOString();

// How far someone got who then stops (docs/decisions/0391-cohorts-before-a-booking.md).
describe("a lead left with a number proved already", () => {
  it("is marked proved where a code proved it in the last 30 minutes, as /try's gate may have", async () => {
    const entered = new Date(NOW.getTime() - 29 * 60_000);
    await provedNumberCode(MOBILE, entered);
    expect((await leave()).status).toBe(201);
    expect(await marks()).toEqual([{ ...UNMARKED, number_proved_at: AT }]);
  });

  it("is not where the code is older, or another number's", async () => {
    await provedNumberCode(MOBILE, new Date(NOW.getTime() - 31 * 60_000));
    await provedNumberCode("+919810000003");
    await leave();
    expect(await marks()).toEqual([UNMARKED]);
  });

  it("is marked where they left it earlier that day and proved the number elsewhere since", async () => {
    await leave();
    expect(await marks()).toEqual([UNMARKED]);
    await provedNumberCode(MOBILE);
    await leave();
    expect(await marks()).toEqual([{ ...UNMARKED, number_proved_at: AT }]);
  });

  it("is kept all the same where it cannot be marked", async () => {
    await provedNumberCode(MOBILE);
    await env.DB.exec("CREATE TRIGGER no_marks BEFORE UPDATE ON leads BEGIN SELECT RAISE(ABORT, 'down'); END");
    try {
      expect((await leave()).status).toBe(201);
    } finally {
      await env.DB.exec("DROP TRIGGER no_marks");
    }
    expect(await marks()).toEqual([UNMARKED]);
  });
});

describe("POST /api/lead/pincode", () => {
  beforeEach(async () => {
    await pincode("122018", "Sector 65", "Gurgaon", true);
    await pincode("400050", "Bandra", "Mumbai", false);
  });

  const give = async (pin: string, over: object = {}) =>
    request(
      site(),
      "/api/lead/pincode",
      post({ mobile: LEFT.mobile, number_code_id: await provedNumberCode(MOBILE), pincode: pin, ...over }),
    );

  it("keeps the last pincode given with the lead, and whether we took new clients there", async () => {
    await leave();
    expect((await give("122018")).status).toBe(204);
    expect(await marks()).toEqual([{ number_proved_at: AT, pincode: "122018", pincode_at: AT, pincode_served: 1 }]);

    for (const pin of ["400050", "560001"]) {
      expect((await give(pin)).status).toBe(204);
      expect(await marks()).toEqual([{ number_proved_at: AT, pincode: pin, pincode_at: AT, pincode_served: 0 }]);
    }
    expect(await rows("SELECT city FROM leads")).toEqual([{ city: null }]);
  });

  it("is kept with the latest lead alone", async () => {
    await leave();
    await env.DB.prepare("UPDATE leads SET created_at = ?1")
      .bind(new Date(NOW.getTime() - 25 * 60 * 60_000).toISOString())
      .run();
    await leave();
    await give("122018");
    expect(await marks()).toMatchObject([UNMARKED, { pincode: "122018" }]);
  });

  it("refuses a number no code proved, and changes nothing", async () => {
    await leave();
    const answer = await give("122018", { number_code_id: crypto.randomUUID() });
    expect(answer.status).toBe(403);
    expect(await answer.json()).toMatchObject({ error: { code: "number_not_proved" } });
    expect((await give("122018", { mobile: "5876543210" })).status).toBe(400);
    expect(await marks()).toEqual([UNMARKED]);
  });

  it("answers a client's number, and one that left no lead, as any other, and writes nothing", async () => {
    await leave();
    await env.DB.prepare(
      `INSERT INTO consultation_requests (id, person_id, pincode, requested_date, requested_window, created_at)
       SELECT 'r1', id, '122018', '2026-09-25', 'afternoon', ?1 FROM people`,
    )
      .bind(AT)
      .run();
    expect((await give("122018")).status).toBe(204);
    const nobody = "9810000003";
    const proof = await provedNumberCode(`+91${nobody}`);
    expect((await give("122018", { mobile: nobody, number_code_id: proof })).status).toBe(204);
    expect(await marks()).toEqual([UNMARKED]);
  });

  it("is kept for someone whose time held was let go unpaid, and for no one erased since", async () => {
    await leave();
    const [{ id: person_id }] = (await rows("SELECT id FROM people")) as [{ id: string }];
    const { id: technician_id = "" } = await aTechnician();
    await aHold({ person_id, technician_id });
    await give("122018");
    expect(await marks()).toEqual([UNMARKED]);

    await env.DB.prepare("UPDATE slot_holds SET state = 'released'").run();
    await give("122018");
    expect(await marks()).toMatchObject([{ pincode: "122018" }]);

    await env.DB.prepare("UPDATE people SET erased_at = ?1").bind(AT).run();
    await leadPincode(env.DB, { personId: person_id, pincode: "400050", served: false, now: NOW });
    expect(await marks()).toMatchObject([{ pincode: "122018" }]);
  });

  it("refuses a thirty-first pincode in a day for one number", async () => {
    await leave();
    for (let given = 0; given < 30; given++) expect((await give("122018")).status).toBe(204);
    expect((await give("122018")).status).toBe(429);
  });
});

describe("POST /api/lead/served", () => {
  beforeEach(async () => {
    await pincode("122018", "Sector 65", "Gurgaon", true);
    await pincode("400050", "Bandra", "Mumbai", false);
  });

  it("refuses a number no code proved, and changes nothing", async () => {
    await leave();
    const answer = await serve(await bookPressed({ number_code_id: crypto.randomUUID() }));

    expect(answer.status).toBe(403);
    expect(await answer.json()).toMatchObject({ error: { code: "number_not_proved" } });
    expect(await rows("SELECT city FROM leads")).toEqual([{ city: null }]);
    expect(await rows("SELECT COUNT(*) AS n FROM conversions")).toEqual([{ n: 1 }]);
  });

  it("refuses a proof older than 30 minutes", async () => {
    await leave();
    const old = await provedNumberCode(MOBILE, new Date(NOW.getTime() - 31 * 60_000));
    const answer = await serve(await bookPressed({ number_code_id: old }));

    expect(answer.status).toBe(403);
    expect(await answer.json()).toMatchObject({ error: { code: "number_not_proved" } });
  });

  it("refuses a pincode that takes no new clients: one not served, and one paused", async () => {
    await leave();
    await pincode("122019", "Sector 66", "Gurgaon", true);
    await env.DB.prepare("UPDATE serviceable_pincodes SET paused_until = '2026-10-01' WHERE pincode = '122019'").run();

    for (const pin of ["400050", "122019"]) {
      const answer = await serve(await bookPressed({ pincode: pin }));
      expect(answer.status).toBe(422);
      expect(await answer.json()).toMatchObject({ error: { code: "not_bookable" } });
    }
    expect(await rows("SELECT city FROM leads")).toEqual([{ city: null }]);
    expect(await rows("SELECT COUNT(*) AS n FROM conversions")).toEqual([{ n: 1 }]);
  });

  it("sets the day's lead's city and keeps the one lead_submit conversion", async () => {
    await leave({ ...LEFT, event_id: EVENT });
    const answer = await serve(await bookPressed());

    expect(answer.status).toBe(201);
    expect(await answer.json()).toMatchObject({ counted: false });
    const [lead] = await rows("SELECT id, city FROM leads");
    expect(lead).toEqual({ id: expect.any(String) as string, city: "Gurgaon" });
    expect(await marks()).toEqual([{ number_proved_at: AT, pincode: "122018", pincode_at: AT, pincode_served: 1 }]);
    expect(await rows("SELECT event_id, event, subject_id FROM conversions")).toEqual([
      { event_id: EVENT, event: "lead_submit", subject_id: lead?.id },
    ]);
  });

  // The code proved the number, so the page joins the visitor to the key PostHog knows them by, which names nobody
  // (docs/decisions/0365-posthog.md); a test record is never measured.
  it("hands the proved number its key, and a test record none", async () => {
    await leave();
    expect(await (await serve(await bookPressed())).json()).toEqual({ counted: false, person_key: PERSON_KEY });

    await env.DB.prepare("UPDATE people SET test_record = 1").run();
    const again = await serve(await bookPressed({ event_id: crypto.randomUUID() }));
    expect(await again.json()).toEqual({ counted: false, person_key: null });
  });

  // A reload, another served pincode, or the list and back: Book again is the same lead, so the page tells the ads
  // nothing new.
  it("counts a lead's Lead once, and says so when Book is pressed again", async () => {
    await pincode("122019", "Sector 66", "Gurgaon", true);
    await leave();
    await serve(await bookPressed());

    for (const pin of ["122018", "122019"]) {
      const again = await serve(await bookPressed({ pincode: pin, event_id: crypto.randomUUID() }));
      expect(again.status).toBe(201);
      expect(await again.json()).toMatchObject({ counted: false });
    }
    expect(await rows("SELECT COUNT(*) AS n FROM conversions")).toEqual([{ n: 1 }]);
  });

  it("counts no Lead for a lead left more than a day before", async () => {
    await leave();
    await env.DB.prepare("UPDATE leads SET created_at = ?1")
      .bind(new Date(NOW.getTime() - 25 * 60 * 60_000).toISOString())
      .run();

    const answer = await serve(await bookPressed());

    expect(await answer.json()).toMatchObject({ counted: false });
    expect(await rows("SELECT city FROM leads")).toEqual([{ city: null }]);
    expect(await rows("SELECT COUNT(*) AS n FROM conversions")).toEqual([{ n: 1 }]);
  });

  // Someone who asked that nothing more of theirs go to Google or Meta: the lead is recorded, and the page sends none.
  it("counts no Lead for the ads where the number stopped sharing", async () => {
    await env.DB.prepare(
      "INSERT INTO people (id, created_at, mobile_e164, name, contactable) VALUES ('p1', ?1, '+919810000002', 'Karan Bhatia', 1)",
    )
      .bind(NOW.toISOString())
      .run();
    await env.DB.prepare(
      `INSERT INTO person_attribution (person_id, sharing_stopped_at, sharing_stopped_by, updated_at)
       VALUES ('p1', ?1, 'care@maneman.in', ?1)`,
    )
      .bind(NOW.toISOString())
      .run();
    await leave();

    const answer = await serve(await bookPressed());

    expect(await answer.json()).toMatchObject({ counted: false });
    expect(await rows("SELECT meta_state, meta_error FROM conversions")).toEqual([
      { meta_state: "skipped", meta_error: "sharing_stopped" },
    ]);
  });

  // Staging's proof of the browser's Lead (e2e/site-staging/lead.e2e.ts) books as a test record: the page sends its
  // Lead, and the server's copy is never sent.
  it("counts a test record's Lead for the page, and sends the server's copy nowhere", async () => {
    await env.DB.prepare(
      "INSERT INTO people (id, created_at, mobile_e164, name, contactable, test_record) VALUES ('p1', ?1, '+919810000002', 'Karan Bhatia', 1, 1)",
    )
      .bind(NOW.toISOString())
      .run();
    await leave();

    const answer = await serve(await bookPressed());

    expect(await answer.json()).toMatchObject({ counted: false });
    expect(await rows("SELECT meta_state, meta_error FROM conversions")).toEqual([
      { meta_state: "skipped", meta_error: "test_record" },
    ]);
  });

  it("counts no Lead for a test record that stopped sharing", async () => {
    await env.DB.prepare(
      "INSERT INTO people (id, created_at, mobile_e164, name, contactable, test_record) VALUES ('p1', ?1, '+919810000002', 'Karan Bhatia', 1, 1)",
    )
      .bind(NOW.toISOString())
      .run();
    await env.DB.prepare(
      `INSERT INTO person_attribution (person_id, sharing_stopped_at, sharing_stopped_by, updated_at)
       VALUES ('p1', ?1, 'care@maneman.in', ?1)`,
    )
      .bind(NOW.toISOString())
      .run();
    await leave();

    const answer = await serve(await bookPressed());

    expect(await answer.json()).toMatchObject({ counted: false });
    expect(await rows("SELECT meta_state, meta_error FROM conversions")).toEqual([
      { meta_state: "skipped", meta_error: "sharing_stopped" },
    ]);
  });

  it("refuses an eleventh Book in a day for one number", async () => {
    await leave();
    for (let press = 0; press < 10; press++) {
      const answer = await serve(await bookPressed({ event_id: crypto.randomUUID() }));
      expect(answer.status).toBe(201);
    }

    const eleventh = await serve(await bookPressed({ event_id: crypto.randomUUID() }));
    expect(eleventh.status).toBe(429);
    expect(await eleventh.json()).toMatchObject({ error: { code: "rate_limited" } });
  });

  // A visit asked for after the lead was left, in the app, by ops or through an invite: they are followed up already.
  it("counts no Lead for a number that has asked for a visit since its lead, and answers it as any other", async () => {
    await leave();
    await env.DB.prepare(
      `INSERT INTO consultation_requests (id, person_id, pincode, requested_date, requested_window, created_at)
       SELECT 'r1', id, '122018', '2026-09-25', 'afternoon', ?1 FROM people`,
    )
      .bind(NOW.toISOString())
      .run();

    const answer = await serve(await bookPressed());

    expect(answer.status).toBe(201);
    expect(await answer.json()).toMatchObject({ counted: false });
    expect(await rows("SELECT city FROM leads")).toEqual([{ city: null }]);
    expect(await rows("SELECT COUNT(*) AS n FROM conversions")).toEqual([{ n: 1 }]);
  });
});
