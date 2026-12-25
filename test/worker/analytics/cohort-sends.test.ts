// Growth's WhatsApp messages to a PostHog cohort's members (src/domain/analytics/cohort-sends.ts, ADR 0367): what each
// message says once its turn in the paced line comes. NOW is Monday 21 September 2026, 12 noon in India. Nothing here
// is a real person or number.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { PUBLIC_ORIGIN, type EnvironmentName } from "../../../src/config/environments.ts";
import {
  cohortCalls,
  cohortSendPlan,
  cohortSendStatements,
  composeCohortMessage,
  writtenSends,
} from "../../../src/domain/analytics/cohort-sends.ts";
import { auditStatementCountingSends, opsEntry } from "../../../src/domain/platform/audit.ts";
import { readPersonData } from "../../../src/domain/privacy/data-export.ts";
import { stopByReply } from "../../../src/domain/messages/stop-messages.ts";
import { erasePerson } from "../../../src/domain/privacy/erasure.ts";
import { createLogger } from "../../../src/log.ts";
import type { MessagingProvider } from "../../../src/providers/messaging/index.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { aConsent, aPerson, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { fakeDependencies, LOCAL_CONFIG, markDatabase, NOW } from "../basics.ts";

const LAUNCHES = { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1" } as const;
const COHORT = { kind: "cohort", id: 41 } as const;
const LATER = "2026-09-21T07:00:00.000Z";

let mobile = 0;
async function client(name: string, row: { readonly contactable?: number; readonly test_record?: number } = {}) {
  mobile += 1;
  const { id = "" } = await aPerson({ name, mobile_e164: `+9198300${String(10000 + mobile)}`, ...row });
  return id;
}

const mobileOf = async (personId: string): Promise<string> =>
  (await env.DB.prepare("SELECT mobile_e164 FROM people WHERE id = ?1").bind(personId).first<string>("mobile_e164")) ??
  "";

const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();

const member = (personId: string, joined: string, left: string | null = null) =>
  env.DB.prepare("INSERT INTO usage_cohort_members (cohort_id, person_id, joined_at, left_at) VALUES (41, ?1, ?2, ?3)")
    .bind(personId, joined, left)
    .run();

async function sent(personId: string, template: string, at = NOW.toISOString()): Promise<string> {
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT OR IGNORE INTO usage_cohorts (posthog_id, name, posthog_count, synced_at) VALUES (41, 'Booked, never paid', 9, ?1)",
    ).bind(NOW.toISOString()),
    env.DB.prepare(
      "INSERT INTO cohort_sends (id, cohort_id, person_id, template, created_at) VALUES (?1, 41, ?2, ?3, ?4)",
    ).bind(id, personId, template, at),
  ]);
  return id;
}

/** What a send says to this person once its turn comes. */
const saidTo = (personId: string, sendId: string, environment: EnvironmentName = "staging") =>
  composeCohortMessage(env.DB, sendId, personId, { environment, wasHeld: false });

/** Their cohort messages, as the copy of their data gives them. */
const copyOf = async (personId: string) => (await readPersonData(env.DB, env.BACKUPS, personId)).cohort_sends;

beforeEach(async () => {
  await markDatabase();
});

