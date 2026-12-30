// The address a visit booked from the console goes to (src/domain/booking/visit-address.ts): both calls ask for a whole
// one, in a pincode we come to, as the client app does (docs/decisions/0079-an-address-before-a-slot.md). NOW is Monday
// 21 September 2026, 12 noon in India. Every name, number and address is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { aGenericFirstFit, aPackage } from "../fixtures/index.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, request } from "../helpers.ts";
import { bindings, holdsCount, IMRAN, NATURAL, ROHIT, rohit, technician, WEDNESDAY } from "./ops-visits-fixtures.ts";
import { enforce, holdRole, listStaff, opsAs, person } from "./staff-fixtures.ts";

const PINCODE = "122018";
const ops = () => appFor("local", fakeDependencies(), {}, "ops");

interface Offered {
  readonly address: Record<string, unknown> | null;
  readonly address_pincode: string | null;
  readonly address_refusal: string | null;
  readonly days: { readonly date: string; readonly starts: readonly unknown[] }[];
}

const look = async (query: string, app = ops()) => {
  const answer = await request(app, `/api/visits/availability?client=${ROHIT}&${query}`);
  expect(answer.status).toBe(200);
  return answer.json<Offered>();
};

const post = (path: string, body: object, app = ops()) =>
  request(
    app,
    path,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://maneman.test" },
      body: JSON.stringify(body),
    },
    bindings(),
  );

const book = (kind: string, more: object = {}) =>
  post("/api/visits", { client: ROHIT, kind, date: WEDNESDAY, window: "morning", ...more });

/** The console as a member of staff holding built-in roles, "care_agent" or "care_agent@city:Delhi", the list enforced. */
async function holding(email: string, roles: readonly string[]) {
  await listStaff(email, []);
  for (const each of roles) {
    const [role = "", where] = each.split("@");
    await holdRole(email, role, where);
  }
  await enforce();
  return opsAs(person(email));
}

/** The booking refused with `code`, and no hold of any state written. */
async function refusedWith(answer: Response, status: number, code: string) {
  expect(answer.status).toBe(status);
  expect(await answer.json()).toMatchObject({ error: { code } });
  expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM slot_holds").first()).toEqual({ n: 0 });
}

const noAddress = () => env.DB.prepare("DELETE FROM addresses WHERE person_id = ?1").bind(ROHIT).run();
const leftAs = (part: string, value: string) =>
  env.DB.prepare(`UPDATE addresses SET ${part} = ?2 WHERE person_id = ?1`).bind(ROHIT, value).run();
const notServed = () =>
  env.DB.prepare("UPDATE serviceable_pincodes SET served = 0 WHERE pincode = ?1").bind(PINCODE).run();
const paused = () =>
  env.DB.prepare("UPDATE serviceable_pincodes SET paused_until = '2026-12-01' WHERE pincode = ?1").bind(PINCODE).run();

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await aGenericFirstFit();
  await technician(IMRAN, "Imran Qureshi", "IQ");
});

