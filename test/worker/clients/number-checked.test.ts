// A number nobody has shown to be theirs, and the record a mistyped one may have made of someone
// (src/domain/clients/number-checked.ts; docs/decisions/0419-a-number-not-checked.md). NOW is Monday 21 September 2026,
// noon in India. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { numberStanding } from "../../../src/domain/clients/number-checked.ts";
import { createLogger } from "../../../src/log.ts";
import { deleteExpiredRecords } from "../../../src/scheduled/sweeper.ts";
import { aChat, aChatMessage, aHold, aLead, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { OPTIONS, sweepEnv } from "../jobs/sweeper-fixtures.ts";
import { enforce, holdRole, listStaff, opsAs, person, post } from "../ops/staff-fixtures.ts";
import { insertJob } from "../tryon-fixtures.ts";

const TYPED = "11111111-1111-4111-8111-111111111111";
const WROTE = "22222222-2222-4222-8222-222222222222";
/** 19 September, 5:16 and 5:17 in the morning UTC: the number typed, and a minute later a message from the right one. */
const TYPED_AT = "2026-09-19T05:16:40.000Z";
const WROTE_AT = "2026-09-19T05:17:35.000Z";

beforeEach(async () => {
  captureLogs();
  await markDatabase();
});

/** How the console's staff see someone: everywhere, unless the cities they reach are given. */
const standing = (id: string, cities: readonly string[] | null = null) =>
  numberStanding(env.DB, id, cities === null ? null : JSON.stringify(cities));

/** Someone whose number was typed on /book's first step and never proved, and the person who then wrote to us. */
async function typedThenWrote(typed = "+919810006531", wrote = "+919810006537", wroteAt = WROTE_AT) {
  await aPerson({ id: TYPED, mobile_e164: typed, name: "devansh", created_at: TYPED_AT });
  await aLead(TYPED, { source: "form", created_at: TYPED_AT });
  await aPerson({ id: WROTE, mobile_e164: wrote, name: "Devansh Kohli", created_at: wroteAt });
  await aLead(WROTE, { created_at: wroteAt });
  await aChat({ person_id: WROTE, mobile_e164: wrote, last_inbound_at: wroteAt });
}

describe("a number checked", () => {
  it("is none that was only typed", async () => {
    await aPerson({ id: TYPED, mobile_e164: "+919810006531", created_at: TYPED_AT });
    await aLead(TYPED, { source: "form", created_at: TYPED_AT });
    expect(await standing(TYPED)).toEqual({ number_checked: false, same_as: null });
  });

  it("is none where the chat holds only our messages, or a try-on's code was never entered", async () => {
    await aPerson({ id: TYPED, mobile_e164: "+919810006531", created_at: TYPED_AT });
    await aChat({ id: "c1", person_id: TYPED, mobile_e164: "+919810006531", last_inbound_at: null });
    await aChatMessage({ conversation_id: "c1", direction: "out" });
    await insertJob({ id: "j1", person_id: TYPED, number_proved_at: null });
    expect((await standing(TYPED)).number_checked).toBe(false);
  });

  it("is none for a chat archived with only our messages in it", async () => {
    await aPerson({ id: TYPED, mobile_e164: "+919810006531", created_at: TYPED_AT });
    await aChat({
      person_id: TYPED,
      mobile_e164: "+919810006531",
      last_inbound_at: null,
      archive_key: "archive/chats/c1.json",
    });
    expect((await standing(TYPED)).number_checked).toBe(false);
  });

  it("leaves nothing to check on a record whose number was given up to someone else", async () => {
    await aPerson({ id: TYPED, mobile_e164: `released:${TYPED}`, created_at: TYPED_AT });
    expect(await standing(TYPED)).toEqual({ number_checked: true, same_as: null });
  });

  it.each([
    ["a code proved it", () => aLead(TYPED, { number_proved_at: TYPED_AT })],
    ["a try-on's code proved it", () => insertJob({ id: "j1", person_id: TYPED, number_proved_at: TYPED_AT })],
    ["they wrote to us from it", () => aChat({ person_id: TYPED, mobile_e164: "+919810006531" })],
    [
      "they pressed a button in its chat",
      async () => {
        await aChat({ id: "c1", person_id: TYPED, mobile_e164: "+919810006531", last_inbound_at: null });
        await aChatMessage({ conversation_id: "c1", direction: "in", text: "Yes, book it" });
      },
    ],
    [
      "they signed in with it",
      () =>
        writeRow(
          "sessions",
          {},
          {
            ...{ id: "s1", subject_kind: "client", subject_id: TYPED },
            ...{ created_at: TYPED_AT, last_seen_at: TYPED_AT, expires_at: "2027-01-01T00:00:00.000Z" },
          },
        ),
    ],
    ["a visit was booked for them", () => aVisit({ person_id: TYPED })],
    [
      "a visit is held for them",
      async () => {
        await aTechnician({ id: "t1" });
        await aHold({ person_id: TYPED, technician_id: "t1" });
      },
    ],
  ] as const)("is one where %s", async (_case, shown) => {
    await aPerson({ id: TYPED, mobile_e164: "+919810006531", created_at: TYPED_AT });
    await shown();
    expect((await standing(TYPED)).number_checked).toBe(true);
  });
});

describe("possibly the same person", () => {
  it("is the record one digit apart, a minute later, whose number is checked where theirs is not, both ways", async () => {
    await typedThenWrote();
    expect(await standing(TYPED)).toEqual({
      number_checked: false,
      same_as: { id: WROTE, name: "Devansh Kohli", mobile: "+919810006537" },
    });
    expect(await standing(WROTE)).toEqual({
      number_checked: true,
      same_as: { id: TYPED, name: "devansh", mobile: "+919810006531" },
    });
  });

  it.each([
    ["two digits apart", "+919810006547", WROTE_AT],
    ["more than a day apart", "+919810006537", "2026-09-20T06:00:00.000Z"],
  ])("is nobody %s", async (_case, wrote, at) => {
    await typedThenWrote("+919810006531", wrote, at);
    expect((await standing(TYPED)).same_as).toBeNull();
  });

  const eachIsTheOther = async () => {
    expect((await standing(TYPED)).same_as).toMatchObject({ id: WROTE });
    expect((await standing(WROTE)).same_as).toMatchObject({ id: TYPED });
  };

  it.each([
    ["the one who wrote", [WROTE]],
    ["the one typed", [TYPED]],
    ["each of them", [WROTE, TYPED]],
  ])("is still each of the two, on both pages, once a visit makes %s a client", async (_case, clients) => {
    await typedThenWrote();
    for (const client of clients) await aVisit({ person_id: client });
    await eachIsTheOther();
  });

  it("is still each of the two where ops booked both, and neither proved their number", async () => {
    await aPerson({ id: TYPED, mobile_e164: "+919810006531", created_at: TYPED_AT });
    await aPerson({ id: WROTE, mobile_e164: "+919810006537", created_at: WROTE_AT });
    expect((await standing(TYPED)).same_as).toBeNull();
    await aVisit({ person_id: WROTE });
    await eachIsTheOther();
    await aVisit({ person_id: TYPED });
    await eachIsTheOther();
  });

  it("is nobody where one record is erased", async () => {
    await typedThenWrote();
    await env.DB.prepare("UPDATE people SET erased_at = ?2 WHERE id = ?1").bind(WROTE, NOW.toISOString()).run();
    expect((await standing(TYPED)).same_as).toBeNull();
  });

  it("names only a record the caller reaches: in their cities, never one in another or in none", async () => {
    await typedThenWrote();
    expect((await standing(TYPED, ["Delhi"])).same_as).toBeNull();
    await aLead(WROTE, { city: "Gurgaon" });
    expect((await standing(TYPED, ["Gurgaon"])).same_as).toMatchObject({ id: WROTE });
    expect((await standing(TYPED, ["Delhi"])).same_as).toBeNull();
  });

  it("is on the client's record the console reads", async () => {
    await typedThenWrote();
    const ops = appFor("local", fakeDependencies(), {}, "ops");
    const record = await (await request(ops, `/api/clients/${TYPED}`)).json<Record<string, unknown>>();
    expect(record).toMatchObject({
      number_checked: false,
      same_as: { id: WROTE, name: "Devansh Kohli", mobile: "+919810006537" },
    });
  });
});

describe("a pair ops booked both of, once the person typed proves their number themselves", () => {
  let clock = NOW;
  const deps = fakeDependencies({ now: () => clock });
  const codeAt = async (surface: "ops" | "client" | "site", path: string, body: object) => {
    const app = surface === "site" ? appFor("local", deps) : appFor("local", deps, {}, surface);
    const headers = { Origin: "https://maneman.test", "Content-Type": "application/json" };
    const answer = await request(app, path, { method: "POST", headers, body: JSON.stringify(body) });
    expect(answer.ok, path).toBe(true);
    return answer.json<{ code_id: string; challenge_id: string; verified: boolean }>();
  };
  const asked = { mobile: "98100 06531", turnstile_token: "token" };
  const received = () => deps.sentCodes.at(-1)?.code;

  const entersCode = async (given: object) => {
    const { code_id } = await codeAt("site", "/api/number-code", { ...asked, name: "devansh" });
    const entered = { code_id, code: received(), ...given };
    expect(await codeAt("site", "/api/number-code/verify", entered)).toMatchObject({ verified: true });
    return code_id;
  };
  const entersACode = () => entersCode({ mobile: asked.mobile });
  /** The gate on /try and the invite page enter the code with no number, and send it with the number after. */
  const triesALook = async () => {
    const number_code_id = await entersCode({});
    expect((await standing(TYPED)).same_as).not.toBeNull();
    const claim = { mobile: asked.mobile, number_code_id, job_id: crypto.randomUUID(), name: "devansh" };
    const answer = await request(appFor("local", deps), "/api/tryon/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(claim),
    });
    expect(answer.status).toBe(404);
  };
  const leavesTheirNumber = async () => {
    await entersCode({});
    await codeAt("site", "/api/lead", { ...asked, name: "devansh", consent: true, terms: true });
  };
  const signsIn = async () => {
    const { challenge_id } = await codeAt("client", "/api/auth/otp", asked);
    const entered = { challenge_id, code: received() };
    expect(await codeAt("client", "/api/auth/verify", entered)).toMatchObject({ verified: true });
  };

  beforeEach(async () => {
    clock = NOW;
    await typedThenWrote();
    await aVisit({ person_id: WROTE });
    await aVisit({ person_id: TYPED });
    expect((await standing(TYPED)).same_as).toMatchObject({ id: WROTE });
  });

  it.each([
    ["by a code on the site", "form", entersACode],
    ["by a code on the site, their only lead a call's", "phone", entersACode],
    ["by a code at /try's gate, whatever it then answers", "form", triesALook],
    ["by a code entered before they leave their number on /book", "form", leavesTheirNumber],
    ["by signing in to the app", "form", signsIn],
    ["by signing in to the app, their only lead a call's", "phone", signsIn],
  ] as const)("is a pair no more, %s, and not again once its session is swept", async (_case, source, proves) => {
    await env.DB.prepare("UPDATE leads SET source = ?2 WHERE person_id = ?1").bind(TYPED, source).run();
    await proves();
    clock = new Date("2028-01-01T00:00:00.000Z");
    await deleteExpiredRecords({ env: sweepEnv().bindings, deps, log: createLogger(), ...OPTIONS });
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM sessions").first("n")).toBe(0);
    expect(await standing(TYPED)).toEqual({ number_checked: true, same_as: null });
    expect((await standing(WROTE)).same_as).toBeNull();
  });

  it("keeps the proof once, on the last lead there was, and adds none to a later lead", async () => {
    const kept = async () =>
      (
        await env.DB.prepare(
          "SELECT source, number_proved_at AS at FROM leads WHERE person_id = ?1 ORDER BY created_at",
        )
          .bind(TYPED)
          .all()
      ).results;
    await aLead(TYPED, { source: "phone", created_at: WROTE_AT });
    await signsIn();
    const proved = [
      { source: "form", at: null },
      { source: "phone", at: NOW.toISOString() },
    ];
    expect(await kept()).toEqual(proved);
    clock = new Date(NOW.getTime() + 60 * 60_000);
    await aLead(TYPED, { source: "tryon", created_at: clock.toISOString() });
    await signsIn();
    expect(await kept()).toEqual([...proved, { source: "tryon", at: null }]);
  });

  it("is still a pair after a code for a second number of theirs, which proves nothing of the one typed", async () => {
    const second = "+919810006599";
    await writeRow("second_numbers", { mobile_e164: second, person_id: TYPED, added_at: TYPED_AT }, {});
    await env.DB.prepare("UPDATE leads SET source = 'phone' WHERE person_id = ?1").bind(TYPED).run();
    const { code_id } = await codeAt("site", "/api/number-code", { ...asked, mobile: second, name: "devansh" });
    const entered = { code_id, code: received(), mobile: second };
    expect(await codeAt("site", "/api/number-code/verify", entered)).toMatchObject({ verified: true });
    expect((await standing(TYPED)).same_as).toMatchObject({ id: WROTE });
  });

  it("is still a pair after a wrong code", async () => {
    const { code_id } = await codeAt("site", "/api/number-code", { ...asked, name: "devansh" });
    const wrong = received() === "000000" ? "111111" : "000000";
    const entered = { code_id, code: wrong, mobile: asked.mobile };
    expect(await codeAt("site", "/api/number-code/verify", entered)).toMatchObject({ verified: false });
    expect((await standing(TYPED)).same_as).toMatchObject({ id: WROTE });
  });
});

