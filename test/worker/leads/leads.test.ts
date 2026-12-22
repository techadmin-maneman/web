// Leads, whom Growth follow up until their first fit (docs/decisions/0413-leads-for-growth.md): who has each, where each
// stands, when they are contacted next, a contact logged with what it told us, one lost and tried again, and what Growth
// may do for a lead and for nobody else. NOW is noon on a Monday in India. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { careForTheFitted } from "../../../src/domain/care/care-people.ts";
import { giveLeadOwners, leadsLeftBehind } from "../../../src/domain/leads/lead-owners.ts";
import { tryLostAgain } from "../../../src/domain/leads/try-again.ts";
import { DAY_MS } from "../../../src/lib/durations.ts";
import { CARE_HOURS } from "../../../src/policy/care-hours.ts";
import { HEARD_FROM_CODES } from "../../../src/policy/heard-from.ts";
import { DECLARED_CHANNELS } from "../../../src/policy/channels.ts";
import { captureLogs, markDatabase, NOW, request, savedAddress } from "../helpers.ts";
import { aChat, aChatMessage, aConsent, aLead, anAddress, aPerson, aVisit } from "../fixtures/index.ts";
import { enforce, holdRole, listStaff, opsAs, person, post } from "../ops/staff-fixtures.ts";

const NEHA = "neha@maneman.test";
const POOJA = "pooja@maneman.test";
const ASHA = "asha@maneman.test";
const DISPATCH = "dispatch@maneman.test";

const neha = () => opsAs(person(NEHA));
const asha = () => opsAs(person(ASHA));
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
const inDays = (days: number) => new Date(NOW.getTime() + days * DAY_MS).toISOString();

/** A patch of which nothing but its type is said. */
const UNSAID = { brand: null, fitted_month: null, last_service_date: null };

interface Lead {
  readonly id: string;
  readonly step: string;
  readonly city: string | null;
  readonly tries: number;
  readonly owner: string | null;
  readonly last: { readonly kind: string; readonly outcome: string | null } | null;
  readonly next: { readonly at: string; readonly why: string; readonly late: boolean } | null;
  readonly patch: { readonly kind: string; readonly ends_month: string | null } | null;
  readonly lost: { readonly label: string; readonly try_on: string | null } | null;
  readonly no_contact: boolean;
}
interface Page {
  readonly leads: Lead[];
  readonly counts: Record<string, number>;
  readonly due: number;
  readonly owners: string[];
  readonly choices: {
    readonly lost_reasons: { readonly code: string; readonly label: string }[];
    readonly tries: number;
  };
  readonly next_cursor: string | null;
}

const find = async (asked: object = {}, app = neha()): Promise<Page> => {
  const answer = await post(app, "/api/leads/find", asked);
  expect(answer.status).toBe(200);
  return answer.json<Page>();
};
const record = async (id: string) =>
  (await request(neha(), `/api/leads/${id}`)).json<{
    lead: Lead;
    team: string[];
  }>();
const contact = (id: string, body: object, app = neha()) =>
  post(app, `/api/leads/${id}/contacts`, { way: "call", outcome: "spoke", ...body });
const leadOf = async (id: string): Promise<Lead> => (await record(id)).lead;
const fieldsOf = async (answer: Response) => (await answer.json<{ error: { fields?: string[] } }>()).error.fields;
const ownerOf = (id: string) =>
  env.DB.prepare("SELECT email FROM lead_owners WHERE person_id = ?1").bind(id).first<string | null>("email");

const aPersonsId = async (row: Parameters<typeof aPerson>[0] = {}): Promise<string> => (await aPerson(row)).id ?? "";

/** Their chat on WhatsApp, waiting on us since they last wrote, this many minutes ago. */
const chatOf = async (id: string, minutes = 60): Promise<string> => {
  const mobile = await env.DB.prepare("SELECT mobile_e164 FROM people WHERE id = ?1")
    .bind(id)
    .first<string>("mobile_e164");
  await env.DB.prepare("DELETE FROM conversations WHERE person_id = ?1").bind(id).run();
  const at = ago(minutes);
  return (await aChat({ person_id: id, mobile_e164: mobile ?? "", last_inbound_at: at, last_message_at: at })).id ?? "";
};

/** Someone who left their details on the site, agreeing to a call, this many minutes ago. */
async function aFormLead(minutes = 5, row: object = {}): Promise<string> {
  const id = await aPersonsId({ contactable: 1, created_at: ago(minutes), ...row });
  await aLead(id, { source: "form", created_at: ago(minutes) });
  return id;
}