describe("a cohort's message, when its turn comes", () => {
  it("asks them to book a consultation, by their first name, with the booking page", async () => {
    const asha = await client("Asha Rao");
    await aConsent(asha, LAUNCHES);
    const send = await sent(asha, "cohort_consultation_v1");

    expect(await saidTo(asha, send)).toEqual({
      template: "cohort_consultation_v1",
      params: ["Asha", `${PUBLIC_ORIGIN.staging}/book`],
      hindi: {},
    });
  });

  it("greets someone who has given us no name, since WhatsApp takes no empty word", async () => {
    const nameless = await client("");
    await aConsent(nameless, LAUNCHES);
    const send = await sent(nameless, "cohort_consultation_v1");

    expect(await saidTo(nameless, send)).toMatchObject({
      params: ["there", `${PUBLIC_ORIGIN.staging}/book`],
    });
  });

  it("sends them back to the app by their first name alone", async () => {
    const ravi = await client("Ravi Kumar");
    await aConsent(ravi, LAUNCHES);
    const send = await sent(ravi, "cohort_app_v1");

    expect(await saidTo(ravi, send, "production")).toEqual({
      template: "cohort_app_v1",
      params: ["Ravi"],
      hindi: {},
    });
  });

  it("goes to no one who withdrew their consent while it waited", async () => {
    const neha = await client("Neha Jain");
    await aConsent(neha, LAUNCHES);
    await aConsent(neha, { ...LAUNCHES, granted: 0, created_at: LATER, source: "whatsapp_stop" });
    const send = await sent(neha, "cohort_consultation_v1");

    expect(await saidTo(neha, send)).toEqual({
      skip: "no consent to WhatsApp about launches",
    });
  });

  it("goes to no one whose send is gone, as erasure deletes it, nor under a template no longer Growth's", async () => {
    const vikram = await client("Vikram Sethi");
    await aConsent(vikram, LAUNCHES);
    const retired = await sent(vikram, "launch_alert_v1");

    expect(await saidTo(vikram, crypto.randomUUID())).toEqual({
      skip: "no such send",
    });
    expect(await saidTo(vikram, retired)).toEqual({
      skip: "not a cohort template",
    });
  });
});

describe("the invitation to book, to someone who had not booked as it was sent", () => {
  /** Someone who left their details and agreed to news, with the invitation sent to their cohort. */
  async function invited(name: string): Promise<{ person: string; send: string }> {
    const person = await client(name);
    await aConsent(person, LAUNCHES);
    const lead = {
      id: crypto.randomUUID(),
      person_id: person,
      created_at: daysAgo(2),
      source: "form",
      request_id: "r",
    };
    await writeRow("leads", lead, {});
    const send = crypto.randomUUID();
    const row = { id: send, lead_group: "code", person_id: person, created_at: NOW.toISOString() };
    await writeRow("cohort_sends", { ...row, template: "cohort_consultation_v1" }, {});
    return { person, send };
  }

  it("goes while they still have not", async () => {
    const { person, send } = await invited("Asha Rao");
    expect(await saidTo(person, send)).toMatchObject({ template: "cohort_consultation_v1" });
  });

  it("goes however long ago they stopped", async () => {
    const { person, send } = await invited("Kiran Shah");
    await env.DB.prepare("UPDATE leads SET created_at = ?2 WHERE person_id = ?1").bind(person, daysAgo(400)).run();
    expect(await saidTo(person, send)).toMatchObject({ template: "cohort_consultation_v1" });
  });

  it("goes to no one who booked, was lost or was found outside our area while it waited", async () => {
    const booked = await invited("Ravi Kumar");
    await aVisit({ person_id: booked.person, type: "consultation" });
    const lost = await invited("Neha Jain");
    const why = { person_id: lost.person, lost_reason: "price", lost_at: daysAgo(0), updated_at: daysAgo(0) };
    await writeRow("person_attribution", why, {});
    const outside = await invited("Vikram Sethi");
    await env.DB.prepare(
      "UPDATE leads SET pincode = '400050', pincode_at = ?2, pincode_served = 0 WHERE person_id = ?1",
    )
      .bind(outside.person, daysAgo(0))
      .run();

    for (const { person, send } of [booked, lost, outside]) {
      expect(await saidTo(person, send)).toEqual({ skip: "no longer to be invited" });
    }
  });

  it("still goes to a PostHog cohort's member who booked, whom another rule chose, and not to one lost since", async () => {
    const asha = await client("Asha Rao");
    await aConsent(asha, LAUNCHES);
    await aVisit({ person_id: asha, type: "consultation" });
    const send = await sent(asha, "cohort_consultation_v1");
    expect(await saidTo(asha, send)).toMatchObject({ template: "cohort_consultation_v1" });
    const why = { person_id: asha, lost_reason: "price", lost_at: daysAgo(0), updated_at: daysAgo(0) };
    await writeRow("person_attribution", why, {});
    expect(await saidTo(asha, send)).toEqual({ skip: "no longer to be invited" });
  });
});

