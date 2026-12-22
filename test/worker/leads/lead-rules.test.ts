// Who is a lead, where each stands and what is read of them, rule by rule (docs/decisions/0413-leads-for-growth.md):
// each test holds one condition of the queries under src/domain/leads/ and src/domain/clients/leads.ts. NOW is noon on a
// Monday in India. Every name and number is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { giveLeadOwners, growthTeam, leadsLeftBehind } from "../../../src/domain/leads/lead-owners.ts";
import { leadStopStatements } from "../../../src/domain/leads/stopped.ts";
import { addDays, indiaDate } from "../../../src/lib/india-time.ts";
import { aConsent, aLead, aPerson, aVisit, keepUpVisits } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { appFor, fakeDependencies, fakeQueue, LOCAL_SETTINGS, NOW, request } from "../helpers.ts";
import { listStaff, opsAs, person, post } from "../ops/staff-fixtures.ts";
import {
  aChatWith,
  aFormLead,
  ago,
  aPersonsId,
  contact,
  growthTeamOfTwo,
  inDays,
  type Lead,
  leadOf,
  lose,
  mobileOf,
  neha,
  NEHA,
  OURS,
  ownerOf,
  POOJA,
  tasks,
  THEIRS,
} from "./lead-fixtures.ts";

beforeEach(growthTeamOfTwo);

describe("the Growth team", () => {
  it("is those given a Growth role everywhere, not in one city", async () => {
    await env.DB.prepare("UPDATE staff_roles SET geography = 'city', place = 'Gurgaon' WHERE email = ?1")
      .bind(POOJA)
      .run();
    expect((await growthTeam(env.DB)).map(({ email }) => email)).toEqual([NEHA]);
  });

  it("shares by the leads each has open, one lost counting for nobody", async () => {
    const [one, two] = [await aFormLead(40), await aFormLead(30)];
    await giveLeadOwners(env.DB, NOW);
    expect([await ownerOf(one), await ownerOf(two)]).toEqual([NEHA, POOJA]);
    await contact(two, { outcome: "not_interested", lost: { reason: "price" } });
    const three = await aFormLead(5);
    await giveLeadOwners(env.DB, NOW);
    expect(await ownerOf(three)).toBe(POOJA);
  });

  it("lets go of the leads of one switched off, whose role stands", async () => {
    const id = await aFormLead();
    await giveLeadOwners(env.DB, NOW);
    await env.DB.prepare("UPDATE staff SET active = 0 WHERE email = ?1").bind(NEHA).run();
    expect(await leadsLeftBehind(env.DB, NOW)).toBe(1);
    expect(await ownerOf(id)).toBeNull();
  });

  it("answers the chats of the leads it has: one nobody has yet, and a client’s, are Care’s", async () => {
    const waiting = [300, THEIRS] as const;
    const theirs = await aFormLead(400);
    await giveLeadOwners(env.DB, NOW);
    const chat = await aChatWith(theirs, waiting);
    const nobodys = await aChatWith(await aFormLead(400), waiting);
    const client = await aFormLead(400);
    await env.DB.prepare("UPDATE lead_owners SET email = ?2 WHERE person_id = ?1").bind(client, NEHA).run();
    await aVisit({ person_id: client, type: "first_fit", status: "completed", window_start: ago(900) });
    const clients = await aChatWith(client, waiting);
    await env.DB.prepare("UPDATE conversations SET state = 'open', last_inbound_at = ?1").bind(ago(300)).run();
    expect(await tasks("lead_chat")).toEqual([chat]);
    expect((await tasks("unanswered_chat")).sort()).toEqual([nobodys, clients].sort());
  });
});

