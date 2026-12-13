import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { mobileHashOf } from "../../../src/domain/clients/number-codes.ts";
import { LOCAL_SETTINGS, NOW, captureLogs, markDatabase, provedNumberCode } from "../helpers.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { visitor, jobRow, count, setState } from "./tryon-api-fixtures.ts";

beforeEach(async () => {
  await markDatabase();
  captureLogs();
});

describe("POST /api/tryon/claim, before the look is made", () => {
  it("captures the lead once the photograph is uploaded, before any render, and opens no session", async () => {
    const browser = visitor();
    const jobId = await browser.uploaded();

    const response = await browser.claim(jobId, "98100 00001");
    expect(response.status).toBe(201);
    const body = await response.json<{ lead_id: string }>();
    expect(Object.keys(body)).toEqual(["lead_id", "person_key"]);
    expect(response.headers.get("Set-Cookie")).toBeNull();

    const lead = await env.DB.prepare("SELECT source, city, first_choice_window, loss_extent FROM leads WHERE id = ?")
      .bind(body.lead_id)
      .first();
    expect(lead).toEqual({ source: "tryon", city: null, first_choice_window: null, loss_extent: null });
    const person = await env.DB.prepare("SELECT mobile_e164, contactable FROM people").first();
    expect(person).toEqual({ mobile_e164: "+919810000001", contactable: 0 }); // a try-on alone is not contact consent
    const consents = await env.DB.prepare(
      "SELECT purpose, notice_version, created_at, source FROM consents ORDER BY purpose",
    ).all();
    expect(consents.results).toEqual([
      { purpose: "result_delivery", notice_version: "gate-v8", created_at: NOW.toISOString(), source: "try_on" },
      { purpose: "tryon_photo", notice_version: "photo-v8", created_at: NOW.toISOString(), source: "try_on" },
    ]);
    // The try-on asks nothing of where the hair loss is, so neither the lead nor the job records it.
    expect(await jobRow(jobId)).toMatchObject({
      state: "awaiting_upload",
      stage: null,
      lead_id: body.lead_id,
      claimed_at: NOW.toISOString(),
      session_id: null,
      number_proved_at: NOW.toISOString(),
      gate_notice: "gate-v8",
    });
    // The look's message waits for the render the claim comes before.
    const message = await env.DB.prepare("SELECT kind, state, subject_id FROM outbound_messages").first();
    expect(message).toEqual({ kind: "tryon_result", state: "waiting", subject_id: jobId });
    expect(await count("tryon_sessions")).toBe(0);
    expect(browser.queues.CRM_QUEUE.sent).toEqual([
      { lead_id: body.lead_id, request_id: expect.any(String) as string },
    ]);
    expect(browser.queues.MESSAGE_QUEUE.sent).toEqual([]);
  });

  // The number is proved, so the page may measure the visitor as the person they are (docs/posthog/DESIGN.md).
  it("answers with the key PostHog measures the visitor under, and the same key when claimed again", async () => {
    const browser = visitor();
    const jobId = await browser.uploaded();

    const body = await (await browser.claim(jobId)).json<{ person_key: string }>();
    expect(body.person_key).toMatch(/^[0-9a-f]{32}$/);
    const kept = await env.DB.prepare("SELECT usage_key FROM usage_keys").all();
    expect(kept.results).toEqual([{ usage_key: body.person_key }]);
    expect(await (await browser.claim(jobId)).json()).toMatchObject({ person_key: body.person_key });
  });

  it("refuses a job whose photograph has not arrived, or whose render was asked for already", async () => {
    const browser = visitor();
    const link = await (await browser.uploadLink()).json<{ job_id: string }>();
    expect(await (await browser.claim(link.job_id)).json()).toMatchObject({ error: { code: "job_not_claimable" } });

    const failed = await browser.uploaded();
    await setState(failed, "failed");
    expect((await browser.claim(failed)).status).toBe(409);
    expect((await browser.claim(crypto.randomUUID())).status).toBe(404);
    expect((await browser.claim(failed, "12345")).status).toBe(400);
    expect(await count("leads")).toBe(0);
  });

  // The gate's earlier notices said the result opens on the next screen, or that the photograph is kept thirty days;
  // gate-v7, that nothing goes to Meta or Google (ADR 0362).
  it("records the gate's current notice, and refuses any other", async () => {
    const browser = visitor();
    const jobId = await browser.uploaded();
    for (const version of ["gate-v1", "gate-v3", "gate-v6", "gate-v7", "photo-v4"]) {
      const refused = await browser.claim(jobId, "98100 00001", {}, { notice_version: version });
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({ error: { code: "invalid_request", fields: ["notice_version"] } });
    }
    expect((await browser.claim(jobId, "98100 00001", {}, { notice_version: "gate-v8" })).status).toBe(201);
    const consents = await env.DB.prepare("SELECT purpose, notice_version FROM consents ORDER BY purpose").all();
    expect(consents.results).toEqual([
      { purpose: "result_delivery", notice_version: "gate-v8" },
      { purpose: "tryon_photo", notice_version: "photo-v8" },
    ]);
  });

  // GA4 is told of the look shared under the visitor's own IDs, and nothing is told of one who declined (ADR 0362):
  // the job keeps the decline itself, as the claim's touch is written after it and may fail.
  it("keeps GA4's IDs for the visitor; for one who declined the cookie bar, none, and the decline", async () => {
    const ga = { ga_client_id: "1234567890.1764750000", ga_session_id: "1764750000" };
    const took = visitor();
    const kept = await took.uploaded();
    expect((await took.claim(kept, "98100 00001", {}, ga)).status).toBe(201);
    expect(await jobRow(kept)).toMatchObject({
      ga_client_id: "1234567890.1764750000",
      ga_session_id: "1764750000",
      ad_consent: null,
    });

    const declined = visitor();
    const dropped = await declined.uploaded();
    const withDecline = { ...ga, attribution: { ad_consent: "denied" } };
    expect((await declined.claim(dropped, "98100 00002", {}, withDecline)).status).toBe(201);
    expect(await jobRow(dropped)).toMatchObject({ ga_client_id: null, ga_session_id: null, ad_consent: "denied" });
  });

  // A browser that cannot keep its answer sends none with the claim, though the API holds its Decline; one that says
  // it has since accepted is taken at its word, as its touches are (src/domain/attribution/touches.ts).
  it("keeps the browser's earlier decline where the claim does not say it has since accepted", async () => {
    const DECLINED = "0b6d2c4e-8f1a-4b3c-9d5e-7a6f8e9d0c1b";
    await env.DB.prepare(
      "INSERT INTO visitors (id, ref, created_at, seen_at, declined_at) VALUES (?1, 'ref-1', ?2, ?2, ?2)",
    )
      .bind(DECLINED, new Date().toISOString())
      .run();
    const ga = { ga_client_id: "1234567890.1764750000", ga_session_id: "1764750000" };
    const claimFrom = async (visitorId: string, mobile: string, extra: Record<string, unknown>) => {
      const browser = visitor();
      browser.useCookie("mm_vid_local", visitorId);
      const job = await browser.uploaded();
      expect((await browser.claim(job, mobile, {}, { ...ga, ...extra })).status).toBe(201);
      return jobRow(job);
    };

    expect(await claimFrom(DECLINED, "98100 00001", {})).toMatchObject({
      ad_consent: "denied",
      ga_client_id: null,
      ga_session_id: null,
    });
    expect(await claimFrom(DECLINED, "98100 00002", { attribution: { ad_consent: "granted" } })).toMatchObject({
      ad_consent: "granted",
      ...ga,
    });
    expect(await claimFrom("1c7e3d5f-9a2b-4c4d-8e6f-8b7a9f0e1d2c", "98100 00003", {})).toMatchObject({
      ad_consent: null,
      ...ga,
    });
  });

  // The gate wrote a person, their consents and a lead for any number typed, and sent its look there.
  it("refuses a number no code proved in the last 30 minutes, writing nothing", async () => {
    const browser = visitor();
    const jobId = await browser.uploaded();
    const notProved = async (body: Record<string, unknown>) => {
      const refused = await browser.claim(jobId, "98100 00001", {}, body);
      expect(refused.status).toBe(403);
      expect(await refused.json()).toMatchObject({ error: { code: "number_not_proved" } });
    };

    await notProved({ number_code_id: crypto.randomUUID() });
    await notProved({ number_code_id: await provedNumberCode("+919810000002") });
    await notProved({ number_code_id: await provedNumberCode("+919810000001", new Date(NOW.getTime() - 31 * 60_000)) });
    // Sent to the number, and never entered.
    const notEntered = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO number_codes (id, created_at, mobile_hash, code_hash, expires_at) VALUES (?1, ?2, ?3, 'sent', ?4)",
    )
      .bind(
        notEntered,
        NOW.toISOString(),
        await mobileHashOf(LOCAL_SETTINGS.ipHashSalt, "+919810000001"),
        new Date(NOW.getTime() + 10 * 60_000).toISOString(),
      )
      .run();
    await notProved({ number_code_id: notEntered });
    const missing = await browser.post("/api/tryon/claim", {
      job_id: jobId,
      name: "Arjun Mehta",
      mobile: "98100 00001",
      stage: "crown",
    });
    expect(missing.status).toBe(400);

    for (const table of ["people", "consents", "leads", "outbound_messages"]) expect(await count(table)).toBe(0);
    expect((await jobRow(jobId))?.claimed_at).toBeNull();
  });

  // The site of the release before still sends the stage its visitor chose.
  it("takes a stage from the earlier site and keeps none of it", async () => {
    const browser = visitor();
    const jobId = await browser.uploaded();
    const response = await browser.claim(jobId, "98100 00001", {}, { stage: "advanced" });
    expect(response.status).toBe(201);
    const { lead_id: leadId } = await response.json<{ lead_id: string }>();
    const lead = await env.DB.prepare("SELECT loss_extent FROM leads WHERE id = ?").bind(leadId).first();
    expect(lead).toEqual({ loss_extent: null });
    expect(await jobRow(jobId)).toMatchObject({ stage: null });
  });

  // ADR 0104: a try-on whose look could not be sent does not run, so nothing of the claim is written.
  it("refuses while WhatsApp cannot send the look, writing nothing", async () => {
    const jobId = await visitor().uploaded();
    const refused = await visitor({ messaging: { enabled: false } }).claim(jobId);
    expect(refused.status).toBe(503);
    expect(await refused.json()).toMatchObject({ error: { code: "whatsapp_unavailable" } });
    for (const table of ["people", "consents", "leads", "outbound_messages"]) expect(await count(table)).toBe(0);
    expect((await jobRow(jobId))?.claimed_at).toBeNull();
  });

  // Logins open, reminders fenced (ADR 0097): the look answers
  // the person who just claimed it, so it reaches any number, allowlisted or not.
  it("takes any number off the allowlist, since the look answers the person who just claimed it", async () => {
    const browser = visitor({ messaging: { allowlist: ["+919810000002"] } });
    const jobId = await browser.uploaded();
    expect((await browser.claim(jobId, "98100 00001")).status).toBe(201);
  });

  // A record one of our own scripts made stays fenced (isStagingTestRecord, src/policy/staging-test-records.ts), and
  // its look would be held back, so its try-on does not run off the allowlist.
  it("refuses a 'Staging test' claim off the allowlist, and takes one on it", async () => {
    const browser = visitor({ messaging: { allowlist: ["+919810000002"] } });
    const jobId = await browser.uploaded();
    // Two test records our scripts made: the mark is stored on the person, never read from the name typed here.
    for (const [id, mobile] of [
      ["p-test-1", "+919810000001"],
      ["p-test-2", "+919810000002"],
    ] as const) {
      await env.DB.prepare(
        "INSERT INTO people (id, created_at, mobile_e164, name, contactable, test_record) VALUES (?1, ?2, ?3, 'Staging test', 0, 1)",
      )
        .bind(id, new Date().toISOString(), mobile)
        .run();
    }
    const asStagingTest = async (mobile: string) =>
      browser.post("/api/tryon/claim", {
        job_id: jobId,
        name: "Staging test",
        mobile,
        ...(await browser.proofOf(mobile)),
      });
    expect(await (await asStagingTest("98100 00001")).json()).toMatchObject({
      error: { code: "whatsapp_unavailable" },
    });
    expect((await asStagingTest("98100 00002")).status).toBe(201);
  });

  it("refuses a number that has had its looks sent today, as the messaging queue would skip a fourth", async () => {
    const browser = visitor({ tryon: { resultMessageMobileDailyLimit: 0 } });
    const jobId = await browser.uploaded();
    const refused = await browser.claim(jobId);
    expect(refused.status).toBe(429);
    expect(await refused.json()).toMatchObject({ error: { code: "rate_limited" } });
    expect(await count("leads")).toBe(0);
  });

  it("keeps a person who booked before contactable", async () => {
    await insertPerson("p", "+919810000001");
    await env.DB.prepare("UPDATE people SET contactable = 1").run();
    await visitor().claimed();
    expect(await env.DB.prepare("SELECT contactable FROM people").first()).toEqual({ contactable: 1 });
  });

  it("is never renamed by the gate", async () => {
    await insertPerson("p-known", "+919810000001", "Karan Bhatia");
    const browser = visitor();
    const jobId = await browser.uploaded();

    const response = await browser.claim(jobId, "98100 00001", {}, { name: "Somebody Else" });
    expect(response.status).toBe(201);
    const { lead_id: leadId } = await response.json<{ lead_id: string }>();
    expect(await env.DB.prepare("SELECT id, name FROM people").all()).toMatchObject({
      results: [{ id: "p-known", name: "Karan Bhatia" }],
    });
    expect(await env.DB.prepare("SELECT person_id FROM leads WHERE id = ?").bind(leadId).first()).toEqual({
      person_id: "p-known",
    });
  });

  it("gives the name typed to someone whose name was WhatsApp's, or none", async () => {
    await insertPerson("p-wrote", "+919810000001", "KB");
    await env.DB.prepare("UPDATE people SET name_from_whatsapp = 1").run();
    const browser = visitor();
    await browser.claim(await browser.uploaded(), "98100 00001", {}, { name: "Karan Bhatia" });
    expect(await env.DB.prepare("SELECT name, name_from_whatsapp FROM people").first()).toEqual({
      name: "Karan Bhatia",
      name_from_whatsapp: 0,
    });
  });

  it("replays an idempotent claim with the same lead", async () => {
    const browser = visitor();
    const jobId = await browser.uploaded();
    const first = await (await browser.claim(jobId, "98100 00001", { "Idempotency-Key": "claim-key-1" })).json();

    const replay = await browser.claim(jobId, "98100 00001", { "Idempotency-Key": "claim-key-1" });
    expect(replay.status).toBe(201);
    expect(await replay.json()).toEqual(first);
    expect(await count("leads")).toBe(1);
  });

  it("gives the same number its lead again, after its render too, and refuses another number", async () => {
    const browser = visitor();
    const jobId = await browser.uploaded();
    const first = await (await browser.claim(jobId)).json<{ lead_id: string }>();
    await browser.generate(jobId);

    const again = await browser.claim(jobId);
    expect(again.status).toBe(201);
    expect(await again.json()).toEqual(first);
    const stranger = await visitor().claim(jobId, "98100 00002");
    expect(stranger.status).toBe(409);
    expect(await count("leads")).toBe(1);
    expect(await count("outbound_messages")).toBe(1);
  });

  it("limits claims per number per day", async () => {
    const browser = visitor({ tryon: { claimMobileDailyLimit: 1 } });
    const first = await browser.uploaded();
    const second = await browser.uploaded();
    expect((await browser.claim(first)).status).toBe(201);
    expect((await browser.claim(second)).status).toBe(429);
  });

  // "One per number, every 30 days" (LOOK_PER_NUMBER_DAYS).
  it("refuses a number that had a look in the last thirty days, but not for a look never made or failed", async () => {
    const browser = visitor({ tryon: { claimMobileDailyLimit: 10, uploadIpHourlyLimit: 10 } });
    const made = await browser.uploaded();
    expect((await browser.claim(made)).status).toBe(201);
    // Claimed, but its render never asked for: no look yet.
    expect((await browser.claim(await browser.uploaded())).status).toBe(201);
    // Nor once the hour it had is up.
    await setState(made, "expired");
    expect((await browser.claim(await browser.uploaded())).status).toBe(201);

    await env.DB.prepare("UPDATE tryon_jobs SET state = 'queued', preset = 'quiff' WHERE id = ?").bind(made).run();
    const refused = await browser.claim(await browser.uploaded());
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ error: { code: "look_limit_reached" } });

    await setState(made, "failed");
    expect((await browser.claim(await browser.uploaded())).status).toBe(201);

    await env.DB.prepare(
      "UPDATE tryon_jobs SET state = 'ready', claimed_at = strftime('%Y-%m-%dT%H:%M:%fZ', claimed_at, '-31 days') WHERE id = ?",
    )
      .bind(made)
      .run();
    expect((await browser.claim(await browser.uploaded())).status).toBe(201);
  });
});