describe("a client's cohort messages", () => {
  it("are theirs to see, by group and message, and go when they are erased", async () => {
    const asha = await client("Asha Rao");
    await sent(asha, "cohort_app_v1");

    expect(await copyOf(asha)).toEqual([
      { name: "Booked, never paid", template: "cohort_app_v1", created_at: NOW.toISOString(), sent_at: null },
    ]);
    await erasePerson({ env, personId: asha, now: NOW, log: createLogger() });
    const left = await env.DB.prepare("SELECT COUNT(*) AS n FROM cohort_sends WHERE person_id = ?1")
      .bind(asha)
      .first("n");
    expect(left).toBe(0);
  });
});

describe("a send to a cohort, before it is confirmed", () => {
  it("goes on WhatsApp to who agreed, puts on the call list who let us call, and holds back who had it lately", async () => {
    const people = {
      asha: await client("Asha Rao"),
      ravi: await client("Ravi Kumar"),
      kiran: await client("Kiran Shah"),
      neha: await client("Neha Jain", { contactable: 1 }),
      vikram: await client("Vikram Sethi", { contactable: 1 }),
      quiet: await client("Quiet Client"),
      gone: await client("Left Already"),
      test: await client("Test Client", { test_record: 1 }),
    };
    for (const who of [people.asha, people.ravi, people.kiran]) await aConsent(who, LAUNCHES);
    await sent(people.ravi, "cohort_consultation_v1", daysAgo(10));
    await sent(people.kiran, "cohort_consultation_v1", daysAgo(40));
    await sent(people.asha, "cohort_app_v1", daysAgo(2));
    const stop = { mobileE164: await mobileOf(people.vikram), requestId: "r-stop", now: NOW };
    await stopByReply(env.DB, stop, () => Promise.resolve([]));
    await member(people.asha, daysAgo(3));
    await member(people.ravi, daysAgo(4));
    await member(people.kiran, daysAgo(5));
    await member(people.neha, daysAgo(6));
    await member(people.vikram, daysAgo(7));
    await member(people.quiet, daysAgo(8));
    await member(people.gone, daysAgo(9), daysAgo(1));
    await member(people.test, daysAgo(9));
    const plan = (gapDays: number) =>
      cohortSendPlan(env.DB, {
        to: COHORT,
        template: "cohort_consultation_v1",
        reach: null,
        gapDays,
        joined: {},
        now: NOW,
      });

    const to = (id: string) => ({ id, lead_group: null });
    expect(await plan(30)).toEqual({
      not_contacted: { members: 3, sending: [to(people.kiran)], toCall: 1, hadIt: 1 },
      contacted: { members: 1, sending: [to(people.asha)], toCall: 0, hadIt: 0 },
    });
    expect((await plan(5))?.not_contacted.sending).toEqual([to(people.kiran), to(people.ravi)]);
    expect(await cohortCalls(env.DB, { to: COHORT, reach: null, joined: {} })).toEqual([
      {
        id: people.neha,
        name: "Neha Jain",
        status: "not_contacted",
        city: null,
        mobile_e164: await mobileOf(people.neha),
      },
    ]);
  });

  it("keeps to the people a narrowed list shows, and to those who joined in its days", async () => {
    const [asha, ravi] = [await client("Asha Rao"), await client("Ravi Kumar")];
    for (const who of [asha, ravi]) await aConsent(who, LAUNCHES);
    await cohort41();
    for (const who of [asha, ravi]) await member(who, daysAgo(3));
    await env.DB.prepare("UPDATE people SET created_at = ?2 WHERE id = ?1").bind(asha, daysAgo(60)).run();
    await env.DB.prepare("UPDATE people SET created_at = ?2 WHERE id = ?1").bind(ravi, daysAgo(2)).run();
    const plan = async (more: object) => {
      const asked = { to: COHORT, template: "cohort_app_v1", reach: null, joined: {}, gapDays: 30, now: NOW } as const;
      return (await cohortSendPlan(env.DB, { ...asked, ...more }))?.not_contacted.sending.map(({ id }) => id);
    };
    expect(await plan({})).toEqual([ravi, asha]);
    expect(await plan({ among: [asha] })).toEqual([asha]);
    expect(await plan({ joined: { from: "2026-09-15", to: "2026-09-21" } })).toEqual([ravi]);
  });

  it("is nothing for a cohort closed or unknown", async () => {
    await env.DB.prepare(
      "INSERT INTO usage_cohorts (posthog_id, name, posthog_count, synced_at, removed_at) VALUES (42, 'Closed', 1, ?1, ?1)",
    )
      .bind(NOW.toISOString())
      .run();
    for (const id of [42, 43]) {
      const to = { kind: "cohort", id } as const;
      expect(
        await cohortSendPlan(env.DB, {
          to,
          template: "cohort_app_v1",
          reach: null,
          gapDays: 30,
          joined: {},
          now: NOW,
        }),
      ).toBeNull();
    }
  });
});

