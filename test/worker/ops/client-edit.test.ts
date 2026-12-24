// "Edit client" (src/routes/ops/client-edit.ts; docs/decisions/0397-merging-two-clients.md): a name corrected, a second
// number taken off, and another record of the same client seen beside this one, then merged into it. What the merge moves
// is in test/worker/merging, as is what becomes of a number taken off. Every name, number and address is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { aChat, aChatMessage, aLead, anAddress, aPayment, aPerson, aRefund, aVisit } from "../fixtures/index.ts";
import { AT, writeRow } from "../fixtures/rows.ts";
import { appFor, captureLogs, fakeDependencies, fakeQueue, markDatabase, NOW, request } from "../helpers.ts";
import { enforce, holdRole, listStaff, opsAs, person, post } from "./staff-fixtures.ts";
import { NEXT_VISIT_DAYS } from "../../../src/policy/next-visit.ts";

const ARJUN = "11111111-1111-4111-8111-111111111111";
const ARJUNS_OTHER = "11111111-1111-4111-8111-111111111112";
const NOBODY = "99999999-9999-4999-8999-999999999999";
const FIRST = "+919876511111";
const SECOND = "+919876522222";

let ops: App;

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  ops = appFor("local", fakeDependencies(), {}, "ops");
  await aPerson({ id: ARJUN, name: "Arjun Mehta", mobile_e164: FIRST });
  await aPerson({ id: ARJUNS_OTHER, name: "Arjun M", mobile_e164: SECOND });
});

const rows = async (sql: string) => (await env.DB.prepare(sql).all()).results;
const audited = (action: string) =>
  rows(`SELECT actor, subject_kind, subject_id, detail FROM audit_log WHERE action = '${action}'`);
const refusal = async (response: Response) => ({
  status: response.status,
  code: (await response.json<{ error: { code: string } }>()).error.code,
});

describe("POST /api/clients/{id}/name", () => {
  const rename = (name: string, id = ARJUN) => post(ops, `/api/clients/${id}/name`, { name });

  it("changes the name, with its audit entry, which says neither", async () => {
    const response = await rename("  Arjun   Mehta Rao ");
    expect(response.status).toBe(200);
    const { name } = await response.json<{ name: string }>();
    expect(await rows(`SELECT name, name_unproved FROM people WHERE id = '${ARJUN}'`)).toEqual([
      { name, name_unproved: 0 },
    ]);
    const [entry] = await audited("client.rename");
    expect(entry).toMatchObject({ subject_kind: "person", subject_id: ARJUN });
    expect(JSON.stringify(entry)).not.toContain("Arjun");
  });

  it("names someone who had given none, and is then theirs: a message brings no other", async () => {
    await env.DB.prepare("UPDATE people SET name = '', name_unproved = 1 WHERE id = ?1").bind(ARJUN).run();
    expect((await rename("Arjun Mehta")).status).toBe(200);
    expect(await rows(`SELECT name, name_unproved FROM people WHERE id = '${ARJUN}'`)).toEqual([
      { name: "Arjun Mehta", name_unproved: 0 },
    ]);
  });

  it("writes nothing where the name is the same", async () => {
    expect((await rename("Arjun Mehta")).status).toBe(200);
    expect(await audited("client.rename")).toEqual([]);
  });

  it("refuses what is no name, and someone erased or unknown", async () => {
    for (const name of ["", "  ", "+91 98765 11111"]) expect((await rename(name)).status, name).toBe(400);
    expect(await refusal(await rename("Arjun", NOBODY))).toEqual({ status: 404, code: "not_found" });
    await env.DB.prepare("UPDATE people SET erased_at = ?2 WHERE id = ?1").bind(ARJUN, NOW.toISOString()).run();
    expect(await refusal(await rename("Arjun"))).toEqual({ status: 404, code: "not_found" });
    expect(await audited("client.rename")).toEqual([]);
  });

  it("owes the CRM and Books the new name", async () => {
    const crm = fakeQueue();
    const response = await request(
      ops,
      `/api/clients/${ARJUN}/name`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "https://maneman.test" },
        body: JSON.stringify({ name: "Arjun Rao" }),
      },
      { CRM_QUEUE: crm },
    );
    expect(response.status).toBe(200);
    expect(await rows("SELECT person_id FROM crm_contact_updates")).toEqual([{ person_id: ARJUN }]);
    expect(await rows(`SELECT books_details_changed_at AS at FROM people WHERE id = '${ARJUN}'`)).toEqual([
      { at: NOW.toISOString() },
    ]);
  });
});