describe("a lead's chat waiting on us", () => {
  it("leaves the board on a call that reached them, with how and who, not on one that did not", async () => {
    const id = await aFormLead(400);
    await giveLeadOwners(env.DB, NOW);
    const chat = await aChatWith(id, [300, THEIRS]);
    await env.DB.prepare("UPDATE conversations SET state = 'open', last_inbound_at = ?1").bind(ago(300)).run();
    expect(await tasks("lead_chat")).toEqual([chat]);

    expect((await contact(id, { outcome: "no_answer" })).status).toBe(200);
    expect(await tasks("lead_chat")).toEqual([chat]);
    expect((await leadOf(id)).next).toMatchObject({ why: "reply" });

    expect((await contact(id, { outcome: "spoke" })).status).toBe(200);

    expect(await tasks("lead_chat")).toEqual([]);
    expect((await leadOf(id)).next).toBeNull();
    const exit = await env.DB.prepare(
      "SELECT how, closed_by, person_id FROM task_exits WHERE task_group = 'lead_chat' AND subject_id = ?1",
    )
      .bind(chat)
      .first();
    expect(exit).toEqual({ how: "call_logged", closed_by: NEHA, person_id: id });
  });
});

describe("a call taken from a lead", () => {
  it("takes the call they were owed off the board as logged, by whoever took it, and nobody else's", async () => {
    const [id, other] = [await aFormLead(400), await aFormLead(300)];
    const call = { name: "Karan Bhatia", mobile: (await mobileOf(id))?.slice(3), channel: "partner" };

    expect((await post(neha(), "/api/leads/call", call)).status).toBe(200);

    expect(await tasks("lead_to_contact")).toEqual([other]);
    const exits = await env.DB.prepare("SELECT task_group, subject_id, how, closed_by FROM task_exits").all();
    expect(exits.results).toEqual([
      { task_group: "lead_to_contact", subject_id: id, how: "call_logged", closed_by: NEHA },
    ]);
  });
});

describe("a lead marked lost", () => {
  it("takes their tasks off the board as marked lost, by whoever marked them", async () => {
    const id = await aFormLead(400);
    expect(await tasks("lead_to_contact")).toEqual([id]);

    expect((await post(neha(), `/api/clients/${id}/lost`, { lost_reason: "price" })).status).toBe(204);

    const exits = await env.DB.prepare("SELECT task_group, subject_id, how, closed_by FROM task_exits").all();
    expect(exits.results).toEqual([
      { task_group: "lead_to_contact", subject_id: id, how: "marked_lost", closed_by: NEHA },
    ]);
  });
});

describe("a chat waiting on us from a lead nobody has", () => {
  it("leaves Care's board on a call that reached them after their last message, not on one unanswered", async () => {
    const id = await aFormLead(400);
    const chat = await aChatWith(id, [300, THEIRS]);
    await env.DB.prepare("UPDATE conversations SET state = 'open', last_inbound_at = ?1").bind(ago(300)).run();
    expect(await tasks("unanswered_chat")).toEqual([chat]);

    expect((await contact(id, { outcome: "no_answer" })).status).toBe(200);
    expect(await tasks("unanswered_chat")).toEqual([chat]);

    expect((await contact(id, { outcome: "spoke" })).status).toBe(200);
    expect(await tasks("unanswered_chat")).toEqual([]);
  });

  it("stays on Care's board when the call reached a wrong number", async () => {
    const id = await aFormLead(400);
    const chat = await aChatWith(id, [300, THEIRS]);
    await env.DB.prepare("UPDATE conversations SET state = 'open', last_inbound_at = ?1").bind(ago(300)).run();

    expect((await contact(id, { outcome: "wrong", lost: { reason: "wrong_number" } })).status).toBe(200);

    expect(await tasks("unanswered_chat")).toEqual([chat]);
  });
});

