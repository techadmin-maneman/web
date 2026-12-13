// The questions before a visit on the site's booked page (docs/decisions/0395-the-questions-once-booked.md): a booking's
// answer says which are left to ask, with a token good for a day, and POST /api/hair-questions takes the answers under it.
// NOW is Monday 21 September 2026, noon in India. Every name and number is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { latestProfile, versionsOf } from "../../../src/domain/clients/hair-profiles.ts";
import { questionsToken } from "../../../src/domain/visits/questions-token.ts";
import { signToken } from "../../../src/lib/signed-token.ts";
import { aHairProfile, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import {
  appFor,
  captureLogs,
  eraseByMobile,
  fakeDependencies,
  fakeQueue,
  LOCAL_SETTINGS,
  markDatabase,
  NOW,
  request,
  withProof,
} from "../helpers.ts";
import { ADDRESS, pincode, post, site, VISITOR } from "./consultations-fixtures.ts";

const MOBILE = "+919810000002";
const KEYS = LOCAL_SETTINGS.tryon.linkSigningKey;
const DAY_MS = 86_400_000;
const ANSWERS = {
  norwood_stage: "V",
  remedies: ["minoxidil", "other"],
  skin_and_allergies: "Latex brings me out in a rash",
};
const ALL = { stage: true, remedies: true, skin: true };

type Questions = (typeof ALL & { readonly token: string }) | null;

let logs: ReturnType<typeof captureLogs>;

beforeEach(async () => {
  logs = captureLogs();
  await markDatabase();
  await aTechnician({ id: "t1", city: "Gurgaon" });
  await pincode("122018", "Gurgaon South City II", "Gurgaon", true);
});

/** A consultation booked from the site's form, or an invite's, and the questions its answer asks. */
async function booked(path = "/api/consultation", settings = {}): Promise<{ state: string; questions?: Questions }> {
  const asked = {
    ...VISITOR,
    pincode: "122018",
    date: "2026-09-23",
    window: "morning",
    consent: true,
    terms: true,
    address: ADDRESS,
  };
  const { loss_extent: lossExtent, ...invited } = asked;
  const body = path === "/api/consultation" ? { ...invited, loss_extent: lossExtent } : invited;
  const answer = await request(site(settings), path, post(await withProof(body)), {
    CRM_QUEUE: fakeQueue(),
    MESSAGE_QUEUE: fakeQueue(),
  });
  expect(answer.status).toBe(201);
  return answer.json();
}

const answer = (body: unknown, at: Date = NOW) =>
  request(appFor("local", fakeDependencies({ now: () => at }), {}, "public"), "/api/hair-questions", post(body));

const personId = async (): Promise<string> =>
  (await env.DB.prepare("SELECT id FROM people WHERE mobile_e164 = ?1").bind(MOBILE).first<string>("id")) ?? "";

/** The token a first booking's answer carries. */
async function tokenOf(): Promise<string> {
  const { questions } = await booked();
  return questions?.token ?? "";
}

describe("what a booking asks", () => {
  it("asks a new client all three, under a token for that client", async () => {
    const { state, questions } = await booked();
    expect(state).toBe("booked");
    expect(questions).toEqual({ token: expect.any(String) as unknown, ...ALL });
    expect((await answer({ token: questions?.token, ...ANSWERS })).status).toBe(204);
    expect((await latestProfile(env.DB, await personId()))?.fit.norwood_stage).toBe("V");
  });

  it("asks an invited friend the same", async () => {
    const { questions } = await booked("/api/r/RM4K7P/consultation");
    expect(questions).toMatchObject(ALL);
  });

  it("asks only what we do not have", async () => {
    await aPerson({ id: "p1", mobile_e164: MOBILE, name: "Karan Bhatia" });
    await aHairProfile("p1", { norwood_stage: "IV" });
    expect((await booked()).questions).toMatchObject({ stage: false, remedies: true, skin: true });
  });

  it("asks nothing where we have the answers", async () => {
    await aPerson({ id: "p1", mobile_e164: MOBILE, name: "Karan Bhatia" });
    await aHairProfile("p1", { norwood_stage: "IV", remedies: '["none"]' });
    expect((await booked()).questions).toBeNull();
  });

  it("asks nothing of a request ops fix the hour of, nor of a number nothing is booked for", async () => {
    const requested = await booked("/api/consultation", { selfServeBooking: false, selfServeConsultations: false });
    expect(requested).toMatchObject({ state: "requested", questions: null });

    await aVisit({ person_id: await personId(), type: "consultation", window_start: "2026-09-24T03:30:00.000Z" });
    const known = await booked();
    expect(known.state).toBe("not_booked");
    expect(known).not.toHaveProperty("questions");
  });
});

describe("POST /api/hair-questions", () => {
  it("keeps the answers as the client's own, and logs none of them", async () => {
    const token = await tokenOf();
    expect((await answer({ token, ...ANSWERS })).status).toBe(204);

    const id = await personId();
    const [version, ...more] = await versionsOf(env.DB, id);
    expect(more).toHaveLength(0);
    expect(version).toMatchObject({
      fit: { norwood_stage: "V" },
      history: { remedies: ["minoxidil", "other"], skin_and_allergies: "Latex brings me out in a rash" },
    });
    const logged = JSON.stringify(logs);
    for (const said of ["Latex", "minoxidil", token]) expect(logged).not.toContain(said);
  });

  it("keeps the first answers when they are sent again", async () => {
    const token = await tokenOf();
    await answer({ token, ...ANSWERS });
    const again = await answer({ token, norwood_stage: "III", remedies: ["none"], skin_and_allergies: null });
    expect(again.status).toBe(204);
    const id = await personId();
    expect(await versionsOf(env.DB, id)).toHaveLength(1);
    expect((await latestProfile(env.DB, id))?.fit.norwood_stage).toBe("V");
  });

  it("takes 'not sure' of the stage", async () => {
    const token = await tokenOf();
    const sent = { token, norwood_stage: null, remedies: ["none"], skin_and_allergies: null };
    expect((await answer(sent)).status).toBe(204);
    expect((await latestProfile(env.DB, await personId()))?.history).toMatchObject({ remedies: ["none"] });
  });

  it("refuses a token over, altered or made for something else, and keeps nothing", async () => {
    const token = await tokenOf();
    const id = await personId();
    const another = await signToken(KEYS, "stop_messages", id, new Date(NOW.getTime() + DAY_MS));
    for (const [sent, at] of [
      [token, new Date(NOW.getTime() + DAY_MS)],
      [token.replace(/\.\d+\./, ".9999999999."), NOW],
      [another, NOW],
      ["nothing", NOW],
    ] as const) {
      const refused = await answer({ token: sent, ...ANSWERS }, at);
      expect(refused.status).toBe(404);
      expect(await refused.json()).toMatchObject({ error: { code: "not_found" } });
    }
    expect(await versionsOf(env.DB, id)).toHaveLength(0);
  });

  it("names what it cannot take", async () => {
    const token = await tokenOf();
    const both = await answer({ token, ...ANSWERS, remedies: ["none", "minoxidil"] });
    expect(both.status).toBe(400);
    const long = await answer({ token, ...ANSWERS, skin_and_allergies: "a".repeat(201) });
    expect(long.status).toBe(400);
    const person = await answer({ token, ...ANSWERS, person_id: "p2" });
    expect(person.status).toBe(400);
    expect(await versionsOf(env.DB, await personId())).toHaveLength(0);
  });

  it("keeps nothing for someone erased since", async () => {
    const id = crypto.randomUUID();
    await aPerson({ id, mobile_e164: MOBILE });
    const token = await questionsToken(KEYS, id, NOW);
    await eraseByMobile(MOBILE);
    expect((await answer({ token, ...ANSWERS })).status).toBe(204);
    expect(await versionsOf(env.DB, id)).toHaveLength(0);
  });
});