async function twoCities(): Promise<void> {
  for (const [pincode, city] of [
    ["122018", "Gurgaon"],
    ["110019", "Delhi"],
  ] as const)
    await writeRow("serviceable_pincodes", { pincode, area: city, city, served: 1 }, {});
}

/** Three visits and Rs 29,500 paid on the one; a lead and six messages on the other. */
async function twoRecords(): Promise<void> {
  await aVisit({ person_id: ARJUN, window_start: "2026-09-04T05:00:00.000Z", status: "completed" });
  await aVisit({ person_id: ARJUN });
  await aVisit({ person_id: ARJUN, window_start: "2026-10-22T05:00:00.000Z" });
  await aVisit({ person_id: ARJUN, window_start: "2026-10-29T05:00:00.000Z", status: "cancelled" });
  const { id: payment = "" } = await aPayment({ person_id: ARJUN, amount: 3_000_000 });
  await aRefund({ payment_id: payment, amount: 50_000 });
  await env.DB.prepare("UPDATE people SET client_since = '2026-09-03T04:30:00.000Z' WHERE id = ?1").bind(ARJUN).run();
  await aLead(ARJUNS_OTHER, { created_at: "2026-08-28T04:30:00.000Z" });
  await aChat({ id: "chat-1", person_id: ARJUNS_OTHER, mobile_e164: SECOND, archived_messages: 3 });
  for (const direction of ["in", "out", "note"]) await aChatMessage({ conversation_id: "chat-1", direction });
  await writeRow(
    "outbound_messages",
    {
      id: "o1",
      person_id: ARJUNS_OTHER,
      kind: "waitlist_open",
      subject_id: "w1",
      state: "sent",
      created_at: "2026-08-28T04:30:00.000Z",
    },
    {},
  );
}

const HOME = { line1: "House 4417, Tower C", locality: "Sector 65", city: "Gurgaon", pincode: "122018" };

const CLIENT = {
  id: ARJUN,
  name: "Arjun Mehta",
  mobile: FIRST,
  second_numbers: [],
  visits: 3,
  paid: 2_950_000,
  client_since: "2026-09-03T04:30:00.000Z",
  lead_since: null,
  messages: 0,
  after: { name: "Arjun Mehta", mobile: FIRST, second_numbers: [SECOND], visits: 3, paid: 2_950_000, address: null },
};

