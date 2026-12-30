// Where a client came from (ADR 0288): a page's landing kept as its visitor's touch, the first and any a campaign put
// something in; /book's first step making the visitor's touches the person's, with the lead's own touch, its address
// and browser, the notice it showed and its event for Meta; a number we hold keeping its first touch; and a society's
// link, a friend's code and Meta's click ID read by the channel rule. A page opened again with a click its visitor
// came by is no new touch (ADR 0399). Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { AD_NOTICE } from "../../../src/config/notices.ts";
import { REF_PATTERN } from "../../../src/config/ref-tokens.ts";
import { sendConversions } from "../../../src/domain/attribution/conversion-sends.ts";
import { declineVisitor } from "../../../src/domain/attribution/page-visit.ts";
import { NO_CODES, NOTHING_CARRIED, recordTouch, resolveCodes } from "../../../src/domain/attribution/touches.ts";
import { seeVisitor } from "../../../src/domain/attribution/visitors.ts";
import { addCampaignLink } from "../../../src/domain/growth/campaign-links.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import type { ConversionToSend } from "../../../src/providers/conversions/index.ts";
import { metaEvent } from "../../../src/providers/conversions/meta.ts";
import { aPerson } from "../fixtures/index.ts";
import { fakeQueue, markDatabase, NOW, request } from "../helpers.ts";
import { site } from "../site/consultations-fixtures.ts";

const VISITOR = "0f8c2b1e-1111-4111-8111-111111111111";
const OTHER_VISITOR = "0f8c2b1e-2222-4222-8222-222222222222";
const EVENT_ID = "6c1f2b8e-3333-4333-8333-333333333333";

const headers = (visitor: string | null, browser = "Mozilla/5.0 (iPhone) Test") => ({
  "Content-Type": "application/json",
  "User-Agent": browser,
  "CF-Connecting-IP": "203.0.113.7",
  ...(visitor === null ? {} : { Cookie: `mm_vid_local=${visitor}` }),
});

const visit = (touch: object, visitor: string | null = VISITOR) =>
  request(site(), "/api/landings", { method: "POST", headers: headers(visitor), body: JSON.stringify(touch) });

const LEAD = { name: "Karan Bhatia", mobile: "9810000002", consent: true, terms: true, turnstile_token: "token" };

const leave = (body: object, visitor: string | null = VISITOR) =>
  request(
    site(),
    "/api/lead",
    { method: "POST", headers: headers(visitor), body: JSON.stringify({ ...LEAD, ...body }) },
    { CRM_QUEUE: fakeQueue(), MESSAGE_QUEUE: fakeQueue() },
  );

const rows = async (sql: string) => (await env.DB.prepare(sql).all()).results;

const attribution = () =>
  env.DB.prepare(
    `SELECT a.attributed_channel, a.last_touch_channel, f.gclid AS first_gclid, l.utm_source AS last_source
     FROM person_attribution a JOIN touches f ON f.id = a.first_touch_id JOIN touches l ON l.id = a.last_touch_id`,
  ).first();

beforeEach(async () => {
  await markDatabase();
});

