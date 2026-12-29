// Waiting for a city with no pincode (src/domain/booking/city-waitlist.ts,
// docs/decisions/0424-a-city-with-no-pincode.md): who does as staff set their city, who a launch there tells, and how the
// console lists them. NOW is Monday 21 September 2026, 12 noon in India. Every name and number is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import {
  composeLaunchAlert,
  composeWaitlistConfirmation,
  launchStatements,
  writtenAlerts,
} from "../../../src/domain/booking/waitlist.ts";
import { lostWhoCalled } from "../../../src/domain/attribution/lost-again.ts";
import { tryAgainStatements } from "../../../src/domain/leads/lead-contacts.ts";
import { claimSend } from "../../../src/domain/messages/send-claim.ts";
import { stopByReply, withdraw } from "../../../src/domain/messages/stop-messages.ts";
import { mergeClients } from "../../../src/domain/merging/merge.ts";
import { EXPORT_QUERIES } from "../../../src/domain/privacy/data-export.ts";
import { dormantPeople } from "../../../src/domain/privacy/retention.ts";
import type { App } from "../../../src/http/context.ts";
import { consentOfMessage } from "../../../src/policy/consents.ts";
import { aCallTo } from "../calls/someone-to-call.ts";
import { writes } from "../care/whatsapp-writer.ts";
import { aTechnicianInEveryCity } from "../clients.ts";
import { aConsent, aHold, aLead, anAddress, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { appFor, captureLogs, fakeDependencies, fakeQueue, markDatabase, NOW, request } from "../helpers.ts";
import { enforce, listStaff, opsAs, person as staff, post } from "../ops/staff-fixtures.ts";
import { post as siteForm, site, VISITOR } from "../site/consultations-fixtures.ts";

const AT = NOW.toISOString();
const CONTACT = { purpose: "contact", notice_version: "waitlist-v1" } as const;
const LAUNCHES = { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1" } as const;
const VISITS = { purpose: "whatsapp_visits", notice_version: "whatsapp-visits-v1" } as const;
let ops: App;

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await aTechnicianInEveryCity();
  ops = appFor("local", fakeDependencies(), {}, "ops");
  for (const [pincode, area, city] of [
    ["400050", "Bandra", "Mumbai"],
    ["400026", "Cumballa", "Mumbai"],
    ["560038", "Indiranagar", "Bengaluru"],
  ] as const)
    await writeRow("serviceable_pincodes", { pincode, area, city, served: 0, area_named_by: "ops@localhost" }, {});
  for (const [pincode, district, state] of [
    ["411001", "PUNE", "MAHARASHTRA"],
    ["302001", "JAIPUR", "RAJASTHAN"],
    ["201310", "GAUTAM BUDDHA NAGAR", "UTTAR PRADESH"],
    ["400001", "MUMBAI", "MAHARASHTRA"],
  ] as const)
    await writeRow("pincode_directory", { pincode, district, state, office_names: "", refreshed_on: "2026-09-01" }, {});
});

async function lead(name: string, agreed: Parameters<typeof aConsent>[1] | null = CONTACT): Promise<string> {
  const { id = "" } = await aPerson({ name, contactable: agreed === null ? 0 : 1 });
  if (agreed !== null) await aConsent(id, agreed);
  return id;
}

const setCity = (id: string, city: string | null, app = ops) => post(app, `/api/clients/${id}/city`, { city });

/** Staff's note, as the console writes it, that the number of a lead is somebody else's. */
async function notedWrong(id: string, over: object = {}) {
  const answer = await post(ops, `/api/clients/${id}/lost`, { lost_reason: "wrong_number", ...over });
  expect(answer.status).toBe(204);
}

const entriesOf = async (id: string) =>
  (
    await env.DB.prepare(
      "SELECT pincode, city, contact_consent_at, alerted_at FROM waitlist_entries WHERE person_id = ?1 ORDER BY pincode",
    )
      .bind(id)
      .all()
  ).results;

const launch = (pincode: string, confirm = true) =>
  request(
    ops,
    `/api/pincodes/${pincode}/launch`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://maneman.test" },
      body: JSON.stringify({ confirm }),
    },
    { MESSAGE_QUEUE: fakeQueue() },
  );

const told = async (id: string) =>
  (
    await env.DB.prepare("SELECT subject_id FROM outbound_messages WHERE person_id = ?1 AND kind = 'launch_alert'")
      .bind(id)
      .all<{ subject_id: string }>()
  ).results.map((row) => row.subject_id);

const onTheirPage = async (id: string) =>
  (await (await request(ops, `/api/clients/${id}`)).json<{ city: { on_waitlist: boolean } }>()).city.on_waitlist;

const listed = async () =>
  (
    await (
      await request(ops, "/api/waitlist")
    ).json<{ areas: { pincode: string | null; place: string | null; waiting: number }[] }>()
  ).areas;

