// A city switched off in Admin › Cities stops serving every pincode in it, each audited, and cancels its launches
// still to come; switched on again it serves none of them, and the site names it nowhere meanwhile
// (src/domain/clients/city-off.ts, docs/decisions/0327-a-city-switched-off.md). NOW is Monday 21 September 2026.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { aTechnicianInEveryCity } from "../clients.ts";
import { appFor, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { pincode } from "../site/consultations-fixtures.ts";
import { POST } from "./ops-settings-fixtures.ts";

let ops: App;

const send = (method: string, path: string, body?: unknown) =>
  request(ops, path, { method, headers: POST, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

const NOIDA = { name: "Noida", state_code: "UP", state: "Uttar Pradesh", zone: null, served: true, active: true };
const GURGAON = { name: "Gurgaon", state_code: "HR", state: "Haryana", zone: null, served: true, active: true };

const servedIn = async (city: string) =>
  (
    await env.DB.prepare("SELECT pincode FROM serviceable_pincodes WHERE city = ?1 AND served = 1 ORDER BY pincode")
      .bind(city)
      .all<{ pincode: string }>()
  ).results.map((row) => row.pincode);

const cityOf = (name: string) => env.DB.prepare("SELECT served, active FROM cities WHERE name = ?1").bind(name).first();

/** A launch of Noida's 201305 scheduled for Friday, as Areas › Launches writes one. */
async function scheduledLaunch(): Promise<string> {
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO pincode_launches (id, city, go_live_on, state, created_by, created_at)
       VALUES (?1, 'Noida', '2026-09-25', 'scheduled', 'ops@localhost', ?2)`,
    ).bind(id, NOW.toISOString()),
    env.DB.prepare("INSERT INTO pincode_launch_pincodes (launch_id, pincode) VALUES (?1, '201305')").bind(id),
  ]);
  return id;
}

beforeEach(async () => {
  await markDatabase();
  ops = appFor("local", fakeDependencies(), {}, "ops");
  await pincode("122018", "Sector 65", "Gurgaon", true);
  await pincode("201301", "Sector 18", "Noida", true);
  await pincode("201303", "Sector 37", "Noida", true);
  await pincode("201305", "Sector 135", "Noida", false);
});

describe("a city switched off", () => {
  // Switching Noida off in Cities left its pincodes served, and the site still named it.
  it("stops every pincode served there, each audited, and cancels its launches still to come", async () => {
    const launch = await scheduledLaunch();
    const answer = await send("PATCH", "/api/cities/Noida", { ...NOIDA, served: false, active: false });
    expect(answer.status).toBe(200);
    expect(await servedIn("Noida")).toEqual([]);
    expect(await servedIn("Gurgaon")).toEqual(["122018"]);
    const stops = await env.DB.prepare(
      "SELECT subject_id FROM audit_log WHERE action = 'pincode.set' ORDER BY subject_id",
    ).all<{ subject_id: string }>();
    expect(stops.results.map((row) => row.subject_id)).toEqual(["201301", "201303"]);
    const state = await env.DB.prepare("SELECT state FROM pincode_launches WHERE id = ?1").bind(launch).first("state");
    expect(state).toBe("cancelled");
    // Each keeps the day it was launched, as a stop in Areas does: the waitlist's lapse reads it.
    const launched = await env.DB.prepare(
      "SELECT launched_at FROM serviceable_pincodes WHERE pincode = '201301'",
    ).first("launched_at");
    expect(launched).toBe("2026-09-01T18:30:00.000Z");
  });

  // A launch scheduled for a city still off is how ops serve it again; changing its zone cancelled it.
  it("cancels no launch of a city already off when it is changed again", async () => {
    await send("PATCH", "/api/cities/Noida", { ...NOIDA, served: false });
    const launch = await scheduledLaunch();
    expect((await send("PATCH", "/api/cities/Noida", { ...NOIDA, served: false, zone: null })).status).toBe(200);
    const state = await env.DB.prepare("SELECT state FROM pincode_launches WHERE id = ?1").bind(launch).first("state");
    expect(state).toBe("scheduled");
  });

  // A city not offered took bookings for a pincode served there while the site named it nowhere.
  it("is switched on again, served and offered, once a pincode of it is served in Areas", async () => {
    await aTechnicianInEveryCity();
    await send("PATCH", "/api/cities/Noida", { ...NOIDA, active: false });
    const served = await send("POST", "/api/service-area", {
      changes: [{ pincode: "201305", served: true, launch_on: null }],
    });
    expect(served.status).toBe(200);
    expect(await cityOf("Noida")).toEqual({ served: 1, active: 1 });
  });

  it("is switched on again, served and offered, once a pincode of it is marked live from the waitlist", async () => {
    await aTechnicianInEveryCity();
    await send("PATCH", "/api/cities/Noida", { ...NOIDA, served: false });
    const live = await send("POST", "/api/pincodes/201305/launch", { confirm: true });
    expect(live.status).toBe(200);
    expect(await servedIn("Noida")).toEqual(["201305"]);
    expect(await cityOf("Noida")).toEqual({ served: 1, active: 1 });
  });

  it("is named as switched off to Areas and the waitlist, which say serving there switches it on", async () => {
    await send("PATCH", "/api/cities/Noida", { ...NOIDA, active: false });
    const area = await (await request(ops, "/api/service-area")).json<{ off_cities: string[] }>();
    expect(area.off_cities).toContain("Noida");
    expect(area.off_cities).not.toContain("Gurgaon");
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO people (id, created_at, mobile_e164, name) VALUES ('p1', ?1, '+919810000001', 'Rohit Malhotra')",
      ).bind(NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO waitlist_entries (id, pincode, person_id, contact_consent_at, launch_alert, created_at)
         VALUES ('w1', '201305', 'p1', ?1, 0, ?1)`,
      ).bind(NOW.toISOString()),
    ]);
    const waiting = await (
      await request(ops, "/api/waitlist")
    ).json<{
      areas: { pincode: string; city_off: boolean }[];
    }>();
    expect(waiting.areas.find((each) => each.pincode === "201305")?.city_off).toBe(true);
  });

  it("is off whichever switch is off: not served, or not offered", async () => {
    expect((await send("PATCH", "/api/cities/Noida", { ...NOIDA, active: false })).status).toBe(200);
    expect(await servedIn("Noida")).toEqual([]);
  });

  it("serves none of them when switched on again: ops serve them in Areas", async () => {
    await send("PATCH", "/api/cities/Noida", { ...NOIDA, served: false });
    expect((await send("PATCH", "/api/cities/Noida", NOIDA)).status).toBe(200);
    expect(await servedIn("Noida")).toEqual([]);
  });

  it("is refused, with nothing written, where it holds every pincode served", async () => {
    await send("PATCH", "/api/cities/Noida", { ...NOIDA, served: false });
    const refused = await send("PATCH", "/api/cities/Gurgaon", { ...GURGAON, active: false });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: { code: "no_service_area" } });
    expect(await servedIn("Gurgaon")).toEqual(["122018"]);
    const city = await env.DB.prepare("SELECT active FROM cities WHERE name = 'Gurgaon'").first("active");
    expect(city).toBe(1);
  });

  it("is named nowhere on the site, whatever its pincodes say", async () => {
    // As a city switched off before its pincodes were: Mumbai's stayed served.
    await pincode("400050", "Bandra", "Mumbai", true);
    await env.DB.prepare("UPDATE cities SET served = 0 WHERE name = 'Mumbai'").run();
    const answer = await (
      await request(appFor(), "/api/served-cities")
    ).json<{
      cities: string[];
      areas: Record<string, string[]>;
    }>();
    expect(answer.cities).toEqual(["Gurgaon", "Noida"]);
    expect(answer.areas).not.toHaveProperty("Mumbai");
  });
});