describe("a page's landing", () => {
  it.each([
    ["says it is one", { headers: headers(VISITOR, "Mozilla/5.0 (compatible; AdsBot-Google)") }],
    ["passes for a phone on Meta's own network", { headers: headers(VISITOR), cf: { asn: 32934 } }],
  ])("is nobody's where it is a robot's that %s", async (_, sent) => {
    const body = JSON.stringify({ landing_path: "/areas/gurgaon", utm_source: "meta", utm_medium: "paid_social" });
    const answer = await request(site(), "/api/landings", { method: "POST", body, ...sent });

    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ ref: null });
    expect(await rows("SELECT 1 FROM touches")).toEqual([]);
    expect(await rows("SELECT 1 FROM visitors")).toEqual([]);
  });

  it("is its visitor's first touch, with the reference their WhatsApp message ends with", async () => {
    const answer = await visit({ landing_path: "/try", gclid: "Cj0KCQ_test", utm_source: "google", utm_medium: "cpc" });

    expect(answer.status).toBe(200);
    const { ref } = await answer.json<{ ref: string }>();
    expect(ref).toMatch(REF_PATTERN);
    expect(
      await rows("SELECT via, channel, campaign_signal, gclid, person_id, user_agent, client_ip FROM touches"),
    ).toEqual([
      {
        via: "site",
        channel: "google_ads",
        campaign_signal: 1,
        gclid: "Cj0KCQ_test",
        person_id: null,
        user_agent: null,
        client_ip: null,
      },
    ]);
  });

  it("records nothing more for a plain visit later, and a touch for a campaign's, the same reference each time", async () => {
    const first = await (await visit({ landing_path: "/" })).json<{ ref: string }>();
    const plain = await (await visit({ landing_path: "/book", referrer: "https://www.google.com/" })).json();
    // Meta's click ID alone comes on any link tapped in its apps, so it is no campaign's (ADR 0399).
    const shared = await (await visit({ landing_path: "/book", fbclid: "IwAR_shared" })).json();
    const tagged = await (await visit({ landing_path: "/", utm_source: "meta", utm_medium: "paid_social" })).json();

    expect([plain, shared, tagged]).toEqual([first, first, first]);
    expect(await rows("SELECT channel FROM touches ORDER BY rowid")).toEqual([
      { channel: "direct" },
      { channel: "meta_ads" },
    ]);
  });

  it("records a landing sent again under its own key once, and the same link come back to as a new touch", async () => {
    const society = { landing_path: "/book", utm_source: "society", utm_medium: "offline", utm_campaign: "palm-grove" };
    await visit({ ...society, landing_key: "2026-09-21T06:00:00.000Z" });
    await visit({ ...society, landing_key: "2026-09-21T06:00:00.000Z" });
    await visit({ landing_path: "/", gclid: "Cj0KCQ_test", landing_key: "2026-09-21T07:00:00.000Z" });
    await visit({ ...society, landing_key: "2026-09-21T08:00:00.000Z" });

    expect(await rows("SELECT channel FROM touches ORDER BY rowid")).toEqual([
      { channel: "society" },
      { channel: "google_ads" },
      { channel: "society" },
    ]);
  });

  it("keeps nothing for a browser the site gave no visitor cookie", async () => {
    expect(await (await visit({ landing_path: "/", gclid: "x" }, null)).json()).toEqual({ ref: null });
    expect(await rows("SELECT id FROM touches")).toEqual([]);
  });
});

describe("whether a landing's page was ever on screen", () => {
  const PLAIN = { landing_path: "/", landing_key: "2026-09-21T06:00:00.000Z" };
  const AD = { ...PLAIN, landing_path: "/try", gclid: "Cj0_one", utm_source: "google", utm_medium: "cpc" };
  const seen = async () => (await rows("SELECT on_screen FROM touches ORDER BY rowid")).map((row) => row.on_screen);

  it.each([
    [true, 1],
    [false, 0],
    [undefined, null],
  ])("is kept as the page told it: %s", async (on_screen, kept) => {
    expect((await visit({ ...AD, on_screen })).status).toBe(200);
    expect(await seen()).toEqual([kept]);
  });

  it.each([
    ["a plain first landing", PLAIN],
    ["an ad's, its click kept already", AD],
    ["a declined visitor's", { ...AD, ad_consent: "denied" }],
  ])("turns true by the landing's own key, adding no row and changing nothing else: %s", async (_, landing) => {
    const first = await (await visit({ ...landing, on_screen: false })).json();
    const [before] = await rows("SELECT * FROM touches");
    const again = await (await visit({ ...landing, on_screen: true })).json();

    expect(again).toEqual(first);
    expect(await rows("SELECT * FROM touches")).toEqual([{ ...before, on_screen: 1 }]);
  });

  it("never turns back, nor says of an old landing what is not known", async () => {
    await visit({ ...AD, on_screen: true });
    await visit({ ...AD, on_screen: false });
    await visit(AD);
    expect(await seen()).toEqual([1]);

    await env.DB.prepare("UPDATE touches SET on_screen = NULL").run();
    await visit({ ...AD, on_screen: true });
    await visit({ ...AD, on_screen: false });
    expect(await seen()).toEqual([null]);
  });

  it.each([
    ["a plain landing", PLAIN],
    ["an ad's", AD],
  ])("ends true where both reports arrive at once: %s", async (_, landing) => {
    await Promise.all([false, true, false].map((on_screen) => visit({ ...landing, on_screen })));
    expect(await seen()).toEqual([1]);
  });

  it("is each landing's and each visitor's own", async () => {
    const later = { ...AD, gclid: "Cj0_two", landing_key: "2026-09-21T07:00:00.000Z" };
    await visit({ ...AD, on_screen: false });
    await visit({ ...later, on_screen: false });
    await visit({ ...later, on_screen: false }, OTHER_VISITOR);
    await visit({ ...later, on_screen: true });

    expect(await seen()).toEqual([0, 1, 0]);
  });
});