describe("POST /api/clients/{id}/birth-year", () => {
  const setYear = (birth_year: unknown, id = ARJUN) => post(ops, `/api/clients/${id}/birth-year`, { birth_year });
  const onRecord = async () =>
    (await (await request(ops, `/api/clients/${ARJUN}`)).json<{ birth_year: number | null }>()).birth_year;

  it("sets it, for their page to read, with an audit entry that does not say it", async () => {
    expect(await onRecord()).toBeNull();
    const response = await setYear(1984);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ birth_year: 1984 });
    expect(await onRecord()).toBe(1984);
    const [entry] = await audited("client.birth_year");
    expect(entry).toMatchObject({ subject_kind: "person", subject_id: ARJUN });
    expect(JSON.stringify(entry)).not.toContain("1984");
  });

  it("takes 1940 to 18 years before this one, and refuses any other by its name", async () => {
    for (const year of [1940, 2008]) expect((await setYear(year)).status, String(year)).toBe(200);
    for (const year of [1939, 2009, 84, -1984]) {
      const refused = await setYear(year);
      expect(refused.status, String(year)).toBe(400);
      expect(await refused.json()).toMatchObject({ error: { code: "invalid_request", fields: ["birth_year"] } });
    }
    for (const year of [1984.5, "1984"]) expect((await setYear(year)).status, String(year)).toBe(400);
    expect(await onRecord()).toBe(2008);
  });

  it("takes it off again, and writes nothing where it is the same", async () => {
    await setYear(1984);
    await setYear(1984);
    expect(await audited("client.birth_year")).toHaveLength(1);
    expect((await setYear(null)).status).toBe(200);
    expect(await onRecord()).toBeNull();
    expect(await audited("client.birth_year")).toHaveLength(2);
  });

  it("refuses someone erased or unknown", async () => {
    expect(await refusal(await setYear(1984, NOBODY))).toEqual({ status: 404, code: "not_found" });
    await env.DB.prepare("UPDATE people SET erased_at = ?2 WHERE id = ?1").bind(ARJUN, NOW.toISOString()).run();
    expect(await refusal(await setYear(1984))).toEqual({ status: 404, code: "not_found" });
    expect(await audited("client.birth_year")).toEqual([]);
  });

  it("is the other record's where only that one has it, once the two are merged", async () => {
    await setYear(1984, ARJUNS_OTHER);
    const merged = await post(ops, `/api/clients/${ARJUN}/merge`, { other: ARJUNS_OTHER, spoke_to_client: true });
    expect(merged.status).toBe(200);
    expect(await rows("SELECT id, birth_year FROM people ORDER BY id")).toEqual([
      { id: ARJUN, birth_year: 1984 },
      { id: ARJUNS_OTHER, birth_year: null },
    ]);
  });
});

describe("POST /api/clients/{id}/service-every", () => {
  const setDays = (days: unknown, id = ARJUN) => post(ops, `/api/clients/${id}/service-every`, { days });
  const onRecord = async () =>
    (await (await request(ops, `/api/clients/${ARJUN}`)).json<{ service_every: unknown }>()).service_every;

  const HORIZON = NEXT_VISIT_DAYS.horizon;

  it("sets their own days, for their page to read, with an audit entry of who set them", async () => {
    expect(await onRecord()).toEqual({ own: null, package: 30, most: HORIZON });
    const response = await setDays(15);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ own: 15, package: 30, most: HORIZON });
    expect(await onRecord()).toEqual({ own: 15, package: 30, most: HORIZON });
    const [entry] = await audited("client.service_every");
    expect(entry).toMatchObject({ actor: "ops@localhost", subject_kind: "person", subject_id: ARJUN });
  });

  const refusedDays = async (days: unknown) => {
    const refused = await setDays(days);
    expect(refused.status, String(days)).toBe(400);
    expect(await refused.json()).toMatchObject({ error: { code: "invalid_request", fields: ["days"] } });
  };

  it("takes 7 days to as far ahead as clients may book, and refuses any other by its name", async () => {
    for (const days of [7, HORIZON]) expect((await setDays(days)).status, String(days)).toBe(200);
    for (const days of [6, HORIZON + 1, 0, -15]) await refusedDays(days);
    for (const days of [15.5, "15"]) expect((await setDays(days)).status, String(days)).toBe(400);
    expect(await onRecord()).toEqual({ own: HORIZON, package: 30, most: HORIZON });
  });

  it("takes no more than 90 days, however far ahead clients may book", async () => {
    // The service reminder's days are the flow's to hold, and Settings refuses them.
    const { reminder_before_due: _, ...days } = NEXT_VISIT_DAYS;
    const far = await post(ops, "/api/settings/booking_days", { value: { ...days, horizon: 90 } });
    expect(far.status).toBe(200);
    expect((await setDays(90)).status).toBe(200);
    await refusedDays(91);
    expect(await onRecord()).toEqual({ own: 90, package: 30, most: 90 });
  });

  it("follows the package again when emptied, and writes nothing where it is the same", async () => {
    await setDays(15);
    await setDays(15);
    expect(await audited("client.service_every")).toHaveLength(1);
    expect((await setDays(null)).status).toBe(200);
    expect(await onRecord()).toEqual({ own: null, package: 30, most: HORIZON });
    expect(await audited("client.service_every")).toHaveLength(2);
  });

  it("refuses someone erased or unknown", async () => {
    expect(await refusal(await setDays(15, NOBODY))).toEqual({ status: 404, code: "not_found" });
    await env.DB.prepare("UPDATE people SET erased_at = ?2 WHERE id = ?1").bind(ARJUN, NOW.toISOString()).run();
    expect(await refusal(await setDays(15))).toEqual({ status: 404, code: "not_found" });
    expect(await audited("client.service_every")).toEqual([]);
  });
});