describe("where a lead stands", () => {
  it("is not booked by a visit deleted", async () => {
    const gone = await aFormLead();
    await aVisit({
      person_id: gone,
      type: "consultation",
      status: "scheduled",
      window_start: inDays(1),
      deleted_at: ago(1),
    });
    expect((await leadOf(gone)).step).toBe("new");
  });

  it("is in touch for one taken on a call, and for one who wrote and was then called, reached or not", async () => {
    const caller = (await aPerson({ created_at: ago(60) })).id ?? "";
    await aLead(caller, { source: "phone", created_at: ago(60) });
    expect((await leadOf(caller)).step).toBe("talking");
    const writer = await aFormLead();
    await aChatWith(writer, [60, THEIRS]);
    expect((await leadOf(writer)).step).toBe("new");
    await contact(writer, { outcome: "no_answer" });
    expect((await leadOf(writer)).step).toBe("talking");
  });

  it("is tried once we have written to them, by a message that went and somebody wrote", async () => {
    const id = await aFormLead();
    await aChatWith(id, [40, { ...OURS, delivery: "failed" }], [30, { ...OURS, author: "system" }]);
    expect((await leadOf(id)).step).toBe("new");
    await aChatWith(id, [20, OURS]);
    expect((await leadOf(id)).step).toBe("trying");
  });

  it("counts the calls nobody answered, and none that were", async () => {
    const id = await aFormLead();
    await contact(id, { outcome: "wrong", lost: { reason: "wrong_number" } });
    await post(neha(), `/api/clients/${id}/lost`, { lost_reason: null });
    await contact(id, { outcome: "no_answer" });
    expect((await leadOf(id)).tries).toBe(1);
  });

  it("keeps a follow-up set after a visit, and not one set before it was done", async () => {
    const id = await aFormLead();
    await aVisit({ person_id: id, type: "consultation", status: "completed", window_start: ago(300) });
    await contact(id, { follow_up_at: inDays(2) });
    expect((await leadOf(id)).next).toMatchObject({ at: inDays(2), why: "follow_up" });
    await env.DB.prepare("UPDATE lead_follow_ups SET set_at = ?1").bind(ago(400)).run();
    expect((await leadOf(id)).next?.at).not.toBe(inDays(2));
  });
});

describe("what is read of a lead", () => {
  it("is the patch they wear now, each lead once, those before it left out", async () => {
    const id = await aFormLead();
    const worn = { brand: null, fitted_month: null, last_service_date: null };
    await contact(id, { patch: { kind: "mono", ...worn } });
    await post(neha(), `/api/clients/${id}/current-patch`, { kind: "silk", ...worn, calls_stopped: false });
    const { leads } = await (await post(neha(), "/api/leads/find", {})).json<{ leads: Lead[] }>();
    expect(leads).toHaveLength(1);
    expect(leads[0]?.patch?.kind).toBe("silk");
  });

  it("finds them by a second number of theirs", async () => {
    const id = await aFormLead();
    await aFormLead();
    await env.DB.prepare(
      "INSERT INTO second_numbers (mobile_e164, person_id, added_at) VALUES ('+919810077777', ?1, ?2)",
    )
      .bind(id, ago(1))
      .run();
    const { leads } = await (
      await post(neha(), "/api/leads/find", { text: "98100 77777" })
    ).json<{
      leads: { id: string }[];
    }>();
    expect(leads.map((lead) => lead.id)).toEqual([id]);
  });

  it("names the friend who invited them, and nobody once that friend is erased", async () => {
    const [friend, id] = [(await aPerson({ name: "Vikram Sethi" })).id ?? "", await aFormLead()];
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO referral_codes (code, person_id, created_at, updated_at) VALUES ('VIKRAM-SETHI-TEST', ?1, ?2, ?2)",
      ).bind(friend, ago(60)),
      env.DB.prepare(
        `INSERT INTO referral_attributions (id, code, referred_person_id, first_touch_at, via, created_at, updated_at)
         VALUES ('r1', 'VIKRAM-SETHI-TEST', ?1, ?2, 'consultation', ?2, ?2)`,
      ).bind(id, ago(50)),
    ]);
    expect((await leadOf(id)).brought_by).toBe("Vikram Sethi");
    await env.DB.prepare("UPDATE people SET erased_at = ?2 WHERE id = ?1").bind(friend, ago(1)).run();
    expect((await leadOf(id)).brought_by).toBeNull();
  });

  it("leaves a button they pressed out of their Timeline, after what they wrote", async () => {
    const id = await aFormLead();
    await aChatWith(
      id,
      [50, { ...THEIRS, text: "Where are you?" }],
      [40, { ...THEIRS, text: "Talk to us", menu: "talk" }],
    );
    const { lines } = await (
      await request(neha(), `/api/clients/${id}/timeline`)
    ).json<{ lines: { kind: string; messages?: number; text?: string | null }[] }>();
    expect(lines.filter(({ kind }) => kind === "chat")).toEqual([
      expect.objectContaining({ messages: 1, text: "Where are you?" }),
    ]);
  });
});