/** Whose copy in Zoho is owed a change. */
const toldZoho = async (): Promise<string[]> =>
  (await env.DB.prepare("SELECT person_id FROM crm_contact_updates").all<{ person_id: string }>()).results.map(
    ({ person_id: id }) => id,
  );

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  for (const email of [NEHA, POOJA, ASHA, DISPATCH]) await listStaff(email, []);
  await holdRole(NEHA, "growth");
  await holdRole(POOJA, "growth");
  await holdRole(ASHA, "care_agent");
  await holdRole(DISPATCH, "dispatcher");
  await enforce();
});

describe("who is a lead", () => {
  const isClient = async (id: string) => {
    const answer = await request(asha(), "/api/clients");
    return (await answer.json<{ clients: { id: string }[] }>()).clients.some((client) => client.id === id);
  };

  it("is somebody with a demo alone, until their own hair patch is serviced, and then a client", async () => {
    const [demo, serviced] = [await aFormLead(30), await aFormLead(20)];
    await aVisit({ person_id: demo, type: "consultation", status: "completed", window_start: ago(600) });
    const service = { person_id: serviced, type: "service", tier: "own_patch", window_start: ago(60) } as const;
    const { id: visit = "" } = await aVisit({ ...service, status: "scheduled" });
    expect((await find()).leads.map(({ id }) => id).sort()).toEqual([demo, serviced].sort());
    expect([await isClient(demo), await isClient(serviced)]).toEqual([false, false]);

    await env.DB.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?1").bind(visit).run();
    expect((await find()).leads.map(({ id }) => id)).toEqual([demo]);
    expect([await isClient(demo), await isClient(serviced)]).toEqual([false, true]);
    // They leave Growth's hands, and Care's take them.
    await giveLeadOwners(env.DB, NOW);
    expect([await ownerOf(demo), await ownerOf(serviced)]).toEqual([NEHA, null]);
    await careForTheFitted(env.DB, { since: ago(6000), now: NOW });
    const cared = await env.DB.prepare("SELECT person_id FROM care_owners").all<{ person_id: string }>();
    expect(cared.results).toEqual([{ person_id: serviced }]);
  });

  it("is still somebody whose one visit closed with neither a decision nor a piece", async () => {
    const id = await aFormLead();
    const { id: visit = "" } = await aVisit({
      ...{ person_id: id, type: "first_fit", status: "completed", one_visit: "booked", window_start: ago(60) },
    });
    expect((await find()).leads.map((lead) => lead.id)).toEqual([id]);
    await env.DB.prepare("UPDATE appointments SET one_visit = 'fitted' WHERE id = ?1").bind(visit).run();
    expect((await find()).leads).toEqual([]);
  });
});