describe("GET /api/clients/{id}/merge/{other}", () => {
  const preview = (id = ARJUN, other = ARJUNS_OTHER) => request(ops, `/api/clients/${id}/merge/${other}`);

  it("gives what each holds, and the client whichever is kept", async () => {
    await twoRecords();
    expect(await (await preview()).json()).toEqual({
      records: [
        CLIENT,
        {
          id: ARJUNS_OTHER,
          name: "Arjun M",
          mobile: SECOND,
          second_numbers: [],
          visits: 0,
          paid: 0,
          client_since: null,
          lead_since: "2026-08-28T04:30:00.000Z",
          messages: 6,
          after: {
            name: "Arjun M",
            mobile: SECOND,
            second_numbers: [FIRST],
            visits: 3,
            paid: 2_950_000,
            address: null,
          },
        },
      ],
    });
  });

  it("gives where their visits will go, the same whichever is kept where only one has a visit to come", async () => {
    await anAddress(ARJUN);
    await anAddress(ARJUNS_OTHER, { line1: "Flat 9", pincode: "122002" });
    const lines = async () => {
      const { records } = await (await preview()).json<{ records: { after: { address: { line1: string } } }[] }>();
      return records.map((record) => record.after.address.line1);
    };
    expect(await lines()).toEqual([HOME.line1, "Flat 9"]);
    await aVisit({ person_id: ARJUN });
    expect(await lines()).toEqual([HOME.line1, HOME.line1]);
    const { records } = await (await preview()).json<{ records: { after: object }[] }>();
    expect(records[0]?.after).toMatchObject({ address: HOME });
  });

  it("gives the other's name and number where the one kept has none", async () => {
    await env.DB.prepare("UPDATE people SET name = '', mobile_e164 = 'released:' || id WHERE id = ?1")
      .bind(ARJUN)
      .run();
    const { records } = await (await preview()).json<{ records: { after: object }[] }>();
    expect(records[0]?.after).toMatchObject({ name: "Arjun M", mobile: SECOND, second_numbers: [] });
    expect(records[1]?.after).toMatchObject({ name: "Arjun M", mobile: SECOND, second_numbers: [] });
  });

  it("finds nobody in one record twice, in an erased one or in an unknown one", async () => {
    const gone = { status: 404, code: "not_found" };
    expect(await refusal(await preview(ARJUN, ARJUN))).toEqual(gone);
    expect(await refusal(await preview(ARJUN, NOBODY))).toEqual(gone);
    await env.DB.prepare("UPDATE people SET erased_at = 'x' WHERE id = ?1").bind(ARJUNS_OTHER).run();
    expect(await refusal(await preview())).toEqual(gone);
    expect(await refusal(await preview(ARJUNS_OTHER, ARJUN))).toEqual(gone);
  });
});