describe("a new lead to contact", () => {
  it("is one who left their details and agreed to a call, not one waiting for their area", async () => {
    const asked = await aFormLead();
    await aFormLead(5, { contactable: 0 });
    const waiting = (await aPerson({ contactable: 1, created_at: ago(5) })).id ?? "";
    await aLead(waiting, { source: "waitlist", created_at: ago(5) });
    expect(await tasks("lead_to_contact")).toEqual([asked]);
  });

  it("goes once they are called, answered, booked, seen, fitted or lost", async () => {
    const [called, answered, booked, seen, fitted, lost] = [
      ...[await aFormLead(), await aFormLead(), await aFormLead()],
      ...[await aFormLead(), await aFormLead(), await aFormLead()],
    ];
    expect(await tasks("lead_to_contact")).toHaveLength(6);
    await contact(called ?? "", { outcome: "no_answer" });
    await aChatWith(answered ?? "", [3, OURS]);
    await aVisit({ person_id: booked, type: "consultation", status: "scheduled", window_start: inDays(1) });
    await aVisit({ person_id: seen, type: "consultation", status: "completed", window_start: ago(2) });
    await aVisit({ person_id: fitted, type: "first_fit", status: "completed", window_start: ago(60) });
    await post(neha(), `/api/clients/${lost ?? ""}/lost`, { lost_reason: "price" });
    expect(await tasks("lead_to_contact")).toEqual([]);
  });

  it("is not for one who asked for a consultation, which is a task of its own, nor for one erased", async () => {
    const asked = await aFormLead();
    await env.DB.prepare(
      `INSERT INTO consultation_requests (id, person_id, pincode, requested_date, requested_window, created_at)
       VALUES ('asked', ?1, '122018', ?2, 'morning', ?3)`,
    )
      .bind(asked, inDays(2).slice(0, 10), ago(4))
      .run();
    const erased = await aFormLead();
    expect(await tasks("lead_to_contact")).toEqual([erased]);
    await env.DB.prepare("UPDATE people SET erased_at = ?2 WHERE id = ?1").bind(erased, ago(1)).run();
    expect(await tasks("lead_to_contact")).toEqual([]);
    expect(await tasks("consultation_request")).toEqual(["asked"]);
  });

  it("stays where all we sent was the menu or a message by itself", async () => {
    const id = await aFormLead();
    await aChatWith(id, [4, { ...OURS, author: "system", menu: "menu" }], [3, { ...OURS, author: "auto" }]);
    expect(await tasks("lead_to_contact")).toEqual([id]);
  });
});

const TOKEN = "a-webhook-token-of-at-least-thirty-two-chars";
const EVOLUTION = { baseUrl: "https://bridge.example", apiKey: "key", instance: "maneman", webhookToken: TOKEN };

/** A message to our number from `mobileE164`, as the bridge posts it. */
const written = (mobileE164: string, text: string) =>
  request(
    appFor("local", fakeDependencies(), { messaging: { ...LOCAL_SETTINGS.messaging, evolution: EVOLUTION } }),
    "/api/hooks/evolution",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({
        event: "messages.upsert",
        instance: "maneman",
        data: {
          key: { remoteJid: `${mobileE164.slice(1)}@s.whatsapp.net`, fromMe: false, id: crypto.randomUUID() },
          message: { conversation: text },
          messageType: "conversation",
        },
      }),
    },
    { MESSAGE_QUEUE: fakeQueue() },
  );

/** Someone who became a lead by writing to us there this many minutes ago, never on the site. */
async function aWriter(minutes: number, source = "whatsapp"): Promise<string> {
  const id = (await aPerson({ created_at: ago(minutes) })).id ?? "";
  await aLead(id, { source, created_at: ago(minutes) });
  await aChatWith(id, [minutes, THEIRS]);
  return id;
}

