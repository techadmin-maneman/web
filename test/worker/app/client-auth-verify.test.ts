// Logging in to the client app (docs/decisions/0029-sessions.md, 0030-one-time-codes.md),
// against the rules in src/policy/one-time-code.ts. Every number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { sha256Hex } from "../../../src/lib/hash.ts";
import { captureLogs, LOCAL_SETTINGS, markDatabase, NOW } from "../basics.ts";
import { request } from "../helpers.ts";
import {
  app,
  BOOKED,
  UNBOOKED,
  useClock,
  deps,
  build,
  later,
  post,
  start,
  verify,
  lastCode,
  wrongCode,
} from "./client-auth-fixtures.ts";

beforeEach(async () => {
  useClock(NOW);
  captureLogs();
  build();
  await markDatabase();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO people (id, created_at, mobile_e164, name, contactable) VALUES ('p-booked', ?1, ?2, 'Arjun Mehta', 1)",
    ).bind(NOW.toISOString(), BOOKED),
    env.DB.prepare(
      `INSERT INTO leads (id, person_id, created_at, source, city, first_choice_window, loss_extent, proposed_visit_date, request_id)
       VALUES ('l-booked', 'p-booked', ?1, 'form', 'Gurgaon', 'weekday_pm', 'crown', '2026-09-24', 'r')`,
    ).bind(NOW.toISOString()),
    // A try-on claim is a lead, but not a booking.
    env.DB.prepare(
      "INSERT INTO people (id, created_at, mobile_e164, name, contactable) VALUES ('p-tryon', ?1, ?2, 'Vikram', 1)",
    ).bind(NOW.toISOString(), UNBOOKED),
    env.DB.prepare(
      `INSERT INTO leads (id, person_id, created_at, source, loss_extent, request_id)
       VALUES ('l-tryon', 'p-tryon', ?1, 'tryon', 'crown', 'r')`,
    ).bind(NOW.toISOString()),
  ]);
});

const resend = (challengeId: string, headers: Record<string, string> = {}) =>
  post("/api/auth/otp/resend", { challenge_id: challengeId }, headers);

describe("POST /api/auth/verify", () => {
  it("signs in with the six-digit code, and keeps the session for 90 days", async () => {
    const { body } = await start("98100 00001");
    const res = await verify(body.challenge_id, lastCode());

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ verified: true, first_name: "Arjun" });
    const cookie = res.headers.get("Set-Cookie") ?? "";
    expect(cookie).toMatch(
      /^__Host-mm_app=[A-Za-z0-9_-]{43}; Max-Age=7776000; Path=\/; HttpOnly; Secure; SameSite=Lax$/,
    );
    const token = /mm_app=([^;]+)/.exec(cookie)?.[1] ?? "";
    const stored = await env.DB.prepare("SELECT subject_kind, subject_id FROM sessions WHERE id = ?1")
      .bind(await sha256Hex(token))
      .first();
    expect(stored).toEqual({ subject_kind: "client", subject_id: "p-booked" });
  });

  it("takes each code once", async () => {
    const { body } = await start("98100 00001");
    const code = lastCode();
    expect((await verify(body.challenge_id, code)).status).toBe(200);
    expect((await verify(body.challenge_id, code)).status).toBe(410);
  });

  it("voids the code after five wrong attempts", async () => {
    const { body } = await start("98100 00001");
    const right = lastCode();
    for (const left of [4, 3, 2, 1, 0]) {
      expect(await (await verify(body.challenge_id, wrongCode(right))).json()).toEqual({
        verified: false,
        attempts_left: left,
      });
    }
    expect((await verify(body.challenge_id, right)).status).toBe(410);
  });

  it("counts wrong codes the same on a challenge that sent nothing", async () => {
    const { body } = await start("98100 00009");
    for (const left of [4, 3, 2, 1, 0]) {
      expect(await (await verify(body.challenge_id, "123456")).json()).toEqual({
        verified: false,
        attempts_left: left,
      });
    }
    expect((await verify(body.challenge_id, "123456")).status).toBe(410);
  });

  it("refuses a code after its ten minutes", async () => {
    const { body } = await start("98100 00001");
    later(601);
    expect((await verify(body.challenge_id, lastCode())).status).toBe(410);
  });
});