describe("a page opened again with a click its visitor came by", () => {
  const GOOGLE = { landing_path: "/try", gclid: "Cj0_one", utm_source: "google", utm_medium: "cpc" };
  const META = { landing_path: "/areas/gurgaon", fbclid: "IwAR_one", utm_source: "meta", utm_medium: "paid_social" };

  let landings = 0;
  /** A landing under a key of its own, as each page load gives it one. */
  const land = (touch: object, visitor = VISITOR) => {
    landings += 1;
    return visit({ ...touch, landing_key: `landing-key-${String(landings)}` }, visitor);
  };
  const channels = async () => (await rows("SELECT channel FROM touches ORDER BY rowid")).map((row) => row.channel);

  it("is no new touch a day later, whatever its tags and page, with the same reference", async () => {
    const first = await (await land(GOOGLE)).json();
    await env.DB.prepare("UPDATE touches SET at = '2026-09-20T06:00:00.000Z'").run();
    const again = await (await land(GOOGLE)).json();
    await land({ landing_path: "/book", gclid: "Cj0_one", utm_source: "other", utm_campaign: "another" });

    expect(again).toEqual(first);
    expect(await rows("SELECT at, landing_path FROM touches")).toEqual([
      { at: "2026-09-20T06:00:00.000Z", landing_path: "/try" },
    ]);
  });

  it("leaves a later Meta ad the last touch", async () => {
    await land(GOOGLE);
    await land(META);
    await land(GOOGLE);

    expect(await channels()).toEqual(["google_ads", "meta_ads"]);
  });

  it("is no new touch by Meta's click with the ad's tags", async () => {
    await land(META);
    await land(META);

    expect(await channels()).toEqual(["meta_ads"]);
  });

  it("is one touch where two tabs report it at once", async () => {
    await land({ landing_path: "/" });
    await Promise.all([land(GOOGLE), land(GOOGLE), land(GOOGLE)]);

    expect(await channels()).toEqual(["direct", "google_ads"]);
  });

  it("is a new touch by a new click, Google's before Meta's where a landing has both", async () => {
    await land(GOOGLE);
    await land({ ...GOOGLE, gclid: "Cj0_two" });
    // A Google landing's address shared on Facebook, opened there.
    await land({ ...GOOGLE, fbclid: "IwAR_shared" });
    await land(META);
    await land({ ...META, gclid: "Cj0_three", fbclid: "IwAR_two" });
    await land({ ...META, fbclid: "IwAR_two" });

    expect((await rows("SELECT gclid, fbclid FROM touches ORDER BY rowid")).map((row) => Object.values(row))).toEqual([
      ["Cj0_one", null],
      ["Cj0_two", null],
      [null, "IwAR_one"],
      ["Cj0_three", "IwAR_two"],
      [null, "IwAR_two"],
    ]);
  });

  it.each([{ ref: "UNKNOWN1" }, { soc: "PALM1" }, { offer: "DIWALI" }])(
    "is kept with a code of ours, held or not: %o",
    async (code) => {
      await land(GOOGLE);
      await land({ ...GOOGLE, ...code });

      expect(await channels()).toHaveLength(2);
    },
  );

  it.each(["gbraid", "wbraid"])("is a new touch by %s, which is not one per click", async (key) => {
    await land({ landing_path: "/", [key]: "0AAAA_test" });
    await land({ landing_path: "/", [key]: "0AAAA_test" });

    expect(await channels()).toHaveLength(2);
  });

  it("is a first touch in another browser, whose visitor is another", async () => {
    await land(META);
    await land(META, OTHER_VISITOR);

    expect(await rows("SELECT visitor_id FROM touches ORDER BY rowid")).toEqual([
      { visitor_id: VISITOR },
      { visitor_id: OTHER_VISITOR },
    ]);
  });

  it("is no new touch for a visitor who declined, and the one kept stays declined", async () => {
    await land(META);
    await declineVisitor(env.DB, VISITOR, NOW);
    await land({ ...META, ad_consent: "denied" });

    expect(await rows("SELECT ad_consent, fbc FROM touches")).toEqual([{ ad_consent: "denied", fbc: null }]);
  });

  it("leaves a lead its own touch, though its landing has the click", async () => {
    await land(GOOGLE);
    await leave({ attribution: GOOGLE });
    await land(GOOGLE);

    expect(await rows("SELECT landing_key IS NULL AS lead, gclid FROM touches ORDER BY rowid")).toEqual([
      { lead: 0, gclid: "Cj0_one" },
      { lead: 1, gclid: "Cj0_one" },
    ]);
  });

  it("is kept where only a lead's touch has the click, so landings heard late end on the latest ad", async () => {
    // Neither landing's report was kept, and the lead came first: Google's click, with an older Meta click beside it.
    await leave({ attribution: { ...GOOGLE, fbclid: META.fbclid } });
    await land(META);
    await land(GOOGLE);

    expect(await channels()).toEqual(["google_ads", "meta_ads", "google_ads"]);
    expect(await attribution()).toMatchObject({ last_touch_channel: "google_ads" });
  });
});