describe("a lead's owner", () => {
  it("is whoever in Growth has the fewest open, one lost or fitted counting for neither", async () => {
    const [one, two, three] = [await aFormLead(30), await aFormLead(20), await aFormLead(10)];
    expect(await giveLeadOwners(env.DB, NOW)).toBe(3);
    expect([await ownerOf(one), await ownerOf(two), await ownerOf(three)]).toEqual([NEHA, POOJA, NEHA]);
    expect(await giveLeadOwners(env.DB, NOW)).toBe(0);

    await contact(one, { outcome: "not_interested", lost: { reason: "price" } });
    await aVisit({ person_id: three, type: "first_fit", status: "completed", window_start: ago(60) });
    const four = await aFormLead(5);
    await giveLeadOwners(env.DB, NOW);
    expect(await ownerOf(four)).toBe(NEHA);
  });

  it("waits while nobody is in Growth, and for another once theirs leaves", async () => {
    const id = await aFormLead();
    await env.DB.prepare("UPDATE staff SET active = 0 WHERE email IN (?1, ?2)").bind(NEHA, POOJA).run();
    expect(await giveLeadOwners(env.DB, NOW)).toBe(0);
    await env.DB.prepare("UPDATE staff SET active = 1").run();
    await giveLeadOwners(env.DB, NOW);
    expect(await ownerOf(id)).toBe(NEHA);

    expect(await leadsLeftBehind(env.DB, NOW)).toBe(0);
    await env.DB.prepare("DELETE FROM staff_roles WHERE email = ?1").bind(NEHA).run();
    expect(await leadsLeftBehind(env.DB, NOW)).toBe(1);
    await giveLeadOwners(env.DB, NOW);
    expect(await ownerOf(id)).toBe(POOJA);
  });

  it("is moved by a Growth manager to another of the team, audited, and to nobody else", async () => {
    const id = await aFormLead();
    await giveLeadOwners(env.DB, NOW);
    expect((await post(asha(), `/api/leads/${id}/owner`, { email: POOJA })).status).toBe(403);
    const toCare = await post(neha(), `/api/leads/${id}/owner`, { email: ASHA });
    expect([toCare.status, await fieldsOf(toCare)]).toEqual([400, ["email"]]);
    const moved = await post(neha(), `/api/leads/${id}/owner`, { email: POOJA });
    expect(await moved.json()).toMatchObject({ owner: POOJA });
    const entry = await env.DB.prepare(
      "SELECT actor, subject_id, detail FROM audit_log WHERE action = 'lead.owner'",
    ).first<{ actor: string; subject_id: string; detail: string }>();
    expect(entry).toEqual({ actor: NEHA, subject_id: id, detail: JSON.stringify({ from: NEHA, to: POOJA }) });
  });

  it("is not given a client, whose Care person comes with their first fit", async () => {
    const id = await aFormLead(60);
    await aVisit({ person_id: id, type: "first_fit", status: "completed", window_start: ago(30) });
    expect(await giveLeadOwners(env.DB, NOW)).toBe(0);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM lead_owners").first("n")).toBe(0);
    expect(await careForTheFitted(env.DB, { since: ago(600), now: NOW })).toBe(1);
    expect(await env.DB.prepare("SELECT email FROM care_owners WHERE person_id = ?1").bind(id).first("email")).toBe(
      ASHA,
    );
    expect(await careForTheFitted(env.DB, { since: ago(600), now: NOW })).toBe(0);
  });
});

describe("where a lead stands", () => {
  it("is new, then tried, then in touch, as calls are logged", async () => {
    const id = await aFormLead();
    expect(await leadOf(id)).toMatchObject({ step: "new", tries: 0, last: null, next: { why: "new", late: false } });
    // Fifteen minutes from when they left their details, in Care's hours.
    expect((await leadOf(id)).next?.at).toBe(ago(-10));

    await contact(id, { outcome: "no_answer", follow_up_at: inDays(1) });
    await contact(id, { outcome: "no_answer", follow_up_at: inDays(2) });
    expect(await leadOf(id)).toMatchObject({
      step: "trying",
      tries: 2,
      last: { kind: "contact", outcome: "no_answer" },
      next: { at: inDays(2), why: "follow_up", late: false },
    });
    await contact(id, { outcome: "later", follow_up_at: inDays(3) });
    expect(await leadOf(id)).toMatchObject({ step: "talking", tries: 0 });
  });

  it("is owed a call once they wrote first, through our answer, and in touch once they write back", async () => {
    const id = await aPersonsId({ created_at: ago(90) });
    const chat = await chatOf(id, 90);
    await aLead(id, { source: "whatsapp", created_at: ago(90) });
    await aChatMessage({
      conversation_id: chat,
      direction: "in",
      author: "client",
      sent_at: ago(90),
      text: "How much is it?",
    });
    await aChatMessage({
      conversation_id: chat,
      direction: "out",
      author: "auto",
      sent_at: ago(89),
      text: "We are closed.",
    });
    expect(await leadOf(id)).toMatchObject({ step: "new", next: { why: "new", late: true } });
    await aChatMessage({
      conversation_id: chat,
      direction: "out",
      author: NEHA,
      sent_at: ago(10),
      text: "From Rs. 40,000.",
    });
    expect(await leadOf(id)).toMatchObject({ step: "trying", last: { kind: "replied" }, next: { why: "again" } });
    await aChatMessage({ conversation_id: chat, direction: "in", author: "client", sent_at: ago(5), text: "Okay." });
    expect(await leadOf(id)).toMatchObject({ step: "talking" });
    expect((await leadOf(id)).next?.why).not.toBe("new");
  });

  it("is booked while a visit is to come, deciding once consulted, and gone from Leads once fitted", async () => {
    const id = await aFormLead();
    await contact(id, { follow_up_at: inDays(1) });
    const { id: visit = "" } = await aVisit({ person_id: id, type: "consultation", window_start: inDays(2) });
    expect(await leadOf(id)).toMatchObject({ step: "booked", next: null });
    // Cancelled, what was to be followed up still is.
    await env.DB.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?1").bind(visit).run();
    expect(await leadOf(id)).toMatchObject({ step: "talking", next: { why: "follow_up" } });
    // Done, it is said already.
    await env.DB.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?1").bind(visit).run();
    expect(await leadOf(id)).toMatchObject({ step: "deciding", next: null });
    await aVisit({ person_id: id, type: "first_fit", status: "completed", window_start: inDays(3) });
    expect((await request(neha(), `/api/leads/${id}`)).status).toBe(404);
    expect((await find()).leads).toEqual([]);
  });

  it("counts a call from them as a contact, with the city they said", async () => {
    const body = {
      name: "Karan Bhatia",
      mobile: "9810004101",
      channel: DECLARED_CHANNELS[0],
      pincode: "122018",
      city: "Delhi",
    };
    const answer = await post(neha(), "/api/leads/call", body);
    expect(answer.status).toBe(200);
    const { person_id: id } = await answer.json<{ person_id: string }>();
    expect(await leadOf(id)).toMatchObject({
      step: "talking",
      city: "Delhi",
      last: { kind: "contact", outcome: "spoke" },
    });
  });
});