describe("a visit booked from the console, by its client's address", () => {
  it("asks for one where the client has none, works out no days, and holds nothing", async () => {
    await rohit("fitted");
    await noAddress();
    expect(await look("kind=service")).toMatchObject({ address: null, address_refusal: "address_required", days: [] });
    await refusedWith(await book("service"), 409, "address_required");
  });

  it.each([
    ["line1", ""],
    ["locality", ""],
    ["city", " "],
    ["pincode", "12201x"],
  ])("asks for one whose %s is %j, giving what is saved", async (part, value) => {
    await rohit("fitted");
    await leftAs(part, value);
    const offered = await look("kind=service");
    expect(offered).toMatchObject({ address_refusal: "address_required", days: [] });
    const saved = { line1: "House 4417, Tower C", locality: "Sector 65", city: "Gurgaon", pincode: PINCODE };
    expect(offered.address).toMatchObject({ ...saved, [part]: value });
    await refusedWith(await book("service"), 409, "address_required");
  });

  it.each(["consultation", "service"])("does not come to a pincode we do not serve for a %s", async (kind) => {
    await rohit(kind === "service" ? "fitted" : "new");
    await notServed();
    const offered = await look(`kind=${kind}`);
    expect(offered).toMatchObject({ address: { pincode: PINCODE }, address_refusal: "not_served", days: [] });
    await refusedWith(await book(kind), 422, "not_served");
  });

  it("does not come to a pincode we do not hold", async () => {
    await rohit("fitted");
    await env.DB.prepare("UPDATE addresses SET pincode = '999999' WHERE person_id = ?1").bind(ROHIT).run();
    expect(await look("kind=service")).toMatchObject({ address_refusal: "not_served", days: [] });
    await refusedWith(await book("service"), 422, "not_served");
  });

  it("takes no demo, alone or with its fit, at a paused pincode", async () => {
    await rohit();
    await aPackage({ code: NATURAL.tier, name: NATURAL.name, firstFit: NATURAL.amount, validFrom: "2026-09-01" });
    await paused();
    expect(await look("kind=consultation")).toMatchObject({ address_refusal: "not_served", days: [] });
    expect(await look("kind=first_fit&one_visit=true")).toMatchObject({ address_refusal: "not_served", days: [] });
    await refusedWith(await book("consultation"), 422, "not_served");
    await refusedWith(await book("first_fit", { one_visit: true, tier: NATURAL.tier }), 422, "not_served");
  });

  it("books a client's service visit at a paused pincode", async () => {
    await rohit("fitted");
    await paused();
    const offered = await look("kind=service");
    expect(offered.address_refusal).toBeNull();
    expect(offered.days.some((day) => day.starts.length > 0)).toBe(true);
    expect((await book("service")).status).toBe(201);
  });

  it("offers the fortnight at a whole address we come to, a day with nobody free among it", async () => {
    await rohit("fitted");
    const offered = await look("kind=service");
    expect(offered).toMatchObject({ address: { pincode: PINCODE, given_to_ops: null }, address_refusal: null });
    expect(offered.days).toHaveLength(14);

    // Nobody works: the days are still given, none with a start, which the console draws as full.
    await env.DB.prepare("UPDATE technicians SET active = 0").run();
    const full = await look("kind=service");
    expect(full.address_refusal).toBeNull();
    expect(full.days.map((day) => day.starts.length)).toEqual(Array.from({ length: 14 }, () => 0));
    await refusedWith(await book("service"), 409, "taken");
  });

  it("says a day cannot be booked before it asks for an address", async () => {
    await rohit("fitted");
    await noAddress();
    await refusedWith(await book("service", { date: "2026-09-21", window: "evening" }), 422, "not_bookable");
  });

  it("gives the pincode alone to one who may not open the client: never the flat, the gate code or who saved it", async () => {
    await rohit("fitted");
    await env.DB.prepare(
      "UPDATE addresses SET flat = 'Flat 1203', access_notes = 'Gate code 4417' WHERE person_id = ?1",
    )
      .bind(ROHIT)
      .run();
    const stores = await look("kind=service", await holding("stores@maneman.test", ["supply_chain"]));
    expect(stores).toMatchObject({ address: null, address_pincode: PINCODE, address_refusal: null });
    expect(JSON.stringify(stores)).not.toMatch(/Flat 1203|4417/);
    const care = await look("kind=service", await holding("care@maneman.test", ["care_agent"]));
    expect(care).toMatchObject({ address: { flat: "Flat 1203", access_notes: "Gate code 4417" } });
  });

  it("gives the pincode alone to one who opens clients only in another city", async () => {
    await rohit("fitted");
    const elsewhere = await holding("stores@maneman.test", ["supply_chain", "care_agent@city:Delhi"]);
    expect(await look("kind=service", elsewhere)).toMatchObject({ address: null, address_pincode: PINCODE });
  });

  it.each([
    ["a lead's address", "new" as const, "consultation", { address: { pincode: PINCODE } }],
    ["the pincode alone of one fitted", "fitted" as const, "service", { address: null, address_pincode: PINCODE }],
  ])("gives Growth alone, who see the board everywhere, %s", async (_what, stage, kind, seen) => {
    await rohit(stage);
    await listStaff("growth@maneman.test", ["growth:act:national", "operations:view:national"]);
    await enforce();
    const growth = opsAs(person("growth@maneman.test"));
    expect(await look(`kind=${kind}`, growth)).toMatchObject(seen);
  });

  it("lets a member of Growth save a lead's address and then book their demo", async () => {
    await rohit();
    await noAddress();
    await listStaff("growth@maneman.test", ["growth:act:national"]);
    await enforce();
    const growth = opsAs(person("growth@maneman.test"));
    expect(await look("kind=consultation", growth)).toMatchObject({ address_refusal: "address_required" });

    const given = { line1: "Sunrise Greens", line2: null, locality: "Sector 65", city: "Gurgaon", pincode: PINCODE };
    const parts = { access_notes: null, building: "Sunrise Greens", flat: "Flat 1203", floor: null, tower: null };
    const saved = { ...given, ...parts, landmark: null, place_id: null, session_token: "s-1" };
    expect((await post(`/api/clients/${ROHIT}/address`, saved, growth)).status).toBe(200);

    const offered = await look("kind=consultation", growth);
    expect(offered).toMatchObject({ address: { line1: "Sunrise Greens" }, address_refusal: null });
    const demo = { client: ROHIT, kind: "consultation", date: WEDNESDAY, window: "morning" };
    expect((await post("/api/visits", demo, growth)).status).toBe(201);
    expect(await holdsCount()).toBe(0);
  });
});