describe("the city staff set for someone", () => {
  it("puts them on its waitlist where we do not go, under the consent they gave before", async () => {
    const asha = await lead("Asha Rao");
    const answer = await setCity(asha, "Mumbai");
    expect(await answer.json()).toMatchObject({
      name: "Mumbai",
      set: "Mumbai",
      on_waitlist: true,
      hears_of_launches: true,
    });
    const [given] = (await env.DB.prepare("SELECT created_at FROM consents").all<{ created_at: string }>()).results;
    expect(await entriesOf(asha)).toEqual([
      { pincode: null, city: "Mumbai", contact_consent_at: given?.created_at, alerted_at: null },
    ]);
  });

  it("is in their copy of what we hold, with no word they never gave of it", async () => {
    const asha = await lead("Asha Rao");
    await setCity(asha, "Mumbai");
    const { results } = await env.DB.prepare(EXPORT_QUERIES.waitlist).bind(asha).all();
    expect(results).toMatchObject([{ city: "Mumbai", contact_consent_at: null, launch_alert: null }]);
  });

  it("is any in India, and none nobody knows", async () => {
    const asha = await lead("Asha Rao");
    expect(await (await setCity(asha, "Jaipur")).json()).toMatchObject({ name: "Jaipur", on_waitlist: true });
    expect((await setCity(asha, "Atlantis")).status).toBe(400);
    const found = await (await request(ops, "/api/cities/to-find")).json<{ served: string[]; waitlist: object[] }>();
    expect(found.served).toEqual(["Gurgaon", "Delhi", "Noida", "Faridabad", "Ghaziabad"]);
    expect(found.waitlist).toEqual([
      { name: "Mumbai", state: "Maharashtra", ours: true },
      { name: "Bengaluru", state: "Karnataka", ours: true },
      { name: "Jaipur", state: "Rajasthan", ours: false },
      { name: "Pune", state: "Maharashtra", ours: false },
    ]);
  });

  it("moves their place with it, in its turn, and ends it where we go or where it is cleared", async () => {
    const asha = await lead("Asha Rao");
    await setCity(asha, "Mumbai");
    await env.DB.prepare("UPDATE waitlist_entries SET created_at = '2026-09-01T06:30:00.000Z'").run();
    await setCity(asha, "Bengaluru");
    expect(await env.DB.prepare("SELECT city, created_at FROM waitlist_entries").all()).toMatchObject({
      results: [{ city: "Bengaluru", created_at: "2026-09-01T06:30:00.000Z" }],
    });
    for (const city of ["Delhi", "elsewhere", null]) {
      await setCity(asha, "Mumbai");
      expect(await entriesOf(asha)).toHaveLength(1);
      await setCity(asha, city);
      expect(await entriesOf(asha), String(city)).toEqual([]);
    }
  });

  it("gives no second place to someone who waits there by pincode, nor one to someone with an address", async () => {
    const asha = await lead("Asha Rao");
    await writeRow(
      "waitlist_entries",
      { id: "w1", pincode: "400050", person_id: asha, contact_consent_at: AT, launch_alert: 1, created_at: AT },
      {},
    );
    const answer = await setCity(asha, "Mumbai");
    expect(await answer.json()).toMatchObject({ on_waitlist: false, waits_by_pincode_in: ["Mumbai"] });
    expect(await entriesOf(asha)).toMatchObject([{ pincode: "400050" }]);

    const kiran = await lead("Kiran Shah");
    await setCity(kiran, "Mumbai");
    await env.DB.prepare(
      "INSERT INTO serviceable_pincodes (pincode, area, city, served) VALUES ('110017', 'Saket', 'Delhi', 1)",
    ).run();
    await anAddress(kiran, { pincode: "110017", city: "Delhi" });
    expect(await entriesOf(kiran)).toEqual([]);
    expect(await (await setCity(kiran, "Mumbai")).json()).toMatchObject({ name: "Delhi", by_address: true });
    expect(await entriesOf(kiran)).toEqual([]);
  });

  it("puts them on its waitlist where we stop serving it", async () => {
    const [asha, kiran] = [await lead("Asha Rao"), await lead("Kiran Shah", null)];
    for (const id of [asha, kiran]) await setCity(id, "Noida");
    await setCity(await lead("Dev Nair"), "Delhi");
    expect(await listed()).toEqual([]);
    const NOIDA = { name: "Noida", state_code: "UP", state: "Uttar Pradesh", zone: null, active: true };
    const headers = { "Content-Type": "application/json", Origin: "https://maneman.test" };
    const serve = (served: boolean) =>
      request(ops, "/api/cities/Noida", { method: "PATCH", headers, body: JSON.stringify({ ...NOIDA, served }) });
    expect((await serve(false)).status).toBe(200);
    expect(await listed()).toMatchObject([{ pincode: null, place: "Noida", waiting: 2, alerts: 2 }]);
    // Switched off again, each still has the one place.
    expect((await serve(false)).status).toBe(200);
    expect(await entriesOf(asha)).toHaveLength(1);
  });

  it("gives one place to two records made one, and none where the one kept has said another city", async () => {
    const [kept, merged] = [await lead("Asha Rao"), await lead("Asha R")];
    await setCity(merged, "Mumbai");
    await setCity(kept, "Mumbai");
    const actor = { kind: "staff", id: "ops@maneman.test" } as const;
    expect(await mergeClients(env.DB, { kept, merged, actor, requestId: "r", now: NOW })).toBe("merged");
    expect(await entriesOf(kept)).toMatchObject([{ city: "Mumbai" }]);
    expect(await entriesOf(merged)).toEqual([]);

    const [inDelhi, inMumbai] = [await lead("Kiran Shah"), await lead("Kiran S")];
    await setCity(inMumbai, "Mumbai");
    await setCity(inDelhi, "Delhi");
    expect(await mergeClients(env.DB, { kept: inDelhi, merged: inMumbai, actor, requestId: "r", now: NOW })).toBe(
      "merged",
    );
    expect(await entriesOf(inDelhi)).toEqual([]);
    expect(await entriesOf(inMumbai)).toEqual([]);
  });
});

