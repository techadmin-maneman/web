// The console's list of clients (GET /api/clients): everyone fitted in the caller's cities, the soonest next visit first,
// each at their stage, narrowed to a view and to a city, a page at a time (docs/decisions/0307-the-people-rulings.md).
// NOW is Monday 21 September 2026, 12 noon in India. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { CLIENTS_PER_PAGE } from "../../../src/domain/clients/client-list.ts";
import { READ_CAP } from "../../../src/domain/ops/tasks.ts";
import type { App } from "../../../src/http/context.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request, savedAddress } from "../helpers.ts";
import { person } from "./ops-clients-fixtures.ts";
import { aHold, anAddress, aPackage, aPayment, aPerson, aRefund, aTechnician, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { enforce, listStaff, opsAs, person as staffPerson } from "./staff-fixtures.ts";

const ROHIT = "11111111-1111-4111-8111-111111111111";
const VIKRAM = "11111111-1111-4111-8111-111111111112";
const KABIR = "11111111-1111-4111-8111-111111111113";
const ANIL = "11111111-1111-4111-8111-111111111114";
const ARJUN = "11111111-1111-4111-8111-111111111115";
const NEHA = "11111111-1111-4111-8111-111111111116";

let ops: App;

interface Listed {
  clients: { id: string; name: string; stage: string; city: string | null; next_visit: string | null }[];
  next_cursor: string | null;
  cities: string[];
}

const list = async (query = "", as: App = ops): Promise<Listed> =>
  (await request(as, `/api/clients${query}`)).json<Listed>();
const names = async (query = "", as: App = ops) => (await list(query, as)).clients.map((client) => client.name);
/** The clients the caller's board names, by name, in the list's order. */
async function onTheBoard(): Promise<string[]> {
  const board = await (
    await request(ops, "/api/tasks")
  ).json<{ groups: { tasks: { person: { id: string } | null }[] }[] }>();
  const ids = new Set(board.groups.flatMap((group) => group.tasks.flatMap((task) => task.person?.id ?? [])));
  return (await list()).clients.filter((client) => ids.has(client.id)).map((client) => client.name);
}

const counted = async (query: string) =>
  (await (await request(ops, `/api/clients${query}`)).json<{ counts: unknown }>()).counts;

async function visit(
  personId: string,
  type: string,
  status: string,
  start: string,
  pincode: string | null = "122018",
): Promise<void> {
  const id = crypto.randomUUID();
  const end = new Date(Date.parse(start) + 60 * 60_000).toISOString();
  await env.DB.prepare(
    `INSERT INTO appointments (id, fsm_id, person_id, type, status, window_start, window_end, service_pincode, synced_at)
     VALUES (?1, ?1, ?2, ?3, ?4, ?5, ?6, ?8, ?7)`,
  )
    .bind(id, personId, type, status, start, end, NOW.toISOString(), pincode)
    .run();
}

/** A task written by hand for a department, about the client given. */
const staffTask = (department: string, personId: string) =>
  env.DB.prepare(
    `INSERT INTO staff_tasks (id, department, what, person_id, due_at, created_by, created_at)
     VALUES (?1, ?2, 'Call back', ?3, ?4, 'priya@maneman.in', ?4)`,
  )
    .bind(crypto.randomUUID(), department, personId, NOW.toISOString())
    .run();

/** Rohit's first fit moved to the day given. */
const fittedOn = (start: string) =>
  env.DB.prepare("UPDATE appointments SET window_start = ?2 WHERE person_id = ?1 AND type = 'first_fit'")
    .bind(ROHIT, start)
    .run();

beforeEach(async () => {
  captureLogs();
  ops = appFor("local", fakeDependencies(), {}, "ops");
  await markDatabase();
  // Rohit: fitted on 20 August, within their 30 days and the week's grace, their next service on the 30th. Vikram: fitted
  // in March, a service on the 24th. Kabir: fitted on the 10th, nothing booked. Anil: fitted in March, nothing booked,
  // and nowhere known. Arjun: fitted in March, nothing booked. Neha: a demo done and a first fit booked, so a lead.
  for (const [id, name, mobile] of [
    [ROHIT, "Rohit Malhotra", "+919810000001"],
    [VIKRAM, "Vikram Sethi", "+919810000002"],
    [KABIR, "Kabir Suri", "+919810000003"],
    [ANIL, "Anil Kapoor", "+919810000004"],
    [ARJUN, "Arjun Shah", "+919810000005"],
    [NEHA, "Neha Rao", "+919810000006"],
  ] as const) {
    await person(id, name, mobile);
  }
  for (const id of [ROHIT, VIKRAM, KABIR, ARJUN, NEHA]) await savedAddress(id);
  await aPackage({ code: "natural", name: "Natural hair patch", firstFit: 3_000_000, everyDays: 30 });
  await env.DB.prepare("UPDATE people SET package = 'natural' WHERE id IN (?1, ?2)").bind(ROHIT, ARJUN).run();
  await visit(ROHIT, "first_fit", "completed", "2026-08-20T04:30:00.000Z");
  await visit(ROHIT, "service", "scheduled", "2026-09-30T04:30:00.000Z");
  await visit(VIKRAM, "first_fit", "completed", "2026-03-03T04:30:00.000Z");
  await visit(VIKRAM, "service", "scheduled", "2026-09-24T04:30:00.000Z");
  await visit(KABIR, "first_fit", "completed", "2026-09-10T04:30:00.000Z");
  await visit(ANIL, "first_fit", "completed", "2026-03-04T04:30:00.000Z", null);
  await visit(ARJUN, "first_fit", "completed", "2026-03-02T04:30:00.000Z");
  await visit(NEHA, "consultation", "completed", "2026-09-12T04:30:00.000Z");
  await visit(NEHA, "first_fit", "scheduled", "2026-09-22T04:30:00.000Z");
  await env.DB.prepare("INSERT OR IGNORE INTO cities (name, served, active, sort) VALUES ('Gurgaon', 1, 1, 1)").run();
});

describe("GET /api/clients", () => {
  it("lists the soonest next visit first, then those with none, each with their stage and their city", async () => {
    const page = await list();
    expect(page.clients.map(({ name, stage, city }) => ({ name, stage, city }))).toEqual([
      { name: "Vikram Sethi", stage: "fitted", city: "Gurgaon" },
      { name: "Rohit Malhotra", stage: "active", city: "Gurgaon" },
      { name: "Kabir Suri", stage: "active", city: "Gurgaon" },
      { name: "Anil Kapoor", stage: "fitted", city: null },
      { name: "Arjun Shah", stage: "fitted", city: "Gurgaon" },
    ]);
    expect(page.clients[0]?.next_visit).toBe("2026-09-24T04:30:00.000Z");
    expect(page.next_cursor).toBeNull();
    expect(page.cities).toContain("Gurgaon");
  });

  // Clients could not be narrowed to Mumbai, whose pincodes were served though the city was not marked so.
  it("offers every city with a pincode served, whatever the city is marked", async () => {
    await env.DB.prepare("UPDATE cities SET served = 0 WHERE name = 'Mumbai'").run();
    await env.DB.prepare(
      "INSERT INTO serviceable_pincodes (pincode, area, city, served) VALUES ('400050', 'Bandra West', 'Mumbai', 1)",
    ).run();
    expect((await list()).cities).toContain("Mumbai");
  });

  it("narrows to a view, and to a city", async () => {
    expect(await names("?view=booked")).toEqual(["Vikram Sethi", "Rohit Malhotra"]);
    expect(await names("?view=nothing_booked&city=Gurgaon")).toEqual(["Kabir Suri", "Arjun Shah"]);
  });

  it("narrows by how they found us, their package, Care person, last visit and the day they joined, all together", async () => {
    await writeRow(
      "person_attribution",
      { person_id: KABIR, updated_at: NOW.toISOString() },
      { attributed_channel: "meta_ads" },
    );
    await env.DB.prepare("INSERT INTO care_owners (person_id, email, since, assigned_by) VALUES (?1, ?2, ?3, 'system')")
      .bind(ROHIT, "asha@maneman.test", NOW.toISOString())
      .run();
    await env.DB.prepare("UPDATE people SET created_at = '2026-09-01T20:00:00.000Z' WHERE id = ?1").bind(ANIL).run();
    expect(await names("?source=meta_ads")).toEqual(["Kabir Suri"]);
    expect(await names("?source=direct")).not.toContain("Kabir Suri");
    expect(await names("?package=natural")).toEqual(["Rohit Malhotra", "Arjun Shah"]);
    expect(await names("?care_person=asha%40maneman.test")).toEqual(["Rohit Malhotra"]);
    // Kabir's was on 10 September, Rohit's on 20 August, the others' in March.
    expect(await names("?last_visit=within_30")).toEqual(["Kabir Suri"]);
    expect(await names("?last_visit=within_90")).toEqual(["Rohit Malhotra"]);
    expect(await names("?last_visit=over_90")).toEqual(["Vikram Sethi", "Anil Kapoor", "Arjun Shah"]);
    // 1 September at 8 in the evening UTC is the 2nd in India.
    expect(await names("?joined_from=2026-09-02&joined_to=2026-09-02")).toEqual(["Anil Kapoor"]);
    expect(await names("?joined_from=2026-09-01&joined_to=2026-09-01")).toEqual([]);
    expect(await names("?package=natural&last_visit=over_90")).toEqual(["Arjun Shah"]);
    // The views count what is left.
    expect(await counted("?package=natural")).toMatchObject({ all: 2, booked: 1, nothing_booked: 1 });
    expect((await request(ops, "/api/clients?last_visit=yesterday")).status).toBe(400);
    const offered = await (await request(ops, "/api/clients")).json<{ packages: unknown; care_people: unknown }>();
    expect(offered).toMatchObject({
      packages: [{ code: "natural", name: "Natural hair patch" }],
      care_people: ["asha@maneman.test"],
    });
  });

  it("offers no package that only a lead has", async () => {
    await aPackage({ code: "leads_own", firstFit: 3000000, name: "Nobody fitted yet" });
    await aPerson({ name: "Dev Lead", package: "leads_own" });
    const { packages } = await (await request(ops, "/api/clients")).json<{ packages: { code: string }[] }>();
    expect(packages.map(({ code }) => code)).not.toContain("leads_own");
  });

  it("narrows to those a campaign link brought, by a visit or a chat, and offers only links that brought one", async () => {
    const link = (id: string, name: string, code: string) =>
      writeRow(
        "campaign_links",
        {},
        {
          id,
          kind: "offer",
          slug: code.toLowerCase(),
          code,
          name,
          utm_source: "meta",
          utm_medium: "paid_social",
          utm_campaign: code.toLowerCase(),
          created_by: "growth@maneman.test",
          created_at: NOW.toISOString(),
        },
      );
    const touch = (id: string, linkId: string, personId: string | null, via: "site" | "whatsapp") =>
      writeRow(
        "touches",
        {},
        {
          id,
          at: NOW.toISOString(),
          via,
          channel: "meta_ads",
          campaign_signal: 1,
          link_id: linkId,
          person_id: personId,
        },
      );
    const DIWALI = "6f1d6a3e-2b7c-4c1e-9d55-0b8f1f3a7c21";
    const QUIET = "6f1d6a3e-2b7c-4c1e-9d55-0b8f1f3a7c22";
    await link(DIWALI, "Diwali offer", "DIWALI");
    await link(QUIET, "Nobody yet", "QUIET");
    await touch("t1", DIWALI, KABIR, "site");
    await touch("t2", DIWALI, KABIR, "whatsapp");
    await touch("t3", DIWALI, ARJUN, "whatsapp");
    // A visitor the link brought whom we do not know yet is nobody on the list, and a lead is on another.
    await touch("t4", QUIET, null, "site");
    await touch("t5", QUIET, (await aPerson({ name: "Dev Lead" })).id ?? "", "site");

    expect(await names(`?link=${DIWALI}`)).toEqual(["Kabir Suri", "Arjun Shah"]);
    expect(await names(`?link=${QUIET}`)).toEqual([]);
    expect(await names(`?link=${DIWALI}&package=natural`)).toEqual(["Arjun Shah"]);
    expect(await counted(`?link=${DIWALI}`)).toMatchObject({ all: 2 });
    expect((await request(ops, "/api/clients?link=diwali")).status).toBe(400);
    const offered = await (await request(ops, "/api/clients")).json<{ links: unknown }>();
    expect(offered.links).toEqual([{ id: DIWALI, name: "Diwali offer" }]);
    // A link is offered only to staff who reach someone it brought: everyone it brought is in Gurgaon.
    await enforce();
    const linksFor = async (email: string, city: string) => {
      await listStaff(email, [`clients_care:view:city:${city}`]);
      return (await (await request(opsAs(staffPerson(email)), "/api/clients")).json<{ links: unknown }>()).links;
    };
    expect(await linksFor("care.delhi@maneman.in", "Delhi")).toEqual([]);
    expect(await linksFor("care.gurgaon@maneman.in", "Gurgaon")).toEqual([{ id: DIWALI, name: "Diwali offer" }]);
  });

  // 30 days and the week's grace after 14 August end on 20 September, so a fit on the 14th is fitted again today,
  // and one on the 15th still active.
  it("holds a fitted client active until their cadence and its grace run out, and fitted after", async () => {
    const rohit = async () => (await list()).clients.find((client) => client.id === ROHIT)?.stage;
    await fittedOn("2026-08-14T04:30:00.000Z");
    expect(await rohit()).toBe("fitted");
    await fittedOn("2026-08-15T04:30:00.000Z");
    expect(await rohit()).toBe("active");
  });

  it("lists those a task on the caller's board waits on, and counts them", async () => {
    await staffTask("customer_care", KABIR);
    const waited = await onTheBoard();
    expect(waited).toContain("Kabir Suri");
    expect(await names("?view=needs")).toEqual(waited);
    expect(await counted("")).toMatchObject({ all: 5, needs: waited.length });
  });

  // Needs something reads the caller's own board: a task in a department they may not see names nobody to them.
  it("lists only those a task the caller may see waits on", async () => {
    await staffTask("finance", KABIR);
    await enforce();
    await listStaff("farah.khan@maneman.in", ["customer_care:view:national"]);
    await listStaff("dev.malik@maneman.in", ["customer_care:view:national", "finance:view:national"]);
    expect(await names("?view=needs", opsAs(staffPerson("farah.khan@maneman.in")))).not.toContain("Kabir Suri");
    expect(await names("?view=needs", opsAs(staffPerson("dev.malik@maneman.in")))).toContain("Kabir Suri");
  });

  it("leaves out the count of those a task waits on where the board was read only in part", async () => {
    await env.DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < ?2)
       INSERT INTO grievances (id, person_id, text, state, created_at)
       SELECT printf('55555555-5555-4555-8555-%012d', i), ?1, 'Words', 'open',
              strftime('%Y-%m-%dT%H:%M:%fZ', '2026-09-01T06:00:00.000Z', '+' || i || ' minutes')
         FROM n`,
    )
      .bind(KABIR, READ_CAP)
      .run();
    expect(await counted("")).toMatchObject({ all: 5, needs: null });
  });

  // The pincode told on Add a client places a client until anything else does (docs/decisions/0307-the-people-rulings.md).
  it("places a client by the pincode told on Add a client, until an address says another city", async () => {
    await env.DB.prepare("UPDATE people SET pincode = '122018' WHERE id = ?1").bind(ANIL).run();
    expect(await names("?city=Gurgaon")).toContain("Anil Kapoor");
    await env.DB.prepare(
      "INSERT INTO serviceable_pincodes (pincode, area, city, served) VALUES ('400050', 'Bandra West', 'Mumbai', 1)",
    ).run();
    await anAddress(ANIL, { pincode: "400050" });
    expect(await names("?city=Gurgaon")).not.toContain("Anil Kapoor");
    expect(await names("?city=Mumbai")).toEqual(["Anil Kapoor"]);
  });

  it("gives each one's package by name and what they have paid, less refunds, as their page does", async () => {
    const kept = crypto.randomUUID();
    await aPayment({ id: kept, person_id: ROHIT, amount: 236_000 });
    await aPayment({ person_id: ROHIT, amount: 50_000, status: "failed" });
    await aRefund({ payment_id: kept, amount: 6_000 });
    // One that failed gave nothing back.
    await aRefund({ payment_id: kept, amount: 9_000, status: "failed" });
    const rows = (
      await (
        await request(ops, "/api/clients")
      ).json<{
        clients: { name: string; package: string | null; paid: number }[];
      }>()
    ).clients;
    expect(rows.find((row) => row.name === "Rohit Malhotra")).toMatchObject({
      package: "Natural hair patch",
      paid: 230_000,
    });
    expect(rows.find((row) => row.name === "Kabir Suri")).toMatchObject({ package: null, paid: 0 });
  });

  it("counts each view on the first page, in the city asked for, and not on the pages after", async () => {
    const needs = (await onTheBoard()).length;
    expect(await counted("")).toEqual({ all: 5, booked: 2, nothing_booked: 3, needs });
    expect(await counted("?city=Gurgaon&view=booked")).toEqual({ all: 4, booked: 2, nothing_booked: 2, needs });
    expect(await counted("?cursor=MQ")).toBeNull();
  });

  it("gives a page at a time, saying when another follows", async () => {
    const ids = Array.from({ length: CLIENTS_PER_PAGE }, () => crypto.randomUUID());
    await env.DB.batch(
      ids.map((id, index) =>
        env.DB.prepare("INSERT INTO people (id, created_at, mobile_e164, name) VALUES (?1, ?2, ?3, ?4)").bind(
          id,
          NOW.toISOString(),
          `+9198200${String(index).padStart(5, "0")}`,
          `Client ${String(index)}`,
        ),
      ),
    );
    for (const id of ids) await visit(id, "first_fit", "completed", "2026-08-20T04:30:00.000Z");
    const first = await list();
    expect(first.clients).toHaveLength(CLIENTS_PER_PAGE);
    expect(first.next_cursor).not.toBeNull();
    const second = await list(`?cursor=${first.next_cursor ?? ""}`);
    expect(second.clients).toHaveLength(5);
    expect(second.next_cursor).toBeNull();
  });
});

// Each person is in one of the two lists: Leads until their first fit is done, Clients from then on.
describe("Leads and Clients", () => {
  const ask = async (path: string, body: object) =>
    (
      await request(ops, path, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "https://maneman.test" },
        body: JSON.stringify(body),
      })
    ).json<Record<string, { name: string; in_clients?: boolean }[]>>();
  const inLeads = async () => ((await ask("/api/leads/find", {})).leads ?? []).map((lead) => lead.name);
  const searched = async (body: object) =>
    ((await ask("/api/clients/find", body)).clients ?? []).map((each) => [each.name, each.in_clients]);
  const CLIENTS = ["Anil Kapoor", "Arjun Shah", "Kabir Suri", "Rohit Malhotra", "Vikram Sethi"];

  it("hold someone in Leads through their demo, and in Clients once their first fit is done", async () => {
    expect(await inLeads()).toEqual(["Neha Rao"]);
    expect((await names()).sort()).toEqual(CLIENTS);
    await env.DB.prepare("UPDATE appointments SET status = 'completed' WHERE person_id = ?1").bind(NEHA).run();
    expect(await inLeads()).toEqual([]);
    expect((await names()).sort()).toEqual([...CLIENTS, "Neha Rao"].sort());
  });

  it("hold nobody marked not a client, who is found by name all the same", async () => {
    const WRONG = "11111111-1111-4111-8111-111111111117";
    await person(WRONG, "Neha Wadhwa", "+919810000007");
    await env.DB.prepare("UPDATE people SET client_since = NULL, not_client_at = ?2 WHERE id = ?1")
      .bind(WRONG, NOW.toISOString())
      .run();
    expect(await inLeads()).toEqual(["Neha Rao"]);
    expect(await names()).not.toContain("Neha Wadhwa");
    expect(await searched({ text: "neha" })).toEqual([
      ["Neha Rao", false],
      ["Neha Wadhwa", false],
    ]);
  });

  it("are both looked through by a search, which says who is in Clients, and Clients alone by its own", async () => {
    expect(await searched({ text: "ra" })).toEqual([
      ["Neha Rao", false],
      ["Rohit Malhotra", true],
      ["Vikram Sethi", true],
    ]);
    expect(await searched({ text: "ra", clients_only: true })).toEqual([
      ["Rohit Malhotra", true],
      ["Vikram Sethi", true],
    ]);
  });
});

describe("those who wear another brand's hair patch", () => {
  const IMRAN = "11111111-1111-4111-8111-111111111117";
  const SAMEER = "11111111-1111-4111-8111-111111111118";
  const own = async (query = "") =>
    (await request(ops, `/api/clients?hair_patch=own${query}`)).json<{
      clients: { id: string; own_patch: object | null }[];
      counts: object;
    }>();
  const patch = (personId: string, of: object) =>
    writeRow(
      "current_patches",
      { kind: "silk", recorded_at: "2026-08-01T06:00:00.000Z" },
      {
        ...{ id: crypto.randomUUID(), person_id: personId },
        ...of,
      },
    );

  beforeEach(async () => {
    await person(IMRAN, "Imran Qureshi", "+919810000007");
    await person(SAMEER, "Sameer Anand", "+919810000008");
    // Imran booked one online, done on 10 August; Sameer had two, the last on 12 September, and the next is booked.
    for (const [id, start, status] of [
      [IMRAN, "2026-08-10T04:30:00.000Z", "completed"],
      [SAMEER, "2026-08-12T04:30:00.000Z", "completed"],
      [SAMEER, "2026-09-12T04:30:00.000Z", "completed"],
      [SAMEER, "2026-10-12T04:30:00.000Z", "scheduled"],
    ] as const)
      await aVisit({ person_id: id, type: "service", tier: "own_patch", status, window_start: start });
    await patch(IMRAN, { kind: "not_known", recorded_from: "booking", recorded_at: "2026-08-05T06:00:00.000Z" });
    const demo = { recorded_from: "demo", replaced_at: "2026-09-01T06:00:00.000Z" };
    await patch(SAMEER, { ...demo, recorded_at: "2026-08-02T06:00:00.000Z" });
    const changed = {
      recorded_from: "console",
      recorded_by: "priya@maneman.in",
      recorded_at: "2026-09-01T06:00:00.000Z",
    };
    await patch(SAMEER, { ...changed, brand: "Norvane", ends_month: "2027-05", last_service_date: "2026-07-01" });
    // Rohit's is from before we fitted him, so he wears ours now.
    await patch(ROHIT, { brand: "Norvane" });
  });

  it("are listed the soonest due first, with how they were marked and their services", async () => {
    const { clients, counts } = await own();
    expect(clients.map(({ id, own_patch }) => [id, own_patch])).toEqual([
      [
        IMRAN,
        {
          ...{ brand: null, kind: "not_known", ends_month: null },
          ...{ added_at: "2026-08-05T06:00:00.000Z", added_from: "booking", added_by: null },
          ...{ services_done: 1, last_service_on: "2026-08-10", next_service_on: "2026-09-09" },
        },
      ],
      [
        SAMEER,
        {
          ...{ brand: "Norvane", kind: "silk", ends_month: "2027-05" },
          ...{ added_at: "2026-08-02T06:00:00.000Z", added_from: "demo", added_by: null },
          ...{ services_done: 2, last_service_on: "2026-09-12", next_service_on: "2026-10-12" },
        },
      ],
    ]);
    expect(counts).toMatchObject({ all: 2, booked: 1, nothing_booked: 1 });
    expect((await own("&view=booked")).clients.map(({ id }) => id)).toEqual([SAMEER]);
    const everyone = (await (await request(ops, "/api/clients")).json<{ clients: { own_patch: unknown }[] }>()).clients;
    expect(everyone).toHaveLength(7);
    expect(everyone.every(({ own_patch: none }) => none === null)).toBe(true);
  });

  it("are added by whoever on staff booked the service that marked them", async () => {
    const { id: visitId = "" } = await aVisit({
      ...{ person_id: IMRAN, type: "service", tier: "own_patch", window_start: "2026-10-01T04:30:00.000Z" },
    });
    const { id: technician = "" } = await aTechnician();
    const { id: hold = "" } = await aHold({
      ...{ person_id: IMRAN, technician_id: technician, appointment_id: visitId, state: "booked", booked_from: "ops" },
    });
    await env.DB.prepare("UPDATE current_patches SET appointment_id = ?2 WHERE person_id = ?1")
      .bind(IMRAN, visitId)
      .run();
    await writeRow(
      "audit_log",
      { at: NOW.toISOString(), actor_kind: "staff", surface: "ops" },
      {
        ...{ actor: "priya@maneman.in", action: "visit.book", subject_kind: "person", subject_id: IMRAN },
        detail: JSON.stringify({ hold_id: hold }),
      },
    );
    const [imran] = (await own()).clients;
    expect(imran).toMatchObject({ id: IMRAN, own_patch: { added_from: "booking", added_by: "priya@maneman.in" } });
  });
});