const staffAs = async (email: string, grants: readonly `${string}:${string}:${string}`[]) => {
  await listStaff(email, grants);
  return opsAs(person(email));
};

describe("the other record on a lead's page, once it is a client's", () => {
  const A_CLIENT = { same_as: null, same_as_a_client: true };
  const NAMED = { same_as: { id: WROTE, name: "Devansh Kohli", mobile: "+919810006537" }, same_as_a_client: false };
  const fitted = () => aVisit({ person_id: WROTE, type: "first_fit", status: "completed" });
  const seenBy = async (email: string, ...roles: readonly (readonly [role: string, where?: string])[]) => {
    await listStaff(email, []);
    for (const [role, where] of roles) await holdRole(email, role, where);
    const answer = await request(opsAs(person(email)), `/api/clients/${TYPED}`);
    const { same_as, same_as_a_client } = await answer.json<{ same_as: unknown; same_as_a_client: unknown }>();
    return { same_as, same_as_a_client };
  };

  beforeEach(async () => {
    await typedThenWrote();
    await enforce();
  });

  it("is said to Growth with no name, number or ID, and named to everyone else who reaches it", async () => {
    await fitted();
    expect(await seenBy("growth@maneman.in", ["growth"])).toEqual(A_CLIENT);
    for (const role of ["care_agent", "viewer", "finance", "admin"]) {
      expect(await seenBy(`${role}@maneman.in`, [role]), role).toEqual(NAMED);
    }
  });

  it("is named to Growth while it is a lead too, a visit booked included", async () => {
    expect(await seenBy("growth.one@maneman.in", ["growth"])).toEqual(NAMED);
    await aVisit({ person_id: WROTE, type: "consultation" });
    expect(await seenBy("growth.two@maneman.in", ["growth"])).toEqual(NAMED);
  });

  it("is named to someone in Growth whose other role sees clients in its city, and in no other", async () => {
    await fitted();
    await aLead(WROTE, { city: "Gurgaon" });
    const dispatcherIn = (city: string) => ["dispatcher", `city:${city}`] as const;
    expect(await seenBy("both.here@maneman.in", ["growth"], dispatcherIn("Gurgaon"))).toEqual(NAMED);
    expect(await seenBy("both.there@maneman.in", ["growth"], dispatcherIn("Delhi"))).toEqual(A_CLIENT);
  });
});

describe("the tags on Leads", () => {
  const tags = async (app: ReturnType<typeof opsAs>) => {
    const { leads } = await (
      await post(app, "/api/leads/find", {})
    ).json<{
      leads: { id: string; number_checked: boolean; same_as: boolean }[];
    }>();
    return Object.fromEntries(leads.map((lead) => [lead.id, [lead.number_checked, lead.same_as]]));
  };

  it("are on both records, and name the pair only to a caller who reaches the other record", async () => {
    await typedThenWrote();
    await aLead(TYPED, { city: "Delhi" });
    await aLead(WROTE, { city: "Gurgaon" });
    await enforce();
    const everywhere = await staffAs("growth.all@maneman.in", ["growth:view:national"]);
    expect(await tags(everywhere)).toMatchObject({ [TYPED]: [false, true], [WROTE]: [true, true] });
    const delhi = await staffAs("growth.delhi@maneman.in", ["growth:view:city:Delhi"]);
    expect(await tags(delhi)).toEqual({ [TYPED]: [false, false] });
    const gurgaon = await staffAs("growth.gurgaon@maneman.in", ["growth:view:city:Gurgaon"]);
    expect(await tags(gurgaon)).toEqual({ [WROTE]: [true, false] });
  });
});