describe("the list", () => {
  it("has the next to contact first, then those with nothing set, and narrows by each thing asked", async () => {
    const soon = await aFormLead(5);
    const late = await aFormLead(60 * 24 * 3);
    const quiet = await aFormLead(60 * 24 * 2, { name: "Vivek Chauhan" });
    await contact(late, {
      follow_up_at: inDays(1),
      patch: { brand: "Norvane", kind: "silk", fitted_month: "2026-06", last_service_date: "2026-09-01" },
    });
    await env.DB.prepare("UPDATE lead_follow_ups SET at = ?1 WHERE person_id = ?2").bind(ago(60), late).run();
    await contact(quiet, { patch: { ...UNSAID, kind: "none" }, city: "Delhi" });
    await giveLeadOwners(env.DB, NOW);

    const all = await find();
    expect(all.leads.map(({ id }) => id)).toEqual([late, soon, quiet]);
    expect(all.counts).toEqual({ open: 3, new: 1, trying: 0, talking: 2, booked: 0, deciding: 0, lost: 0 });
    expect([all.due, all.owners]).toEqual([2, [NEHA, POOJA]]);

    const ids = async (asked: object) => (await find(asked)).leads.map(({ id }) => id);
    expect(await ids({ follow_up: "overdue" })).toEqual([late]);
    expect(await ids({ follow_up: "none" })).toEqual([quiet]);
    expect(await ids({ patch: "wears" })).toEqual([late]);
    expect((await find({ patch: "wears" })).leads[0]?.patch).toEqual({
      ...{ brand: "Norvane", kind: "silk", ends_month: "2026-12" },
      ...{ last_service_on: "2026-09-01", next_service_on: "2026-10-01" },
    });
    expect(await ids({ patch: "none" })).toEqual([quiet]);
    expect(await ids({ patch: "not_asked" })).toEqual([soon]);
    expect(await ids({ city: "Delhi" })).toEqual([quiet]);
    expect(await ids({ step: "new" })).toEqual([soon]);
    expect(await ids({ joined_from: "2026-09-21" })).toEqual([soon]);
    expect(await ids({ joined_to: "2026-09-18" })).toEqual([late]);
    expect(await ids({ text: "vivek" })).toEqual([quiet]);
    expect(await ids({ owner: (await ownerOf(soon)) ?? "" })).toContain(soon);
    expect(await ids({ owner: "" })).toEqual([]);
    // The steps count what the rest of the filter finds.
    expect((await find({ city: "Delhi", step: "new" })).counts).toMatchObject({ open: 1, new: 0, talking: 1 });
  });

  it("comes a page at a time, and holds nobody who is no lead", async () => {
    for (let n = 0; n < 51; n += 1) await aFormLead(n + 1);
    const erased = await aPersonsId({ erased_at: ago(1) });
    const supplier = await aPersonsId({ not_client_at: ago(1) });
    const first = await find();
    expect([first.leads.length, first.counts.open]).toEqual([50, 51]);
    const second = await find({ cursor: first.next_cursor });
    expect([second.leads.length, second.next_cursor]).toEqual([1, null]);
    const all = [...first.leads, ...second.leads].map(({ id }) => id);
    expect(all).not.toContain(erased);
    expect(all).not.toContain(supplier);
  });

  it("keeps to the caller's cities", async () => {
    await listStaff("delhi@maneman.test", ["growth:view:city:Delhi"]);
    const here = await aFormLead();
    await contact(here, { city: "Delhi" });
    await aFormLead();
    const delhi = opsAs(person("delhi@maneman.test"));
    expect((await find({}, delhi)).leads.map(({ id }) => id)).toEqual([here]);
  });
});

