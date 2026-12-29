// A discount code taken off a visit by staff and put back by Undo, and a code switched off and on again
// (src/domain/money/discount-code-visits.ts, src/routes/ops/discount-codes.ts). A use is kept as it was written, so the
// code is entered again by the checks of entering it. Every name, number and code here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { grantCredits } from "../../../src/domain/money/credits.ts";
import { enterOnVisit, restoreOnVisit, takeOffVisit } from "../../../src/domain/money/discount-code-visits.ts";
import { makeCodes, type NewCodes } from "../../../src/domain/money/discount-codes.ts";
import type { App } from "../../../src/http/context.ts";
import { addOnsSet, DYE } from "../booking/add-on-fixtures.ts";
import { aHold, aPayment, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";

const PERSON = "11111111-1111-4111-8111-111111111111";
const OTHER = "11111111-1111-4111-8111-111111111112";
const VISIT = "22222222-2222-4222-8222-222222222222";
const ELSEWHERE = "22222222-2222-4222-8222-222222222223";
const TECH = "33333333-3333-4333-8333-333333333333";
const HOLD = "55555555-5555-4555-8555-555555555555";
const ON_HOLD = "66666666-6666-4666-8666-666666666666";
const OPS = { kind: "ops", actor: { kind: "staff", id: "ops@localhost" } } as const;

let ops: App;

const post = (path: string, body: unknown = {}) =>
  request(ops, path, {
    method: "POST",
    headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

const make = (code: Partial<NewCodes> = {}) =>
  makeCodes(
    env.DB,
    {
      code: "TENPC",
      count: 1,
      kind: "percent",
      value: 10,
      cap: null,
      covers: ["service"],
      expiresOn: null,
      maxUses: null,
      oncePerClient: true,
      ...code,
    },
    { actor: OPS.actor, requestId: "r", now: NOW },
  );

const enter = (code: string, visit = VISIT) => post(`/api/visits/${visit}/discount-code`, { code });
const takeOff = async () => {
  const answer = await post(`/api/visits/${VISIT}/discount-code/remove`);
  expect(answer.status).toBe(200);
  return (await answer.json<{ use: string }>()).use;
};
const putBack = (use: string, visit = VISIT) => post(`/api/visits/${visit}/discount-code/restore`, { use });

/** The code entered and taken off again; the use taken off. */
const enteredAndOff = async () => {
  expect((await enter("TENPC")).status).toBe(200);
  return takeOff();
};

const uses = async () =>
  (
    await env.DB.prepare(
      `SELECT u.id, c.code, u.amount_off, u.given_by, u.given_by_id, u.removed_at IS NOT NULL AS off
       FROM discount_code_uses u JOIN discount_codes c ON c.id = u.code_id ORDER BY u.rowid`,
    ).all<{ id: string; code: string; amount_off: number; given_by: string; given_by_id: string; off: number }>()
  ).results;
const standing = async () => (await uses()).filter((use) => use.off === 0);
const restores = () =>
  env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'discount_code.restore'").first<number>("n");

const paidFor = () => aPayment({ person_id: PERSON, appointment_id: VISIT, amount: 200_000 });

beforeEach(async () => {
  await markDatabase();
  await addOnsSet(NOW);
  captureLogs();
  ops = appFor("local", fakeDependencies(), {}, "ops");
  await aPerson({ id: PERSON });
  await aPerson({ id: OTHER, mobile_e164: "+919810000077" });
  const when = { window_start: "2026-09-23T04:30:00.000Z", window_end: "2026-09-23T06:00:00.000Z" };
  await aVisit({ id: VISIT, person_id: PERSON, type: "service", status: "scheduled", ...when });
  await aVisit({ id: ELSEWHERE, person_id: OTHER, type: "service", status: "scheduled", ...when });
  await make();
});

describe("a code staff took off a visit, put back", () => {
  it("is a use of its own at the same sum, kept as given by who first gave it, once, audited", async () => {
    await enterOnVisit(env.DB, { visitId: VISIT, text: "TENPC", by: { kind: "technician", id: "tech-1" } }, NOW);
    const [first] = await uses();
    const use = await takeOff();
    expect(use).toBe(first?.id);

    expect((await putBack(use)).status).toBe(204);
    const [off, back] = await uses();
    expect(off).toEqual({ ...first, off: 1 });
    expect(back).toEqual({ ...first, id: back?.id });
    expect(back?.id).not.toBe(use);

    expect((await putBack(use)).status).toBe(404);
    expect(await uses()).toHaveLength(2);
    const { results } = await env.DB.prepare(
      "SELECT actor, subject_id, detail FROM audit_log WHERE action = 'discount_code.restore'",
    ).all();
    expect(results).toEqual([{ actor: "ops@localhost", subject_id: VISIT, detail: JSON.stringify({ code: "TENPC" }) }]);
  });

  it("is nothing where the use stands, is another visit's, was never there, or was taken off by the client", async () => {
    await enter("TENPC");
    const [standingUse] = await uses();
    expect((await putBack(standingUse?.id ?? "")).status).toBe(404);
    const use = await takeOff();
    expect((await putBack(use, ELSEWHERE)).status).toBe(404);
    expect((await putBack(crypto.randomUUID())).status).toBe(404);

    await env.DB.prepare(
      `INSERT INTO discount_code_uses (id, code_id, person_id, appointment_id, given_by, given_by_id, created_at,
         removed_at, removed_by, removed_by_id)
       SELECT ?1, code_id, person_id, appointment_id, 'client', person_id, created_at, removed_at, 'client', person_id
       FROM discount_code_uses WHERE id = ?2`,
    )
      .bind("44444444-4444-4444-8444-444444444444", use)
      .run();
    expect((await putBack("44444444-4444-4444-8444-444444444444")).status).toBe(404);
    expect(await standing()).toEqual([]);
    expect(await restores()).toBe(0);
  });

  it.each([
    ["the visit is paid for", paidFor],
    [
      "the visit is cancelled",
      () => env.DB.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?1").bind(VISIT).run(),
    ],
    [
      "the code is past its last day",
      () => env.DB.prepare("UPDATE discount_codes SET expires_on = '2026-09-20'").run(),
    ],
    [
      "the code is switched off",
      () =>
        env.DB.prepare("UPDATE discount_codes SET switched_off_at = ?1, switched_off_by = 'x'")
          .bind(NOW.toISOString())
          .run(),
    ],
    [
      "the client holds a free visit by now",
      () => grantCredits(env.DB, { personId: PERSON, visits: 1, source: "ops", sourceId: "o1", now: NOW }).run(),
    ],
    [
      "its last use went to another client",
      async () => {
        await env.DB.prepare("UPDATE discount_codes SET max_uses = 1").run();
        await enterOnVisit(env.DB, { visitId: ELSEWHERE, text: "TENPC", by: OPS }, NOW);
      },
    ],
    [
      "another code is on the visit",
      async () => {
        await make({ code: "FVEPC", value: 5 });
        await enter("FVEPC");
      },
    ],
  ])("is refused where %s, and nothing is written", async (_, since) => {
    const use = await enteredAndOff();
    await since();
    const before = await uses();
    const refused = await putBack(use);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ error: { code: "not_changeable" } });
    expect(await uses()).toEqual(before);
    expect(await restores()).toBe(0);
  });

  it("is said to be back, not refused, once it is back and then paid for", async () => {
    const use = await enteredAndOff();
    await putBack(use);
    await paidFor();
    expect((await putBack(use)).status).toBe(404);
  });

  it("goes back once where two people press Undo together, the second told it is back", async () => {
    const use = await enteredAndOff();
    const entry = { visitId: VISIT, useId: use, by: OPS, requestId: "r" };
    // The other's Undo lands between this one's checks and its write.
    const racing = new Proxy(env.DB, {
      get(target, property) {
        if (property === "batch") {
          return async (statements: D1PreparedStatement[]) => {
            expect(await restoreOnVisit(target, entry, NOW)).toBe("restored");
            return target.batch(statements);
          };
        }
        const value: unknown = Reflect.get(target, property);
        return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
      },
    });
    expect(await restoreOnVisit(racing, entry, NOW)).toBe("not_found");
    expect(await standing()).toHaveLength(1);
    expect(await restores()).toBe(1);
  });

  it("goes back on the visit where the client gave it as they booked, on the hold, still as theirs", async () => {
    await aTechnician({ id: TECH });
    await aHold({ id: HOLD, person_id: PERSON, technician_id: TECH, state: "booked", appointment_id: VISIT });
    await env.DB.prepare(
      `INSERT INTO discount_code_uses (id, code_id, person_id, hold_id, amount_off, given_by, given_by_id, created_at)
       SELECT ?1, id, ?2, ?3, 0, 'client', ?2, ?4 FROM discount_codes WHERE code = 'TENPC'`,
    )
      .bind(ON_HOLD, PERSON, HOLD, NOW.toISOString())
      .run();
    expect(await takeOff()).toBe(ON_HOLD);
    expect((await putBack(ON_HOLD, ELSEWHERE)).status).toBe(404);

    expect((await putBack(ON_HOLD)).status).toBe(204);
    expect(await standing()).toMatchObject([{ code: "TENPC", given_by: "client", given_by_id: PERSON }]);
    expect((await putBack(ON_HOLD)).status).toBe(404);
    expect(await uses()).toHaveLength(2);
  });

  it("takes the visit's add-ons priced under it along, so its one limit covers them too", async () => {
    await enter("TENPC");
    const [use] = await uses();
    const addOn = env.DB.prepare(
      `INSERT INTO appointment_add_ons (appointment_id, add_on, added_at, added_from, minutes, amount, amount_ex_gst,
         gst_percent, listed_amount, listed_amount_ex_gst, code_use_id)
       VALUES (?1, ?2, ?3, 'visit', 30, 72000, 68571, 5, ?4, ?5, ?6)`,
    );
    await addOn
      .bind(VISIT, DYE.code, NOW.toISOString(), DYE.price.amount, DYE.price.amount_ex_gst, use?.id ?? "")
      .run();
    await putBack(await takeOff());
    const [back] = await standing();
    const { results } = await env.DB.prepare("SELECT amount, code_use_id FROM appointment_add_ons").all();
    expect(results).toEqual([{ amount: 72_000, code_use_id: back?.id }]);
  });

  it("is not said to be off where the visit is paid for as it goes", async () => {
    const paidMeanwhile = new Proxy(env.DB, {
      get(db, name) {
        if (name === "batch")
          return async (statements: D1PreparedStatement[]) => {
            await paidFor();
            return db.batch(statements);
          };
        const held: unknown = Reflect.get(db, name);
        return typeof held === "function" ? (held.bind(db) as unknown) : held;
      },
    });
    const by = { visitId: VISIT, by: OPS, requestId: "r" };
    await make();
    await enter("TENPC");
    const [before] = await standing();
    expect(before).toBeDefined();
    expect(await takeOffVisit(paidMeanwhile, by as never, NOW)).toBe("price_settled");
    expect(await standing()).toEqual([before]);
  });
});

describe("a code switched off, back on", () => {
  it("is on with its limits as they were, once, audited; and nothing for one that is on", async () => {
    const code = env.DB.prepare("SELECT * FROM discount_codes WHERE code = 'TENPC'");
    const before = await code.first<{ id: string }>();
    const path = `/api/discount-codes/${before?.id ?? ""}`;
    expect((await post(`${path}/on`)).status).toBe(404);
    expect((await post(`${path}/off`)).ok).toBe(true);
    expect((await enter("TENPC")).status).toBe(422);

    expect((await post(`${path}/on`)).status).toBe(204);
    expect(await code.first()).toEqual(before);
    expect((await enter("TENPC")).status).toBe(200);
    expect((await post(`${path}/on`)).status).toBe(404);
    expect((await post(`/api/discount-codes/${crypto.randomUUID()}/on`)).status).toBe(404);
    const { results } = await env.DB.prepare(
      "SELECT actor, subject_id, detail FROM audit_log WHERE action = 'discount_code.switch_on'",
    ).all();
    expect(results).toEqual([
      { actor: "ops@localhost", subject_id: before?.id, detail: JSON.stringify({ code: "TENPC" }) },
    ]);
  });
});
