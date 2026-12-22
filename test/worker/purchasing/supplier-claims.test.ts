// Claims on suppliers and returned pieces (src/routes/ops/purchasing.claims.ts, src/domain/purchasing/supplier-claims.ts,
// src/domain/inventory/returned-pieces.ts; docs/decisions/0169-supplier-claims.md). NOW is Monday 21 September 2026, 12
// noon in India, when the order arrives.
//
// What these hold: what arrives damaged or fails its check is claimed with its receipt, at the order's price; a claim
// is sent, then settled as a credit, a replacement or a refusal, or withdrawn before it is sent, each step once and
// audited only when it lands; a returned piece inside its supplier's warranty is claimed once, and its unit written
// off; and one out of warranty, or none of ours, is written off with why instead. A login of one city reads the claims on
// what was delivered there alone, and no returned pieces.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { receiptClaimStatements, SETTLED_SHOWN } from "../../../src/domain/purchasing/supplier-claims.ts";
import { jpegOf } from "../cards.ts";
import { A_NUMBER, markDatabase, NOW, request } from "../helpers.ts";
import { working, type Working } from "../job-fixtures.ts";
import { enforce, listStaff, opsAs, person } from "../ops/staff-fixtures.ts";

interface Claims {
  more: boolean;
  claims: {
    id: string;
    number: number;
    reason: string;
    quantity: number;
    unit_price: number;
    currency: string;
    order_number: number;
    piece_code: string | null;
    state: string;
    outcome: string | null;
    credit_amount: number | null;
    failed_points: string[] | null;
  }[];
  returns: { id: string; piece_code: string; in_warranty: boolean; warranty_ends_on: string | null }[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

let job: Working;
let hair: string;

const claims = async () => (await request(job.ops, "/api/supplier-claims")).json<Claims>();

/** A check on arrival renamed, or switched on or off, at Settings › Purchasing. */
const setPoint = (id: string, change: { name: string; checked: boolean }) =>
  request(job.ops, `/api/qc-points/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: "https://maneman.test" },
    body: JSON.stringify(change),
  });
const codeOf = async (res: Response) => (await res.json<{ error: { code: string; fields?: string[] } }>()).error;

/** A USD supplier with a 90-day warranty, sent an order for two hair systems and ten of solvent, which arrives. */
async function received(): Promise<void> {
  const added = await job.opsPost("/api/suppliers", {
    name: "Lumina Hair Co",
    gstin: null,
    country: "CN",
    currency: "USD",
    contact_name: null,
    contact_phone: null,
    contact_email: null,
    payment_terms_days: 30,
    warranty_days: 90,
  });
  const supplier = (await added.json<{ suppliers: { id: string }[] }>()).suppliers[0]?.id ?? "";
  for (const [code, price] of [
    [hair, 12_000],
    ["solvent", 250],
  ] as const) {
    await job.opsPost(`/api/suppliers/${supplier}/items`, {
      consumable_code: code,
      their_code: null,
      unit_price: price,
      pack_size: 1,
      minimum_order: 1,
      lead_time_days: 14,
    });
  }
  const drafted = await job.opsPost("/api/purchase-orders", {
    supplier_id: supplier,
    lines: [
      { consumable_code: hair, quantity: 2 },
      { consumable_code: "solvent", quantity: 10 },
    ],
    expected_on: null,
    note: null,
  });
  const order = (await drafted.json<{ orders: { id: string; lines: { id: string }[] }[] }>()).orders[0];
  await env.DB.prepare("UPDATE purchase_orders SET state = 'sent', sent_at = ?2 WHERE id = ?1")
    .bind(order?.id ?? "", new Date(NOW.getTime() - 10 * DAY_MS).toISOString())
    .run();
  const [hairLine, solventLine] = order?.lines ?? [];
  const line = (id: string | undefined, counts: { received: number; damaged?: number; qc_failed?: number }) => ({
    po_line_id: id ?? "",
    damaged: 0,
    qc_failed: 0,
    lot_code: null,
    expires_on: null,
    ...counts,
  });
  const answer = await job.opsPost(`/api/purchase-orders/${order?.id ?? ""}/receipts`, {
    lines: [line(hairLine?.id, { received: 2 }), line(solventLine?.id, { received: 8, damaged: 1, qc_failed: 1 })],
    supplier_invoice: "LUM-2209",
    rupee_rate: 8325,
    freight_paise: 0,
    duty_paise: 0,
    clearing_paise: 0,
    note: null,
  });
  expect(answer.status).toBe(200);
}

/** A piece returned `days` after the order arrived and handed in at the warehouse: one of ours, or another label. */
async function returned(days: number, label?: string): Promise<{ id: string; label: string }> {
  const unit = await env.DB.prepare(
    "SELECT id, code FROM stock_units WHERE consumable_code = ?1 AND state = 'held' ORDER BY serial LIMIT 1",
  )
    .bind(hair)
    .first<{ id: string; code: string }>();
  const code = label ?? unit?.code ?? "";
  if (label === undefined) {
    await env.DB.prepare("UPDATE stock_units SET state = 'returned', place = 'central' WHERE id = ?1")
      .bind(unit?.id ?? "")
      .run();
  }
  const at = new Date(NOW.getTime() + days * DAY_MS).toISOString();
  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO piece_returns (id, piece_code, appointment_id, technician_id, reason, returned_at, handed_in_at,
       handed_in_to)
     VALUES (?1, ?2, ?3, 't-1', 'Lifting at the front', ?4, ?4, 'central')`,
  )
    .bind(id, code, `visit-${id}`, at)
    .run();
  return { id, label: code };
}

/** A photograph stored as the console sends one; its ID. */
async function photographed(): Promise<string> {
  const stored = await request(job.ops, "/api/stock-photos", {
    method: "POST",
    headers: { Origin: "https://maneman.test", "Content-Type": "image/jpeg" },
    body: jpegOf(64, 48),
  });
  expect(stored.status).toBe(201);
  return (await stored.json<{ photo_id: string }>()).photo_id;
}

const unitState = (code: string) =>
  env.DB.prepare("SELECT state FROM stock_units WHERE code = ?1").bind(code).first<string>("state");

beforeEach(async () => {
  await markDatabase();
  job = await working();
  await job.opsPost("/api/consumables", { name: "Solvent", unit: "ml", sku_cost: 50 });
  await env.DB.prepare(
    `INSERT INTO services (kind, tier, name, minutes, sort, updated_by, updated_at)
     VALUES ('first_fit', 'essential', 'Mane Man Essential', 120, 1, 'test', ?1)`,
  )
    .bind(NOW.toISOString())
    .run();
  const added = await job.opsPost("/api/hair-systems", {
    product: "essential",
    base_width_in: 8,
    base_length_in: 10,
    colour: "1B",
    grey_percent: 20,
    density_percent: 100,
    unit_cost: 1_200_000,
  });
  hair = (await added.json<{ code: string }>()).code;
  await received();
});

// A receipt's quality check was one number: the supplier was told how many failed, never what was wrong.
describe("a hair system's failed check", () => {
  /** A second order, of three hair systems and five of solvent, sent: its ID and its two lines'. */
  async function sentAgain(): Promise<{ order: string; hairLine: string; solventLine: string }> {
    const listed = await (await request(job.ops, "/api/purchase-orders")).json<{ orders: { supplier_id: string }[] }>();
    const drafted = await job.opsPost("/api/purchase-orders", {
      supplier_id: listed.orders[0]?.supplier_id ?? "",
      lines: [
        { consumable_code: hair, quantity: 3 },
        { consumable_code: "solvent", quantity: 5 },
      ],
      expected_on: null,
      note: null,
    });
    const order = (await drafted.json<{ orders: { id: string; lines: { id: string }[] }[] }>()).orders[0];
    await env.DB.prepare("UPDATE purchase_orders SET state = 'sent', sent_at = ?2 WHERE id = ?1")
      .bind(order?.id ?? "", NOW.toISOString())
      .run();
    return { order: order?.id ?? "", hairLine: order?.lines[0]?.id ?? "", solventLine: order?.lines[1]?.id ?? "" };
  }

  const receive = (order: string, lines: readonly object[]) =>
    job.opsPost(`/api/purchase-orders/${order}/receipts`, {
      lines: lines.map((line) => ({ damaged: 0, qc_failed: 0, lot_code: null, expires_on: null, ...line })),
      supplier_invoice: null,
      rupee_rate: 8325,
      freight_paise: 0,
      duty_paise: 0,
      clearing_paise: 0,
      note: null,
    });

  it("names what its pieces failed, of the checks ops make, and its claim carries them", async () => {
    const { order, hairLine } = await sentAgain();
    const failed = { po_line_id: hairLine, received: 1, qc_failed: 2 };
    expect(await codeOf(await receive(order, [failed]))).toMatchObject({ fields: ["lines.0.qc_failed_points"] });

    await setPoint("label", { name: "Label", checked: false });
    const unchecked = await receive(order, [{ ...failed, qc_failed_points: ["label"] }]);
    expect(await codeOf(unchecked)).toMatchObject({ fields: ["lines.0.qc_failed_points"] });

    const named = await receive(order, [{ ...failed, qc_failed_points: ["colour", "density"] }]);
    expect(named.status).toBe(200);
    const claim = (await claims()).claims.find((each) => each.failed_points !== null);
    const failedOn = ["Colour against the ring", "Density"];
    expect(claim).toMatchObject({ reason: "qc_failed", quantity: 2, failed_points: failedOn });

    // Renamed after, the claim reads as it did; named by a claim, the check is switched off, never deleted.
    expect((await setPoint("density", { name: "Hair density", checked: true })).status).toBe(200);
    expect((await claims()).claims.find((each) => each.id === claim?.id)?.failed_points).toEqual(failedOn);
    const deleted = await request(job.ops, "/api/qc-points/density", {
      method: "DELETE",
      headers: { Origin: "https://maneman.test" },
    });
    expect(deleted.status).toBe(409);
    expect(await codeOf(deleted)).toMatchObject({ code: "in_use" });
  });

  it("is not asked for while ops check none of the points", async () => {
    const { order, hairLine } = await sentAgain();
    const all = await (await job.opsGet("/api/qc-points")).json<{ points: { id: string; name: string }[] }>();
    for (const point of all.points) await setPoint(point.id, { name: point.name, checked: false });
    const failed = await receive(order, [{ po_line_id: hairLine, received: 2, qc_failed: 1 }]);
    expect(failed.status).toBe(200);
  });

  // A check deleted while a receipt naming it was saved left the claim naming a check that was not there.
  it("is kept on a claim only while the check is held as its receipt lands, and none kept is none named", async () => {
    const { order, hairLine, solventLine } = await sentAgain();
    const arrived = await receive(order, [
      { po_line_id: hairLine, received: 1 },
      { po_line_id: solventLine, received: 1 },
    ]);
    expect(arrived.status).toBe(200);
    const { results } = await env.DB.prepare("SELECT id, po_line_id FROM receipt_lines WHERE po_line_id IN (?1, ?2)")
      .bind(hairLine, solventLine)
      .all<{ id: string; po_line_id: string }>();
    const lineOf = (poLine: string) => results.find((each) => each.po_line_id === poLine)?.id ?? "";
    const written = { actor: { kind: "staff", id: "ops@localhost" }, requestId: "r", now: NOW } as const;
    const failed = (poLine: string, points: string[]) =>
      receiptClaimStatements(
        env.DB,
        { id: lineOf(poLine), poLineId: poLine, damaged: 0, qcFailed: 1, qcFailedPoints: points },
        written,
      );
    await env.DB.batch([...failed(hairLine, ["gone", "colour"]), ...failed(solventLine, ["gone"])]);
    const claimed = env.DB.prepare(
      "SELECT failed_points, failed_point_names FROM supplier_claims WHERE receipt_line_id = ?1",
    );
    expect(await claimed.bind(lineOf(hairLine)).first()).toEqual({
      failed_points: '["colour"]',
      failed_point_names: '["Colour against the ring"]',
    });
    expect(await claimed.bind(lineOf(solventLine)).first()).toEqual({ failed_points: null, failed_point_names: null });
  });

  it("is named on a hair system's line alone, and only for pieces that failed", async () => {
    const { order, hairLine, solventLine } = await sentAgain();
    const onSolvent = await receive(order, [
      { po_line_id: hairLine, received: 3 },
      { po_line_id: solventLine, received: 4, qc_failed: 1, qc_failed_points: ["colour"] },
    ]);
    expect(await codeOf(onSolvent)).toMatchObject({ fields: ["lines.1.qc_failed_points"] });
    const noneFailed = await receive(order, [{ po_line_id: hairLine, received: 3, qc_failed_points: ["colour"] }]);
    expect(await codeOf(noneFailed)).toMatchObject({ fields: ["lines.0.qc_failed_points"] });
  });
});

describe("a claim on a supplier", () => {
  it("is drafted with its receipt for what arrived damaged and what failed its check, at the order's price", async () => {
    expect((await claims()).claims).toEqual([
      expect.objectContaining({
        number: A_NUMBER,
        reason: "qc_failed",
        quantity: 1,
        unit_price: 250,
        currency: "USD",
        failed_points: null,
      }),
      expect.objectContaining({
        number: A_NUMBER,
        reason: "damaged",
        quantity: 1,
        order_number: A_NUMBER,
        state: "drafted",
      }),
    ]);
  });

  it("keeps what each step was written with apart, and one from before them as it was", async () => {
    const [failed, damaged] = (await claims()).claims;
    const one = async (id = "") => (await claims()).claims.find((each) => each.id === id);
    await job.opsPost(`/api/supplier-claims/${damaged?.id ?? ""}/send`, { note: "Photos emailed.", photo_id: null });
    await job.opsPost(`/api/supplier-claims/${damaged?.id ?? ""}/decide`, {
      outcome: "rejected",
      credit_amount: null,
      note: "Packed badly by the courier.",
    });
    expect(await one(damaged?.id)).toMatchObject({
      note: null,
      note_sent: "Photos emailed.",
      note_settled: "Packed badly by the courier.",
      note_withdrawn: null,
    });
    await job.opsPost(`/api/supplier-claims/${failed?.id ?? ""}/withdraw`, { note: "Under a dollar." });
    expect(await one(failed?.id)).toMatchObject({ note: null, note_sent: null, note_withdrawn: "Under a dollar." });

    await env.DB.prepare(
      "UPDATE supplier_claims SET state = 'sent', note = 'Asked by phone.', note_withdrawn = NULL WHERE id = ?1",
    )
      .bind(failed?.id ?? "")
      .run();
    await job.opsPost(`/api/supplier-claims/${failed?.id ?? ""}/decide`, {
      outcome: "replacement",
      credit_amount: null,
      note: "Two sent on Monday.",
    });
    expect(await one(failed?.id)).toMatchObject({
      note: "Asked by phone.",
      note_sent: null,
      note_settled: "Two sent on Monday.",
    });
  });

  it("is sent, then settled by the supplier's answer, or withdrawn before it is sent, each step once", async () => {
    const [failed, damaged] = (await claims()).claims;
    const sent = await job.opsPost(`/api/supplier-claims/${damaged?.id ?? ""}/send`, {
      note: "Photos emailed.",
      photo_id: null,
    });
    expect(sent.status).toBe(200);
    const again = await job.opsPost(`/api/supplier-claims/${damaged?.id ?? ""}/send`, { note: null, photo_id: null });
    expect([again.status, (await codeOf(again)).code]).toEqual([409, "claim_state"]);

    const unpriced = await job.opsPost(`/api/supplier-claims/${damaged?.id ?? ""}/decide`, {
      outcome: "credit",
      credit_amount: null,
      note: null,
    });
    expect((await codeOf(unpriced)).fields).toEqual(["credit_amount"]);
    const credited = await job.opsPost(`/api/supplier-claims/${damaged?.id ?? ""}/decide`, {
      outcome: "credit",
      credit_amount: 250,
      note: null,
    });
    expect((await credited.json<Claims>()).claims.find((each) => each.id === damaged?.id)).toMatchObject({
      state: "accepted",
      outcome: "credit",
      credit_amount: 250,
    });

    const early = await job.opsPost(`/api/supplier-claims/${failed?.id ?? ""}/decide`, {
      outcome: "rejected",
      credit_amount: null,
      note: null,
    });
    expect(early.status).toBe(409);
    await job.opsPost(`/api/supplier-claims/${failed?.id ?? ""}/withdraw`, { note: "Under a dollar." });
    expect((await claims()).claims.find((each) => each.id === failed?.id)?.state).toBe("withdrawn");

    const { results } = await env.DB.prepare(
      "SELECT action FROM audit_log WHERE subject_kind = 'supplier_claim' ORDER BY id",
    ).all<{ action: string }>();
    expect(results.map((row) => row.action)).toEqual([
      "supplier_claim.send",
      "supplier_claim.decide",
      "supplier_claim.withdraw",
    ]);
  });
});

describe("a returned hair patch", () => {
  it("inside its supplier's warranty is claimed on the supplier once, and its unit written off", async () => {
    const piece = await returned(30);
    expect((await claims()).returns).toEqual([
      expect.objectContaining({ id: piece.id, in_warranty: true, warranty_ends_on: "2026-12-20" }),
    ]);

    const claimed = await job.opsPost(`/api/returned-pieces/${piece.id}/claim`);
    const answer = await claimed.json<Claims>();
    expect(answer.returns).toEqual([]);
    expect(answer.claims[0]).toMatchObject({
      number: A_NUMBER,
      reason: "warranty",
      piece_code: piece.label,
      quantity: 1,
      unit_price: 12_000,
    });
    expect(await unitState(piece.label)).toBe("written_off");

    const again = await job.opsPost(`/api/returned-pieces/${piece.id}/claim`);
    expect([again.status, (await codeOf(again)).code]).toEqual([409, "return_settled"]);
  });

  it("out of warranty, or none of ours, is written off with why, never claimed", async () => {
    const late = await returned(100);
    const other = await returned(5, "OLD-0042");
    expect((await claims()).returns.map((each) => [each.piece_code, each.in_warranty])).toEqual([
      ["OLD-0042", false],
      [late.label, false],
    ]);

    const refused = await job.opsPost(`/api/returned-pieces/${late.id}/claim`);
    expect([refused.status, (await codeOf(refused)).code]).toEqual([409, "out_of_warranty"]);
    const unphotographed = await job.opsPost(`/api/returned-pieces/${late.id}/write-off`, {
      reason: "Torn base.",
      photo_id: crypto.randomUUID(),
    });
    expect((await codeOf(unphotographed)).fields).toEqual(["photo_id"]);
    for (const piece of [late, other]) {
      const body = { reason: "Torn base.", photo_id: await photographed() };
      const written = await job.opsPost(`/api/returned-pieces/${piece.id}/write-off`, body);
      expect(written.status).toBe(200);
    }
    expect((await claims()).returns).toEqual([]);
    expect(await unitState(late.label)).toBe("written_off");
    const reasons = await env.DB.prepare(
      "SELECT write_off_reason, photo_id IS NOT NULL AS photographed FROM piece_returns ORDER BY returned_at",
    ).all();
    expect(reasons.results).toEqual([
      { write_off_reason: "Torn base.", photographed: 1 },
      { write_off_reason: "Torn base.", photographed: 1 },
    ]);
  });
});

describe("the list of claims", () => {
  it("holds every open one, and says when more are settled than it shows", async () => {
    const settled = async (from: number, to: number) => {
      const each = "WITH RECURSIVE each(n) AS (SELECT ?1 UNION ALL SELECT n + 1 FROM each WHERE n < ?2)";
      await env.DB.batch([
        env.DB.prepare(
          `${each} INSERT INTO receipt_lines (id, receipt_id, po_line_id, received, damaged, qc_failed,
             landed_unit_paise)
           SELECT 'many-' || each.n, l.receipt_id, l.po_line_id, 0, 1, 0, 0
           FROM each JOIN (SELECT receipt_id, po_line_id FROM receipt_lines LIMIT 1) l`,
        ).bind(from, to),
        env.DB.prepare(
          `${each} INSERT INTO supplier_claims (id, number, supplier_id, consumable_code, quantity, reason,
             receipt_line_id, unit_price, currency, state, drafted_by, drafted_at)
           SELECT 'many-' || each.n, 9000 + each.n, s.id, 'solvent', 1, 'damaged', 'many-' || each.n, 250, 'USD',
             'rejected', 'ops@localhost', '2026-09-22T06:00:00.000Z'
           FROM each JOIN suppliers s`,
        ).bind(from, to),
      ]);
    };

    await settled(1, SETTLED_SHOWN);
    const whole = await claims();
    expect(whole.claims).toHaveLength(SETTLED_SHOWN + 2);
    expect(whole.more).toBe(false);

    await settled(SETTLED_SHOWN + 1, SETTLED_SHOWN + 1);
    const cut = await claims();
    expect(cut.claims).toHaveLength(SETTLED_SHOWN + 2);
    expect(cut.more).toBe(true);
    expect(cut.claims.slice(0, 2).map((claim) => claim.state)).toEqual(["drafted", "drafted"]);

    // The one left out is still read where a link names it, alone.
    const listed = new Set(cut.claims.map((claim) => claim.id));
    const all = await env.DB.prepare("SELECT id FROM supplier_claims").all<{ id: string }>();
    const left = all.results.map((each) => each.id).filter((id) => !listed.has(id));
    expect(left).toHaveLength(1);
    const one = await (await request(job.ops, `/api/supplier-claims?id=${left[0] ?? ""}`)).json<Claims>();
    expect(one.claims.map((claim) => claim.id)).toEqual(left);
    expect(one.more).toBe(false);
  });

  it("holds one supplier's claims alone where the supplier is named", async () => {
    const theirs = await env.DB.prepare("SELECT DISTINCT supplier_id FROM supplier_claims").all<{
      supplier_id: string;
    }>();
    expect(theirs.results).toHaveLength(1);
    const named = async (id: string) => (await request(job.ops, `/api/supplier-claims?supplier=${id}`)).json<Claims>();

    expect((await named(theirs.results[0]?.supplier_id ?? "")).claims).toHaveLength((await claims()).claims.length);
    expect((await named("none-such")).claims).toEqual([]);
  });
});

describe("a login of one city", () => {
  it("reads the claims on orders delivered to its own places, and no returned pieces", async () => {
    await returned(30);
    await job.opsPost("/api/stock/places", {
      kind: "stockroom",
      name: "Gurgaon stockroom",
      parent_id: "central",
      city: "Gurgaon",
    });
    await listStaff("ops.gurgaon@maneman.test", ["supply_chain:view:city:Gurgaon"]);
    await listStaff("ops.delhi@maneman.test", ["supply_chain:view:city:Delhi"]);
    await listStaff("head@maneman.test", ["supply_chain:view:national"]);
    await enforce();
    const read = async (email: string, asked = "") => {
      const answered = await request(opsAs(person(email)), `/api/supplier-claims${asked}`);
      expect(answered.status).toBe(200);
      return answered.json<Claims>();
    };
    const national = await read("head@maneman.test");
    expect(national.returns).toHaveLength(1);
    expect(await read("ops.gurgaon@maneman.test")).toEqual({ claims: [], more: false, returns: [] });

    await env.DB.prepare(
      "UPDATE purchase_orders SET delivery_place_id = (SELECT id FROM stock_places WHERE name = 'Gurgaon stockroom')",
    ).run();
    expect(national.claims.length).toBeGreaterThan(0);
    expect(await read("ops.gurgaon@maneman.test")).toEqual({ ...national, returns: [] });
    // Nor does Delhi read one by naming it.
    expect((await read("ops.delhi@maneman.test", `?id=${national.claims[0]?.id ?? ""}`)).claims).toEqual([]);
  });
});

describe("a photograph of stock", () => {
  it("is stored as a JPEG or PNG and read back, never cached, and goes with a claim when it is sent", async () => {
    const id = await photographed();
    const read = await request(job.ops, `/api/stock-photos/${id}`);
    expect([read.status, read.headers.get("Content-Type"), read.headers.get("Cache-Control")]).toEqual([
      200,
      "image/jpeg",
      "private, no-store",
    ]);

    const notAPicture = await request(job.ops, "/api/stock-photos", {
      method: "POST",
      headers: { Origin: "https://maneman.test", "Content-Type": "image/jpeg" },
      body: "plain words",
    });
    expect([notAPicture.status, (await codeOf(notAPicture)).code]).toEqual([422, "photo_invalid_file"]);
    expect((await request(job.ops, `/api/stock-photos/${crypto.randomUUID()}`)).status).toBe(404);

    const [, damaged] = (await claims()).claims;
    const sent = await job.opsPost(`/api/supplier-claims/${damaged?.id ?? ""}/send`, { note: null, photo_id: id });
    expect((await sent.json<Claims & { claims: { photo_id: string | null }[] }>()).claims[1]?.photo_id).toBe(id);
  });
});

describe("the supplier scorecard", () => {
  it("reads the year's orders, what arrived damaged or failed its check, and the claims credited", async () => {
    const [, damaged] = (await claims()).claims;
    await job.opsPost(`/api/supplier-claims/${damaged?.id ?? ""}/send`, { note: null, photo_id: null });
    await job.opsPost(`/api/supplier-claims/${damaged?.id ?? ""}/decide`, {
      outcome: "credit",
      credit_amount: 250,
      note: null,
    });
    const read = await request(job.ops, "/api/supplier-scorecard");
    expect((await read.json<{ suppliers: unknown[] }>()).suppliers).toEqual([
      {
        supplier_id: expect.any(String) as string,
        name: "Lumina Hair Co",
        currency: "USD",
        orders: 1,
        on_time_in_full_percent: null,
        lead_days: 10,
        promised_days: 14,
        failed_check_percent: 8,
        damaged_percent: 8,
        claims_settled: 1,
        claims_accepted: 1,
        credited: 250,
      },
    ]);
  });
});
