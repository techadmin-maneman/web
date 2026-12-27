// Whether someone may be called (src/domain/messages/call-stops.ts): a STOP ends calls with the messages, however it is said.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { ConsentSource } from "../../../src/policy/consents.ts";
import { mayBeCalledSql } from "../../../src/domain/messages/call-stops.ts";
import { stopBeforeKnown, stopByReply, toldToStop, withdraw } from "../../../src/domain/messages/stop-messages.ts";
import { captureLogs, markDatabase } from "../basics.ts";
import { REACH } from "../../../src/domain/privacy/reached-by.ts";
import { aConsent, aTechnician, aVisit } from "../fixtures/index.ts";
import { insertPerson } from "../tryon-fixtures.ts";

const PERSON = "55555555-5555-4555-8555-5555555555c1";
const MOBILE = "+919810000061";
const NOW = new Date("2026-10-05T06:00:00Z");
const said = { personId: PERSON, requestId: "r-1", now: NOW };

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await insertPerson(PERSON, MOBILE, "Karan Bhatia");
});

const mayBeCalled = async () =>
  (await env.DB.prepare(`SELECT ${mayBeCalledSql("?1")} AS may`)
    .bind(PERSON)
    .first("may")) === 1;

/** Their yes to be contacted, from the form inside WhatsApp, which proves their number, or from one anyone may fill in. */
const agreesToContact = (at: string, source: ConsentSource = "whatsapp_booking") =>
  env.DB.prepare(
    `INSERT INTO consents (id, person_id, purpose, notice_version, granted, created_at, source)
     VALUES (?1, ?2, 'contact', 'v1', 1, ?3, ?4)`,
  )
    .bind(crypto.randomUUID(), PERSON, at, source)
    .run();

const WAYS: readonly (readonly [string, () => Promise<unknown>])[] = [
  ["on WhatsApp", () => stopByReply(env.DB, { mobileE164: MOBILE, ...said }, () => Promise.resolve([]))],
  ["on WhatsApp, before we knew them", () => env.DB.batch(stopBeforeKnown(env.DB, { ...said, sentAt: NOW }))],
  [
    "to staff",
    () => env.DB.batch(toldToStop(env.DB, { ...said, source: "told_staff", staff: { kind: "staff", id: "ops" } })),
  ],
  ["on a call", () => env.DB.batch(toldToStop(env.DB, { ...said, source: "on_call" }))],
];