describe("a call to one who wrote to us first", () => {
  it("stays through our reply and a call unanswered, new then trying, and goes once they write back", async () => {
    const id = await aWriter(30);
    await aWriter(30, "instagram");
    expect([await tasks("lead_to_contact"), (await leadOf(id)).step]).toEqual([[id], "new"]);

    await aChatWith(id, [30, THEIRS], [20, OURS]);
    expect((await contact(id, { outcome: "no_answer" })).status).toBe(200);
    expect([await tasks("lead_to_contact"), (await leadOf(id)).step]).toEqual([[id], "trying"]);

    await aChatWith(id, [30, THEIRS], [20, OURS], [10, THEIRS]);
    expect([await tasks("lead_to_contact"), (await leadOf(id)).step]).toEqual([[], "talking"]);
  });

  it("goes on a call where we spoke with them, with how and who", async () => {
    const id = await aWriter(30);
    expect((await contact(id, { outcome: "spoke" })).status).toBe(200);
    expect([await tasks("lead_to_contact"), (await leadOf(id)).step]).toEqual([[], "talking"]);
    const exit = await env.DB.prepare(
      "SELECT how, closed_by FROM task_exits WHERE task_group = 'lead_to_contact' AND person_id = ?1",
    )
      .bind(id)
      .first();
    expect(exit).toEqual({ how: "call_logged", closed_by: NEHA });
  });

  it("is never for one who sent STOP or asked not to be called, and goes for one open when they do", async () => {
    const [stopped, refused] = [await aWriter(30), await aWriter(20)];
    expect(await tasks("lead_to_contact")).toEqual([stopped, refused]);
    await env.DB.batch(await leadStopStatements(env.DB, { personId: stopped, now: NOW }));
    expect(await tasks("lead_to_contact")).toEqual([refused]);
    await env.DB.prepare("INSERT INTO person_attribution (person_id, lost_no_contact, updated_at) VALUES (?1, 1, ?2)")
      .bind(refused, NOW.toISOString())
      .run();
    await env.DB.prepare("UPDATE people SET contactable = 0 WHERE id = ?1").bind(refused).run();
    expect(await tasks("lead_to_contact")).toEqual([]);
  });

  it("goes once they write back, and once they send STOP, by System", async () => {
    const [back, stopped] = [await aWriter(30), await aWriter(20)];
    await aChatWith(back, [30, THEIRS], [20, OURS]);
    for (const [id, text] of [
      [back, "Okay, call me"],
      [stopped, "STOP"],
    ] as const)
      expect((await written((await mobileOf(id)) ?? "", text)).status).toBe(204);
    expect(await tasks("lead_to_contact")).toEqual([]);
    const exits = await env.DB.prepare(
      "SELECT person_id, how, closed_by FROM task_exits WHERE task_group = 'lead_to_contact' ORDER BY how DESC",
    ).all();
    expect(exits.results).toEqual([
      { person_id: back, how: "wrote_back", closed_by: null },
      { person_id: stopped, how: "other", closed_by: null },
    ]);
  });

  it("is the site's rule for one who wrote first and then left their details there", async () => {
    const id = await aWriter(30);
    await aLead(id, { source: "form", created_at: ago(25) });
    await env.DB.prepare("UPDATE people SET contactable = 1 WHERE id = ?1").bind(id).run();
    await aChatWith(id, [30, THEIRS], [20, OURS]);
    expect(await tasks("lead_to_contact")).toEqual([]);
  });

  it("is none once they turn our WhatsApp messages off", async () => {
    const [off, on] = [await aWriter(30), await aWriter(20)];
    await aConsent(off, { purpose: "whatsapp_visits", granted: 0, source: "told_staff", created_at: ago(10) });
    expect(await tasks("lead_to_contact")).toEqual([on]);
  });

  it("is none once they come to a visit, or have one booked", async () => {
    const [seen, booked, owed] = [await aWriter(30), await aWriter(25), await aWriter(20)];
    await aVisit({ person_id: seen, type: "consultation", status: "completed", window_start: ago(10) });
    await aVisit({ person_id: booked, type: "consultation", status: "scheduled", window_start: inDays(1) });
    expect(await tasks("lead_to_contact")).toEqual([owed]);
  });

  it("goes on a call logged as call later or not interested, by whoever logged it", async () => {
    const [later, no] = [await aWriter(30), await aWriter(20)];
    expect((await contact(later, { outcome: "later", follow_up_at: inDays(1) })).status).toBe(200);
    expect((await lose(no)).status).toBe(200);
    expect(await tasks("lead_to_contact")).toEqual([]);
    expect([(await leadOf(later)).step, (await leadOf(no)).step]).toEqual(["talking", "lost"]);
    const exits = await env.DB.prepare(
      "SELECT person_id, how, closed_by FROM task_exits WHERE task_group = 'lead_to_contact' ORDER BY how",
    ).all();
    expect(exits.results).toEqual([
      { person_id: later, how: "call_logged", closed_by: NEHA },
      { person_id: no, how: "marked_lost", closed_by: NEHA },
    ]);
  });

  it("is never for one whose first message was STOP, though their words after it make them a lead", async () => {
    const from = "+919810007701";
    expect((await written(from, "STOP")).status).toBe(204);
    expect((await written(from, "Do you come to Noida?")).status).toBe(204);
    const lead = await env.DB.prepare(
      "SELECT l.source FROM leads l JOIN people p ON p.id = l.person_id WHERE p.mobile_e164 = ?1",
    )
      .bind(from)
      .first("source");
    expect(lead).toBe("whatsapp");
    expect(await tasks("lead_to_contact")).toEqual([]);
  });
});

