// What the console shows of the PostHog cohorts (src/domain/analytics/usage-console.ts): each open cohort with the
// members the caller reaches; a cohort's members, each reached on WhatsApp, by a call or not at all; and a client's
// cohorts and newest named actions, with PostHog's pages for them (docs/posthog/DESIGN.md). NOW is Monday 21 September
// 2026, 12 noon in India. Nothing here is a real person or number.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { recordUsageChoice } from "../../../src/domain/analytics/usage-choice.ts";
import { clientUsage, cohortMembers, listCohorts, openCohort } from "../../../src/domain/analytics/usage-console.ts";
import { keyPeople } from "../../../src/domain/analytics/usage-key.ts";
import { stopByReply } from "../../../src/domain/messages/stop-messages.ts";
import { REACH } from "../../../src/domain/privacy/reached-by.ts";
import { sha256Hex } from "../../../src/lib/hash.ts";
import { createLogger } from "../../../src/log.ts";
import type { UsagePlatform, UsageRecent } from "../../../src/providers/posthog/index.ts";
import { createStubUsage } from "../../../src/providers/posthog/stub.ts";
import { aChat, aChatMessage, aConsent, aLead, aPayment, aPerson, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { markDatabase, NOW } from "../helpers.ts";

const SECRET = "the secret the keys are made with, long enough";
const EVER = { reach: null, joined: {} } as const;
const DAYS = { grace: 14, today: "2026-09-21" };
const EARLIER = "2026-09-10T06:30:00.000Z";
const LONG_BEFORE = "2026-09-01T06:30:00.000Z";
const TODAY = "2026-09-21T04:00:00.000Z";
const log = createLogger();

let mobile = 0;
async function client(name: string, row: { readonly contactable?: number } = {}): Promise<string> {
  mobile += 1;
  const { id = "" } = await aPerson({ name, mobile_e164: `+9198200${String(10000 + mobile)}`, ...row });
  return id;
}

async function cohort(id: number, name: string, removed = false) {
  await env.DB.prepare(
    "INSERT INTO usage_cohorts (posthog_id, name, posthog_count, synced_at, removed_at) VALUES (?1, ?2, 9, ?3, ?4)",
  )
    .bind(id, name, NOW.toISOString(), removed ? NOW.toISOString() : null)
    .run();
}

const member = (cohortId: number, personId: string, joined: string, left: string | null = null) =>
  env.DB.prepare("INSERT INTO usage_cohort_members (cohort_id, person_id, joined_at, left_at) VALUES (?1, ?2, ?3, ?4)")
    .bind(cohortId, personId, joined, left)
    .run();

beforeEach(async () => {
  await markDatabase();
});

describe("the console's cohorts", () => {
  it("are the open ones, each with the members in it now and all who have been in it", async () => {
    const [asha, ravi, gone] = [await client("Asha Rao"), await client("Ravi Kumar"), await client("Old Member")];
    await cohort(41, "Booked, never paid");
    await cohort(42, "Closed", true);
    await member(41, asha, EARLIER);
    await member(41, ravi, TODAY);
    await member(41, gone, EARLIER, TODAY);
    await member(42, asha, EARLIER);

    expect(await listCohorts(env.DB, EVER)).toEqual([
      {
        id: 41,
        name: "Booked, never paid",
        members: 2,
        not_contacted: 0,
        been: 3,
        booked_or_paid: 0,
        our_count: 2,
        posthog_count: 9,
        synced_at: NOW.toISOString(),
      },
    ]);
  });

  it("count the members who joined us in the days chosen, whenever they came into the cohort", async () => {
    const [recent, old] = [await client("Asha Rao"), await client("Ravi Kumar")];
    await env.DB.prepare("UPDATE people SET created_at = ?2 WHERE id = ?1").bind(old, "2026-05-01T06:30:00.000Z").run();
    await env.DB.prepare("UPDATE people SET created_at = ?2 WHERE id = ?1").bind(recent, TODAY).run();
    await cohort(41, "Booked, never paid");
    for (const id of [recent, old]) await member(41, id, TODAY);
    const chosen = { reach: null, joined: { from: "2026-09-15", to: "2026-09-21" } };

    // What PostHog's count is held against is the whole cohort, whatever the days.
    expect(await listCohorts(env.DB, chosen)).toMatchObject([{ members: 1, been: 1, our_count: 2 }]);
    expect((await cohortMembers(env.DB, 41, { ...chosen, days: DAYS })).map(({ id }) => id)).toEqual([recent]);
  });

  it("count someone back in the cohort once, and their booking from the first time they came", async () => {
    const [between, after] = [await client("Asha Rao"), await client("Ravi Kumar")];
    await cohort(41, "Booked, never paid");
    for (const id of [between, after]) {
      await member(41, id, LONG_BEFORE, LONG_BEFORE);
      await member(41, id, TODAY);
    }
    await aVisit({ person_id: between, type: "consultation", first_seen_at: EARLIER });
    await aPayment({ person_id: after, captured_at: new Date(Date.parse(TODAY) + 60_000).toISOString() });

    expect(await listCohorts(env.DB, EVER)).toMatchObject([{ members: 2, been: 2, booked_or_paid: 2 }]);
  });

  it("count who nobody has contacted, and who booked or paid, since each came into the cohort", async () => {
    const reachable = (name: string) => client(name, { contactable: 1 });
    const [before, since, booked, paid, earlier, phoned, answered] = [
      await reachable("Asha Rao"),
      await reachable("Ravi Kumar"),
      await reachable("Neha Jain"),
      await reachable("Kiran Shah"),
      await reachable("Vikram Sethi"),
      await reachable("Dev Anand"),
      await reachable("Meera Nair"),
    ];
    await cohort(41, "Opened a city page twice, never booked");
    for (const id of [before, since, earlier, phoned, answered]) await member(41, id, EARLIER);
    for (const id of [booked, paid]) await member(41, id, EARLIER, TODAY);
    const called = (person_id: string, at: string) =>
      writeRow(
        "lead_contacts",
        { id: crypto.randomUUID(), person_id, way: "call", outcome: "spoke", at, logged_by: "g@maneman.test" },
        {},
      );
    await called(before, LONG_BEFORE);
    // Taken by phone, and written to by one of us, before they came into it too.
    await aLead(phoned, { source: "phone", created_at: LONG_BEFORE });
    const { id: conversation_id = "" } = await aChat({ person_id: answered, mobile_e164: "+919810000077" });
    await aChatMessage({ conversation_id, direction: "out", sent_at: LONG_BEFORE });
    await called(since, TODAY);
    await aVisit({ person_id: booked, type: "consultation", first_seen_at: TODAY });
    await aVisit({ person_id: earlier, type: "consultation", first_seen_at: LONG_BEFORE });
    await aPayment({ person_id: earlier, captured_at: LONG_BEFORE });
    await aPayment({ person_id: paid, captured_at: TODAY });

    expect(await listCohorts(env.DB, EVER)).toMatchObject([
      { members: 5, not_contacted: 4, been: 7, booked_or_paid: 2 },
    ]);
    const members = await cohortMembers(env.DB, 41, { ...EVER, days: DAYS });
    expect(Object.fromEntries(members.map(({ id, status }) => [id, status]))).toEqual({
      [before]: "not_contacted",
      [since]: "contacted",
      [earlier]: "not_contacted",
      [phoned]: "not_contacted",
      [answered]: "not_contacted",
    });
  });

  it("count only the members a caller in one city reaches", async () => {
    await cohort(41, "Booked, never paid");
    await member(41, await client("Asha Rao"), EARLIER);

    expect(await listCohorts(env.DB, { reach: JSON.stringify(["Pune"]), joined: {} })).toMatchObject([
      { members: 0, been: 0, our_count: 1 },
    ]);
  });
});

describe("a cohort's members", () => {
  it("are named, each to be sent WhatsApp where they take news of launches, else called", async () => {
    const [asha, ravi] = [await client("Asha Rao"), await client("Ravi Kumar", { contactable: 1 })];
    await aConsent(asha, { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1" });
    await cohort(41, "Booked, never paid");
    await member(41, asha, EARLIER);
    await member(41, ravi, TODAY);

    await env.DB.prepare("UPDATE people SET created_at = ?2 WHERE id = ?1").bind(asha, EARLIER).run();
    await env.DB.prepare("UPDATE people SET created_at = ?2 WHERE id = ?1").bind(ravi, TODAY).run();

    expect(await openCohort(env.DB, 41)).toEqual({
      id: 41,
      name: "Booked, never paid",
      posthog_count: 9,
      synced_at: NOW.toISOString(),
    });
    expect(await cohortMembers(env.DB, 41, { ...EVER, days: DAYS })).toMatchObject([
      { id: ravi, name: "Ravi Kumar", city: null, stage: "lead", joined_at: TODAY, reach: "call" },
      { id: asha, name: "Asha Rao", city: null, stage: "lead", joined_at: EARLIER, reach: "whatsapp" },
    ]);
  });

  it("are not to be contacted where they asked us not to be, stopped our WhatsApp or gave their number up", async () => {
    const later = "2026-09-21T07:00:00.000Z";
    const people = {
      launches: await client("Asha Rao"),
      callable: await client("Ravi Kumar", { contactable: 1 }),
      notToContact: await client("Meera Shah"),
      tried: await client("Nikhil Rao"),
      triedAndAsked: await client("Manish Tandon"),
      stopped: await client("Kiran Das", { contactable: 1 }),
      withdrewVisits: await client("Neha Jain", { contactable: 1 }),
      released: await client("Vikram Sethi", { contactable: 1 }),
    };
    const launches = { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1" } as const;
    const withdrawn = { granted: 0, created_at: later, source: "whatsapp_stop" } as const;
    await aConsent(people.launches, launches);
    await aConsent(people.stopped, launches);
    await aConsent(people.stopped, { ...launches, ...withdrawn });
    await aConsent(people.stopped, withdrawn);
    await aConsent(people.withdrewVisits, { ...withdrawn, source: "message_link" });
    await aConsent(people.released, launches);
    await env.DB.prepare("UPDATE people SET mobile_e164 = 'released:' || id WHERE id = ?1").bind(people.released).run();
    // Nor one who only wrote to us, who has agreed to no call.
    await aLead(people.notToContact, { source: "whatsapp" });
    for (const id of [people.tried, people.triedAndAsked]) await aLead(id, { source: "tryon" });
    await writeRow(
      "person_attribution",
      { person_id: people.triedAndAsked, lost_no_contact: 1, updated_at: later },
      {},
    );
    await cohort(41, "Booked, never paid");
    for (const id of Object.values(people)) await member(41, id, EARLIER);

    const members = await cohortMembers(env.DB, 41, { ...EVER, days: DAYS });

    expect(Object.fromEntries(members.map(({ name, reach }) => [name, reach]))).toEqual({
      "Asha Rao": "whatsapp",
      "Ravi Kumar": "call",
      "Meera Shah": "none",
      "Nikhil Rao": "call",
      "Manish Tandon": "none",
      "Kiran Das": "none",
      "Neha Jain": "none",
      "Vikram Sethi": "none",
    });
  });

  it("are reached no way once erased, whatever list they might be read from", async () => {
    const tried = await client("Nikhil Rao");
    await aLead(tried, { source: "tryon" });
    const reach = () =>
      env.DB.prepare(`SELECT ${REACH} AS reach FROM people client WHERE id = ?1`).bind(tried).first("reach");
    expect(await reach()).toBe("call");
    await env.DB.prepare("UPDATE people SET erased_at = ?2 WHERE id = ?1").bind(tried, NOW.toISOString()).run();
    expect(await reach()).toBe("none");
  });

  it("are not to be called once they reply STOP, though they had agreed to nothing", async () => {
    const kiran = await client("Kiran Das", { contactable: 1 });
    await cohort(41, "Booked, never paid");
    await member(41, kiran, EARLIER);
    const { mobile_e164: mobileE164 = "" } =
      (await env.DB.prepare("SELECT mobile_e164 FROM people WHERE id = ?1")
        .bind(kiran)
        .first<{ mobile_e164: string }>()) ?? {};

    await stopByReply(env.DB, { mobileE164, requestId: "r-stop", now: NOW }, () => Promise.resolve([]));

    expect(await cohortMembers(env.DB, 41, { ...EVER, days: DAYS })).toMatchObject([{ reach: "none" }]);
  });

  // A test record leaves only at PostHog's next calculation; until then it is neither shown nor counted. Turning
  // measurement off deletes a client's rows (0259's trigger); rows a restore puts back are left out all the same.
  it("leave out, at once, a test record, and a client not measured whose rows a restore put back", async () => {
    const [asha, ravi, test] = [await client("Asha Rao"), await client("Ravi Kumar"), await client("Test Client")];
    await cohort(41, "Booked, never paid");
    await recordUsageChoice(env.DB, { personId: ravi, measured: false, source: "app_profile", at: NOW }).run();
    for (const id of [asha, ravi, test]) await member(41, id, EARLIER);
    await env.DB.prepare("UPDATE people SET test_record = 1 WHERE id = ?1").bind(test).run();

    expect((await cohortMembers(env.DB, 41, { ...EVER, days: DAYS })).map(({ id }) => id)).toEqual([asha]);
    expect(await listCohorts(env.DB, EVER)).toMatchObject([{ members: 1, been: 1, our_count: 1 }]);
  });

  it("are none of a closed or unknown cohort", async () => {
    await cohort(42, "Closed", true);

    for (const id of [42, 43]) expect(await openCohort(env.DB, id)).toBeNull();
  });
});

describe("a client's use", () => {
  const recent = (event: string, at: string, over: Partial<UsageRecent> = {}): UsageRecent => ({
    event,
    at,
    sessionId: null,
    url: null,
    properties: {},
    ...over,
  });

  function posthog(
    events: readonly UsageRecent[] | "down",
    pages: string | null = "https://eu.posthog.com/project/384810",
  ) {
    const asked: string[] = [];
    const platform: UsagePlatform = {
      ...createStubUsage(log),
      pages,
      recentEvents: (key) => {
        asked.push(key);
        return Promise.resolve(events === "down" ? { kind: "failed", error: "503" } : { kind: "read", value: events });
      },
    };
    return { platform, asked };
  }

  async function keyed(name: string) {
    const id = await client(name);
    const key = (await keyPeople(env.DB, SECRET, [id], NOW)).get(id) ?? "";
    return { id, key };
  }

  it("is their cohorts, their ten newest named actions with each one's recording, and their PostHog page", async () => {
    const asha = await keyed("Asha Rao");
    await cohort(41, "Booked, never paid");
    await member(41, asha.id, EARLIER);
    const events = [
      recent("booking_step", "2026-09-21T06:00:00.000Z", {
        sessionId: "0193a7f0-0000-7000-8000-000000000001",
        properties: { step: "form", served: true },
      }),
      recent("$pageview", "2026-09-21T05:59:00.000Z", { url: "https://example.com/" }),
      ...Array.from({ length: 11 }, (_, i) => recent("service_paid", `2026-09-20T0${String(i % 10)}:00:00.000Z`)),
    ];
    const { platform } = posthog(events);

    const usage = await clientUsage(env.DB, platform, asha.id, { cache: null });

    expect(usage.measured).toBe(true);
    expect(usage.cohorts).toEqual([{ id: 41, name: "Booked, never paid", joined_at: EARLIER }]);
    expect(usage.actions).toHaveLength(10);
    expect(usage.actions?.[0]).toEqual({
      name: "Entered a pincode",
      at: "2026-09-21T06:00:00.000Z",
      recording_url: "https://eu.posthog.com/project/384810/replay/0193a7f0-0000-7000-8000-000000000001",
    });
    expect(usage.actions?.[1]).toMatchObject({ name: "Service paid", recording_url: null });
    expect(usage.person_url).toBe(`https://eu.posthog.com/project/384810/person/${asha.key}`);
  });

  // Staging's stub has no project: a link from it would open production's.
  it("links to nothing in PostHog where the platform has no pages", async () => {
    const asha = await keyed("Asha Rao");
    const { platform } = posthog([recent("service_paid", "2026-09-21T06:00:00.000Z", { sessionId: "s-1" })], null);

    expect(await clientUsage(env.DB, platform, asha.id, { cache: null })).toEqual({
      measured: true,
      cohorts: [],
      actions: [{ name: "Service paid", at: "2026-09-21T06:00:00.000Z", recording_url: null }],
      person_url: null,
    });
  });

  it("keeps a client's named actions five minutes, so their page opened again asks PostHog nothing", async () => {
    const asha = await keyed("Asha Rao");
    const { platform, asked } = posthog([recent("service_paid", "2026-09-21T06:00:00.000Z")]);
    const cache = await caches.open(`usage-${asha.id}`);

    await clientUsage(env.DB, platform, asha.id, { cache });
    const again = await clientUsage(env.DB, platform, asha.id, { cache });

    expect(asked).toEqual([asha.key]);
    expect(again.actions).toEqual([{ name: "Service paid", at: "2026-09-21T06:00:00.000Z", recording_url: null }]);
  });

  it("keeps only the named actions, under a hash of the key", async () => {
    const asha = await keyed("Asha Rao");
    const at = "2026-09-21T06:00:00.000Z";
    const { platform } = posthog([
      recent("service_paid", at),
      recent("$pageview", at, { url: "https://example.com/" }),
    ]);
    const cache = await caches.open(`usage-${asha.id}`);

    await clientUsage(env.DB, platform, asha.id, { cache });

    expect(await cache.match(`https://usage.cache.maneman.in/recent/${asha.key}`)).toBeUndefined();
    const kept = await cache.match(`https://usage.cache.maneman.in/${await sha256Hex(asha.key)}`);
    expect(await kept?.json()).toEqual([{ name: "Service paid", at, recording_url: null }]);
  });

  it("asks PostHog nothing of a client who turned measurement off", async () => {
    const asha = await keyed("Asha Rao");
    await recordUsageChoice(env.DB, { personId: asha.id, measured: false, source: "app_profile", at: NOW }).run();
    const { platform, asked } = posthog([]);

    expect(await clientUsage(env.DB, platform, asha.id, { cache: null })).toEqual({
      measured: false,
      cohorts: [],
      actions: [],
      person_url: null,
    });
    expect(asked).toEqual([]);
  });

  it("is nothing of a test record, from our tables or PostHog", async () => {
    const test = await keyed("Test Client");
    await cohort(41, "Booked, never paid");
    await member(41, test.id, EARLIER);
    await env.DB.prepare("UPDATE people SET test_record = 1 WHERE id = ?1").bind(test.id).run();
    const { platform, asked } = posthog([recent("service_paid", "2026-09-21T06:00:00.000Z")]);

    expect(await clientUsage(env.DB, platform, test.id, { cache: null })).toEqual({
      measured: true,
      cohorts: [],
      actions: [],
      person_url: null,
    });
    expect(asked).toEqual([]);
  });

  it("says PostHog could not be read, and still gives their cohorts", async () => {
    const asha = await keyed("Asha Rao");
    const { platform } = posthog("down");

    expect(await clientUsage(env.DB, platform, asha.id, { cache: null })).toMatchObject({
      measured: true,
      actions: null,
    });
  });
});
