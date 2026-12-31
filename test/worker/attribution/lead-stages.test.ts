// A lead's stages and a lead lost (docs/decisions/0320-lead-stages.md): each stage read from what happened, Care's
// first written reply that went among them and an automatic one never; and a lead lost, with one of the job sheet's
// reasons and the client's words, its day kept while it stays lost, taken back, audited, and its words gone on an
// erasure. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { AUTO_REPLY } from "../../../src/domain/care/after-hours.ts";
import type { App } from "../../../src/http/context.ts";
import { numberFoundWrongSql } from "../../../src/lib/asked-not.ts";
import { captureLogs, eraseByMobile, fakeQueue, markDatabase, request } from "../helpers.ts";
import { aVisit } from "../fixtures/visits.ts";
import { enforce, listStaff, opsAs, person } from "../ops/staff-fixtures.ts";
import { insertPerson } from "../tryon-fixtures.ts";

const CARE = "care@maneman.test";
const KNOWN = "11111111-1111-4111-8111-111111111111";
const MOBILE = "+919810000001";

const post = (app: App, path: string, body: unknown) =>
  request(
    app,
    path,
    {
      method: "POST",
      headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    { CRM_QUEUE: fakeQueue(), MESSAGE_QUEUE: fakeQueue() },
  );

const care = () => opsAs(person(CARE));
const read = async () => (await request(care(), `/api/clients/${KNOWN}/attribution`)).json();
const rows = async (sql: string) => (await env.DB.prepare(sql).all()).results;

/** A chat with the client, and its messages: theirs, our automatic ones, and Care's, sent or refused. */
async function chat(
  messages: readonly { direction: "in" | "out"; author: string; at: string; delivery?: "sent" | "failed" }[],
) {
  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO conversations (id, person_id, mobile_e164, opened_at, last_message_at, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?4, ?4, ?4)`,
  )
    .bind(id, KNOWN, MOBILE, messages[0]?.at ?? "2026-09-20T04:00:00.000Z")
    .run();
  for (const message of messages) {
    await env.DB.prepare(
      `INSERT INTO chat_messages (id, conversation_id, direction, author, text, sent_at, created_at, delivery)
       VALUES (?1, ?2, ?3, ?4, 'Hello', ?5, ?5, ?6)`,
    )
      .bind(crypto.randomUUID(), id, message.direction, message.author, message.at, message.delivery ?? null)
      .run();
  }
}

const conversion = (event: "consult_booked" | "consult_done", at: string) =>
  env.DB.prepare(
    `INSERT INTO conversions (event_id, event, subject_id, person_id, occurred_at, attributed_channel,
       last_touch_channel, meta_state, google_state, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, 'direct', 'direct', 'skipped', 'skipped', ?5)`,
  )
    .bind(crypto.randomUUID(), event, crypto.randomUUID(), KNOWN, at)
    .run();

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await listStaff(CARE, ["customer_care:manage:national"]);
  await insertPerson(KNOWN, MOBILE, "Arjun Mehta");
});

describe("a lead's stages", () => {
  it("are each when first reached, read from what happened, and not yet where none has", async () => {
    expect(await read()).toMatchObject({
      became_lead_at: expect.any(String) as string,
      first_reply_at: null,
      qualified_at: null,
      attended_at: null,
      fitted_at: null,
      lost_reason: null,
    });

    await chat([
      // What we sent their Instagram account before they wrote replied to nothing.
      { direction: "out", author: "instagram", at: "2026-09-19T04:00:00.000Z" },
      { direction: "in", author: "client", at: "2026-09-20T04:00:00.000Z" },
      { direction: "out", author: AUTO_REPLY, at: "2026-09-20T04:00:05.000Z" },
      { direction: "out", author: CARE, at: "2026-09-20T04:03:00.000Z", delivery: "failed" },
      { direction: "out", author: CARE, at: "2026-09-20T04:07:00.000Z", delivery: "sent" },
      { direction: "out", author: CARE, at: "2026-09-20T05:00:00.000Z" },
    ]);
    await conversion("consult_booked", "2026-09-20T06:00:00.000Z");
    await conversion("consult_done", "2026-09-22T05:00:00.000Z");
    await aVisit({
      person_id: KNOWN,
      type: "first_fit",
      status: "completed",
      window_start: "2026-09-29T05:00:00.000Z",
    });

    expect(await read()).toMatchObject({
      first_reply_at: "2026-09-20T04:07:00.000Z",
      qualified_at: "2026-09-20T06:00:00.000Z",
      attended_at: "2026-09-22T05:00:00.000Z",
      fitted_at: "2026-09-29T05:00:00.000Z",
    });
  });

  it("count a consultation and fit in one visit as fitted, and never a fit not yet done", async () => {
    await aVisit({
      person_id: KNOWN,
      type: "first_fit",
      status: "scheduled",
      window_start: "2026-10-01T05:00:00.000Z",
    });
    expect(await read()).toMatchObject({ fitted_at: null });
    await aVisit({
      person_id: KNOWN,
      type: "consultation",
      one_visit: "fitted",
      status: "completed",
      window_start: "2026-09-25T05:00:00.000Z",
    });
    expect(await read()).toMatchObject({ fitted_at: "2026-09-25T05:00:00.000Z" });
  });
});

describe("a lead lost", () => {
  it("keeps why and the client's words, is taken back, and is audited each time", async () => {
    const lost = await post(care(), `/api/clients/${KNOWN}/lost`, {
      lost_reason: "price",
      lost_objection: "Wants to wait for the replacement price",
    });
    expect(lost.status).toBe(204);
    expect(await read()).toMatchObject({
      lost_reason: "price",
      lost_reason_label: "The price",
      lost_objection: "Wants to wait for the replacement price",
      lost_at: expect.any(String) as string,
    });

    // A reason changed later keeps the day the lead was first lost.
    await env.DB.prepare("UPDATE person_attribution SET lost_at = '2026-09-01T06:00:00.000Z'").run();
    expect((await post(care(), `/api/clients/${KNOWN}/lost`, { lost_reason: "not_ready" })).status).toBe(204);
    expect(await read()).toMatchObject({ lost_reason: "not_ready", lost_at: "2026-09-01T06:00:00.000Z" });

    expect((await post(care(), `/api/clients/${KNOWN}/lost`, { lost_reason: null })).status).toBe(204);
    expect(await read()).toMatchObject({ lost_reason: null, lost_objection: null, lost_at: null });

    expect(
      await rows("SELECT action FROM audit_log WHERE action IN ('client.lost', 'client.lost_taken_back') ORDER BY id"),
    ).toEqual([{ action: "client.lost" }, { action: "client.lost" }, { action: "client.lost_taken_back" }]);
  });

  it("takes back a lead never lost as nothing at all: no row, and nothing audited", async () => {
    expect((await post(care(), `/api/clients/${KNOWN}/lost`, { lost_reason: null })).status).toBe(204);
    expect(await rows("SELECT person_id FROM person_attribution")).toEqual([]);
    expect(await rows("SELECT action FROM audit_log WHERE action LIKE 'client.lost%'")).toEqual([]);
  });

  it("refuses a reason the job sheet never listed, an objection too long, and a client out of reach", async () => {
    expect((await post(care(), `/api/clients/${KNOWN}/lost`, { lost_reason: "budget" })).status).toBe(400);
    const long = { lost_reason: "other", lost_objection: "x".repeat(201) };
    expect((await post(care(), `/api/clients/${KNOWN}/lost`, long)).status).toBe(400);
    expect((await post(care(), `/api/clients/${crypto.randomUUID()}/lost`, { lost_reason: "price" })).status).toBe(404);
  });

  it("loses the client's words on an erasure, and keeps the reason", async () => {
    await post(care(), `/api/clients/${KNOWN}/lost`, {
      lost_reason: "not_suited",
      lost_objection: "Unsure about the bond",
    });
    await eraseByMobile(MOBILE);
    expect(await rows("SELECT lost_reason, lost_objection FROM person_attribution")).toEqual([
      { lost_reason: "not_suited", lost_objection: null },
    ]);
  });
});

describe("staff's note of a wrong number", () => {
  const lose = (reason: string | null) => post(care(), `/api/clients/${KNOWN}/lost`, { lost_reason: reason });
  const takeOff = (notedAt: string, app = care()) =>
    post(app, `/api/clients/${KNOWN}/number-wrong/take-off`, { noted_at: notedAt });
  const noted = async () => ((await read()) as { number_wrong_at: string | null }).number_wrong_at;
  const kept = () => env.DB.prepare("SELECT number_wrong_at FROM person_attribution").first<string>("number_wrong_at");
  const logged = () => rows("SELECT subject_id FROM audit_log WHERE action = 'client.wrong_number_taken_off'");

  /** Noted, and their lead lost no more by a write that left the note, as a merge does. */
  async function aNote(): Promise<string> {
    await lose("wrong_number");
    await env.DB.prepare("UPDATE person_attribution SET lost_reason = NULL, lost_at = NULL").run();
    const at = await noted();
    if (at === null) throw new Error("the note is given");
    return at;
  }

  it("is taken off once, however often it is asked, and logged once", async () => {
    const at = await aNote();
    const both = await Promise.all([takeOff(at), takeOff(at)]);
    expect(both.map(({ status }) => status).sort()).toEqual([204, 404]);
    expect(await noted()).toBeNull();
    expect(await logged()).toEqual([{ subject_id: KNOWN }]);
  });

  it("stays where it was noted again since it was read", async () => {
    const at = await aNote();
    const later = "2027-01-04T06:00:00.000Z";
    await env.DB.prepare("UPDATE person_attribution SET number_wrong_at = ?1").bind(later).run();
    expect((await takeOff(at)).status).toBe(404);
    expect(await kept()).toBe(later);
    expect(await logged()).toEqual([]);
  });

  it("is neither given nor taken off while their lead is lost for it, and is where it is lost for another reason", async () => {
    await lose("wrong_number");
    const at = await kept();
    expect(await noted()).toBeNull();
    expect((await takeOff(at ?? "")).status).toBe(404);
    expect(await kept()).toBe(at);

    await env.DB.prepare("UPDATE person_attribution SET lost_reason = 'price'").run();
    expect(await noted()).toBe(at);
    expect((await takeOff(at ?? "")).status).toBe(204);
  });

  it("goes while a call of ours that found the number wrong still stops messages", async () => {
    const isWrong = () =>
      env.DB.prepare(`SELECT ${numberFoundWrongSql("?1")} AS wrong`)
        .bind(KNOWN)
        .first("wrong");
    const at = await aNote();
    await env.DB.prepare(
      `INSERT INTO calls (id, person_id, flow_id, flow_step, flow_version, state, tries, tries_most, due_at, provider,
         placed_at, ended_at, result, seconds, created_at)
       VALUES ('rung', ?1, 'credits', 'first', 1, 'ended', 1, 1, ?2, 'bolna', ?2, ?2, 'wrong_number', 8, ?2)`,
    )
      .bind(KNOWN, at)
      .run();
    expect((await takeOff(at)).status).toBe(204);
    expect(await noted()).toBeNull();
    expect(await isWrong()).toBe(1);
    await env.DB.prepare("DELETE FROM calls").run();
    expect(await isWrong()).toBe(0);
  });

  it("is left alone by who may not mark a lead lost", async () => {
    const at = await aNote();
    const viewer = "viewer@maneman.test";
    await listStaff(viewer, ["customer_care:view:national"]);
    await enforce();
    expect((await takeOff(at, opsAs(person(viewer)))).status).toBe(403);
    expect(await kept()).toBe(at);
  });
});