describe("a call to one who wrote to us first, as numbers change", () => {
  const CARE = "care@maneman.test";
  const NEW = "+919810007702";

  /** Care confirms the person's move to the number, as the client asked and proved it. */
  async function moves(personId: string, mobileE164: string) {
    await listStaff(CARE, ["customer_care:act:national"]);
    const id = crypto.randomUUID();
    await env.DB.prepare(
      `INSERT INTO number_change_requests (id, person_id, created_at, new_mobile_e164, state, old_verified_at,
         new_verified_at) VALUES (?1, ?2, ?3, ?4, 'awaiting_ops', ?3, ?3)`,
    )
      .bind(id, personId, ago(5), mobileE164)
      .run();
    const decided = await post(opsAs(person(CARE)), `/api/number-changes/${id}/decision`, {
      decision: "confirm",
      reason: null,
    });
    expect(decided.status).toBe(200);
  }

  /** The number the board gives for calling them. */
  const toCall = async (personId: string) => {
    const board = await (
      await request(neha(), "/api/tasks")
    ).json<{
      groups: { group: string; tasks: { id: string; facts: { mobile?: string } }[] }[];
    }>();
    const owed = board.groups.find((each) => each.group === "lead_to_contact")?.tasks;
    return owed?.find((each) => each.id === personId)?.facts.mobile;
  };

  it("stays theirs on their new number, and goes once they write back from it", async () => {
    const id = await aWriter(30);
    await aChatWith(id, [30, THEIRS], [20, OURS]);
    await moves(id, NEW);
    expect(await tasks("lead_to_contact")).toEqual([id]);
    expect(await toCall(id)).toBe(NEW);

    expect((await written(NEW, "Call me now")).status).toBe(204);

    expect(await tasks("lead_to_contact")).toEqual([]);
    const exit = await env.DB.prepare(
      "SELECT person_id, how FROM task_exits WHERE task_group = 'lead_to_contact'",
    ).all();
    expect(exit.results).toEqual([{ person_id: id, how: "wrote_back" }]);
  });

  it("is nobody's once a client proves the number theirs, whose words in it they were", async () => {
    const writer = await aWriter(30);
    const client = await aPersonsId({ contactable: 1 });
    expect(await tasks("lead_to_contact")).toEqual([writer]);
    await moves(client, (await mobileOf(writer)) ?? "");
    expect(await tasks("lead_to_contact")).toEqual([]);
  });
});