describe("a Decline on the cookie bar", () => {
  const decline = () => request(site(), "/api/landings/declined", { method: "POST", headers: headers(VISITOR) });

  it("blanks what the browser's touches kept for Meta, and is refused, to be sent again, past the hour's reports", async () => {
    await visit({ landing_path: "/", fbclid: "IwAR_test", fbp: "fb.1.1790000000000.123456789" });
    expect((await decline()).status).toBe(204);
    expect(await rows("SELECT fbc, fbp, ad_consent FROM touches")).toEqual([
      { fbc: null, fbp: null, ad_consent: "denied" },
    ]);

    await env.DB.prepare("UPDATE counters SET count = 300 WHERE scope = 'visit:ip'").run();
    const refused = await decline();
    expect(refused.status).toBe(429);
    expect(await refused.json()).toMatchObject({ error: { code: "rate_limited" } });
  });

  it("is kept for a landing that reaches the API after it, as one sent before the Decline would", async () => {
    expect((await decline()).status).toBe(204);
    await visit({ landing_path: "/", fbclid: "IwAR_test", fbp: "fb.1.1790000000000.123456789" });

    expect(await rows("SELECT fbc, fbp, ad_consent FROM touches")).toEqual([
      { fbc: null, fbp: null, ad_consent: "denied" },
    ]);
    expect(await rows("SELECT declined_at IS NOT NULL AS declined FROM visitors")).toEqual([{ declined: 1 }]);
  });

  it("is kept for a landing the API was recording as the Decline arrived, read in the touch's own insert", async () => {
    // The landing's request has seen its visitor; the Decline arrives before its touch is written.
    await seeVisitor(env.DB, VISITOR, new Date());
    await declineVisitor(env.DB, VISITOR, new Date());
    await recordTouch(env.DB, {
      at: new Date(),
      via: "site",
      visitorId: VISITOR,
      personId: null,
      mobileE164: null,
      carried: { ...NOTHING_CARRIED, landing_path: "/", fbclid: "IwAR_test", fbp: "fb.1.1790000000000.123456789" },
      resolved: await resolveCodes(env.DB, NO_CODES),
      declared: null,
      adConsent: null,
      userAgent: null,
      clientIp: null,
    });

    expect(await rows("SELECT fbc, fbp, ad_consent FROM touches")).toEqual([
      { fbc: null, fbp: null, ad_consent: "denied" },
    ]);
  });

  it("is kept for /book's touch from that browser, with no address or browser kept", async () => {
    await decline();
    await leave({ attribution: { landing_path: "/book", fbclid: "IwAR_test" } });

    expect(
      await rows(
        "SELECT t.ad_consent, t.fbc, t.user_agent, t.client_ip FROM leads l JOIN touches t ON t.id = l.touch_id",
      ),
    ).toEqual([{ ad_consent: "denied", fbc: null, user_agent: null, client_ip: null }]);
  });

  it("is never taken by a chat's touch, which keeps no browser", async () => {
    await decline();
    await recordTouch(env.DB, {
      at: new Date(),
      via: "whatsapp",
      visitorId: VISITOR,
      personId: null,
      mobileE164: "+919811112222",
      carried: NOTHING_CARRIED,
      resolved: await resolveCodes(env.DB, NO_CODES),
      declared: null,
      adConsent: null,
      userAgent: null,
      clientIp: null,
    });

    expect(await rows("SELECT via, ad_consent FROM touches")).toEqual([{ via: "whatsapp", ad_consent: null }]);
  });

  it("gives way to a later landing that says the visitor has since accepted", async () => {
    await decline();
    await visit({ landing_path: "/", fbclid: "IwAR_test", ad_consent: "granted" });

    expect(await rows("SELECT ad_consent, fbc IS NOT NULL AS fbc FROM touches")).toEqual([
      { ad_consent: "granted", fbc: 1 },
    ]);
  });

  it("reaches /book's own touch on a page whose landing report never arrived", async () => {
    await leave({ attribution: { landing_path: "/book", fbclid: "IwAR_test" } });
    expect(await rows("SELECT visitor_id FROM touches")).toEqual([{ visitor_id: VISITOR }]);

    expect((await decline()).status).toBe(204);
    expect(await rows("SELECT fbc, user_agent, client_ip, ad_consent FROM touches")).toEqual([
      { fbc: null, user_agent: null, client_ip: null, ad_consent: "denied" },
    ]);
  });
});

