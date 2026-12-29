// A number found to be somebody else's, by staff or by a call of ours, goes with its note wherever it goes: to a record it is
// merged into, as a second number, and to whoever then signs in with it, no code entered (docs/decisions/0479-told-of-their-own-visit.md).
// Told by who hears of a launch in their city. Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { endTry } from "../../../src/domain/calls/calls.ts";
import type { App } from "../../../src/http/context.ts";
import { aCallTo } from "../calls/someone-to-call.ts";
import { aTechnicianInEveryCity } from "../clients.ts";
import { aPerson } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { appFor, captureLogs, fakeDependencies, fakeQueue, markDatabase, NOW, request } from "../helpers.ts";
import { post } from "../ops/staff-fixtures.ts";
import { askToChange } from "./merged.ts";

let ops: App;

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await aTechnicianInEveryCity();
  ops = appFor("local", fakeDependencies(), {}, "ops");
  const bandra = { pincode: "400050", area: "Bandra", city: "Mumbai", served: 0, area_named_by: "ops@localhost" };
  await writeRow("serviceable_pincodes", bandra, {});
});

const since = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);
const mobileOf = (id: string) =>
  env.DB.prepare("SELECT mobile_e164 FROM people WHERE id = ?1").bind(id).first<string>("mobile_e164");

/** A lead never asked whether we may message them. */
const lead = async (name: string) => (await aPerson({ name, contactable: 0 })).id ?? "";

const at = (hours: number) => appFor("local", fakeDependencies({ now: () => since(hours) }), {}, "ops");
/** The number `to` made that of `id`, as ops confirm the change once both codes are entered. */
const changesTo = async (id: string, to: string, hours: number) => {
  const change = crypto.randomUUID();
  await askToChange(change, id, to, since(hours));
  const decision = { decision: "confirm", reason: null };
  expect((await post(at(hours), `/api/number-changes/${change}/decision`, decision)).status).toBe(200);
};
/** Their number given to a client who proved it is theirs. */
const givesUpTheirNumber = async (id: string, hours: number) => {
  const { id: owner = "" } = await aPerson({ name: "Its Owner" });
  await changesTo(owner, (await mobileOf(id)) ?? "", hours);
};
const isMergedInto = async (id: string, other: string, hours: number) => {
  const answer = await post(at(hours), `/api/clients/${id}/merge`, { other, spoke_to_client: true });
  expect(answer.status).toBe(200);
};
const FOUND_WRONG = {
  staff: async (id: string) => {
    const answer = await post(ops, `/api/clients/${id}/lost`, { lost_reason: "wrong_number" });
    expect(answer.status).toBe(204);
  },
  "a call of ours": (id: string) => aCallTo(id, { state: "ended", result: "wrong_number", seconds: 12 }, NOW),
  nobody: () => Promise.resolve(),
} as const;
/** The record kept, waiting for Mumbai, and another of theirs, whose number `by` found to be somebody else's. */
const twoRecords = async (by: keyof typeof FOUND_WRONG) => {
  const [kept, other] = [await lead("Asha Rao"), await lead("Asha R")];
  await post(ops, `/api/clients/${kept}/city`, { city: "Mumbai" });
  await FOUND_WRONG[by](other);
  return { kept, other, number: await mobileOf(other) };
};
const alertsOn = async (id: string) => {
  const headers = { "Content-Type": "application/json", Origin: "https://maneman.test" };
  const launch = { method: "POST", headers, body: JSON.stringify({ confirm: true }) };
  const answer = await request(ops, "/api/pincodes/400050/launch", launch, { MESSAGE_QUEUE: fakeQueue() });
  expect(answer.status).toBe(200);
  const sent = env.DB.prepare(
    "SELECT COUNT(*) AS n FROM outbound_messages WHERE person_id = ?1 AND kind = 'launch_alert'",
  );
  return sent.bind(id).first<number>("n");
};

const isNotedWrong = async (id: string) =>
  (await env.DB.prepare("SELECT number_wrong_at FROM person_attribution WHERE person_id = ?1")
    .bind(id)
    .first("number_wrong_at")) !== null;

describe("a number found wrong", () => {
  it.each([
    ["staff", 0],
    ["a call of ours", 0],
    ["nobody", 1],
  ] as const)("somebody with no number, given one that %s found wrong by a merge", async (by, alerts) => {
    const { kept, other, number } = await twoRecords(by);
    await givesUpTheirNumber(kept, 1);
    await isMergedInto(kept, other, 2);
    expect(await mobileOf(kept)).toBe(number);
    expect(await alertsOn(kept)).toBe(alerts);
  });

  it.each([
    ["staff", 0],
    ["a call of ours", 0],
    ["nobody", 1],
  ] as const)("somebody whose own number goes, left with a second one that %s found wrong", async (by, alerts) => {
    const { kept, other, number } = await twoRecords(by);
    await isMergedInto(kept, other, 1);
    await givesUpTheirNumber(kept, 2);
    expect(await mobileOf(kept)).toBe(number);
    expect(await alertsOn(kept)).toBe(alerts);
  });

  it.each(["staff", "a call of ours"] as const)(
    "somebody with a number of their own, whose second one %s found wrong, and who then proves that one",
    async (by) => {
      const { kept, other, number } = await twoRecords(by);
      await isMergedInto(kept, other, 1);
      expect(await alertsOn(kept)).toBe(1);
      await changesTo(kept, number ?? "", 2);
      expect(await isNotedWrong(kept)).toBe(false);
    },
  );

  it.each([
    ["with no number of their own", true],
    ["with a number of their own", false],
  ] as const)("somebody %s, merged while a call of ours finds the other's wrong", async (_, givesUpFirst) => {
    const { kept, other } = await twoRecords("nobody");
    if (givesUpFirst) await givesUpTheirNumber(kept, 1);
    await aCallTo(other, { state: "placed" }, since(1));
    await isMergedInto(kept, other, 2);
    const heard = {
      result: "wrong_number",
      seconds: 12,
      transcript: [],
      note: null,
      answers: {},
      again: null,
    } as const;
    await endTry(env.DB, { id: "c-1", tries: 1, from: "placed" }, { ...heard, scored: null }, since(3)).run();
    expect(await isNotedWrong(kept)).toBe(givesUpFirst);
    if (!givesUpFirst) await givesUpTheirNumber(kept, 4);
    expect(await isNotedWrong(kept)).toBe(true);
    expect(await alertsOn(kept)).toBe(0);
  });
});