describe("sending the code again", () => {
  it("refuses a resend inside 30 seconds, and sends a new code after", async () => {
    const { body } = await start("98100 00001");
    const first = lastCode();
    later(29);
    const early = await post("/api/auth/otp/resend", { challenge_id: body.challenge_id });
    expect(early.status).toBe(429);
    expect(await early.json()).toMatchObject({ error: { code: "too_early" } });

    later(1);
    const res = await post("/api/auth/otp/resend", { challenge_id: body.challenge_id });
    expect(res.status).toBe(202);
    expect(await res.json()).toMatchObject({ channel: "whatsapp", resend_in_s: 30, sms_in_s: 0 });
    expect(deps.sentCodes).toHaveLength(2);
    if (lastCode() !== first)
      expect(await (await verify(body.challenge_id, first)).json()).toMatchObject({ verified: false });
    expect((await verify(body.challenge_id, lastCode())).status).toBe(200);
  });

  it("offers SMS after 30 seconds, and the code it sends signs in", async () => {
    const { body } = await start("98100 00001");
    later(20);
    expect((await post("/api/auth/otp/sms", { challenge_id: body.challenge_id })).status).toBe(429);
    later(10);
    const res = await post("/api/auth/otp/sms", { challenge_id: body.challenge_id });
    expect(res.status).toBe(202);
    expect(await res.json()).toMatchObject({ channel: "sms" });
    expect(deps.sentCodes.at(-1)).toMatchObject({ channel: "sms", to: BOOKED });
    expect((await verify(body.challenge_id, lastCode())).status).toBe(200);
  });

  it("keeps the count of wrong codes, so asking again gains a guesser nothing", async () => {
    const { body } = await start("98100 00001");
    for (let i = 0; i < 4; i += 1) await verify(body.challenge_id, wrongCode(lastCode()));
    later(30);
    await post("/api/auth/otp/resend", { challenge_id: body.challenge_id });
    expect(await (await verify(body.challenge_id, wrongCode(lastCode()))).json()).toEqual({
      verified: false,
      attempts_left: 0,
    });
  });

  it("sends at most three codes on one challenge", async () => {
    const { body } = await start("98100 00001");
    for (let i = 0; i < 2; i += 1) {
      later(30);
      expect((await resend(body.challenge_id)).status).toBe(202);
    }
    later(30);
    expect((await resend(body.challenge_id)).status).toBe(429);
    expect(deps.sentCodes).toHaveLength(3);
  });

  /**
   * The answers to two challenges for one number, each sent as often as it may be, then a third challenge; from an
   * address of its own, so only the number's day is spent.
   */
  async function spendTheDay(mobile: string, ip: string): Promise<number[]> {
    const address = { "CF-Connecting-IP": ip };
    const statuses: number[] = [];
    for (let challenge = 0; challenge < 2; challenge += 1) {
      const { res, body } = await start(mobile, address);
      statuses.push(res.status);
      for (let again = 0; again < 2; again += 1) {
        later(31);
        statuses.push((await resend(body.challenge_id, address)).status);
      }
    }
    statuses.push((await start(mobile, address)).res.status);
    return statuses;
  }

  // Resends skipped the number's day, so five challenges of five sends put 25 codes on one number a day.
  it("counts every code sent again against the number's day, so a number gets five codes a day at most", async () => {
    expect(await spendTheDay("98100 00001", "203.0.113.60")).toEqual([202, 202, 202, 202, 202, 429, 429]);
    expect(deps.sentCodes).toHaveLength(5);
  });

  it("answers a number nobody knows exactly as it answers a client's, code for code", async () => {
    const client = await spendTheDay("98100 00001", "203.0.113.60");
    const nobody = await spendTheDay("98100 00009", "203.0.113.61");
    expect(nobody).toEqual(client);
    expect(deps.sentCodes.map((sent) => sent.to)).toEqual(Array<string>(5).fill(BOOKED));
  });

  it("counts every code sent again against the address's hour", async () => {
    build({ login: { ...LOCAL_SETTINGS.login, codeIpHourlyLimit: 2 } });
    const { body } = await start("98100 00001");
    later(30);
    expect((await resend(body.challenge_id)).status).toBe(202);
    later(30);
    const refused = await resend(body.challenge_id);
    expect(refused.status).toBe(429);
    expect(await refused.json()).toMatchObject({ error: { code: "rate_limited" } });
    expect(deps.sentCodes).toHaveLength(2);
  });

  it("starts again on a challenge made before its number was kept", async () => {
    const { body } = await start("98100 00001");
    await env.DB.prepare("UPDATE otp_challenges SET mobile_hash = NULL").run();
    later(30);
    expect((await resend(body.challenge_id)).status).toBe(410);
    expect(deps.sentCodes).toHaveLength(1);
  });

  it("keeps the number only as the limits key it", async () => {
    await start("98100 00001");
    await start("98100 00009");
    const kept = await env.DB.prepare("SELECT mobile_hash FROM otp_challenges").all<{ mobile_hash: string }>();
    expect(kept.results.map((row) => row.mobile_hash)).toEqual([
      expect.stringMatching(/^[0-9a-f]{64}$/) as string,
      expect.stringMatching(/^[0-9a-f]{64}$/) as string,
    ]);
    expect(JSON.stringify(kept.results)).not.toMatch(/9810000001|9810000009/);
  });

  it("offers no SMS while there is no SMS provider", async () => {
    build({}, false);
    const { body } = await start("98100 00001");
    expect(body.sms_in_s).toBeNull();
    later(30);
    expect((await post("/api/auth/otp/sms", { challenge_id: body.challenge_id })).status).toBe(404);
  });

  it("refuses to resend on a closed challenge", async () => {
    const { body } = await start("98100 00001");
    await verify(body.challenge_id, lastCode());
    later(30);
    expect((await post("/api/auth/otp/resend", { challenge_id: body.challenge_id })).status).toBe(410);
  });
});