describe("a launch, to those who gave only its city", () => {
  it("tells them once, naming the first pincode, in their turn with those who gave it", async () => {
    const asha = await lead("Asha Rao");
    await setCity(asha, "Mumbai");
    expect(await (await launch("400050", false)).json()).toMatchObject({ waiting: 0, in_city: 1, alerts: 1 });
    expect(await (await launch("400050")).json()).toMatchObject({ in_city: 1, alerts: 1, launched: true });
    const alert = await composeLaunchAlert(env.DB, "400050", asha, "local");
    expect(alert).toMatchObject({ params: ["Asha", "Bandra", "http://localhost:4321/book"] });
    expect(await (await launch("400026")).json()).toMatchObject({ in_city: 0, alerts: 0 });
    expect(await told(asha)).toEqual(["400050"]);
    expect(await listed()).toEqual([]);
    expect(await onTheirPage(asha)).toBe(false);
  });

  /** Asha, with a place by city in Mumbai and one by 400026, a pincode none we held as she joined and held there now. */
  async function waitingTwiceInMumbai(): Promise<string> {
    const asha = await lead("Asha Rao");
    await aConsent(asha, LAUNCHES);
    await setCity(asha, "Mumbai");
    await writeRow(
      "waitlist_entries",
      { id: "own", pincode: "400026", person_id: asha, contact_consent_at: AT, launch_alert: 1, created_at: AT },
      {},
    );
    return asha;
  }

  it.each([
    ["400026", "400050"],
    ["400050", "400026"],
  ])(
    "is one message to someone with a place by city and one by a pincode there, launched together, %s first",
    async (...order) => {
      const asha = await waitingTwiceInMumbai();
      const changes = order.map((pincode) => ({ pincode, area: "Bandra", served: true, launch_on: null }));
      const answer = await post(ops, "/api/service-area", { changes, not_ready_reason: "First days of Mumbai" });
      expect(answer.status).toBe(200);
      expect(await told(asha)).toHaveLength(1);
      expect(await entriesOf(asha)).toMatchObject([
        { pincode: null, alerted_at: NOW.toISOString() },
        { pincode: "400026", alerted_at: NOW.toISOString() },
      ]);
    },
  );

  it.each([
    ["400026", "400050"],
    ["400050", "400026"],
  ])(
    "is one message to someone with a place by city and one by a pincode there, launched on different days, %s first",
    async (first, second) => {
      const asha = await waitingTwiceInMumbai();
      expect(await (await launch(first)).json()).toMatchObject({ alerts: 1 });
      expect((await listed()).filter((area) => area.pincode === null)).toEqual([]);
      expect(await onTheirPage(asha)).toBe(false);
      expect(await (await launch(second, false)).json()).toMatchObject({ alerts: 0 });
      expect(await (await launch(second)).json()).toMatchObject({ alerts: 0 });
      expect(await told(asha)).toEqual([first]);
      expect(await entriesOf(asha)).toMatchObject([
        { pincode: null, alerted_at: NOW.toISOString() },
        { pincode: "400026", alerted_at: NOW.toISOString() },
      ]);
      expect(await listed()).toEqual([]);
    },
  );

  it("is one message to each where two pincodes are launched at the same moment", async () => {
    const asha = await lead("Asha Rao");
    await setCity(asha, "Mumbai");
    // Both have read who waits before either has written.
    const launches = await Promise.all(
      ["400050", "400026"].map((pincode) =>
        launchStatements(env.DB, {
          pincode: { pincode, served: false, launchOn: null },
          launchDay: "2026-09-21",
          audit: {
            surface: "ops",
            actor: { kind: "staff", id: "ops@maneman.test" },
            action: "pincode.launch",
            subject: { kind: "pincode", id: pincode },
            requestId: "r",
          },
          now: NOW,
          before: [],
        }),
      ),
    );
    for (const { statements } of launches) await env.DB.batch(statements);
    expect(await told(asha)).toEqual(["400050"]);
    const queued = await Promise.all(launches.map(({ alerts }) => writtenAlerts(env.DB, alerts)));
    expect(queued.map((alerts) => alerts.length)).toEqual([1, 0]);
    const counted = await env.DB.prepare(
      "SELECT detail ->> '$.alerts' AS alerts FROM audit_log WHERE action = 'pincode.launch' ORDER BY id",
    ).all();
    expect(counted.results).toEqual([{ alerts: 1 }, { alerts: 0 }]);
  });

  it("counts, as told, those who gave its pincode and those who gave its city, one with no name among them", async () => {
    const [asha, unnamed] = [await lead("Asha Rao", LAUNCHES), await lead("")];
    await writeRow(
      "waitlist_entries",
      { id: "w1", pincode: "400050", person_id: asha, contact_consent_at: AT, launch_alert: 1, created_at: AT },
      {},
    );
    await setCity(unnamed, "Mumbai");
    expect(await (await launch("400050")).json()).toMatchObject({ alerts: 2 });
    const recent = await request(ops, "/api/pincode-launches/recent");
    expect((await recent.json<{ launches: object[] }>()).launches).toMatchObject([{ pincode: "400050", told: 2 }]);
    expect(await composeLaunchAlert(env.DB, "400050", unnamed, "local")).toMatchObject({
      params: ["there", "Bandra", "http://localhost:4321/book"],
    });
  });

  it("leaves nobody waiting in a city it made live who said no to hearing of it, until they agree", async () => {
    const [asha, kiran] = [await lead("Asha Rao"), await lead("Kiran Shah", { ...LAUNCHES, granted: 0 })];
    for (const id of [asha, kiran]) await setCity(id, "Mumbai");
    expect(await (await launch("400050")).json()).toMatchObject({ in_city: 2, alerts: 1 });
    // Their page, the list, its names and the next launch all say the same of them.
    const said = async () => ({
      page: await onTheirPage(kiran),
      listed: (await listed()).map((row) => row.waiting),
      named: (await (await request(ops, "/api/waitlist/people?city=Mumbai")).json<{ people: { id: string }[] }>())
        .people,
      next: (await (await launch("400026", false)).json<{ in_city: number }>()).in_city,
      served: (await (await request(ops, "/api/service-area")).json<{ cities_waiting: unknown[] }>()).cities_waiting,
    });
    expect(await said()).toEqual({ page: false, listed: [], named: [], next: 0, served: [] });
    await aConsent(kiran, LAUNCHES);
    expect(await said()).toMatchObject({ page: true, listed: [1], named: [{ id: kiran }], next: 1, served: [{}] });
  });

  it("keeps the place of one who agrees, in joining another pincode's list, once the city is live", async () => {
    const mobile = "9876500001";
    const { id = "" } = await aPerson({ name: "Kiran Shah", contactable: 0, mobile_e164: `+91${mobile}` });
    await aConsent(id, { ...VISITS, granted: 0 });
    await setCity(id, "Mumbai");
    expect(await (await launch("400050")).json()).toMatchObject({ in_city: 1, alerts: 0 });
    const form = { ...VISITOR, mobile, pincode: "560038", contact_consent: true, launch_alert: true };
    expect((await request(site(), "/api/waitlist", siteForm(form), { CRM_QUEUE: fakeQueue() })).status).toBe(201);
    expect(await entriesOf(id)).toMatchObject([{ city: "Mumbai", alerted_at: null }, { pincode: "560038" }]);
    expect(await (await launch("400026")).json()).toMatchObject({ in_city: 1, alerts: 1 });
    expect(await told(id)).toEqual(["400026"]);
  });

  it.each([
    ["is told of that launch", null, 1],
    ["is not, once they said no to news of launches", LAUNCHES, 0],
    ["is told still where they said no to messages about visits alone", VISITS, 1],
  ] as const)("somebody who joins by its pincode, on the page with no launch box, %s", async (_, no, alerts) => {
    const mobile = "9876500002";
    const form = { ...VISITOR, mobile, pincode: "400050", contact_consent: true };
    expect((await request(site(), "/api/waitlist", siteForm(form), { CRM_QUEUE: fakeQueue() })).status).toBe(201);
    const { id, agreed } = (await env.DB.prepare(
      `SELECT p.id, (SELECT group_concat(c.purpose) FROM consents c WHERE c.person_id = p.id) AS agreed
       FROM people p WHERE p.mobile_e164 = ?1`,
    )
      .bind(`+91${mobile}`)
      .first<{ id: string; agreed: string }>()) ?? { id: "", agreed: "" };
    // Their yes is to that launch alone: offers, reviews and nudges go by the consent to launches, which none wrote.
    expect(agreed).toBe("contact");
    if (no !== null) await aConsent(id, { ...no, granted: 0 });
    expect(await (await launch("400050")).json()).toMatchObject({ alerts });
    expect(await told(id)).toHaveLength(alerts);
  });

  it("is not for a place by its pincode whose number a call of ours found to be somebody else's", async () => {
    const asha = await lead("Asha Rao");
    const entry = {
      id: "w1",
      pincode: "400050",
      person_id: asha,
      contact_consent_at: AT,
      launch_alert: 1,
      created_at: AT,
    };
    await writeRow("waitlist_entries", entry, {});
    await aCallTo(asha, { state: "ended", result: "wrong_number", seconds: 12 }, NOW);
    expect(await (await launch("400050")).json()).toMatchObject({ alerts: 0 });
    expect(await told(asha)).toEqual([]);
  });

  it("tells them once of several launched together from Served", async () => {
    const asha = await lead("Asha Rao");
    await setCity(asha, "Mumbai");
    const area = await (await request(ops, "/api/service-area")).json();
    expect(area).toMatchObject({ cities_waiting: [{ city: "Mumbai", waiting: 1, to_alert: 1 }] });
    const changes = ["400050", "400026"].map((pincode) => ({
      pincode,
      area: pincode === "400050" ? "Bandra" : "Cumballa",
      served: true,
      launch_on: null,
    }));
    const answer = await post(ops, "/api/service-area", { changes, not_ready_reason: "First days of Mumbai" });
    expect(answer.status).toBe(200);
    expect(await told(asha)).toHaveLength(1);
  });

  it.each([
    ["agreed to be contacted on the site", [CONTACT], true],
    ["agreed to WhatsApp about their visits", [VISITS], true],
    ["agreed to news of launches", [LAUNCHES], true],
    ["were never asked", [], true],
    ["turned launch messages off", [CONTACT, { ...LAUNCHES, granted: 0 }], false],
    ["turned our WhatsApp off", [CONTACT, { ...VISITS, granted: 0 }], false],
  ] as const)("where they %s", async (_, consents, hears) => {
    const asha = await lead("Asha Rao", null);
    for (const each of consents) await aConsent(asha, each);
    await setCity(asha, "Mumbai");
    expect(await listed()).toMatchObject([{ pincode: null, city: "Mumbai", waiting: 1, alerts: hears ? 1 : 0 }]);
    const { people } = await (
      await request(ops, "/api/waitlist/people?city=Mumbai")
    ).json<{ people: Record<string, unknown>[] }>();
    expect(people).toMatchObject([{ id: asha, name: "Asha Rao", is_lead: true, hears }]);
    expect(await (await launch("400050")).json()).toMatchObject({ in_city: 1, alerts: hears ? 1 : 0 });
    expect(await told(asha)).toHaveLength(hears ? 1 : 0);
  });

  it.each([
    ["staff marked lost for a wrong number", "staff", null, 0],
    ["a call of ours found to be somebody else's", "call", null, 0],
    ["who had rung a wrong number themselves", "called_us", null, 1],
    ["a call found wrong, and whose number changed since", "changed", null, 1],
    ["marked so, who agreed to news of launches", "staff", LAUNCHES, 1],
  ] as const)("somebody never asked, %s", async (_, found, agreed, alerts) => {
    const asha = await lead("Asha Rao", agreed);
    await setCity(asha, "Mumbai");
    if (found === "staff") await notedWrong(asha);
    else await aCallTo(asha, { state: "ended", result: "wrong_number", seconds: 12 }, NOW);
    if (found === "called_us")
      await env.DB.prepare(
        "UPDATE calls SET made_to_us = 1, flow_id = NULL, flow_step = NULL, flow_version = NULL",
      ).run();
    if (found === "changed")
      await env.DB.prepare("UPDATE people SET mobile_e164 = '+919876500003' WHERE id = ?1").bind(asha).run();
    expect(await (await launch("400050")).json()).toMatchObject({ in_city: 1, alerts });
    expect(await told(asha)).toHaveLength(alerts);
  });

  const since = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);
  const mobileOf = (id: string) =>
    env.DB.prepare("SELECT mobile_e164 FROM people WHERE id = ?1").bind(id).first<string>("mobile_e164");

  /** A code entered on the site for the number they have. */
  const proves = async (id: string) => {
    await aLead(id, { source: "form", created_at: since(1).toISOString() });
    const deps = fakeDependencies({ now: () => since(1) });
    const typed = { mobile: await mobileOf(id), turnstile_token: "token", name: "Asha" };
    const asked = await post(appFor("local", deps), "/api/number-code", typed);
    const { code_id } = await asked.json<{ code_id: string }>();
    const entered = { code_id, code: deps.sentCodes.at(-1)?.code, mobile: typed.mobile };
    const answer = await post(appFor("local", deps), "/api/number-code/verify", entered);
    expect(await answer.json()).toMatchObject({ verified: true });
    const proved = env.DB.prepare("SELECT 1 AS yes FROM leads WHERE person_id = ?1 AND number_proved_at IS NOT NULL");
    expect(await proved.bind(id).first("yes")).toBe(1);
  };
  const booksInTheApp = async (id: string) => {
    await aTechnician({ id: "t-books" });
    const booked = { state: "booked", booked_from: "app", confirmed_at: since(1).toISOString() } as const;
    await aHold({ person_id: id, technician_id: "t-books", ...booked });
  };
  /** Another record, on a number of its own, once `has` is done on it, merged into the record `id`. */
  const mergedIn = async (id: string, has: (other: string) => Promise<unknown>) => {
    const other = await lead("Asha R", null);
    await has(other);
    const later = appFor("local", fakeDependencies({ now: () => since(2) }), {}, "ops");
    const answer = await post(later, `/api/clients/${id}/merge`, { other, spoke_to_client: true });
    expect(answer.status).toBe(200);
  };

  /** What may follow a number found to be somebody else's, by staff or by a call of ours. */
  const FOLLOWS = {
    writes: async (id: string) => {
      const answer = await writes("Wrong number", { from: (await mobileOf(id)) ?? "", at: since(1) });
      expect(answer.status).toBe(204);
    },
    speaks: (id: string) => lostWhoCalled(env.DB, id, since(1).toISOString()).run(),
    leavesDetails: (id: string) => aLead(id, { source: "form", created_at: since(1).toISOString() }),
    comesDue: async (id: string) => {
      await notedWrong(id, { try_on: "2026-09-28" });
      const lead = { personId: id, at: since(168).toISOString(), today: "2026-09-28" };
      await env.DB.batch(tryAgainStatements(env.DB, lead, since(168)));
    },
    isMerged: (id: string) =>
      mergedIn(id, (other) => aLead(other, { source: "form", created_at: since(1).toISOString() })),
    isMergedWithOneProved: (id: string) => mergedIn(id, proves),
    isMergedWithOneBooked: (id: string) => mergedIn(id, booksInTheApp),
    changesNumber: (id: string) =>
      env.DB.prepare("UPDATE people SET mobile_e164 = '+919876500003' WHERE id = ?1").bind(id).run(),
    provesNumber: (id: string) => proves(id),
    books: (id: string) => booksInTheApp(id),
    isTakenBack: (id: string) => post(ops, `/api/clients/${id}/lost`, { lost_reason: null }),
  } as const;

  it.each([
    ["they write from the number", "writes", 0],
    ["we speak to them", "speaks", 0],
    ["their details are left on the site again", "leavesDetails", 0],
    ["the day to try them again comes", "comesDue", 0],
    ["another record of theirs is merged in", "isMerged", 0],
    ["another record of theirs, whose number was proved, is merged in", "isMergedWithOneProved", 0],
    ["another record of theirs, which booked in the app, is merged in", "isMergedWithOneBooked", 0],
    ["a number of theirs is proved", "provesNumber", 0],
    ["they book in the app", "books", 0],
    ["their number changes", "changesNumber", 1],
    ["staff take the note back", "isTakenBack", 1],
  ] as const)("somebody never asked, noted by staff to have a wrong number, once %s", async (_, follows, alerts) => {
    const asha = await lead("Asha Rao", null);
    await setCity(asha, "Mumbai");
    await notedWrong(asha);
    await FOLLOWS[follows](asha);
    // Lost no more, whatever ended it, but where the number changed alone, or a hold is not yet a visit.
    const lost = env.DB.prepare("SELECT lost_reason FROM person_attribution WHERE person_id = ?1").bind(asha);
    const isStillLost = ["changesNumber", "books", "isMergedWithOneBooked"].includes(follows);
    expect(await lost.first("lost_reason")).toBe(isStillLost ? "wrong_number" : null);
    expect(await (await launch("400050")).json()).toMatchObject({ in_city: 1, alerts });
    expect(await told(asha)).toHaveLength(alerts);
  });

  it.each([
    ["another record of theirs, whose number was proved, is merged in", "isMergedWithOneProved"],
    ["another record of theirs, which booked in the app, is merged in", "isMergedWithOneBooked"],
    ["a number of theirs is proved", "provesNumber"],
    ["they book in the app", "books"],
  ] as const)("somebody never asked, whose number a call of ours found wrong, once %s", async (_, follows) => {
    const asha = await lead("Asha Rao", null);
    await setCity(asha, "Mumbai");
    await aCallTo(asha, { state: "ended", result: "wrong_number", seconds: 12 }, NOW);
    await FOLLOWS[follows](asha);
    expect(await (await launch("400050")).json()).toMatchObject({ in_city: 1, alerts: 0 });
    expect(await told(asha)).toEqual([]);
  });

  it("is not for someone who left the launch box empty, until they agree", async () => {
    const asha = await lead("Asha Rao");
    await writeRow(
      "waitlist_entries",
      { id: "w1", pincode: "560038", person_id: asha, contact_consent_at: AT, launch_alert: 0, created_at: AT },
      {},
    );
    await setCity(asha, "Mumbai");
    expect(await (await launch("400050")).json()).toMatchObject({ in_city: 1, alerts: 0 });
    await aConsent(asha, LAUNCHES);
    expect(await (await launch("400026")).json()).toMatchObject({ in_city: 1, alerts: 1 });
    expect(await told(asha)).toEqual(["400026"]);
  });

  it("goes on the consents the flows page says each of its messages needs", async () => {
    const goes = async (agreed: readonly Parameters<typeof aConsent>[1][]) => {
      const id = await lead("Asha Rao", null);
      for (const each of agreed) await aConsent(id, each);
      const launched = await composeLaunchAlert(env.DB, "400050", id, "local");
      const entry = { id, pincode: "560038", person_id: id, contact_consent_at: AT, launch_alert: 1, created_at: AT };
      await writeRow("waitlist_entries", entry, {});
      const joined = await composeWaitlistConfirmation(env.DB, id, id);
      // Past the consent, the alert stops at a pincode nobody has launched.
      return ["skip" in launched && launched.skip.startsWith("no consent"), "template" in joined && joined.template];
    };
    expect(await goes([])).toEqual([false, false]);
    expect(await goes([CONTACT, { ...LAUNCHES, granted: 0 }])).toEqual([true, "waitlist_listed_v1"]);
    expect(await goes([LAUNCHES])).toEqual([false, false]);
    expect(await goes([CONTACT])).toEqual([false, "waitlist_listed_alert_v1"]);
    expect(await goes([VISITS])).toEqual([false, false]);
    expect(await goes([CONTACT, LAUNCHES])).toEqual([false, "waitlist_listed_alert_v1"]);
    expect(["launch_alert_v1", "waitlist_listed_v1", "waitlist_listed_alert_v1"].map(consentOfMessage)).toEqual([
      "launches_if_asked",
      "contact",
      "contact_and_launches",
    ]);
  });

  it("leaves, saying we will tell them, for someone who joined and was never asked about launches", async () => {
    const claimed = async (id: string, no: Parameters<typeof aConsent>[1] | null) => {
      const agreed = await lead("Asha Rao");
      const entry = {
        id,
        pincode: "560038",
        person_id: agreed,
        contact_consent_at: AT,
        launch_alert: 1,
        created_at: AT,
      };
      await writeRow("waitlist_entries", entry, {});
      if (no !== null) await aConsent(agreed, { ...no, granted: 0 });
      const queued = { id, person_id: agreed, subject_id: id, state: "queued", created_at: AT } as const;
      await writeRow("outbound_messages", { ...queued, kind: "waitlist_confirmation" }, {});
      return claimSend(env.DB, id, NOW, { consent: "contact_and_launches", endsAtStop: false });
    };
    expect(await claimed("w1", null)).toEqual({ attempts: 1 });
    expect(await claimed("w2", LAUNCHES)).toEqual({ refused: "no consent to its kind of message" });
    expect(await claimed("w3", CONTACT)).toEqual({ refused: "no consent to its kind of message" });
  });

  it("does not leave for someone who has stopped us since it was queued, by a reply or by its own link", async () => {
    const [asha, kiran] = [await lead("Asha Rao"), await lead("Kiran Shah")];
    for (const id of [asha, kiran]) await setCity(id, "Mumbai");
    expect(await (await launch("400050")).json()).toMatchObject({ alerts: 2 });
    const mobileE164 = await env.DB.prepare("SELECT mobile_e164 FROM people WHERE id = ?1")
      .bind(asha)
      .first<string>("mobile_e164");
    await stopByReply(env.DB, { mobileE164: mobileE164 ?? "", requestId: "r", now: NOW }, () => Promise.resolve([]));
    const stopped = { purposes: ["whatsapp_launches"], source: "message_link", ipHash: null, requestId: "r" } as const;
    expect(await withdraw(env.DB, { ...stopped, personId: kiran, now: NOW })).toHaveLength(1);
    for (const id of [asha, kiran])
      expect(await composeLaunchAlert(env.DB, "400050", id, "local")).toHaveProperty("skip");

    // A link kept since before they were erased writes nothing of them.
    const gone = await lead("Dev Nair", null);
    await env.DB.prepare("UPDATE people SET erased_at = ?2 WHERE id = ?1").bind(gone, AT).run();
    expect(await withdraw(env.DB, { ...stopped, personId: gone, now: NOW })).toEqual([]);
    expect(await env.DB.prepare("SELECT 1 FROM consents WHERE person_id = ?1").bind(gone).first()).toBeNull();
  });
});