describe("a contact", () => {
  it("is kept with its note, which the log of what staff did leaves out", async () => {
    const id = await aFormLead(120);
    const due = inDays(1);
    await contact(id, { outcome: "later", note: "Free after Monday.", follow_up_at: due });
    expect(await env.DB.prepare("SELECT note FROM lead_contacts WHERE person_id = ?1").bind(id).first("note")).toBe(
      "Free after Monday.",
    );
    // The log of what staff did outlives an erasure, so it holds no word of the note.
    const { detail } = (await env.DB.prepare("SELECT detail FROM audit_log WHERE action = 'lead.contact'").first<{
      detail: string;
    }>()) ?? { detail: "" };
    expect(JSON.parse(detail)).toEqual({ way: "call", outcome: "later", follow_up: true, follow_up_at: due });
  });

  it("takes the place of the follow-up before it, or leaves none", async () => {
    const id = await aFormLead();
    await contact(id, { follow_up_at: inDays(1) });
    await contact(id, {});
    expect((await leadOf(id)).next).toBeNull();
  });

  it("records the patch they wear, whose end brings the next call, and keeps that they asked us not to call", async () => {
    const id = await aFormLead();
    const patch = { ...UNSAID, kind: "french_lace", fitted_month: "2026-05" };
    await contact(id, { patch });
    expect(await leadOf(id)).toMatchObject({
      patch: { kind: "french_lace", ends_month: "2026-11" },
      next: { why: "patch_ending", late: false },
    });
    await env.DB.prepare("UPDATE current_patches SET calls_stopped_at = ?1").bind(ago(1)).run();
    await contact(id, { patch: { ...patch, fitted_month: "2026-06" } });
    expect((await leadOf(id)).next).toBeNull();
  });

  it.each([
    [{ follow_up_at: ago(60) }, "follow_up_at"],
    [{ follow_up_at: inDays(400) }, "follow_up_at"],
    [{ city: "Atlantis" }, "city"],
    [{ outcome: "not_interested" }, "lost"],
    [{ outcome: "wrong" }, "lost"],
    [{ outcome: "spoke", lost: { reason: "price" } }, "lost"],
    [{ outcome: "no_answer", lost: { reason: "price" }, follow_up_at: inDays(1) }, "follow_up_at"],
    [{ outcome: "not_interested", lost: { reason: "nobody_says_this" } }, "lost.reason"],
    [{ outcome: "not_interested", lost: { reason: "price", try_on: "2026-09-21" } }, "lost.try_on"],
    [{ outcome: "not_interested", lost: { reason: "price", try_on: "2027-01-04", no_contact: true } }, "lost.try_on"],
    [{ patch: { ...UNSAID, kind: "none", fitted_month: "2026-04" } }, "patch.kind"],
  ])("is refused where it cannot be so, and keeps nothing of it: %j", async (wrong, field) => {
    const id = await aFormLead();
    const refused = await contact(id, wrong);
    expect([refused.status, await fieldsOf(refused)]).toEqual([400, [field]]);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM lead_contacts").first("n")).toBe(0);
  });
});