const cohort41 = () =>
  env.DB.prepare(
    "INSERT INTO usage_cohorts (posthog_id, name, posthog_count, synced_at) VALUES (41, 'Booked, never paid', 2, ?1)",
  )
    .bind(NOW.toISOString())
    .run();

/** A confirmed send's statements, as the route builds them, with its audit entry counting what it wrote. */
async function confirmed(sending: readonly string[]) {
  const { sends, statements } = await cohortSendStatements(env.DB, {
    to: COHORT,
    template: "cohort_consultation_v1",
    sending: sending.map((id) => ({ id, lead_group: null })),
    gapDays: 30,
    now: NOW,
  });
  const entry = opsEntry(
    { actor: { kind: "staff", id: "growth@maneman.test" }, requestId: crypto.randomUUID(), now: NOW },
    "cohort.send",
    { kind: "cohort", id: "41" },
    { template: "cohort_consultation_v1", sent: sends.length, to_call: 0 },
  );
  const audit = auditStatementCountingSends(
    env.DB,
    entry,
    NOW,
    sends.map((each) => each.id),
  );
  return { sends, batch: () => env.DB.batch([...statements, audit]) };
}

const counts = () =>
  env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM cohort_sends) AS sends, (SELECT COUNT(*) FROM outbound_messages) AS messages,
       (SELECT COUNT(*) FROM usage_events) AS events,
       (SELECT COUNT(*) FROM audit_log WHERE action = 'cohort.send') AS logged`,
  ).first();

describe("a send to a cohort, confirmed", () => {
  it("queues each member's message in the paced line, and sends nothing again within the gap", async () => {
    const [asha, kiran] = [await client("Asha Rao"), await client("Kiran Shah")];
    await cohort41();

    const first = await confirmed([asha, kiran]);
    await first.batch();
    expect(first.sends.map((each) => each.personId)).toEqual([asha, kiran]);
    expect(first.sends[1]?.delaySeconds).toBeGreaterThan(first.sends[0]?.delaySeconds ?? 0);
    const queued = await env.DB.prepare(
      `SELECT m.id, m.person_id, m.kind, m.subject_kind, m.state, m.due_at, s.template
       FROM outbound_messages m JOIN cohort_sends s ON s.id = m.subject_id ORDER BY m.due_at`,
    ).all();
    expect(queued.results).toEqual(
      first.sends.map((each) => ({
        id: each.messageId,
        person_id: each.personId,
        kind: "cohort_message",
        subject_kind: "cohort_send",
        state: "queued",
        due_at: each.dueAt,
        template: "cohort_consultation_v1",
      })),
    );

    await (await confirmed([asha, kiran])).batch();
    expect(await counts()).toEqual({ sends: 2, messages: 2, events: 0, logged: 1 });
  });

  it("goes again within the gap to someone whose last one was stopped at its turn", async () => {
    const [asha, kiran] = [await client("Asha Rao"), await client("Kiran Shah")];
    for (const who of [asha, kiran]) await aConsent(who, LAUNCHES);
    await cohort41();
    for (const who of [asha, kiran]) await member(who, daysAgo(3));
    await (await confirmed([asha, kiran])).batch();
    await env.DB.prepare("UPDATE outbound_messages SET state = 'skipped' WHERE person_id = ?1").bind(asha).run();

    const asked = { to: COHORT, template: "cohort_consultation_v1", reach: null, joined: {}, now: NOW } as const;
    expect(await cohortSendPlan(env.DB, { ...asked, gapDays: 30 })).toMatchObject({
      not_contacted: { sending: [{ id: asha }] },
      contacted: { sending: [], hadIt: 1 },
    });
    await (await confirmed([asha, kiran])).batch();
    expect(await counts()).toMatchObject({ sends: 3, messages: 3 });
  });

  // A try whose answer never came may have reached them, whatever stopped it after.
  it("holds back someone whose last one was stopped only after a try", async () => {
    const asha = await client("Asha Rao");
    await aConsent(asha, LAUNCHES);
    await cohort41();
    await member(asha, daysAgo(3));
    await (await confirmed([asha])).batch();
    await env.DB.prepare("UPDATE outbound_messages SET state = 'skipped', attempts = 1").run();

    const asked = { to: COHORT, template: "cohort_consultation_v1", reach: null, joined: {}, now: NOW } as const;
    expect(await cohortSendPlan(env.DB, { ...asked, gapDays: 30 })).toMatchObject({
      not_contacted: { members: 0 },
      contacted: { sending: [], hadIt: 1 },
    });
    await (await confirmed([asha])).batch();
    expect(await counts()).toMatchObject({ sends: 1, messages: 1 });
  });

  // Two confirms of one plan at once, from two people or a second tap: the second writes nothing, and logs nothing.
  it("confirmed twice from one plan, writes each member's once, and logs only the send that wrote", async () => {
    const [asha, kiran] = [await client("Asha Rao"), await client("Kiran Shah")];
    await cohort41();
    const [one, two] = [await confirmed([asha, kiran]), await confirmed([asha, kiran])];

    await one.batch();
    await two.batch();

    expect(await writtenSends(env.DB, two.sends)).toEqual([]);
    expect(await counts()).toEqual({ sends: 2, messages: 2, events: 0, logged: 1 });
    const logged = await env.DB.prepare("SELECT detail FROM audit_log WHERE action = 'cohort.send'").first<string>(
      "detail",
    );
    expect(JSON.parse(logged ?? "{}")).toEqual({ template: "cohort_consultation_v1", sent: 2, to_call: 0 });
  });

  it("writes nothing for a client erased after the plan was read", async () => {
    const asha = await client("Asha Rao");
    await cohort41();
    const send = await confirmed([asha]);
    await erasePerson({ env, personId: asha, now: NOW, log: createLogger() });

    await send.batch();

    expect(await counts()).toEqual({ sends: 0, messages: 0, events: 0, logged: 0 });
  });
});

function recordingProvider() {
  const sent: string[] = [];
  const provider: MessagingProvider = {
    send: (message) => {
      sent.push(message.template);
      return Promise.resolve({ ok: true, providerMessageId: `wa-${String(sent.length)}` });
    },
    connection: () => Promise.resolve({ open: true }),
  };
  return { provider, sent };
}

describe("a cohort's message, once its turn comes", () => {
  // PostHog hears of a message when it leaves, not when it is queued: one stopped on its way was never had.
  it("tells PostHog it was sent as it leaves, and nothing of one that never left", async () => {
    const [asha, neha] = [await client("Asha Rao"), await client("Neha Jain")];
    for (const each of [asha, neha]) await aConsent(each, LAUNCHES);
    await cohort41();
    const { sends, batch } = await confirmed([asha, neha]);
    await batch();
    await aConsent(neha, { ...LAUNCHES, granted: 0, created_at: LATER, source: "whatsapp_stop" });
    const { provider, sent } = recordingProvider();
    const LEFT = new Date("2026-09-21T06:40:00.000Z");

    for (const each of sends) {
      await sendMessage({
        db: env.DB,
        config: LOCAL_CONFIG,
        deps: fakeDependencies({ messaging: provider, now: () => LEFT }),
        log: createLogger(),
        messageId: each.messageId,
      });
    }

    expect(sent).toEqual(["cohort_consultation_v2"]);
    const told = await env.DB.prepare(
      "SELECT event, subject_id, person_id, occurred_at, state FROM usage_events ORDER BY person_id",
    ).all();
    expect(told.results).toEqual([
      {
        event: "cohort_message_sent",
        subject_id: sends[0]?.id,
        person_id: asha,
        occurred_at: LEFT.toISOString(),
        state: "pending",
      },
    ]);
    // Their own copy says the same: written for both, sent to the one it left for.
    expect(await copyOf(asha)).toMatchObject([{ sent_at: LEFT.toISOString() }]);
    expect(await copyOf(neha)).toMatchObject([{ sent_at: null }]);
  });
});
