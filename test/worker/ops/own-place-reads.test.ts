// The reads ruling 18 keeps to the reader's own places (docs/decisions/0337-the-switch.md): a chat is its client's
// city's, a reply needing Act there; a city's Care lists its city's chats alone; Cities and closed days show the
// reader's cities; and Settings lists a reader's own areas' rules and changes those alone.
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
    `INSERT INTO conversations (id, person_id, mobile_e164, state, opened_at, last_message_at, last_inbound_at,
       created_at, updated_at)
     VALUES (?1, ?2, ?3, 'open', ?4, ?4, ?4, ?4, ?4)`,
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

  it("gives a write's kept answer to who made it alone, whoever else sends its key and its words", async () => {
    const note = (as: Awaited<ReturnType<typeof staffAs>>) =>
      request(as, `/api/conversations/${CHAT}/notes`, {
        method: "POST",
        headers: {
          Origin: "https://maneman.test",
          "Content-Type": "application/json",
          "Idempotency-Key": "note-once-7731",
        },
        body: JSON.stringify({ text: "Called back." }),
      });
    const everywhere = await staffAs("care.lead@maneman.in", ["customer_care:act:national"]);
    const city = await staffAs("care.gurgaon@maneman.in", ["customer_care:act:city:Gurgaon"]);
    expect((await note(everywhere)).status).toBe(200);
    const theirs = await note(city);
    expect(theirs.status).not.toBe(200);
    expect(await theirs.json()).toMatchObject({ error: { code: "idempotency_key_reused" } });
    expect((await note(everywhere)).status).toBe(200);
  });

  it("gives a write's kept answer, which holds the thread, only while the chat is still within reach", async () => {
    const care = await staffAs("care.gurgaon@maneman.in", ["customer_care:act:city:Gurgaon"]);
    const note = () =>
      request(care, `/api/conversations/${CHAT}/notes`, {
        method: "POST",
        headers: {
          Origin: "https://maneman.test",
          "Content-Type": "application/json",
          "Idempotency-Key": "note-once-4412",
        },
        body: JSON.stringify({ text: "Called back." }),
      });
    const first = await note();
    expect(first.status).toBe(200);
    const thread = await first.text();
    expect(await (await note()).text()).toBe(thread);
    await env.DB.prepare("UPDATE addresses SET pincode = '110017' WHERE person_id = ?1").bind(CLIENT).run();
    const beyond = await note();
    expect(beyond.status).toBe(404);
    expect(await beyond.text()).not.toContain("Called back.");
    await env.DB.prepare("UPDATE addresses SET pincode = '122018' WHERE person_id = ?1").bind(CLIENT).run();
    expect(await (await note()).text()).toBe(thread);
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

describe("a city's prices and GST registration, only with Money there", () => {
  it("hides them from a city's admin, and shows them once they hold Money there", async () => {
    await env.DB.prepare("UPDATE cities SET state_code = 'DL' WHERE name = 'Delhi'").run();
    await env.DB.prepare(
      `INSERT INTO city_prices (item, tier, city, amount_ex_gst, gst_percent, valid_from)
       VALUES ('consultation', 'standard', 'Delhi', 50000, 18, '2026-01-01')`,
    ).run();
    await env.DB.prepare(
      `INSERT INTO gst_registrations (state_code, gstin, added_by, added_at)
       VALUES ('DL', '07AAAAA0000A1Z5', 'owner@maneman.in', ?1)`,
    )
      .bind(AT)
      .run();
    type Cities = { prices: { city: string }[]; registrations: { state_code: string }[] };
    const admin = await staffAs("admin.only@maneman.in", ["admin:view:city:Delhi"]);
    const without = await (await request(admin, "/api/cities")).json<Cities>();
    expect(without.prices).toEqual([]);
    expect(without.registrations).toEqual([]);
    const paid = await staffAs("admin.money@maneman.in", ["admin:view:city:Delhi", "finance:view:city:Delhi"]);
    const shown = await (await request(paid, "/api/cities")).json<Cities>();
    expect(shown.prices.map((price) => price.city)).toEqual(["Delhi"]);
    expect(shown.registrations.map((each) => each.state_code)).toEqual(["DL"]);
  });
});

describe("the inbox, for a reader in the chat's city", () => {
  it("lists the chat to Care in its client's city", async () => {
    const placed = await env.DB.prepare(
      "SELECT p.city FROM addresses a JOIN serviceable_pincodes p ON p.pincode = a.pincode WHERE a.person_id = ?1",
    )
      .bind(CLIENT)
      .first<{ city: string }>();
    expect(placed?.city).toBe("Gurgaon");
    const care = await staffAs("care.gurgaon@maneman.in", ["customer_care:view:city:Gurgaon"]);
    expect(await (await request(care, "/api/conversations")).text()).toContain(CHAT);
  });
});

describe("Settings while the list is not enforced", () => {
  it("lists every rule to anyone, as nothing is narrowed then", async () => {
    await env.DB.prepare("UPDATE staff_access_mode SET enforced = 0 WHERE id = 1").run();
    const nobody = await staffAs("nobody@maneman.in", []);
    const read = await (await request(nobody, "/api/settings")).json<{ settings: { name: string }[] }>();
    expect(read.settings.map((rule) => rule.name)).toEqual(expect.arrayContaining(["no_show_wait_min", "care_times"]));
  });
});

describe("Settings, by the reader's roles", () => {
  it("lists a reader the rules of their own areas, and changes those alone", async () => {
    await listStaff("care.lead@maneman.in", []);
    await env.DB.prepare(
      `INSERT INTO staff_roles (email, role, geography, place, given_by, given_at)
       VALUES ('care.lead@maneman.in', 'care_manager', 'national', NULL, 'owner@maneman.in', ?1)`,
    )
      .bind(AT)
      .run();
    const lead = opsAs(person("care.lead@maneman.in"));
    const read = await (await request(lead, "/api/settings")).json<{ settings: { name: string }[] }>();
    const names = read.settings.map((rule) => rule.name);
    expect(names.length).toBeGreaterThan(0);
    expect(names).not.toContain("no_show_wait_min");
    expect((await post(lead, "/api/settings/no_show_wait_min", { value: 20 })).status).toBe(403);
  });
});