describe("a lead lost", () => {
  it("leaves every list until the day they are tried again, then is open, to be contacted that morning", async () => {
    const id = await aFormLead();
    const offered = (await find()).choices.lost_reasons.map(({ code }) => code);
    expect(offered).toEqual(expect.arrayContaining(["price", "never_answered", "wrong_number"]));
    const lost = { reason: "never_answered", try_on: "2026-10-05" };
    expect((await contact(id, { outcome: "no_answer", lost })).status).toBe(200);
    expect((await find()).leads).toEqual([]);
    const [listed] = (await find({ step: "lost" })).leads;
    expect(listed).toMatchObject({ id, next: null, lost: { label: "Never answered", try_on: "2026-10-05" } });

    // In a flow, which is told of the change by a row of its own: the lead opened is counted once all the same.
    await env.DB.prepare(
      `INSERT INTO flow_runs (id, flow_id, version, person_id, subject_kind, subject_id, event, counted_from, moment_at, started_at)
       VALUES ('run', 'own', 1, ?1, 'person', ?1, 'own_patch_marked', '2026-09-21', '2026-09-21', '2026-09-21')`,
    )
      .bind(id)
      .run();
    const on = (day: string) => new Date(`${day}T04:00:00.000Z`);
    expect(await tryLostAgain(env.DB, { now: on("2026-10-04"), hours: CARE_HOURS })).toBe(0);
    expect(await tryLostAgain(env.DB, { now: on("2026-10-05"), hours: CARE_HOURS })).toBe(1);
    expect(await leadOf(id)).toMatchObject({ step: "trying", lost: null, next: { why: "try_again" } });
    expect(await tryLostAgain(env.DB, { now: on("2026-10-05"), hours: CARE_HOURS })).toBe(0);
  });

  it("comes back by leaving their details again, or booking", async () => {
    const lose = (id: string) =>
      contact(id, { outcome: "not_interested", lost: { reason: "price", objection: "In March" } });
    const form = await aFormLead();
    await lose(form);
    await aLead(form, { source: "form", created_at: inDays(1) });
    expect((await leadOf(form)).lost).toBeNull();
    const booker = await aFormLead();
    await lose(booker);
    await aVisit({ person_id: booker, type: "consultation", window_start: inDays(3), first_seen_at: inDays(1) });
    expect(await leadOf(booker)).toMatchObject({ step: "booked", lost: null });
  });

  it("leaves Zoho's copy to hear only of one who asked not to be contacted, however it was told", async () => {
    const [lost, told] = [await aFormLead(), await aFormLead()];
    await contact(lost, { outcome: "not_interested", lost: { reason: "price" } });
    await post(neha(), `/api/clients/${lost}/lost`, { lost_reason: "other" });
    expect(await toldZoho()).toEqual([]);
    await contact(told, { outcome: "not_interested", lost: { reason: "price", no_contact: true } });
    expect(await toldZoho()).toEqual([told]);
  });

  it("who asked not to be contacted is sent nothing more, called about nothing, and tried again never", async () => {
    const id = await aFormLead();
    await aConsent(id, { purpose: "whatsapp_visits", granted: 1 });
    await contact(id, { patch: { ...UNSAID, kind: "silk", fitted_month: "2026-04" } });
    const answer = await post(neha(), `/api/clients/${id}/lost`, { lost_reason: "price", no_contact: true });
    expect(answer.status).toBe(204);
    expect(await env.DB.prepare("SELECT contactable FROM people WHERE id = ?1").bind(id).first("contactable")).toBe(0);
    expect(await toldZoho()).toEqual([id]);
    const { results } = await env.DB.prepare(
      `SELECT purpose, granted, source FROM consents c WHERE person_id = ?1
         AND rowid = (SELECT MAX(rowid) FROM consents l WHERE l.person_id = ?1 AND l.purpose = c.purpose) ORDER BY purpose`,
    )
      .bind(id)
      .all();
    expect(results).toEqual([
      { purpose: "whatsapp_launches", granted: 0, source: "told_staff" },
      { purpose: "whatsapp_visits", granted: 0, source: "told_staff" },
    ]);
    expect(await leadOf(id)).toMatchObject({ lost: { try_on: null }, no_contact: true });
    // Reopened, they are a lead again; what they asked stands until they agree again.
    expect((await post(neha(), `/api/clients/${id}/lost`, { lost_reason: null })).status).toBe(204);
    expect(await leadOf(id)).toMatchObject({ lost: null, no_contact: true, next: null });
    expect(await env.DB.prepare("SELECT contactable FROM people WHERE id = ?1").bind(id).first("contactable")).toBe(0);
  });
});