describe("POST /api/clients/{id}/merge", () => {
  const merge = (id = ARJUN, other = ARJUNS_OTHER) =>
    post(ops, `/api/clients/${id}/merge`, { other, spoke_to_client: true });

  it("makes the client what the preview said, with one audit entry naming nobody", async () => {
    await twoRecords();
    const response = await merge();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: ARJUN });

    const client = await (await request(ops, `/api/clients/${ARJUN}`)).json<{ visits: Record<string, unknown[]> }>();
    expect(client).toMatchObject({
      id: ARJUN,
      name: CLIENT.after.name,
      mobile: CLIENT.after.mobile,
      second_numbers: CLIENT.after.second_numbers,
      client_since: CLIENT.client_since,
    });
    expect([...(client.visits.upcoming ?? []), ...(client.visits.past ?? [])]).toHaveLength(CLIENT.visits);
    expect(await rows("SELECT person_id FROM conversations")).toEqual([{ person_id: ARJUN }]);
    const entries = await audited("client.merge");
    expect(entries).toMatchObject([
      { subject_id: ARJUN, detail: JSON.stringify({ merged: ARJUNS_OTHER, spoke_to_client: true }) },
    ]);
    expect(JSON.stringify(entries)).not.toMatch(/Arjun |\+91/);
  });

  it("refuses where nobody says they spoke to the client, writing nothing", async () => {
    for (const said of [{}, { spoke_to_client: false }]) {
      const answer = await post(ops, `/api/clients/${ARJUN}/merge`, { other: ARJUNS_OTHER, ...said });
      expect(await answer.json()).toMatchObject({ error: { code: "invalid_request", fields: ["spoke_to_client"] } });
    }
    expect(await audited("client.merge")).toEqual([]);
  });

  it("answers the same when pressed again, and does nothing more", async () => {
    await merge();
    expect((await merge()).status).toBe(200);
    expect(await audited("client.merge")).toHaveLength(1);
    expect(await rows("SELECT person_id, mobile_e164 FROM second_numbers")).toEqual([
      { person_id: ARJUN, mobile_e164: SECOND },
    ]);
  });

  it("merges once when two press at once, each keeping their own", async () => {
    const answers = await Promise.all([merge(ARJUN, ARJUNS_OTHER), merge(ARJUNS_OTHER, ARJUN)]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 404]);
    expect(await rows("SELECT COUNT(*) AS n FROM people WHERE merged_into IS NULL AND erased_at IS NULL")).toEqual([
      { n: 1 },
    ]);
    expect(await audited("client.merge")).toHaveLength(1);
  });

  it("refuses a record into itself, an erased one either way round, and one merged into another", async () => {
    const gone = { status: 404, code: "not_found" };
    expect(await refusal(await merge(ARJUN, ARJUN))).toEqual(gone);
    const third = (await aPerson({ name: "Arjun" })).id ?? "";
    await merge(third, ARJUNS_OTHER);
    expect(await refusal(await merge(ARJUN, ARJUNS_OTHER))).toEqual(gone);
    expect(await refusal(await merge(ARJUNS_OTHER, ARJUN))).toEqual(gone);
    expect(await audited("client.merge")).toHaveLength(1);
  });

  // A restore sets the rule that both records stand aside (migration 0279), and the API goes on answering.
  it("refuses while the database is being restored, each into itself or the other, writing nothing", async () => {
    await rows("INSERT INTO maintenance (id, reason) VALUES (1, 'restoring D1')");
    expect(await refusal(await merge())).toEqual({ status: 503, code: "unavailable" });
    expect(await refusal(await merge(ARJUN, ARJUN))).toEqual({ status: 404, code: "not_found" });
    expect(await rows("SELECT id FROM people WHERE merged_into IS NOT NULL OR erased_at IS NOT NULL")).toEqual([]);
    expect(await audited("client.merge")).toEqual([]);
  });

  it("refuses two with visits to come in different cities, writing nothing", async () => {
    await twoCities();
    await aVisit({ person_id: ARJUN });
    await aVisit({ person_id: ARJUNS_OTHER, service_pincode: "110019" });
    expect(await refusal(await merge())).toEqual({ status: 409, code: "visit_booked" });
    expect(await rows("SELECT id FROM people WHERE merged_into IS NOT NULL")).toEqual([]);
    expect(await audited("client.merge")).toEqual([]);
  });

  it("takes down the other's referral card, and stands where its file could not be deleted", async () => {
    const card = {
      code: "AM2222",
      person_id: ARJUNS_OTHER,
      card_state: "personal",
      card_version: 1,
      card_key: "cards/AM2222/v1.jpg",
      created_at: AT,
      updated_at: AT,
    };
    await writeRow("referral_codes", { ...card, code: "AM1111", person_id: ARJUN, card_state: "house" }, {});
    await writeRow("referral_codes", card, {});
    const logs = captureLogs();
    const down = { delete: () => Promise.reject(new Error("R2 is down")) } as unknown as R2Bucket;
    const answer = await request(
      ops,
      `/api/clients/${ARJUN}/merge`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "https://maneman.test" },
        body: JSON.stringify({ other: ARJUNS_OTHER, spoke_to_client: true }),
      },
      { REFERRAL_CARDS: down },
    );
    expect(answer.status).toBe(200);
    expect(logs.lines().filter((line) => line.event === "merged_files_left")).toHaveLength(1);
    expect(await rows("SELECT card_state FROM referral_codes WHERE code = 'AM2222'")).toEqual([
      { card_state: "house" },
    ]);
  });

  it("opens the client from the old record's link, as from their own", async () => {
    await merge();
    const client = await (await request(ops, `/api/clients/${ARJUNS_OTHER}`)).json<{ id: string }>();
    expect(client.id).toBe(ARJUN);
  });
});

