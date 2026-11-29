// Discount codes' Every use (src/routes/ops/discount-code-uses.ts, docs/decisions/0338-every-use.md): every use of every
// code, newest first; found by a client or a code, one code, or a month; a page at a time; a use taken off again left
// out; and each kept to its client's city. Every name, number and ID is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { aPerson, anAddress, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { captureLogs, markDatabase, request } from "../helpers.ts";
import { enforce, listStaff, opsAs, person } from "./staff-fixtures.ts";

const GURGAON_CLIENT = "11111111-1111-4111-8111-111111115511";
const DELHI_CLIENT = "22222222-2222-4222-8222-222222225511";

type Page = { uses: { id: string; code: string; client: string | null; at: string }[]; next_cursor: string | null };

async function aCode(id: string, code: string): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO discount_codes (id, code, kind, value, covers_first_fit, covers_service, covers_replacement,
       once_per_client, created_by, created_at)
     VALUES (?1, ?2, 'amount', 30000, 1, 1, 0, 0, 'ops@localhost', '2026-10-01T00:00:00.000Z')`,
  )
    .bind(id, code)
    .run();
}

/** A use on a visit of its own, as each use stands on a booking or a visit. */
async function aUse(id: string, codeId: string, personId: string, at: string, removed = false): Promise<void> {
  const visit = await aVisit({ person_id: personId });
  await env.DB.prepare(
    `INSERT INTO discount_code_uses (id, code_id, person_id, appointment_id, given_by, given_by_id, amount_off,
       created_at, removed_at, removed_by, removed_by_id)
     VALUES (?1, ?2, ?3, ?4, 'client', ?3, 30000, ?5, ?6, ?7, ?8)`,
  )
    .bind(
      id,
      codeId,
      personId,
      visit.id,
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
  await aUse("use-gone", "code-diwali", GURGAON_CLIENT, "2026-11-21T05:00:00.000Z", true);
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

  it("finds them by a client or a code, one code, or a month", async () => {
    expect((await read("money@maneman.in", "?search=dev")).uses.map((use) => use.id)).toEqual(["use-2", "use-3"]);
    expect((await read("money@maneman.in", "?search=diwali")).uses.map((use) => use.id)).toEqual(["use-2"]);
    expect((await read("money@maneman.in", "?code=FIRSTFIT300")).uses.map((use) => use.id)).toEqual(["use-1", "use-3"]);
    expect((await read("money@maneman.in", "?month=2026-10")).uses.map((use) => use.id)).toEqual(["use-3"]);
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
});
