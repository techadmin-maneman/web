// The rows Review draws a hold from (src/domain/booking/hold-figures.ts): the two parts or the visit, its add-ons, the
// code and the advance add up to what is charged, to the paisa, for every kind of visit, code and advance. NOW is Monday 21
// September 2026, 12 noon in India; every name, number, code and price is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { heldAddOns, withAddOns } from "../../../src/domain/booking/add-ons.ts";
import { visitPriceOf } from "../../../src/domain/booking/client-prices.ts";
import { clientHold } from "../../../src/domain/booking/holds.ts";
import { lessAdvance } from "../../../src/domain/money/advance-links.ts";
import { enterOnHold, removeFromHold } from "../../../src/domain/money/discount-code-holds.ts";
import type { NewCodes } from "../../../src/domain/money/discount-codes.ts";
import { amountOff, discounted } from "../../../src/policy/discount-codes.ts";
import { createStubPayments } from "../../../src/providers/payments/stub.ts";
import { captureLogs, markDatabase, NOW } from "../basics.ts";
import { aHold, anAdvance, aPackage, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { addOnsSet, DYE, SCALP } from "./add-on-fixtures.ts";
import { make } from "./discount-code-entries-fixtures.ts";

const PERSON = "p";
const DAY = "2026-09-24";
const payments = createStubPayments();

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await aTechnician({ id: "t1" });
  await aPerson({ id: PERSON, mobile_e164: "+919810000061" });
  await aPackage({ code: "signature", firstFit: 3_336_000, serviceVisit: 212_000, gstPercent: 5 });
  await addOnsSet(NOW);
});

type Kind = "first_fit" | "replacement" | "service";
interface Held {
  readonly type: Kind;
  readonly addOns?: readonly (typeof DYE)[];
  readonly advance?: number;
  readonly paidAt?: string | null;
  /** A code entered at the pay step; carried by a late move, taken off first. */
  readonly code?: Partial<NewCodes>;
  readonly late?: boolean;
}

/** The hold as a booking makes it, and as the app then reads it. */
async function heldAs({ type, addOns = [], advance: paid = 0, paidAt = NOW.toISOString(), code, late = false }: Held) {
  const [made] = code === undefined ? [] : await codeMade(code);
  const own = await visitPriceOf(env.DB, { type, tier: "signature", on: DAY, city: null, personId: PERSON });
  if (own === null) throw new Error("no price");
  const { price: listed } = withAddOns({ minutes: 0, price: own }, addOns);
  const off =
    late && made !== undefined
      ? amountOff({ kind: "amount", value: 200_000, cap: null, ...code }, listed.amount_ex_gst)
      : 0;
  const link =
    paid === 0
      ? null
      : (
          await anAdvance({
            person_id: PERSON,
            amount: paid,
            amount_ex_gst: Math.round(paid / 1.05),
            gst_percent: 5,
            paid_at: paidAt,
          })
        ).advance;
  const taken =
    link === null ? null : { id: link.id ?? "", amount: link.amount ?? 0, amount_ex_gst: link.amount_ex_gst ?? 0 };
  const price = lessAdvance(off === 0 ? listed : discounted(listed, off), taken);
  if (late) await aVisit({ id: "moved", person_id: PERSON, technician_id: "t1", type, status: "scheduled" });
  await aHold({
    ...{ id: "h", person_id: PERSON, technician_id: "t1", type, tier: "signature", date: DAY, pincode: null, ...price },
    ...{
      advance_link_id: taken?.id ?? null,
      move_kind: late ? "replace" : null,
      moves_appointment_id: late ? "moved" : null,
    },
  });
  await env.DB.batch([env.DB.prepare("SELECT 1"), ...heldAddOns(env.DB, "h", addOns)]);
  if (made !== undefined && late)
    await env.DB.prepare(
      `INSERT INTO discount_code_uses (id, code_id, person_id, hold_id, amount_off, given_by, given_by_id, created_at)
       SELECT 'u', id, ?1, 'h', ?2, 'client', ?1, ?3 FROM discount_codes WHERE code = ?4`,
    )
      .bind(PERSON, off, NOW.toISOString(), made)
      .run();
  else if (made !== undefined)
    expect(await enterOnHold(env.DB, payments, { holdId: "h", personId: PERSON, text: made }, NOW)).toMatchObject({
      kind: "applied",
    });
  return { listed, hold: await read() };
}

const codeMade = async (code: Partial<NewCodes>) => {
  await make({ code: "MADEUP", covers: ["first_fit", "service", "replacement"], ...code });
  return ["MADEUP"];
};

async function read() {
  const hold = await clientHold(env.DB, "h", PERSON, NOW);
  if (hold === null) throw new Error("no hold");
  return hold;
}

/** What the rows come to: the parts, or the visit by itself, and the add-ons; then the code; then the advance. */
function rowsOf(hold: Awaited<ReturnType<typeof read>>) {
  const code = (hold.discount?.list_price?.amount ?? hold.price.amount) - hold.price.amount;
  const addOns = hold.add_ons.reduce((sum, addOn) => sum + addOn.price.amount, 0);
  const parts = hold.list_parts;
  const visit = parts === null ? hold.total + code - addOns : parts.hair_system.amount + parts.service_visit.amount;
  return { code, before: visit + addOns, total: hold.total, left: hold.total - (hold.advance ?? 0) };
}

