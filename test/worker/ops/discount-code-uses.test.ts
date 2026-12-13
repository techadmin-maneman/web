// Discount codes' Every use (src/routes/ops/discount-code-uses.ts, docs/decisions/0338-every-use.md): every use of every
// code, newest first; found by a client or a code, one code, or some days in India; a page at a time; only uses that
// stand; and each kept to its client's city. Every name, number and ID is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { aHold, aPerson, anAddress, aTechnician, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { captureLogs, markDatabase, request } from "../helpers.ts";
import { enforce, listStaff, opsAs, person } from "./staff-fixtures.ts";

const GURGAON_CLIENT = "11111111-1111-4111-8111-111111115511";
const DELHI_CLIENT = "22222222-2222-4222-8222-222222225511";
const TECHNICIAN = "33333333-3333-4333-8333-333333335511";

type Page = {
  uses: { id: string; code: string; client: string | null; at: string; visit: string | null }[];
  next_cursor: string | null;
};

async function aCode(id: string, code: string): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO discount_codes (id, code, kind, value, covers_first_fit, covers_service, covers_replacement,
       once_per_client, created_by, created_at)
     VALUES (?1, ?2, 'amount', 30000, 1, 1, 0, 0, 'ops@localhost', '2026-10-01T00:00:00.000Z')`,
  )
    .bind(id, code)
    .run();
}

/** What a use stands on, when not a visit of its own, and whether it was taken off again. */
type Use = { readonly removed?: boolean; readonly appointmentId?: string; readonly holdId?: string };

/** A use on a visit of its own unless it is given a hold or a visit, as each use stands on a booking or a visit. */
async function aUse(id: string, codeId: string, personId: string, at: string, use: Use = {}): Promise<void> {
  const ownVisit = use.appointmentId === undefined && use.holdId === undefined;
  const appointmentId = ownVisit ? (await aVisit({ person_id: personId })).id : (use.appointmentId ?? null);
  const removed = use.removed ?? false;
  await env.DB.prepare(
    `INSERT INTO discount_code_uses (id, code_id, person_id, hold_id, appointment_id, given_by, given_by_id, amount_off,
       created_at, removed_at, removed_by, removed_by_id)
     VALUES (?1, ?2, ?3, ?4, ?5, 'client', ?3, 30000, ?6, ?7, ?8, ?9)`,
  )
    .bind(
      id,
      codeId,
      personId,
      use.holdId ?? null,
      appointmentId,
      at,
      removed ? at : null,
      removed ? "ops" : null,
      removed ? "ops@localhost" : null,
    )
    .run();
}

const read = async (email: string, query = "") =>
  (await request(opsAs(person(email)), `/api/discount-code-uses${query}`)).json<Page>();

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  for (const [pincode, area, city] of [
    ["110017", "Saket", "Delhi"],
    ["122018", "Sector 65", "Gurgaon"],
  ] as const) {
    await writeRow("serviceable_pincodes", { pincode, area, city, served: 1 }, {});
  }
  await aPerson({ id: GURGAON_CLIENT, name: "Zoya Kapadia", mobile_e164: "+919660005511" });
  await anAddress(GURGAON_CLIENT);
  await aPerson({ id: DELHI_CLIENT, name: "Dev Malhotra", mobile_e164: "+919660005512" });
  await anAddress(DELHI_CLIENT, { city: "Delhi", locality: "Saket", pincode: "110017" });
  await aCode("code-first", "FIRSTFIT300");
  await aCode("code-diwali", "DIWALI200");
  await aUse("use-1", "code-first", GURGAON_CLIENT, "2026-11-20T05:00:00.000Z");
  await aUse("use-2", "code-diwali", DELHI_CLIENT, "2026-11-18T05:00:00.000Z");
  await aUse("use-3", "code-first", DELHI_CLIENT, "2026-10-12T05:00:00.000Z");
  await aUse("use-gone", "code-diwali", GURGAON_CLIENT, "2026-11-21T05:00:00.000Z", { removed: true });
  await enforce();
  await listStaff("money@maneman.in", ["finance:view:national"]);
});

describe("every use of every discount code", () => {
  it("lists them newest first, a use taken off again left out", async () => {
    const page = await read("money@maneman.in");
    expect(page.uses.map((use) => use.id)).toEqual(["use-1", "use-2", "use-3"]);
    expect(page.uses[0]).toMatchObject({ code: "FIRSTFIT300", client: "Zoya Kapadia" });
    expect(page.next_cursor).toBeNull();
  });

  it("finds them by a client or a code, one code, or some days", async () => {
    expect((await read("money@maneman.in", "?search=dev")).uses.map((use) => use.id)).toEqual(["use-2", "use-3"]);
    expect((await read("money@maneman.in", "?search=diwali")).uses.map((use) => use.id)).toEqual(["use-2"]);
    expect((await read("money@maneman.in", "?code=FIRSTFIT300")).uses.map((use) => use.id)).toEqual(["use-1", "use-3"]);
    const days = "?from=2026-11-18&to=2026-11-19";
    expect((await read("money@maneman.in", days)).uses.map((use) => use.id)).toEqual(["use-2"]);
    expect((await read("money@maneman.in", `${days}&search=zoya`)).uses).toEqual([]);
  });

  it("takes days as India keeps them, an end left out open", async () => {
    // Midnight in India is 18:30 the evening before in UTC.
    await aUse("use-19-last", "code-first", GURGAON_CLIENT, "2026-11-19T18:29:59.999Z");
    await aUse("use-20-first", "code-first", GURGAON_CLIENT, "2026-11-19T18:30:00.000Z");
    const ids = async (query: string) => (await read("money@maneman.in", query)).uses.map((use) => use.id);
    expect(await ids("?from=2026-11-19&to=2026-11-19")).toEqual(["use-19-last"]);
    expect(await ids("?from=2026-11-20")).toEqual(["use-1", "use-20-first"]);
    expect(await ids("?to=2026-11-18")).toEqual(["use-2", "use-3"]);
    expect((await request(opsAs(person("money@maneman.in")), "/api/discount-code-uses?from=2026-11-31")).status).toBe(
      400,
    );
  });

  it("lists only the uses that stand, a booked hold's on the visit it became", async () => {
    await aTechnician({ id: TECHNICIAN });
    const booked = await aVisit({ person_id: GURGAON_CLIENT, type: "first_fit" });
    const cancelled = await aVisit({ person_id: GURGAON_CLIENT, status: "cancelled" });
    const holds = {
      booked: await aHold({
        person_id: GURGAON_CLIENT,
        technician_id: TECHNICIAN,
        state: "booked",
        appointment_id: booked.id,
      }),
      waiting: await aHold({ person_id: GURGAON_CLIENT, technician_id: TECHNICIAN }),
      lapsed: await aHold({
        person_id: GURGAON_CLIENT,
        technician_id: TECHNICIAN,
        expires_at: "2026-09-01T00:00:00.000Z",
      }),
      released: await aHold({ person_id: GURGAON_CLIENT, technician_id: TECHNICIAN, state: "released" }),
    };
    await aUse("use-booked", "code-first", GURGAON_CLIENT, "2026-11-22T05:00:00.000Z", {
      holdId: holds.booked.id,
    });
    await aUse("use-waiting", "code-first", GURGAON_CLIENT, "2026-11-22T04:00:00.000Z", {
      holdId: holds.waiting.id,
    });
    await aUse("use-lapsed", "code-first", GURGAON_CLIENT, "2026-11-22T03:00:00.000Z", {
      holdId: holds.lapsed.id,
    });
    await aUse("use-released", "code-first", GURGAON_CLIENT, "2026-11-22T02:00:00.000Z", {
      holdId: holds.released.id,
    });
    await aUse("use-cancelled", "code-first", GURGAON_CLIENT, "2026-11-22T01:00:00.000Z", {
      appointmentId: cancelled.id,
    });
    const page = await read("money@maneman.in");
    expect(page.uses.map((use) => use.id)).toEqual(["use-booked", "use-waiting", "use-1", "use-2", "use-3"]);
    expect(page.uses.slice(0, 2).map((use) => use.visit)).toEqual(["first_fit", null]);
  });

  it("takes a month as India keeps it, for a console of the build before", async () => {
    await aUse("use-nov-first", "code-first", GURGAON_CLIENT, "2026-10-31T19:00:00.000Z");
    await aUse("use-oct-last", "code-first", GURGAON_CLIENT, "2026-10-31T18:00:00.000Z");
    expect((await read("money@maneman.in", "?month=2026-11")).uses.map((use) => use.id)).toEqual([
      "use-1",
      "use-2",
      "use-nov-first",
    ]);
    expect((await read("money@maneman.in", "?month=2026-10")).uses.map((use) => use.id)).toEqual([
      "use-oct-last",
      "use-3",
    ]);
  });

  it("refuses a month that is not one", async () => {
    for (const month of ["2026-13", "2026-00"]) {
      const answer = await request(opsAs(person("money@maneman.in")), `/api/discount-code-uses?month=${month}`);
      expect(answer.status).toBe(400);
    }
  });

  it("keeps each to its client's city", async () => {
    await listStaff("money.delhi@maneman.in", ["finance:view:city:Delhi"]);
    expect((await read("money.delhi@maneman.in")).uses.map((use) => use.id)).toEqual(["use-2", "use-3"]);
  });

  it("goes a page at a time", async () => {
    for (let n = 0; n < 52; n += 1) {
      await aUse(`use-more-${String(n).padStart(2, "0")}`, "code-first", GURGAON_CLIENT, "2026-11-25T05:00:00.000Z");
    }
    const first = await read("money@maneman.in");
    expect(first.uses).toHaveLength(50);
    expect(first.next_cursor).not.toBeNull();
    const second = await read("money@maneman.in", `?cursor=${encodeURIComponent(first.next_cursor ?? "")}`);
    expect(second.uses).toHaveLength(5);
    expect(new Set([...first.uses, ...second.uses].map((use) => use.id)).size).toBe(55);
  });

  it("keeps what was asked from page to page", async () => {
    for (let n = 0; n < 52; n += 1) {
      await aUse(`use-more-${String(n).padStart(2, "0")}`, "code-first", GURGAON_CLIENT, "2026-11-25T05:00:00.000Z");
    }
    const first = await read("money@maneman.in", "?code=FIRSTFIT300");
    expect(first.uses).toHaveLength(50);
    const cursor = encodeURIComponent(first.next_cursor ?? "");
    const second = await read("money@maneman.in", `?code=FIRSTFIT300&cursor=${cursor}`);
    expect(second.uses.map((use) => use.id)).toEqual(["use-more-01", "use-more-00", "use-1", "use-3"]);
    expect(second.next_cursor).toBeNull();
  });
});