describe("someone who asks us to stop", () => {
  it.each(WAYS)("is not called again, said %s", async (_way, stop) => {
    await agreesToContact("2026-10-01T06:00:00Z");
    expect(await mayBeCalled()).toBe(true);
    await stop();
    expect(await mayBeCalled()).toBe(false);
  });

  const consents = async () =>
    (
      await env.DB.prepare(
        "SELECT purpose, granted, source FROM consents WHERE person_id = ?1 ORDER BY purpose, created_at",
      )
        .bind(PERSON)
        .all()
    ).results;

  it.each([true, false])(
    "is told of no launch either, said on a call, and keeps their word on visits: launches agreed to, %s",
    async (isAgreed) => {
      const at = { created_at: "2026-10-01T06:00:00Z", source: "app_profile" } as const;
      await aConsent(PERSON, { purpose: "whatsapp_visits", ...at });
      if (isAgreed) await aConsent(PERSON, { purpose: "whatsapp_launches", ...at });
      await env.DB.batch(toldToStop(env.DB, { ...said, source: "on_call" }));
      const yes = { purpose: "whatsapp_launches", granted: 1, source: "app_profile" };
      expect(await consents()).toEqual([
        ...(isAgreed ? [yes] : []),
        { purpose: "whatsapp_launches", granted: 0, source: "on_call" },
        { purpose: "whatsapp_visits", granted: 1, source: "app_profile" },
      ]);
    },
  );

  it("gets no message of either kind, said to staff", async () => {
    await env.DB.batch(toldToStop(env.DB, { ...said, source: "told_staff", staff: { kind: "staff", id: "ops" } }));
    expect(await consents()).toEqual([
      { purpose: "whatsapp_launches", granted: 0, source: "told_staff" },
      { purpose: "whatsapp_visits", granted: 0, source: "told_staff" },
    ]);
  });

  it("is not offered to Growth to call, where a client never asked about launches says it on a call", async () => {
    const reach = () =>
      env.DB.prepare(`SELECT ${REACH} AS reach FROM people client WHERE client.id = ?1`).bind(PERSON).first("reach");
    await env.DB.prepare("UPDATE people SET contactable = 1 WHERE id = ?1").bind(PERSON).run();
    await aConsent(PERSON, { purpose: "whatsapp_visits", created_at: "2026-10-01T06:00:00Z" });
    expect(await reach()).toBe("call");
    await env.DB.batch(toldToStop(env.DB, { ...said, source: "on_call" }));
    expect(await reach()).toBe("none");
  });

  it("may be called once they agree anew to be contacted", async () => {
    await env.DB.batch(toldToStop(env.DB, { ...said, source: "on_call" }));
    await agreesToContact("2026-10-06T06:00:00Z");
    expect(await mayBeCalled()).toBe(true);
  });

  it.each(["site_waitlist", "referral_landing"] as const)(
    "is not called again for a form anyone could fill in with their number, on %s",
    async (source) => {
      await env.DB.batch(toldToStop(env.DB, { ...said, source: "on_call" }));
      await agreesToContact("2026-10-06T06:00:00Z", source);
      expect(await mayBeCalled()).toBe(false);
    },
  );

  it("is not called while Care's tick, that they asked not to be called about their patch, stands", async () => {
    await env.DB.prepare(
      `INSERT INTO current_patches (id, person_id, kind, calls_stopped_at, recorded_at, replaced_at)
       VALUES ('worn', ?1, 'other', ?2, ?2, NULL), ('before', ?1, 'other', ?3, ?3, ?2)`,
    )
      .bind(PERSON, NOW.toISOString(), "2026-09-01T06:00:00.000Z")
      .run();
    expect(await mayBeCalled()).toBe(false);
    // Not even their own yes since: it is Care's to take off, as for the patch's own calls.
    await agreesToContact("2026-10-06T06:00:00Z", "whatsapp_booking");
    expect(await mayBeCalled()).toBe(false);
    await env.DB.prepare("UPDATE current_patches SET calls_stopped_at = NULL WHERE id = 'worn'").run();
    expect(await mayBeCalled()).toBe(true);
  });

  it("is held by Care's tick no longer once we have fitted them, and by a stop of their own still", async () => {
    await env.DB.prepare(
      `INSERT INTO current_patches (id, person_id, kind, calls_stopped_at, recorded_at) VALUES ('worn', ?1, 'other', ?2, ?2)`,
    )
      .bind(PERSON, NOW.toISOString())
      .run();
    await aTechnician({ id: "t1" });
    const visit = { person_id: PERSON, technician_id: "t1", status: "completed" } as const;
    await aVisit({ ...visit, id: "own", type: "service", tier: "own_patch", window_start: "2026-10-06T06:00:00.000Z" });
    expect(await mayBeCalled()).toBe(false);
    await aVisit({ ...visit, id: "fit", type: "first_fit", window_start: "2026-10-08T06:00:00.000Z" });
    expect(await mayBeCalled()).toBe(true);
    await env.DB.batch(toldToStop(env.DB, { ...said, source: "on_call" }));
    expect(await mayBeCalled()).toBe(false);
  });

  it("may still be called after a stop link, which ends the messages it came with alone", async () => {
    await withdraw(env.DB, { ...said, purposes: ["whatsapp_visits"], source: "message_link", ipHash: null });
    expect(await mayBeCalled()).toBe(true);
  });
});