describe("a follow-up due", () => {
  it("is today's or before, and goes once they are lost, booked, or seen since it was set", async () => {
    const ids = [await aFormLead(), await aFormLead(), await aFormLead(), await aFormLead(), await aFormLead()];
    const [due = "", later = "", lost = "", booked = "", seen = ""] = ids;
    for (const id of ids) await contact(id, { outcome: "no_answer", follow_up_at: inDays(id === later ? 2 : 0.1) });
    expect((await tasks("lead_follow_up")).sort()).toEqual([due, lost, booked, seen].sort());
    await post(neha(), `/api/clients/${lost}/lost`, { lost_reason: "price" });
    await aVisit({ person_id: booked, type: "consultation", status: "scheduled", window_start: inDays(1) });
    await aVisit({ person_id: seen, type: "consultation", status: "completed", window_start: inDays(0.05) });
    expect(await tasks("lead_follow_up")).toEqual([due]);
    // Marked lost with the follow-up left standing, as nothing in the code does.
    await env.DB.prepare(
      `INSERT INTO person_attribution (person_id, lost_reason, lost_at, updated_at) VALUES (?1, 'price', ?2, ?2)
       ON CONFLICT (person_id) DO UPDATE SET lost_reason = 'price', lost_at = ?2`,
    )
      .bind(due, NOW.toISOString())
      .run();
    expect(await tasks("lead_follow_up")).toEqual([]);
  });

  it("goes once one of us writes to them on the day it falls due, not on a day before", async () => {
    const answered = await aFormLead();
    const before = await aFormLead();
    for (const id of [answered, before]) await contact(id, { outcome: "no_answer", follow_up_at: inDays(0.1) });
    await env.DB.prepare("UPDATE lead_follow_ups SET set_at = ?1").bind(ago(DAY)).run();
    await aChatWith(answered, [1, OURS]);
    await aChatWith(before, [800, OURS]);
    expect(await tasks("lead_follow_up")).toEqual([before]);
  });

  it("stays when it is set for later the day we last wrote to them, on the board and on Leads", async () => {
    const lead = await aFormLead();
    await aChatWith(lead, [90, THEIRS], [60, OURS]);
    await env.DB.prepare("UPDATE conversations SET last_inbound_at = ?1").bind(ago(90)).run();
    await contact(lead, { outcome: "no_answer", follow_up_at: inDays(0.1) });
    expect(await tasks("lead_follow_up")).toEqual([lead]);
    expect((await leadOf(lead)).next).toMatchObject({ at: inDays(0.1), why: "follow_up" });
  });
});

const DAY = 24 * 60;

/** A task of the lead's: its row on the board, and whose it is. */
interface Owed {
  readonly subject: string;
  readonly person: string;
}

/** A chat from the lead waiting on us five hours, their owner's or Care's as `owned` says. */
async function aChatWaiting(owned: boolean): Promise<Owed> {
  const person = await aFormLead(400);
  if (owned) await giveLeadOwners(env.DB, NOW);
  const subject = await aChatWith(person, [300, THEIRS]);
  await env.DB.prepare("UPDATE conversations SET state = 'open', last_inbound_at = ?2 WHERE id = ?1")
    .bind(subject, ago(300))
    .run();
  return { subject, person };
}

/** Each kind's task for a new lead, with a chat from them where a reply is what clears it. */
const OWED = {
  lead_follow_up: async (chat) => {
    const person = await aFormLead(400);
    await contact(person, { outcome: "no_answer", follow_up_at: inDays(0.1) });
    if (chat) await aChatWith(person, [30, THEIRS]);
    return { subject: person, person };
  },
  consultation_request: async () => {
    const person = await aPersonsId();
    const asked = { pincode: "122018", requested_date: inDays(2).slice(0, 10), requested_window: "morning" };
    await writeRow(
      "consultation_requests",
      { id: `cr-${person}`, person_id: person, ...asked, created_at: ago(4) },
      {},
    );
    return { subject: `cr-${person}`, person };
  },
  // Last serviced 40 days ago: due a service 10 days ago, and the call 3 days ago.
  patch_service_due: async (chat) => {
    const person = await aPersonsId({ created_at: ago(60 * DAY) });
    const serviced = { last_service_date: addDays(indiaDate(NOW), -40), recorded_at: ago(60 * DAY) };
    await writeRow("current_patches", { id: `cp-${person}`, person_id: person, kind: "silk", ...serviced }, {});
    if (chat) await aChatWith(person, [30, THEIRS]);
    return { subject: `cp-${person}`, person };
  },
  lead_to_contact: async (chat) => {
    const person = await aFormLead(400);
    if (chat) await aChatWith(person, [30, THEIRS]);
    return { subject: person, person };
  },
  lead_chat: () => aChatWaiting(true),
  unanswered_chat: () => aChatWaiting(false),
  // Consulted ten days ago and not fitted.
  first_fit_to_book: async () => {
    const person = await aPersonsId({ created_at: ago(20 * DAY) });
    await aVisit({ person_id: person, type: "consultation", status: "completed", window_start: ago(10 * DAY) });
    await keepUpVisits();
    return { subject: person, person };
  },
} satisfies Record<string, (chat: boolean) => Promise<Owed>>;