describe("POST /api/clients/{id}/second-number/release", () => {
  const remove = (mobile: string, id = ARJUN) => post(ops, `/api/clients/${id}/second-number/release`, { mobile });
  const theirs = () => rows("SELECT mobile_e164 FROM second_numbers ORDER BY mobile_e164");

  beforeEach(async () => {
    await post(ops, `/api/clients/${ARJUN}/merge`, { other: ARJUNS_OTHER, spoke_to_client: true });
  });

  it("takes it off, answers the numbers left, and is audited without it", async () => {
    await writeRow("second_numbers", { mobile_e164: "+919876533333", person_id: ARJUN, added_at: AT }, {});
    const answer = await remove(SECOND);
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ second_numbers: ["+919876533333"] });
    expect(await theirs()).toEqual([{ mobile_e164: "+919876533333" }]);
    const entries = await audited("client.number_remove");
    expect(entries).toMatchObject([{ subject_kind: "person", subject_id: ARJUN }]);
    expect(JSON.stringify(entries)).not.toMatch(/Arjun|\+91/);
  });

  it("changes nothing where it is none of theirs: pressed twice, the one they sign in with, or another client's", async () => {
    const { id: other = "" } = await aPerson({ name: "Kabir", mobile_e164: "+919876544444" });
    await writeRow("second_numbers", { mobile_e164: "+919876533333", person_id: other, added_at: AT }, {});
    for (const number of [FIRST, "+919876533333"]) {
      const answer = await remove(number);
      expect(await answer.json(), number).toEqual({ second_numbers: [SECOND] });
    }
    expect(await rows(`SELECT mobile_e164 FROM people WHERE id = '${ARJUN}'`)).toEqual([{ mobile_e164: FIRST }]);
    expect(await audited("client.number_remove")).toEqual([]);
    await Promise.all([remove(SECOND), remove(SECOND)]);
    expect(await theirs()).toEqual([{ mobile_e164: "+919876533333" }]);
    expect(await audited("client.number_remove")).toHaveLength(1);
  });

  it("refuses what is no number, and someone erased or unknown", async () => {
    expect((await remove("98765 22222")).status).toBe(400);
    expect(await refusal(await remove(SECOND, NOBODY))).toEqual({ status: 404, code: "not_found" });
    await env.DB.prepare("UPDATE people SET erased_at = ?2 WHERE id = ?1").bind(ARJUN, NOW.toISOString()).run();
    expect(await refusal(await remove(SECOND))).toEqual({ status: 404, code: "not_found" });
    expect(await theirs()).toEqual([{ mobile_e164: SECOND }]);
  });
});