describe("the waitlist", () => {
  it("names a place on every row, with the state of one not ours", async () => {
    const names = ["400050", "411001", "201310", "999999", "500119"];
    // A delivery centre, which the directory puts in no state.
    await writeRow(
      "pincode_directory",
      { pincode: "500119", district: "NA", state: "NA", office_names: "", refreshed_on: "2026-09-01" },
      {},
    );
    for (const [nth, pincode] of names.entries())
      await writeRow(
        "waitlist_entries",
        {
          id: pincode,
          pincode,
          person_id: await lead(`Person ${String(nth)}`),
          contact_consent_at: AT,
          created_at: `2026-09-0${String(nth + 1)}T06:30:00.000Z`,
        },
        {},
      );
    const jaipur = await lead("Asha Rao");
    await setCity(jaipur, "Jaipur");
    expect((await listed()).map(({ pincode, place }) => [pincode, place])).toEqual([
      ["400050", "Mumbai"],
      ["411001", "Pune, Maharashtra"],
      ["201310", "Noida"],
      ["999999", null],
      ["500119", null],
      [null, "Jaipur, Rajasthan"],
    ]);
  });

  it("keeps the place of one with their own hair patch, a lead until we have serviced it and a client then", async () => {
    const [demo, served] = [await lead("Asha Rao"), await lead("Kabir Sen")];
    for (const id of [demo, served]) await setCity(id, "Mumbai");
    await aVisit({ person_id: demo, type: "consultation", status: "completed" });
    await aVisit({ person_id: served, type: "service", tier: "own_patch", status: "completed" });
    const { people } = await (
      await request(ops, "/api/waitlist/people?city=Mumbai")
    ).json<{ people: { id: string; is_lead: boolean }[] }>();
    expect(new Map(people.map(({ id, is_lead }) => [id, is_lead]))).toEqual(
      new Map([
        [demo, true],
        [served, false],
      ]),
    );
  });

  it("is kept to the caller's cities, its people too", async () => {
    await setCity(await lead("Asha Rao"), "Mumbai");
    await setCity(await lead("Kiran Shah"), "Bengaluru");
    await enforce();
    await listStaff("mumbai@maneman.test", ["growth:manage:city:Mumbai"]);
    const app = opsAs(staff("mumbai@maneman.test"));
    const { areas } = await (await request(app, "/api/waitlist")).json<{ areas: object[] }>();
    expect(areas).toMatchObject([{ city: "Mumbai" }]);
    const people = async (city: string) =>
      (await (await request(app, `/api/waitlist/people?city=${city}`)).json<{ people: unknown[] }>()).people.length;
    expect([await people("Mumbai"), await people("Bengaluru")]).toEqual([1, 0]);
  });

  it("keeps a record past its time only for someone who agreed to wait", async () => {
    const [agreed, never] = [await lead("Asha Rao"), await lead("Kiran Shah", null)];
    for (const id of [agreed, never]) await setCity(id, "Mumbai");
    await env.DB.prepare("UPDATE people SET created_at = '2020-01-01T00:00:00.000Z'").run();
    expect(await dormantPeople(env.DB, NOW, 10)).toEqual([never]);
  });
});

