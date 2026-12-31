// The daily pass over the referral cards' files (src/domain/referrals/left-cards.ts): one no standing card names is
// deleted once it is an hour old. The bucket dates a file by the real clock, so the pass is told a time after that.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { deleteLeftCards } from "../../../src/domain/referrals/left-cards.ts";
import { putCounted, readMeter } from "../../../src/domain/platform/storage-meter.ts";
import { HOUR_MS, MINUTE_MS } from "../../../src/lib/durations.ts";
import { captureLogs, markDatabase, NOW } from "../helpers.ts";
import { CODE, FRIEND, PERSON } from "./referral-cards-fixtures.ts";

const OTHER = "SK4T8W";
const STANDS = `cards/${CODE}/v2-aaaaaaaa.jpg`;

const files = async () => (await env.REFERRAL_CARDS.list()).objects.map((object) => object.key);

const put = (key: string) =>
  putCounted({
    db: env.DB,
    bucket: env.REFERRAL_CARDS,
    key,
    bytes: new TextEncoder().encode("card"),
    contentType: "image/jpeg",
  });

const pass = (limit?: number, later = 2 * HOUR_MS) =>
  deleteLeftCards(
    { db: env.DB, bucket: env.REFERRAL_CARDS },
    { job: "left_cards", now: new Date(Date.now() + later), ...(limit === undefined ? {} : { limit }) },
  );

const keyOf = (code: string) =>
  env.DB.prepare("SELECT card_key FROM referral_codes WHERE code = ?1").bind(code).first<string | null>("card_key");

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  const at = NOW.toISOString();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO people (id, created_at, mobile_e164, name) VALUES (?1, ?2, '+919810000001', 'Rohit Malhotra')",
    ).bind(PERSON, at),
    env.DB.prepare(
      "INSERT INTO people (id, created_at, mobile_e164, name) VALUES (?1, ?2, '+919810000002', 'Sameer Kulkarni')",
    ).bind(FRIEND, at),
    env.DB.prepare(
      `INSERT INTO referral_codes (code, person_id, card_state, card_version, card_key, created_at, updated_at)
       VALUES (?1, ?2, 'personal', 2, ?3, ?4, ?4)`,
    ).bind(CODE, PERSON, STANDS, at),
    env.DB.prepare(
      `INSERT INTO referral_codes (code, person_id, card_state, card_version, card_key, created_at, updated_at)
       VALUES (?1, ?2, 'house', 3, ?3, ?4, ?4)`,
    ).bind(OTHER, FRIEND, `cards/${OTHER}/v2-bbbbbbbb.jpg`, at),
  ]);
  await put(STANDS);
});

describe("the cards' files no card stands on", () => {
  it("go, with a downed card's key, and a standing card's stays", async () => {
    await put(`cards/${CODE}/v3-cccccccc.jpg`);
    await put(`cards/${OTHER}/v2-bbbbbbbb.jpg`);
    // A client's whose code went with the erasure.
    await put("cards/GONE22/v2-dddddddd.jpg");
    expect(await pass()).toBe(3);
    expect(await files()).toEqual([STANDS]);
    expect(await keyOf(OTHER)).toBeNull();
    expect(await keyOf(CODE)).toBe(STANDS);
    expect((await readMeter(env.DB)).bytes).toBe("card".length);
  });

  it("stay for their first hour, as one may be being made", async () => {
    await put(`cards/${CODE}/v3-cccccccc.jpg`);
    expect(await pass(undefined, 59 * MINUTE_MS)).toBe(0);
    expect(await files()).toHaveLength(2);
  });

  it("are looked at a part a run, each run after the last, then from the start again", async () => {
    await put("cards/AA2222/v2-eeeeeeee.jpg");
    await put("cards/ZZ2222/v2-ffffffff.jpg");
    expect(await pass(1)).toBe(1);
    expect(await pass(1)).toBe(0);
    expect(await pass(1)).toBe(1);
    expect(await files()).toEqual([STANDS]);
    await put("cards/AA2222/v2-eeeeeeee.jpg");
    expect(await pass(1)).toBe(1);
  });
});
