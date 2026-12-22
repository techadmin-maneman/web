// A demo changed into the service, agreed to under a percent code with a limit (docs/decisions/0431-add-ons.md): the
// visit and the add-ons added before the client agreed share the one limit. Every figure here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { agreeToPrice } from "../../../src/domain/money/changed-demos.ts";
import { discounted } from "../../../src/policy/discount-codes.ts";
import { addOnsSet, DYE, SCALP } from "../booking/add-on-fixtures.ts";
import { aPerson, aVisit } from "../fixtures/index.ts";
import { AT, writeRow } from "../fixtures/rows.ts";
import { NOW } from "../helpers.ts";

const PERSON = "11111111-1111-4111-8111-111111111111";
const VISIT = "22222222-2222-4222-8222-222222222222";

beforeEach(async () => {
  await addOnsSet(NOW);
  await aPerson({ id: PERSON });
  await aVisit({ id: VISIT, person_id: PERSON, type: "service", status: "in_progress" });
  const price = { amount: 210_000, amount_ex_gst: 200_000, gst_percent: 5 };
  await writeRow(
    "changed_demos",
    { appointment_id: VISIT, changed_at: AT, minutes: 60, agreed_at: null, ...price },
    {},
  );
  const addOn = env.DB.prepare(
    `INSERT INTO appointment_add_ons (appointment_id, add_on, added_at, added_from, minutes, amount, amount_ex_gst,
       gst_percent, listed_amount, listed_amount_ex_gst) VALUES (?1, ?2, ?3, 'visit', 30, ?4, ?5, 5, ?4, ?5)`,
  );
  await env.DB.batch([
    addOn.bind(VISIT, DYE.code, "2026-09-01T05:00:00.000Z", DYE.price.amount, DYE.price.amount_ex_gst),
    addOn.bind(VISIT, SCALP.code, "2026-09-01T05:01:00.000Z", SCALP.price.amount, SCALP.price.amount_ex_gst),
    // Ten per cent, at most Rs. 250.
    env.DB.prepare(
      `INSERT INTO discount_codes (id, code, kind, value, cap, covers_first_fit, covers_service, covers_replacement,
         once_per_client, created_by, created_at)
       VALUES ('CAPPED', 'CAPPED', 'percent', 10, 25000, 1, 1, 1, 0, 'ops@example.test', ?1)`,
    ).bind(AT),
    env.DB.prepare(
      `INSERT INTO discount_code_uses (id, code_id, person_id, appointment_id, given_by, given_by_id, created_at)
       VALUES ('u1', 'CAPPED', ?1, ?2, 'ops', 'ops@example.test', ?3)`,
    ).bind(PERSON, VISIT, AT),
  ]);
});

it("takes Rs. 200 off the visit, the Rs. 50 left off the first add-on, and nothing off the next", async () => {
  // Rs. 2,000 less Rs. 200, with 5% GST.
  expect(await agreeToPrice(env.DB, { personId: PERSON, price: 189_000, now: NOW })).toMatchObject({ linked: true });
  const { results } = await env.DB.prepare(
    "SELECT add_on, amount, code_use_id FROM appointment_add_ons ORDER BY added_at",
  ).all();
  // Dye at Rs. 761.90 less Rs. 50, with 5% GST, is Rs. 747 in whole rupees; its own ten per cent would make it Rs. 720.
  expect(results).toEqual([
    { add_on: DYE.code, amount: 74_700, code_use_id: "u1" },
    { add_on: SCALP.code, amount: SCALP.price.amount, code_use_id: "u1" },
  ]);
});

describe("where the technician adds Scalp care under the code as the client agrees", () => {
  // Its own ten per cent, Rs. 47.62.
  const scalp = discounted(SCALP.price, 4_762);
  const scalpBetween = () =>
    new Proxy(env.DB, {
      get(db, key) {
        if (key !== "batch") return Reflect.get(db, key, db) as unknown;
        return async (statements: D1PreparedStatement[]) => {
          await db
            .prepare(
              `INSERT INTO appointment_add_ons (appointment_id, add_on, added_at, added_from, minutes, amount,
                 amount_ex_gst, gst_percent, listed_amount, listed_amount_ex_gst, code_use_id)
               VALUES (?1, ?2, ?3, 'visit', 30, ?4, ?5, 5, ?6, ?7, 'u1')`,
            )
            .bind(
              ...[VISIT, SCALP.code, "2026-09-01T05:01:00.000Z", scalp.amount, scalp.amount_ex_gst],
              ...[SCALP.price.amount, SCALP.price.amount_ex_gst],
            )
            .run();
          return db.batch(statements);
        };
      },
    });
  const agreed = { personId: PERSON, price: 189_000, now: NOW };

  beforeEach(() => env.DB.prepare("DELETE FROM appointment_add_ons WHERE add_on = ?1").bind(SCALP.code).run());

  it("is not agreed to at a price for Dye whose share that took, and is once read again", async () => {
    expect(await agreeToPrice(scalpBetween(), agreed)).toBeNull();
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM payment_links").first("n")).toBe(0);
    expect(await agreeToPrice(env.DB, agreed)).toMatchObject({ linked: true });
    // Rs. 250 less the visit's Rs. 200 and Scalp care's Rs. 47.62.
    const dye = env.DB.prepare("SELECT amount FROM appointment_add_ons WHERE add_on = ?1").bind(DYE.code);
    expect(await dye.first("amount")).toBe(discounted(DYE.price, 238).amount);
  });

  it("is agreed to where Dye was priced under the code already, so is not priced again", async () => {
    await env.DB.prepare(
      "UPDATE appointment_add_ons SET amount = ?1, amount_ex_gst = ?2, code_use_id = 'u1' WHERE add_on = ?3",
    )
      .bind(discounted(DYE.price, 238).amount, discounted(DYE.price, 238).amount_ex_gst, DYE.code)
      .run();
    expect(await agreeToPrice(scalpBetween(), agreed)).toMatchObject({ linked: true });
  });
});
