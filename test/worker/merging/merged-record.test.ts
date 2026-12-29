// What becomes of a record merged into another (docs/decisions/0397-merging-two-clients.md): whatever still names it
// finds the client, what reaches it late follows, and the client erased or asking for their data covers it too. Every
// name, number and ID is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { latestProfile } from "../../../src/domain/clients/hair-profiles.ts";
import { acceptOwnPatch, askOwnPatch } from "../../../src/domain/clients/own-patch.ts";
import { leadGroupOf } from "../../../src/domain/leads/lead-groups.ts";
import { letLateFilesGo, moveLateRows } from "../../../src/domain/merging/late-rows.ts";
import { stopLink, withdraw } from "../../../src/domain/messages/stop-messages.ts";
import { readPersonData } from "../../../src/domain/privacy/data-export.ts";
import { removeSecondNumber } from "../../../src/domain/merging/second-number.ts";
import { eraseAndQueue, erasePerson } from "../../../src/domain/privacy/erasure.ts";
import { questionsToken } from "../../../src/domain/visits/questions-token.ts";
import { HOUR_MS } from "../../../src/lib/durations.ts";
import { createLogger } from "../../../src/log.ts";
import {
  aChat,
  aChatMessage,
  aConsent,
  aHairProfile,
  aLead,
  anAddress,
  aPayment,
  aPerson,
  aVisit,
} from "../fixtures/index.ts";
import { AT, writeRow } from "../fixtures/rows.ts";
import {
  appFor,
  captureLogs,
  deliverRazorpay,
  fakeDependencies,
  fakeQueue,
  LOCAL_SETTINGS,
  markDatabase,
  NOW,
  request,
} from "../helpers.ts";
import { insertJob } from "../tryon-fixtures.ts";
import { FIRST, KEPT, merge, MERGED, rows, SECOND, twoRecords } from "./merged.ts";

const later = (hours: number) => new Date(NOW.getTime() + hours * HOUR_MS);

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await twoRecords();
});

/** The database, whose first batch fails. */
function failingOnce(): D1Database {
  let batches = 0;
  return new Proxy(env.DB, {
    get(target, property) {
      if (property === "batch")
        return (statements: D1PreparedStatement[]) =>
          (batches += 1) === 1 ? Promise.reject(new Error("D1 is down")) : target.batch(statements);
      const value: unknown = Reflect.get(target, property);
      return typeof value === "function" ? (value.bind(target) as unknown) : value;
    },
  });
}

describe("a payment for an order made for it", () => {
  it("is the client's, as Razorpay tells of it after the merge", async () => {
    await merge();
    const payment = {
      id: "pay_1",
      amount: 120_000,
      currency: "INR",
      status: "captured",
      order_id: "order_1",
      method: "upi",
      contact: SECOND,
      notes: { person_id: MERGED },
      created_at: Math.floor(NOW.getTime() / 1000),
    };
    const event = { entity: "event", event: "payment.captured", payload: { payment: { entity: payment } } };
    await deliverRazorpay(event, { bindings: { MESSAGE_QUEUE: fakeQueue() } });
    expect(await rows("SELECT person_id, amount FROM payments")).toEqual([{ person_id: KEPT, amount: 120_000 }]);
  });
});

describe("cohorts of people who have not booked", () => {
  it("hold neither record, where the other had a visit", async () => {
    await aLead(KEPT, { source: "form" });
    await aVisit({ person_id: MERGED, type: "consultation" });
    expect(await leadGroupOf(env.DB, KEPT)).not.toBeNull();
    await merge();
    expect(await leadGroupOf(env.DB, KEPT)).toBeNull();
    expect(await leadGroupOf(env.DB, MERGED)).toBeNull();
  });
});