describe("/book's first step", () => {
  it("makes the visitor's touches the person's, the first their channel, the lead's own the last", async () => {
    await visit({ landing_path: "/try", gclid: "Cj0KCQ_test", utm_source: "google", utm_medium: "cpc" });
    const answer = await leave({
      attribution: { landing_path: "/book", utm_source: "meta", utm_medium: "paid_social", fbclid: "IwAR_test" },
      event_id: EVENT_ID,
      ad_notice: AD_NOTICE.version,
    });

    expect(answer.status).toBe(201);
    expect(await attribution()).toEqual({
      attributed_channel: "google_ads",
      last_touch_channel: "meta_ads",
      first_gclid: "Cj0KCQ_test",
      last_source: "meta",
    });
    expect(await rows("SELECT COUNT(*) AS n FROM touches WHERE person_id IS NULL")).toEqual([{ n: 0 }]);
    const [lead] = await rows(
      `SELECT t.ad_notice, t.user_agent, t.client_ip, t.fbc FROM leads l JOIN touches t ON t.id = l.touch_id`,
    );
    expect(lead).toEqual({
      ad_notice: AD_NOTICE.version,
      user_agent: "Mozilla/5.0 (iPhone) Test",
      client_ip: "203.0.113.7",
      fbc: expect.stringMatching(/^fb\.1\.\d{13}\.IwAR_test$/) as string,
    });
    expect(await rows("SELECT event_id, event, meta_state, google_state, google_error FROM conversions")).toEqual([
      {
        event_id: EVENT_ID,
        event: "lead_submit",
        meta_state: "pending",
        google_state: "skipped",
        google_error: "browser_only",
      },
    ]);
  });

  it("keeps neither Meta's cookies nor the address and browser of a visitor who declined the cookie bar", async () => {
    await leave({
      attribution: {
        landing_path: "/book",
        fbclid: "IwAR_test",
        fbp: "fb.1.1795156200000.123456789",
        ad_consent: "denied",
      },
    });

    expect(await rows("SELECT ad_consent, fbc, fbp, user_agent, client_ip, fbclid FROM touches")).toEqual([
      { ad_consent: "denied", fbc: null, fbp: null, user_agent: null, client_ip: null, fbclid: "IwAR_test" },
    ]);
  });

  it("keeps the Pixel's browser cookie on the lead's touch, and Meta's Lead carries it as fbp", async () => {
    const fbp = "fb.1.1790000000000.123456789";
    await leave({ attribution: { landing_path: "/book", fbclid: "IwAR_test", fbp }, event_id: EVENT_ID });
    expect(await rows("SELECT t.fbp FROM leads l JOIN touches t ON t.id = l.touch_id")).toEqual([{ fbp }]);

    const sent: ConversionToSend[] = [];
    const meta = {
      send: (conversion: ConversionToSend) => {
        sent.push(conversion);
        return Promise.resolve({ kind: "sent" as const });
      },
    };
    await sendConversions(
      env.DB,
      { meta, google: null },
      {
        now: NOW,
        budget: createCallBudget(10),
        log: createLogger(),
        bookingPage: "https://maneman.test/book",
        sendsFrom: null,
        alerts: { alertOnce: () => Promise.resolve(), resolveAlert: () => Promise.resolve() },
      },
    );

    expect(sent.map((conversion) => [conversion.eventId, conversion.event])).toEqual([[EVENT_ID, "lead_submit"]]);
    const [lead] = sent;
    expect(lead && metaEvent(lead)).toMatchObject({ event_name: "Lead", user_data: { fbp } });
  });

  it("dates the Meta click cookie it builds by the visitor's landing from that click, not by the form", async () => {
    await visit({ landing_path: "/", fbclid: "IwAR_test" });
    await env.DB.prepare("UPDATE touches SET at = '2026-09-01T06:30:00.000Z'").run();
    await leave({ attribution: { landing_path: "/", fbclid: "IwAR_test" } });

    expect(await rows("SELECT t.fbc FROM leads l JOIN touches t ON t.id = l.touch_id")).toEqual([
      { fbc: "fb.1.1788244200000.IwAR_test" },
    ]);
  });

  it("keeps the browser's Meta click cookie only where it is of the touch's own click", async () => {
    await leave({
      attribution: { landing_path: "/book", fbclid: "IwAR_new_click", fbc: "fb.1.1790000000000.IwAR_old_click" },
    });
    await leave(
      { attribution: { landing_path: "/book", fbclid: "IwAR_same_click", fbc: "fb.1.1790000000000.IwAR_same_click" } },
      OTHER_VISITOR,
    );

    const [built, kept] = await rows("SELECT fbc FROM touches ORDER BY rowid");
    expect(built).toEqual({ fbc: expect.stringMatching(/^fb\.1\.\d{13}\.IwAR_new_click$/) as string });
    expect(kept).toEqual({ fbc: "fb.1.1790000000000.IwAR_same_click" });
  });

  it("keeps a number's first touch when it comes again from another source, and adds the new one", async () => {
    await visit({ landing_path: "/", gclid: "Cj0KCQ_first" });
    await leave({ attribution: { landing_path: "/book", gclid: "Cj0KCQ_first" } });
    await visit({ landing_path: "/", utm_source: "meta", utm_medium: "paid_social" }, OTHER_VISITOR);
    await leave(
      { attribution: { landing_path: "/book", utm_source: "meta", utm_medium: "paid_social" } },
      OTHER_VISITOR,
    );

    expect(await rows("SELECT COUNT(*) AS leads FROM leads")).toEqual([{ leads: 1 }]);
    expect(await rows("SELECT COUNT(*) AS touches FROM touches WHERE person_id IS NOT NULL")).toEqual([{ touches: 4 }]);
    expect(await attribution()).toEqual({
      attributed_channel: "google_ads",
      last_touch_channel: "meta_ads",
      first_gclid: "Cj0KCQ_first",
      last_source: "meta",
    });
  });
});

