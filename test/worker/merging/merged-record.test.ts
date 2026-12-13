// What becomes of a record merged into another (docs/decisions/0397-merging-two-clients.md): whatever still names it
// finds the client, what reaches it late follows, and the client erased or asking for their data covers it too. Every
// name, number and ID is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { leadGroupOf } from "../../../src/domain/leads/lead-groups.ts";
import { moveLateRows } from "../../../src/domain/merging/late-rows.ts";
import { readPersonData } from "../../../src/domain/privacy/data-export.ts";
import { erasePerson } from "../../../src/domain/privacy/erasure.ts";
import { HOUR_MS } from "../../../src/lib/durations.ts";
import { createLogger } from "../../../src/log.ts";
import { aChat, aChatMessage, aHairProfile, aLead, anAddress, aPayment, aPerson, aVisit } from "../fixtures/index.ts";
import { AT, writeRow } from "../fixtures/rows.ts";
import {
  appFor,
  captureLogs,
  deliverRazorpay,
  fakeDependencies,
  fakeQueue,
  markDatabase,
  NOW,
  request,
} from "../helpers.ts";
import { FIRST, KEPT, merge, MERGED, rows, SECOND, twoRecords } from "./merged.ts";

const later = (hours: number) => new Date(NOW.getTime() + hours * HOUR_MS);

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await twoRecords();
});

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
    const window = { days: 30, now: NOW };
    expect(await leadGroupOf(env.DB, KEPT, window)).not.toBeNull();
    await merge();
    expect(await leadGroupOf(env.DB, KEPT, window)).toBeNull();
    expect(await leadGroupOf(env.DB, MERGED, window)).toBeNull();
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

  it("is looked for a day, and not for a client erased since", async () => {
    await merge();
    await aLead(MERGED);
    expect(await pass(later(25))).toBe(0);
    await erasePerson({ env, personId: KEPT, now: later(1), log: createLogger() });
    expect(await pass(later(2))).toBe(0);
  });

  it("is moved for the others where one fails, which is said", async () => {
    const { id: kept = "" } = await aPerson({ name: "Kabir" });
    const { id: merged = "" } = await aPerson({ name: "Kabir S" });
    await merge();
    await merge(kept, merged, later(1));
    await aLead(MERGED);
    await aLead(merged);
    const logs = captureLogs();
    let batches = 0;
    const db = new Proxy(env.DB, {
      get(target, property) {
        if (property === "batch")
          return (statements: D1PreparedStatement[]) =>
            (batches += 1) === 1 ? Promise.reject(new Error("D1 is down")) : target.batch(statements);
        const value: unknown = Reflect.get(target, property);
        return typeof value === "function" ? (value.bind(target) as unknown) : value;
      },
    });
    expect(await pass(later(2), db)).toBe(1);
    expect(logs.lines().filter((line) => line.event === "late_rows_failed")).toHaveLength(1);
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
    expect(data.second_numbers).toEqual([{ mobile: SECOND, added_at: AT }]);
    expect(data.number_changes).toMatchObject([{ new_mobile_e164: SECOND, replaced_mobile_e164: "+919876599999" }]);
    expect(data.chats).toMatchObject([{ text: "From my other phone" }]);
    expect(data.hair_profile).toMatchObject([{ colour: "2" }]);
  });
});

describe("the client erased", () => {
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

  it("is not stood in the way of by a record that can be erased no second time", async () => {
    await aPayment({ person_id: MERGED });
    await merge();
    expect(await erasePerson({ env, personId: MERGED, now: later(1), log: createLogger() })).toBeNull();
    expect(await rows("SELECT name FROM people WHERE erased_at IS NULL")).toEqual([{ name: "Arjun Mehta" }]);
  });
});