describe("a record merged into one merged itself", () => {
  it("goes on with it, its number and its link too", async () => {
    const { id: third = "" } = await aPerson({ name: "Arjun Mehta Rao", mobile_e164: "+919876533333" });
    await aVisit({ person_id: MERGED });
    await merge(KEPT, MERGED);
    await merge(third, KEPT, later(1));

    expect(await rows("SELECT DISTINCT merged_into FROM people WHERE merged_into IS NOT NULL")).toEqual([
      { merged_into: third },
    ]);
    expect(await rows("SELECT mobile_e164, person_id FROM second_numbers ORDER BY mobile_e164")).toEqual([
      { mobile_e164: FIRST, person_id: third },
      { mobile_e164: SECOND, person_id: third },
    ]);
    expect(await rows("SELECT person_id FROM appointments")).toEqual([{ person_id: third }]);
    const ops = appFor("local", fakeDependencies(), {}, "ops");
    const client = await (await request(ops, `/api/clients/${MERGED}`)).json<{ id: string }>();
    expect(client.id).toBe(third);
  });
});

describe("a link sent to it", () => {
  const post = (path: string, body: unknown) =>
    request(appFor("local", fakeDependencies()), path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const KEYS = LOCAL_SETTINGS.tryon.linkSigningKey;
  const stopped = () => rows("SELECT person_id FROM consents WHERE granted = 0");

  beforeEach(async () => {
    await aConsent(KEPT);
    await aConsent(MERGED);
  });

  it("to stop our messages stops the client's", async () => {
    const link = await stopLink("https://maneman.test", KEYS, { personId: MERGED, purpose: "whatsapp_visits" }, NOW);
    await merge();
    expect((await post("/api/stop", { token: new URL(link).hash.slice(1) })).status).toBe(200);
    expect(await stopped()).toEqual([{ person_id: KEPT }]);
  });

  it("stops them too where it was merged as they tapped", async () => {
    await merge();
    const withdrawal = {
      purposes: ["whatsapp_visits"],
      source: "message_link",
      ipHash: null,
      requestId: null,
    } as const;
    expect(await withdraw(env.DB, { ...withdrawal, personId: MERGED, now: NOW })).toHaveLength(1);
    expect(await stopped()).toEqual([{ person_id: KEPT }]);
    expect(await withdraw(env.DB, { ...withdrawal, personId: MERGED, now: NOW })).toEqual([]);
  });

  it("to answer the questions before a visit fills in the client's profile", async () => {
    const token = await questionsToken(KEYS, MERGED, NOW);
    await merge();
    const answers = { norwood_stage: "V", remedies: ["none"], skin_and_allergies: null };
    expect((await post("/api/hair-questions", { token, ...answers })).status).toBe(204);
    expect((await latestProfile(env.DB, KEPT))?.fit.norwood_stage).toBe("V");
  });
});

describe("what reaches it late", () => {
  const pass = (now: Date, db = env.DB) => moveLateRows(db, now, createLogger());

  it("follows to the client within the hour, their visits and channel worked out again, and once", async () => {
    await merge();
    await aVisit({ person_id: MERGED });
    await aLead(MERGED);
    expect(await pass(later(1))).toBeGreaterThanOrEqual(2);
    expect(await rows("SELECT person_id FROM appointments")).toEqual([{ person_id: KEPT }]);
    expect(await rows("SELECT person_id FROM leads")).toEqual([{ person_id: KEPT }]);
    expect(await rows("SELECT person_id FROM last_visits")).toEqual([{ person_id: KEPT }]);
    expect(await rows(`SELECT client_since IS NULL AS never FROM people WHERE id = '${KEPT}'`)).toEqual([{ never: 0 }]);
    expect(await pass(later(2))).toBe(0);
  });

  it("is counted as it moved, and not what the flows are told of it", async () => {
    await merge();
    const { id: visit = "" } = await aVisit({ person_id: MERGED });
    const run = {
      id: "run",
      flow_id: "day",
      version: 1,
      person_id: KEPT,
      subject_kind: "appointment",
      subject_id: visit,
    };
    const start = { event: "visit_booked", counted_from: AT, moment_at: AT, started_at: AT };
    await writeRow("flow_runs", { ...run, ...start }, {});
    await rows("DELETE FROM flow_events");
    expect(await pass(later(1))).toBe(1);
    expect(await rows("SELECT person_id FROM flow_events")).toEqual([{ person_id: KEPT }]);
  });

  it("brings the invite they came by, and their word on being measured, which is kept to", async () => {
    const { id: friend = "" } = await aPerson({ name: "Kabir" });
    const at = { created_at: AT, updated_at: AT };
    await writeRow("referral_codes", { code: "KABIR1", person_id: friend, ...at }, {});
    await writeRow("usage_keys", { person_id: KEPT, usage_key: "k1", created_at: AT }, {});
    await merge();
    const invite = { id: "r1", code: "KABIR1", referred_person_id: MERGED, first_touch_at: AT, via: "consultation" };
    await writeRow("referral_attributions", { ...invite, ...at }, {});
    const no = { id: "u1", person_id: MERGED, measured: 0, source: "app_profile", created_at: AT };
    await writeRow("usage_choices", no, {});
    await pass(later(1));
    expect(await rows("SELECT referred_person_id FROM referral_attributions")).toEqual([{ referred_person_id: KEPT }]);
    const forgotten = () => rows(`SELECT forget_from FROM usage_keys WHERE person_id = '${KEPT}'`);
    expect(await forgotten()).toEqual([{ forget_from: later(1).toISOString() }]);
    expect(await pass(later(2))).toBe(0);
    expect(await forgotten()).toEqual([{ forget_from: later(1).toISOString() }]);
  });

  it("ends a session begun as it was merged, and deletes the files the merge could not", async () => {
    await merge();
    const session = { id: "s1", subject_kind: "client", subject_id: MERGED, created_at: AT };
    await writeRow("sessions", { ...session, expires_at: later(24).toISOString(), last_seen_at: AT }, {});
    await env.CLIENT_PHOTOS.put("tryons/t1/before.jpg", "jpeg");
    await insertJob({ id: "t1", person_id: KEPT, state: "expired", copy_key: "tryons/t1/before.jpg" });
    await pass(later(1));
    await letLateFilesGo(env, later(1), createLogger());
    expect(await rows("SELECT revoked_at IS NOT NULL AS ended FROM sessions")).toEqual([{ ended: 1 }]);
    expect((await env.CLIENT_PHOTOS.list()).objects).toEqual([]);
  });

  it("is looked for a day, and not for a client erased since", async () => {
    await merge();
    await aLead(MERGED);
    expect(await pass(later(25))).toBe(0);
    await erasePerson({ env, personId: KEPT, now: later(1), log: createLogger() });
    expect(await pass(later(2))).toBe(0);
  });

  it("is moved for the others, an hour each, where one fails, which is said", async () => {
    const { id: kept = "" } = await aPerson({ name: "Kabir" });
    const { id: merged = "" } = await aPerson({ name: "Kabir S" });
    await merge();
    await merge(kept, merged, later(1));
    await aLead(MERGED);
    await aLead(merged);
    const logs = captureLogs();
    expect(await pass(later(2), failingOnce())).toBe(0);
    expect(logs.lines().filter((line) => line.event === "late_rows_failed")).toHaveLength(1);
    // One record's an hour, whichever the last pass failed on.
    // A lead, and its place in the wait for someone in Growth.
    expect(await pass(later(3))).toBe(2);
    expect(await pass(later(4))).toBe(2);
    expect(await rows(`SELECT person_id FROM leads ORDER BY person_id = '${KEPT}'`)).toEqual([
      { person_id: kept },
      { person_id: KEPT },
    ]);
  });
});

/** Something of each kind that stays with the record let go, or goes by its number or its ID. */
async function whatItKeeps(): Promise<void> {
  await writeRow(
    "number_change_requests",
    {
      id: "n1",
      person_id: MERGED,
      new_mobile_e164: SECOND,
      replaced_mobile_e164: "+919876599999",
      state: "confirmed",
      created_at: AT,
      decided_at: AT,
    },
    {},
  );
  await env.CLIENT_PHOTOS.put(`documents/${MERGED}/invoice-9.pdf`, "pdf");
  await env.CLIENT_PHOTOS.put(`reports/${MERGED}/r1/a.jpg`, "jpeg");
  await env.CLIENT_PHOTOS.put("documents/someone-else/invoice-1.pdf", "pdf");
}

describe("the client's copy of their data", () => {
  it("gives what both records hold, and their other number", async () => {
    await whatItKeeps();
    await aHairProfile(MERGED, { colour: "2" });
    await merge();
    // A chat on their second number, begun before either record had it.
    const { id: chat = "" } = await aChat({ mobile_e164: SECOND });
    await aChatMessage({ conversation_id: chat, text: "From my other phone" });

    const data = await readPersonData(env.DB, env.BACKUPS, KEPT);
    expect(data.person).toMatchObject({ name: "Arjun Mehta", mobile: FIRST });
    expect(data.second_numbers).toEqual([{ mobile: SECOND, added_at: AT, number_wrong_at: null }]);
    expect(data.number_changes).toMatchObject([{ new_mobile_e164: SECOND, replaced_mobile_e164: "+919876599999" }]);
    expect(data.chats).toMatchObject([{ text: "From my other phone" }]);
    expect(data.hair_profile).toMatchObject([{ colour: "2" }]);
  });
});

describe("the client erased", () => {
  it("leaves no words in a chat on a number taken off them before", async () => {
    await merge();
    const { id: chat = "" } = await aChat({ mobile_e164: SECOND, person_id: KEPT });
    await aChatMessage({ conversation_id: chat, text: "From my other phone" });
    const actor = { kind: "staff", id: "asha@maneman.test" } as const;
    await removeSecondNumber(env.DB, { personId: KEPT, mobileE164: SECOND, actor, requestId: "r1", now: NOW });
    await erasePerson({ env, personId: KEPT, now: later(1), log: createLogger() });
    expect(await rows("SELECT text FROM chat_messages")).toEqual([{ text: null }]);
    expect(await rows("SELECT mobile_e164 FROM conversations")).toEqual([{ mobile_e164: `erased:${chat}` }]);
  });

  it("leaves nothing of either record, and frees both numbers", async () => {
    await whatItKeeps();
    await anAddress(MERGED);
    await merge();
    const { id: chat = "" } = await aChat({ mobile_e164: SECOND });
    await aChatMessage({ conversation_id: chat, text: "From my other phone" });
    await erasePerson({ env, personId: KEPT, now: later(1), log: createLogger() });

    expect(await rows("SELECT * FROM second_numbers")).toEqual([]);
    expect(await rows("SELECT id FROM number_change_requests")).toEqual([]);
    expect(await rows("SELECT id FROM addresses")).toEqual([]);
    expect(await rows("SELECT text FROM chat_messages")).toEqual([{ text: null }]);
    expect(await rows("SELECT person_id, mobile_e164 FROM conversations")).toEqual([
      { person_id: KEPT, mobile_e164: `erased:${chat}` },
    ]);
    const files = (await env.CLIENT_PHOTOS.list()).objects.map((object) => object.key);
    expect(files).toEqual(["documents/someone-else/invoice-1.pdf"]);
    const dump = JSON.stringify(await rows("SELECT * FROM people"));
    expect(dump).not.toContain(FIRST);
    expect(dump).not.toContain(SECOND);
    expect(dump).not.toContain("Arjun");

    // The number is somebody's again, as a new person's.
    expect((await aPerson({ mobile_e164: SECOND, name: "Kabir" })).id).toBeDefined();
  });

  const erase = (db = env.DB) =>
    eraseAndQueue({ ...env, DB: db, CRM_QUEUE: fakeQueue() }, KEPT, {
      audit: {
        surface: "ops",
        actor: { kind: "staff", id: "asha@maneman.test" },
        action: "person.erase",
        requestId: "erase",
      },
      payments: fakeDependencies().payments,
      calling: null,
      alertOnce: fakeDependencies().alertOnce,
      requestId: "erase",
      now: later(1),
      log: createLogger(),
    });

  it("takes with them what reached the record let go since the last pass", async () => {
    await merge();
    await aLead(MERGED);
    await anAddress(MERGED);
    expect(await erase()).not.toBeNull();
    expect(await rows("SELECT id FROM addresses")).toEqual([]);
    expect(await rows("SELECT person_id FROM leads")).toEqual([{ person_id: KEPT }]);
  });

  it("is not erased at all where that cannot be moved to them, and is as it is tried again", async () => {
    await merge();
    await anAddress(MERGED);
    await expect(erase(failingOnce())).rejects.toThrow("D1 is down");
    expect(await rows(`SELECT name FROM people WHERE id = '${KEPT}'`)).toEqual([{ name: "Arjun Mehta" }]);
    expect(await rows("SELECT person_id FROM addresses")).toEqual([{ person_id: MERGED }]);
    expect(await erase()).not.toBeNull();
    expect(await rows("SELECT id FROM addresses")).toEqual([]);
  });

  describe("with a visit to come that reached the record let go", () => {
    const post = (path: string, body: unknown) =>
      request(appFor("local", fakeDependencies(), {}, "ops"), path, {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://maneman.test" },
        body: JSON.stringify(body),
      });
    beforeEach(async () => {
      await merge();
      await aVisit({ person_id: MERGED });
    });

    it("is refused from their page", async () => {
      expect((await post(`/api/clients/${KEPT}/erasure`, {})).status).toBe(409);
      expect(await rows("SELECT name FROM people WHERE erased_at IS NULL")).toEqual([{ name: "Arjun Mehta" }]);
    });

    it("is refused where they asked for it", async () => {
      const id = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
      await writeRow("deletion_requests", { id, person_id: KEPT, state: "requested", created_at: AT }, {});
      const decision = { decision: "delete", reason: null };
      expect((await post(`/api/deletion-requests/${id}/decision`, decision)).status).toBe(409);
      expect(await rows("SELECT name FROM people WHERE erased_at IS NULL")).toEqual([{ name: "Arjun Mehta" }]);
    });
  });

  it("is not stood in the way of by a record that can be erased no second time", async () => {
    await aPayment({ person_id: MERGED });
    await merge();
    expect(await erasePerson({ env, personId: MERGED, now: later(1), log: createLogger() })).toBeNull();
    expect(await rows("SELECT name FROM people WHERE erased_at IS NULL")).toEqual([{ name: "Arjun Mehta" }]);
  });
});

describe("the line accepted on a patch of their own, on either record", () => {
  const acceptances = () => rows("SELECT person_id, accepted_at FROM own_patch_acceptances");

  it.each([
    ["the merged one's, accepted first", later(2), later(1), later(1)],
    ["the kept one's, accepted first", later(1), later(2), later(1)],
    ["the merged one's alone", null, later(1), later(1)],
    ["the kept one's alone", later(1), null, later(1)],
  ])("is %s", async (_, kept, merged, stands) => {
    await aVisit({ id: "visit-kept", person_id: KEPT });
    await askOwnPatch(env.DB, { personId: KEPT, appointmentId: "visit-kept", eventId: "event-ask-01", now: NOW });
    if (kept !== null) await acceptOwnPatch(env.DB, { personId: KEPT, wording: "2026-12-20", now: kept });
    if (merged !== null) await acceptOwnPatch(env.DB, { personId: MERGED, wording: "2026-12-20", now: merged });
    await merge();
    expect(await acceptances()).toMatchObject([{ person_id: KEPT, accepted_at: stands.toISOString() }]);
  });
});