describe("who may", () => {
  const CALLS = [
    ["POST", `/api/clients/${ARJUN}/name`, { name: "Arjun Rao" }],
    ["GET", `/api/clients/${ARJUN}/merge/${ARJUNS_OTHER}`, undefined],
    ["POST", `/api/clients/${ARJUN}/merge`, { other: ARJUNS_OTHER, spoke_to_client: true }],
    ["POST", `/api/clients/${ARJUN}/second-number/release`, { mobile: SECOND }],
  ] as const;

  async function answersTo(email: string): Promise<number[]> {
    const app = opsAs(person(email));
    const statuses: number[] = [];
    for (const [method, path, body] of CALLS)
      statuses.push((await (method === "GET" ? request(app, path) : post(app, path, body))).status);
    return statuses;
  }

  beforeEach(async () => {
    for (const id of [ARJUN, ARJUNS_OTHER]) await aVisit({ person_id: id, service_city: "Gurgaon" });
    await enforce();
  });

  it("lets a Care manager and an admin, and no one else in Care", async () => {
    await listStaff("agent@maneman.test", []);
    await holdRole("agent@maneman.test", "care_agent");
    expect(await answersTo("agent@maneman.test")).toEqual([403, 403, 403, 403]);
    await listStaff("manager@maneman.test", []);
    await holdRole("manager@maneman.test", "care_manager");
    expect(await answersTo("manager@maneman.test")).toEqual([200, 200, 200, 200]);
  });

  it("lets an admin", async () => {
    await listStaff("admin@maneman.test", ["admin:manage:national"]);
    expect(await answersTo("admin@maneman.test")).toEqual([200, 200, 200, 200]);
  });

  /** A manager of Gurgaon's clients, the second record being one of Delhi's. */
  async function cityManager(): Promise<void> {
    await listStaff("city@maneman.test", ["clients_care:manage:city:Gurgaon"]);
    await env.DB.prepare("UPDATE appointments SET service_pincode = '110019' WHERE person_id = ?1")
      .bind(ARJUNS_OTHER)
      .run();
    await twoCities();
  }

  it("keeps a city's manager to clients of their city, on either side of a merge", async () => {
    await cityManager();
    expect(await answersTo("city@maneman.test")).toEqual([200, 404, 404, 200]);
    const other = opsAs(person("city@maneman.test"));
    const merging = { other: ARJUN, spoke_to_client: true };
    expect((await post(other, `/api/clients/${ARJUNS_OTHER}/merge`, merging)).status).toBe(404);
    const removing = { mobile: FIRST };
    expect((await post(other, `/api/clients/${ARJUNS_OTHER}/second-number/release`, removing)).status).toBe(404);
  });

  it("tells them nothing of where a client of another city lives", async () => {
    await cityManager();
    // One home in no city of ours, so each record is where its visit was.
    for (const id of [ARJUN, ARJUNS_OTHER]) await anAddress(id, { pincode: "133001" });
    const find = async (beside: string) => {
      const answer = await post(opsAs(person("city@maneman.test")), "/api/clients/find", { text: "arjun", beside });
      return (await answer.json<{ clients: unknown[] }>()).clients;
    };
    expect(await find(ARJUNS_OTHER)).toMatchObject([{ id: ARJUN, same_address: false }]);
    expect(await find(ARJUN)).toEqual([]);
  });
});