describe("joining the waitlist by a pincode", () => {
  const joins = (pincode: string) =>
    request(site(), "/api/waitlist", siteForm({ ...VISITOR, pincode, contact_consent: true, launch_alert: false }), {
      CRM_QUEUE: fakeQueue(),
    });
  const cityNow = async () => {
    const id = (await env.DB.prepare("SELECT id FROM people").first<string>("id")) ?? "";
    const { city } = await (await request(ops, `/api/clients/${id}`)).json<{ city: { name: string | null } }>();
    return { id, name: city.name };
  };

  it("gives their page its city, ours or not, unless staff set one", async () => {
    expect((await joins("411001")).status).toBe(201);
    const { id, name } = await cityNow();
    expect(name).toBe("Pune");
    await setCity(id, "Jaipur");
    expect((await joins("201310")).status).toBe(201);
    expect((await cityNow()).name).toBe("Jaipur");
  });

  it("lists a pincode we do not hold as one to add, with a place and no city of ours", async () => {
    expect((await joins("411001")).status).toBe(201);
    expect((await joins("201310")).status).toBe(201);
    expect(await listed()).toMatchObject([
      { pincode: "201310", city: null, place: "Noida" },
      { pincode: "411001", city: null, place: "Pune, Maharashtra" },
    ]);
  });

  it("gives an entry with no city its own as they join again", async () => {
    expect((await joins("411001")).status).toBe(201);
    const { id } = await cityNow();
    await env.DB.prepare("UPDATE waitlist_entries SET city = NULL").run();
    expect((await joins("411001")).status).toBe(201);
    expect(await entriesOf(id)).toMatchObject([{ pincode: "411001", city: "Pune" }]);
    // Waiting there by a pincode, they take no second place for it.
    await setCity(id, "Pune");
    expect(await entriesOf(id)).toHaveLength(1);
  });

  it("takes the place of waiting for that city alone", async () => {
    expect((await joins("411001")).status).toBe(201);
    const { id } = await cityNow();
    await setCity(id, "Mumbai");
    expect(await entriesOf(id)).toHaveLength(2);
    expect((await joins("400001")).status).toBe(201);
    expect(await entriesOf(id)).toMatchObject([{ pincode: "400001", city: "Mumbai" }, { pincode: "411001" }]);
  });
});