describe("the notice on Google and Meta", () => {
  it("is kept with the touch of each first step that showed it, a number we hold included", async () => {
    await leave({ attribution: { landing_path: "/book" }, ad_notice: AD_NOTICE.version });
    await leave({ attribution: { landing_path: "/book" }, ad_notice: AD_NOTICE.version }, OTHER_VISITOR);
    await leave({ attribution: { landing_path: "/book" }, ad_notice: "an-old-version" }, OTHER_VISITOR);

    expect(await rows("SELECT COUNT(*) AS leads FROM leads")).toEqual([{ leads: 1 }]);
    expect(await rows("SELECT ad_notice FROM touches ORDER BY rowid")).toEqual([
      { ad_notice: AD_NOTICE.version },
      { ad_notice: AD_NOTICE.version },
      { ad_notice: null },
    ]);
  });
});

describe("our codes", () => {
  it("send a society's link to /book with its tags and code, and its touch is the society's", async () => {
    await env.DB.prepare(
      "INSERT OR IGNORE INTO serviceable_pincodes (pincode, area, city, served) VALUES ('122002', 'DLF Phase 1', 'Gurgaon', 1)",
    ).run();
    const made = await addCampaignLink(env.DB, {
      actor: { kind: "staff", id: "growth@maneman.in" },
      requestId: "r",
      now: new Date("2026-09-21T06:30:00Z"),
      link: {
        kind: "society",
        name: "Green Valley Towers",
        pincode: "122002",
        heldDate: "2026-09-26",
        costs: [{ line: "stall", amount: 500_000, note: null }],
        discountCodeId: null,
        landing: "book",
      },
    });
    if (typeof made === "string") throw new Error(made);

    const landing = await request(site(), `/api/links/s/${made.slug}`);
    const { landing: path } = await landing.json<{ landing: string }>();
    expect(path).toBe(
      `/book?utm_source=society&utm_medium=offline&utm_campaign=green-valley-towers-20260926&soc=${made.code}` +
        "&pincode=122002",
    );
    await visit({ landing_path: "/book", utm_source: "society", utm_medium: "offline", soc: made.code });

    expect(await rows("SELECT channel, code_kind, link_id FROM touches")).toEqual([
      { channel: "society", code_kind: "society", link_id: made.id },
    ]);
    expect(
      await rows("SELECT spent_date, channel, campaign, amount, source, cost_line, city FROM spend_entries"),
    ).toEqual([
      {
        spent_date: "2026-09-26",
        channel: "society",
        campaign: "green-valley-towers-20260926",
        amount: 500_000,
        source: "link",
        cost_line: "stall",
        city: "Gurgaon",
      },
    ]);
    expect((await request(site(), "/api/links/s/no-such-society")).status).toBe(404);
  });

  it("bring their link's tags to a touch that kept the code and lost them, and leave any it did keep", async () => {
    const made = await addCampaignLink(env.DB, {
      actor: { kind: "staff", id: "growth@maneman.in" },
      requestId: "r",
      now: new Date("2026-09-21T06:30:00Z"),
      link: {
        kind: "offer",
        name: "Launch",
        utmSource: "meta",
        utmMedium: "cpc",
        utmCampaign: "launch-campaign",
        city: null,
        discountCodeId: null,
        landing: "home",
      },
    });
    if (typeof made === "string") throw new Error(made);
    await visit({ landing_path: "/", offer: made.code });
    await visit({ landing_path: "/", offer: made.code, utm_source: "newsletter", utm_medium: "email" });

    expect(await rows("SELECT channel, utm_source, utm_campaign, link_id FROM touches ORDER BY rowid")).toEqual([
      { channel: "meta_ads", utm_source: "meta", utm_campaign: "launch-campaign", link_id: made.id },
      { channel: "email", utm_source: "newsletter", utm_campaign: null, link_id: made.id },
    ]);
  });

  it("read a friend's invite in ?ref as a referral, over the ad that brought them", async () => {
    await aPerson({ id: "friend", mobile_e164: "+919810000099", name: "Asha Rao" });
    await env.DB.prepare(
      "INSERT INTO referral_codes (code, person_id, created_at, updated_at) VALUES ('ASHA42', 'friend', '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z')",
    ).run();
    await visit({ landing_path: "/", ref: "asha42", gclid: "Cj0KCQ_test" });

    expect(await rows("SELECT channel, code_kind, invite_code FROM touches")).toEqual([
      { channel: "referral", code_kind: "friend", invite_code: "ASHA42" },
    ]);
  });
});