describe("one client session to a browser", () => {
  const ONE = "a".repeat(43);
  const TWO = "b".repeat(43);
  const from = (browser: string | null, session?: string) => ({
    Cookie: [
      browser === null ? "" : `__Host-mm_browser=${browser}`,
      session === undefined ? "" : `__Host-mm_app=${session}`,
    ]
      .filter((each) => each !== "")
      .join("; "),
  });
  const send = async (challengeId: string, code: string, headers: Record<string, string>) => {
    const res = await post("/api/auth/verify", { challenge_id: challengeId, code }, headers);
    const cookies = res.headers.getSetCookie();
    return { status: res.status, cookies, token: /mm_app=([^;]+)/.exec(cookies.join(" "))?.[1] };
  };
  const signIn = async (mobile: string, headers: Record<string, string>) => {
    const { body } = await start(mobile);
    return send(body.challenge_id, lastCode(), headers);
  };
  const isIn = async (token: string | undefined) =>
    (await request(app, "/api/profile", { headers: from(null, token) })).status === 200;

  beforeEach(async () => {
    await env.DB.prepare(
      `INSERT INTO leads (id, person_id, created_at, source, city, first_choice_window, loss_extent, proposed_visit_date, request_id)
       VALUES ('l-second', 'p-tryon', ?1, 'form', 'Gurgaon', 'weekday_pm', 'crown', '2026-09-24', 'r')`,
    )
      .bind(NOW.toISOString())
      .run();
  });

  it("ends the session of a sign in whose answer has not come, as the same browser signs in again", async () => {
    const late = await signIn("98100 00001", from(ONE));
    later(1);
    const next = await signIn("98100 00002", from(ONE));
    expect([await isIn(late.token), await isIn(next.token)]).toEqual([false, true]);
  });

  it("opens nothing for a code sent before somebody signed in on the browser, and leaves them in", async () => {
    const { body } = await start("98100 00001");
    const code = lastCode();
    later(1);
    const next = await signIn("98100 00002", from(ONE));
    const late = await send(body.challenge_id, code, from(ONE));
    expect([late.status, late.cookies]).toEqual([410, []]);
    expect(await isIn(next.token)).toBe(true);
  });

  it("ends the session the request came with, on a browser with no name, and no other", async () => {
    const elsewhere = await signIn("98100 00001", from(TWO));
    const before = await signIn("98100 00001", from(null));
    const next = await signIn("98100 00002", from(null, before.token));
    expect([await isIn(elsewhere.token), await isIn(before.token), await isIn(next.token)]).toEqual([
      true,
      false,
      true,
    ]);
  });

  it("brings back nobody's session by a late answer, whoever logged out and in on the browser since", async () => {
    const late = await signIn("98100 00001", from(ONE));
    later(40);
    const again = await signIn("98100 00001", from(ONE));
    await post("/api/auth/logout", {}, from(ONE, again.token));
    later(1);
    const next = await signIn("98100 00002", from(ONE));
    expect([await isIn(late.token), await isIn(again.token), await isIn(next.token)]).toEqual([false, false, true]);
    // The late answer's cookie now stands over the next person's: they sign in again, and are in.
    later(40);
    const back = await signIn("98100 00002", from(ONE, late.token));
    expect([await isIn(late.token), await isIn(next.token), await isIn(back.token)]).toEqual([false, false, true]);
  });

  it("lets in who was refused, as another's stalled code landed first, by a code sent since", async () => {
    const stalled = await start("98100 00001");
    const stalledCode = lastCode();
    const { body } = await start("98100 00002");
    const code = lastCode();
    later(1);
    const landed = await send(stalled.body.challenge_id, stalledCode, from(ONE));
    expect((await send(body.challenge_id, code, from(ONE))).status).toBe(410);
    later(40);
    const next = await signIn("98100 00002", from(ONE));
    expect([await isIn(landed.token), await isIn(next.token)]).toEqual([false, true]);
  });

  it("counts a code sent again from when it was last sent", async () => {
    const { body } = await start("98100 00001");
    later(1);
    await signIn("98100 00002", from(ONE));
    later(60);
    expect((await resend(body.challenge_id)).status).toBe(202);
    expect((await send(body.challenge_id, lastCode(), from(ONE))).status).toBe(200);
  });

  it("leaves one person signed in on two browsers in on both", async () => {
    const phone = await signIn("98100 00001", from(ONE));
    later(40);
    const laptop = await signIn("98100 00001", from(TWO));
    expect([await isIn(phone.token), await isIn(laptop.token)]).toEqual([true, true]);
  });

  it("ends the pushes of the session it ends, and no other browser's", async () => {
    const subscribe = (token: string | undefined, name: string) =>
      post(
        "/api/me/push-subscriptions",
        { endpoint: `https://fcm.googleapis.com/fcm/send/${name}` },
        from(null, token),
      );
    await subscribe((await signIn("98100 00001", from(ONE))).token, "ended");
    later(40);
    await subscribe((await signIn("98100 00001", from(TWO))).token, "elsewhere");
    await signIn("98100 00002", from(ONE));
    const { results } = await env.DB.prepare("SELECT endpoint FROM client_push_subscriptions").all();
    expect(results).toEqual([{ endpoint: "https://fcm.googleapis.com/fcm/send/elsewhere" }]);
  });

  it("keeps the browser's name from its pages for 400 days, and only its hash here", async () => {
    const { cookies } = await signIn("98100 00001", from(ONE));
    expect(cookies).toContain(`__Host-mm_browser=${ONE}; Max-Age=34560000; Path=/; HttpOnly; Secure; SameSite=Lax`);
    expect(await env.DB.prepare("SELECT browser FROM sessions").first("browser")).toBe(await sha256Hex(ONE));
    expect((await signIn("98100 00001", from("short"))).cookies).toHaveLength(1);
  });
});