const chatOf = async (person: string) =>
  (await env.DB.prepare("SELECT id FROM conversations WHERE person_id = ?1").bind(person).first<string>("id")) ?? "";
const called = (person: string) => contact(person, { outcome: "no_answer" });
const spokeTo = (person: string) => contact(person, { outcome: "spoke" });
const replied = async (person: string) =>
  post(neha(), `/api/conversations/${await chatOf(person)}/replies`, { text: "Calling you now." });
const chatClosed = async (person: string) =>
  post(neha(), `/api/conversations/${await chatOf(person)}/close`, { reason: "move_or_cancel" });
const markedLost = (person: string) => post(neha(), `/api/clients/${person}/lost`, { lost_reason: "price" });

const exitsWritten = async () =>
  (await env.DB.prepare("SELECT task_group, subject_id, person_id, how, closed_by FROM task_exits").all()).results;

describe("a lead's task, as the action that resolves it takes it off the board", () => {
  /** The lead's task and another lead's of the same kind; the action done for the first takes theirs alone off. */
  async function leavesAs(group: keyof typeof OWED, how: string, act: (person: string) => Promise<Response>) {
    const chat = how === "chat_replied";
    const [theirs, other] = [await OWED[group](chat), await OWED[group](chat)];
    expect((await tasks(group)).sort()).toEqual([theirs.subject, other.subject].sort());
    // What the tasks were set up by wrote exits of its own.
    await env.DB.prepare("DELETE FROM task_exits").run();

    expect((await act(theirs.person)).status).toBeLessThan(300);

    expect(await tasks(group)).toEqual([other.subject]);
    const written = await exitsWritten();
    expect(written.filter((exit) => exit.task_group === group)).toEqual([
      { task_group: group, subject_id: theirs.subject, person_id: theirs.person, how, closed_by: NEHA },
    ]);
    expect(written.filter((exit) => exit.person_id !== theirs.person)).toEqual([]);
  }

  it.each([
    ["lead_follow_up", "call_logged", called],
    ["lead_follow_up", "chat_replied", replied],
    ["lead_follow_up", "marked_lost", markedLost],
    ["consultation_request", "marked_lost", markedLost],
    ["patch_service_due", "call_logged", called],
    ["patch_service_due", "chat_replied", replied],
    ["patch_service_due", "marked_lost", markedLost],
    ["lead_to_contact", "chat_replied", replied],
    ["lead_chat", "chat_replied", replied],
    ["lead_chat", "closed", chatClosed],
    ["unanswered_chat", "call_logged", spokeTo],
    ["first_fit_to_book", "marked_lost", markedLost],
  ] as const)("%s leaves as %s, by whoever did it, and no one else's", (group, how, act) => leavesAs(group, how, act));

  it.each([
    "lead_to_contact",
    "lead_follow_up",
    "consultation_request",
    "patch_service_due",
    "first_fit_to_book",
  ] as const)(
    "%s leaves as marked_lost on a contact logged not interested, by whoever logged it, and no one else's",
    (group) => leavesAs(group, "marked_lost", (person) => lose(person)),
  );

  it("gives a follow-up set again on the call no exit, as a task of its own", async () => {
    const { person } = await OWED.lead_follow_up(false);
    const first = await env.DB.prepare("SELECT at FROM lead_follow_ups WHERE person_id = ?1").bind(person).first("at");
    await env.DB.prepare("DELETE FROM task_exits").run();

    await contact(person, { outcome: "no_answer", follow_up_at: inDays(0.2) });

    expect(await tasks("lead_follow_up")).toEqual([person]);
    const exits = await env.DB.prepare("SELECT episode, how FROM task_exits WHERE task_group = 'lead_follow_up'").all();
    expect(exits.results).toEqual([{ episode: first, how: "call_logged" }]);
  });
});