describe("what Growth may do", () => {
  const growthsCalls = (id: string): [string, object][] => [
    [`/api/clients/${id}/city`, { city: "Delhi" }],
    [`/api/clients/${id}/birth-year`, { birth_year: 1984 }],
    [`/api/clients/${id}/lost`, { lost_reason: "price" }],
    [`/api/clients/${id}/heard-from`, { heard_from: HEARD_FROM_CODES[0] }],
    [`/api/clients/${id}/current-patch`, { ...UNSAID, kind: "silk", calls_stopped: false }],
  ];

  it("is the lead's own, and is refused for the same person once they are a client", async () => {
    const id = await aFormLead();
    for (const [path, body] of growthsCalls(id))
      expect([path, (await post(neha(), path, body)).status < 300]).toEqual([path, true]);
    const booking = {
      client: id,
      kind: "consultation",
      date: "2026-09-24",
      window: "morning",
      starts_at: "2026-09-24T04:30:00.000Z",
    };
    expect((await post(neha(), "/api/visits", booking)).status).not.toBe(403);
    expect((await request(neha(), `/api/visits/availability?client=${id}&kind=consultation`)).status).toBe(200);

    await aVisit({ person_id: id, type: "first_fit", status: "completed", window_start: ago(60) });
    for (const [path, body] of growthsCalls(id))
      expect([path, (await post(neha(), path, body)).status]).toEqual([path, 403]);
    expect((await post(neha(), "/api/visits", booking)).status).toBe(403);
    expect((await request(neha(), `/api/visits/availability?client=${id}&kind=consultation`)).status).toBe(403);
  });

  it("reaches a lead's chat, and no client's", async () => {
    const lead = await aFormLead();
    const client = await aPersonsId();
    await aVisit({ person_id: client, type: "first_fit", status: "completed", window_start: ago(60) });
    const [theirs, other] = [await chatOf(lead), await chatOf(client)];
    const note = (chat: string) => post(neha(), `/api/conversations/${chat}/notes`, { text: "Called them." });
    expect([(await note(theirs)).status, (await note(other)).status]).toEqual([200, 403]);
    expect((await post(neha(), `/api/conversations/${crypto.randomUUID()}/notes`, { text: "x" })).status).toBe(403);
  });

  it("is nothing more: no erasure, no name, no hair profile, and a body that names nobody is refused", async () => {
    const id = await aFormLead();
    expect((await post(neha(), `/api/clients/${id}/erasure`, { confirm: true })).status).toBe(403);
    expect((await post(neha(), `/api/clients/${id}/name`, { name: "Someone Else" })).status).toBe(403);
    expect((await post(neha(), `/api/clients/${id}/hair-profile`, {})).status).toBe(403);
    expect((await post(neha(), "/api/visits", {})).status).toBe(403);
    expect((await post(neha(), "/api/visits", { client: 7 })).status).toBe(403);
  });

  it("is told to the console, with what it may do for a lead apart", async () => {
    const said = async (email: string) =>
      (
        await (
          await request(opsAs(person(email)), "/api/whoami")
        ).json<{
          staff: { may_call: string[]; may_call_for_leads?: string[] };
        }>()
      ).staff;
    const growth = await said(NEHA);
    expect(growth.may_call).toContain("POST /api/leads/{id}/contacts");
    expect(growth.may_call).not.toContain("POST /api/visits");
    expect(growth.may_call_for_leads).toEqual(
      expect.arrayContaining(["POST /api/visits", "POST /api/clients/{id}/lost"]),
    );
    expect((await said(ASHA)).may_call_for_leads).toBeUndefined();
  });

  it("lets Care log a contact with a lead too, and a dispatcher none", async () => {
    const id = await aFormLead();
    expect((await contact(id, {}, asha())).status).toBe(200);
    expect((await contact(id, {}, opsAs(person(DISPATCH)))).status).toBe(403);
  });
});

describe("a client's city", () => {
  it("is the one staff set, or none of ours, until they have an address with us", async () => {
    // Someone else's address, whose pincode is one we serve.
    await savedAddress(await aPersonsId(), "122018");
    const id = await aPersonsId();
    await aLead(id, { source: "form", pincode: "122018", pincode_at: ago(5) });
    const set = async (city: string | null) =>
      (await post(asha(), `/api/clients/${id}/city`, { city })).json<{
        name: string | null;
        set: string | null;
        by_address: boolean;
      }>();
    expect(await set(null)).toMatchObject({ name: "Gurgaon", set: null });
    expect(await set("Delhi")).toMatchObject({ name: "Delhi", set: "Delhi", by_address: false });
    expect(await set("elsewhere")).toMatchObject({ name: null, set: "elsewhere" });
    const refused = await post(asha(), `/api/clients/${id}/city`, { city: "Atlantis" });
    expect([refused.status, await fieldsOf(refused)]).toEqual([400, ["city"]]);
    await anAddress(id);
    expect(await set("Delhi")).toMatchObject({ name: "Gurgaon", set: "Delhi", by_address: true });
  });
});