const CODES: Record<string, Partial<NewCodes> | undefined> = {
  "no code": undefined,
  "rupees off": { kind: "amount", value: 123_400 },
  "a share off": { kind: "percent", value: 15 },
  "a share off, capped": { kind: "percent", value: 40, cap: 250_000 },
};
const ORDERS = (["first_fit", "replacement", "service"] as const).flatMap((type) =>
  Object.entries(CODES).flatMap(([named, code]) =>
    [[], [DYE], [DYE, SCALP]].flatMap((addOns) =>
      (type === "first_fit" ? [0, 700_000] : [0]).map(
        (advance) =>
          [
            `${type}, ${named}, ${String(addOns.length)} add-ons, Rs. ${String(advance / 100)} paid`,
            { type, code, addOns, advance },
          ] as const,
      ),
    ),
  ),
);

describe("Review's rows", () => {
  it.each(ORDERS)("add up to what is charged: %s", async (_, asked) => {
    const { listed, hold } = await heldAs(asked);
    const rows = rowsOf(hold);
    expect([rows.before, rows.before - rows.code, rows.left]).toEqual([listed.amount, rows.total, hold.price.amount]);
    expect(rows.code > 0).toBe(asked.code !== undefined);
    expect(hold.list_parts === null).toBe(asked.type === "service");
    expect([hold.advance, hold.advance_paid_on]).toEqual(
      asked.advance === 0 ? [null, null] : [asked.advance, "2026-09-21"],
    );
    if (asked.code === undefined) return;
    await removeFromHold(env.DB, payments, { holdId: "h", personId: PERSON }, NOW);
    expect(rowsOf(await read())).toMatchObject({ code: 0, before: listed.amount });
  });

  it.each([0, 700_000])(
    "add up on a late move that carries a code and Rs. %i of advance, in paise",
    async (advance) => {
      const { listed, hold } = await heldAs({
        type: "first_fit",
        advance,
        late: true,
        code: { kind: "amount", value: 200_000 },
      });
      const rows = rowsOf(hold);
      expect(hold.move_kind).toBe("replace");
      expect([rows.before, rows.before - rows.code, rows.left]).toEqual([listed.amount, rows.total, hold.price.amount]);
    },
  );

  it.each([false, true])("name the whole price where the advance covers it all, moved late: %s", async (late) => {
    const code = late ? ({ kind: "amount", value: 200_000 } as const) : undefined;
    const { listed, hold } = await heldAs({ type: "first_fit", advance: 9_000_000, late, code });
    const rows = rowsOf(hold);
    expect([hold.price.amount, hold.advance, rows.before]).toEqual([0, 9_000_000, listed.amount]);
    expect(rows.total).toBe(listed.amount - (late ? 210_000 : 0));
  });

  it("say it is free, and name no advance, where that whole price cannot be read", async () => {
    await heldAs({ type: "first_fit", advance: 9_000_000 });
    await env.DB.prepare("DELETE FROM price_book").run();
    expect(await read()).toMatchObject({ total: 0, list_parts: null, advance: null, advance_paid_on: null });
  });

  it("read a price of nothing that a code made as the code's, not an advance's", async () => {
    const { listed, hold } = await heldAs({
      type: "first_fit",
      advance: 700_000,
      code: { kind: "percent", value: 100 },
    });
    const rows = rowsOf(hold);
    expect([hold.price.amount, rows.total, rows.before]).toEqual([0, 700_000, listed.amount]);
  });

  it("keep the day of an advance unknown where its link kept none", async () => {
    const { hold } = await heldAs({ type: "first_fit", advance: 700_000, paidAt: null });
    expect([hold.advance, hold.advance_paid_on]).toEqual([700_000, null]);
  });

  it("follow the service visit's price as it changes, the two parts still the whole", async () => {
    const { listed } = await heldAs({ type: "replacement" });
    await env.DB.prepare(
      "UPDATE price_book SET amount_ex_gst = 300000 WHERE item = 'service' AND tier = 'signature'",
    ).run();
    const { list_parts: parts } = await read();
    expect(parts?.service_visit.amount).toBe(315_000);
    expect((parts?.hair_system.amount ?? 0) + 315_000).toBe(listed.amount);
  });
});

describe("a hold's standing", () => {
  it("is under way once taken, and no more once booked or let go", async () => {
    await heldAs({ type: "service" });
    const standing = async (state: string, confirmed: string | null) => {
      await env.DB.prepare("UPDATE slot_holds SET state = ?1, confirmed_at = ?2 WHERE id = 'h'")
        .bind(state, confirmed)
        .run();
      const { under_way: isUnderWay, move_kind: moveKind } = await read();
      return [isUnderWay, moveKind];
    };
    const at = NOW.toISOString();
    expect(await standing("held", null)).toEqual([false, null]);
    expect(await standing("held", at)).toEqual([true, null]);
    expect(await standing("released", at)).toEqual([false, null]);
    expect(await standing("booked", at)).toEqual([false, null]);
  });

  it("names no parts for a visit moved in its place, or a consultation and fit in one", async () => {
    await heldAs({ type: "first_fit" });
    await env.DB.prepare("UPDATE slot_holds SET move_kind = 'move' WHERE id = 'h'").run();
    expect(await read()).toMatchObject({ list_parts: null, move_kind: "move" });
    await env.DB.prepare("UPDATE slot_holds SET move_kind = NULL, one_visit = 1 WHERE id = 'h'").run();
    expect(await read()).toMatchObject({ list_parts: null, move_kind: null });
  });
});
