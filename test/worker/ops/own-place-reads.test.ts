// The reads ruling 18 keeps to the reader's own places (docs/decisions/0337-the-switch.md): a chat is its client's
// city's, a reply needing Act there; a city's Care lists its city's chats alone; Cities and closed days show the
// reader's cities; and, once roles decide, Settings lists a reader's own areas' rules and changes those alone.
// Every name, number and ID is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { aPerson, anAddress } from "../fixtures/index.ts";
import { AT, writeRow } from "../fixtures/rows.ts";
import { captureLogs, markDatabase, request } from "../helpers.ts";
import { enforce, listStaff, opsAs, person, post } from "./staff-fixtures.ts";

const CLIENT = "11111111-1111-4111-8111-111111114412";
const CHAT = "22222222-2222-4222-8222-222222224412";
const STRANGER = "33333333-3333-4333-8333-333333334412";

async function aChat(id: string, personId: string | null, mobile: string): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO conversations (id, person_id, mobile_e164, state, opened_at, last_message_at, created_at, updated_at)
     VALUES (?1, ?2, ?3, 'open', ?4, ?4, ?4, ?4)`,
  )
    .bind(id, personId, mobile, AT)
    .run();
}

const staffAs = async (email: string, grants: readonly `${string}:${string}:${string}`[]) => {
  await listStaff(email, grants);
  return opsAs(person(email));
};

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  for (const [pincode, area, city] of [
    ["110017", "Saket", "Delhi"],
    ["122018", "Sector 65", "Gurgaon"],
  ] as const) {
    await writeRow("serviceable_pincodes", { pincode, area, city, served: 1 }, {});
  }
  await aPerson({ id: CLIENT, name: "Zoya Kapadia", mobile_e164: "+919660004412" });
  await anAddress(CLIENT);
  await aChat(CHAT, CLIENT, "+919660004412");
  await aChat(STRANGER, null, "+919660009999");
  await enforce();
});

describe("a chat, kept to its client's city", () => {
  it("is read with View where it is, and answered only with Act there; a stranger's only from everywhere", async () => {
    const care = await staffAs("care.delhi@maneman.in", [
      "customer_care:view:national",
      "customer_care:act:city:Delhi",
    ]);
    expect((await request(care, `/api/conversations/${CHAT}`)).status).toBe(200);
    expect((await post(care, `/api/conversations/${CHAT}/notes`, { text: "Called back." })).status).toBe(404);
    expect((await post(care, `/api/conversations/${STRANGER}/notes`, { text: "Who is this?" })).status).toBe(404);
  });

  it("lists to a city's Care its city's chats alone", async () => {
    const care = await staffAs("care.only@maneman.in", ["customer_care:view:city:Delhi"]);
    const body = await (await request(care, "/api/conversations")).text();
    expect(body).not.toContain(CHAT);
    expect(body).not.toContain(STRANGER);
  });
});

describe("Cities and closed days, kept to the reader's cities", () => {
  it("shows a city's admin their city alone, and its closed days with the national ones", async () => {
    await env.DB.prepare("INSERT INTO visit_blackouts (date, reason) VALUES ('2026-12-25', 'Christmas')").run();
    await env.DB.prepare(
      "INSERT INTO city_blackouts (date, city, reason) VALUES ('2026-12-26', 'Gurgaon', 'Gurgaon marathon')",
    ).run();
    const admin = await staffAs("admin.delhi@maneman.in", ["admin:view:city:Delhi"]);
    const cities = await (
      await request(admin, "/api/cities")
    ).json<{ cities: { name: string }[]; prices: unknown[] }>();
    expect(cities.cities.map((city) => city.name)).toEqual(["Delhi"]);
    expect(cities.prices).toEqual([]);
    const closed = await (await request(admin, "/api/blackouts")).text();
    expect(closed).toContain("Christmas");
    expect(closed).not.toContain("Gurgaon marathon");
  });
});

describe("Settings, once roles decide", () => {
  it("lists a reader the rules of their own areas, and changes those alone", async () => {
    await listStaff("care.lead@maneman.in", []);
    await env.DB.prepare(
      `INSERT INTO staff_roles (email, role, geography, place, given_by, given_at)
       VALUES ('care.lead@maneman.in', 'care_manager', 'national', NULL, 'owner@maneman.in', ?1)`,
    )
      .bind(AT)
      .run();
    await env.DB.prepare("UPDATE staff_access_mode SET model = 'roles' WHERE id = 1").run();
    const lead = opsAs(person("care.lead@maneman.in"));
    const read = await (await request(lead, "/api/settings")).json<{ settings: { name: string }[] }>();
    const names = read.settings.map((rule) => rule.name);
    expect(names.length).toBeGreaterThan(0);
    expect(names).not.toContain("no_show_wait_min");
    expect((await post(lead, "/api/settings/no_show_wait_min", { value: 20 })).status).toBe(403);
  });
});
