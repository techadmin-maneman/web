// Care told of the messages waiting on us (src/domain/care/message-alerts.ts, src/routes/ops/message-alerts.ts;
// docs/decisions/0388-every-message-in-the-chat.md): who is told, which chats come first, what a push says, and the
// phones kept. When each ring is due is test/node/policy/message-alerts.test.ts. NOW is noon on Monday 21 September in
// India. Every name, number and address is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { ChatPress } from "../../../src/config/whatsapp-menu.ts";
import { ringForMessages } from "../../../src/domain/care/message-alerts.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { indiaInstant } from "../../../src/lib/india-time.ts";
import { CARE_HOURS } from "../../../src/policy/care-hours.ts";
import type { Push } from "../../../src/providers/web-push.ts";
import { anAddress, aTechnician, aVisit } from "../fixtures/index.ts";
import { appFor, captureLogs, eraseByMobile, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { enforce, holdRole, listStaff, opsAs, person } from "../ops/staff-fixtures.ts";

const ASHA = "asha@maneman.test";
const RAVI = "ravi@maneman.test";
const OWNER = "owner@maneman.test";
const phoneOf = (email: string) => `https://fcm.googleapis.com/fcm/send/${email.split("@")[0] ?? ""}`;
const at = (time: string) => indiaInstant("2026-09-21", time).toISOString();

interface Pushed {
  readonly endpoint: string;
  readonly ttl: number;
  readonly says: unknown;
}

let pushed: Pushed[] = [];
let gone = new Set<string>();
let down = false;
const push: Push = (endpoint, ttl, words) => {
  pushed.push({ endpoint, ttl, says: words === undefined ? null : JSON.parse(words.text) });
  if (down) return Promise.resolve("failed");
  return Promise.resolve(gone.has(endpoint) ? "gone" : "sent");
};
const ring = (time = "12:00", calls = 20) => {
  pushed = [];
  const now = indiaInstant("2026-09-21", time);
  return ringForMessages(env.DB, { push, budget: createCallBudget(calls), now, hours: CARE_HOURS });
};
const rungAt = () => pushed.map(({ endpoint }) => endpoint).sort();

async function phone(email: string, endpoint = phoneOf(email)) {
  await env.DB.prepare("INSERT INTO staff_push_subscriptions (endpoint, email, subscribed_at) VALUES (?1, ?2, ?3)")
    .bind(endpoint, email, at("09:30"))
    .run();
}

const onShift = (email: string) =>
  env.DB.prepare("UPDATE staff SET on_shift_since = ?1 WHERE email = ?2").bind(at("09:30"), email).run();

/** A chat waiting on us since `time`, from a client or a number we don't know. */
async function chatFrom(id: string, time: string, who: { personId?: string; mobile?: string; asked?: true } = {}) {
  const { personId = null, mobile = `+9198111${id.replace(/\D/g, "").padStart(5, "0")}`, asked } = who;
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO conversations (id, person_id, mobile_e164, state, opened_at, last_message_at, last_inbound_at,
         asked_for_person_at, created_at, updated_at)
       VALUES (?1, ?2, ?3, 'open', ?4, ?4, ?4, ?5, ?4, ?4)`,
    ).bind(id, personId, mobile, at(time), asked === true ? at(time) : null),
    said(id, "in", "client", time),
  ]);
}

const said = (conversationId: string, direction: "in" | "out", author: string, time: string, menu?: ChatPress) =>
  env.DB.prepare(
    `INSERT INTO chat_messages (id, conversation_id, direction, author, text, sent_at, created_at, menu)
     VALUES (?1, ?2, ?3, ?4, 'Hello', ?5, ?5, ?6)`,
  ).bind(crypto.randomUUID(), conversationId, direction, author, at(time), menu ?? null);

const subscriptions = async () =>
  (await env.DB.prepare("SELECT endpoint, email FROM staff_push_subscriptions ORDER BY endpoint").all()).results;

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  pushed = [];
  gone = new Set();
  down = false;
  await listStaff(ASHA, ["customer_care:act:national"]);
  await listStaff(RAVI, ["customer_care:act:national"]);
  await listStaff(OWNER, ["admin:manage:national"]);
  for (const email of [ASHA, RAVI, OWNER]) await phone(email);
  await insertPerson("p1", "+919810000001", "Arjun Mehta");
});

describe("a message waiting on us", () => {
  it("rings whoever is on Care shift, once", async () => {
    await onShift(ASHA);
    await chatFrom("cv1", "11:59");
    expect(await ring()).toBe(1);
    expect(rungAt()).toEqual([phoneOf(ASHA)]);
    expect(await ring("12:01")).toBe(0);
  });

  it("rings all of Care and the admins with nobody on shift, or 15 minutes unanswered", async () => {
    await chatFrom("cv1", "12:00");
    await ring();
    expect(rungAt()).toEqual([phoneOf(ASHA), phoneOf(OWNER), phoneOf(RAVI)]);

    await onShift(ASHA);
    await chatFrom("cv2", "12:01");
    await ring("12:01");
    expect(rungAt()).toEqual([phoneOf(ASHA)]);
    await ring("12:16");
    expect(rungAt()).toEqual([phoneOf(ASHA), phoneOf(OWNER), phoneOf(RAVI)]);
    expect(await ring("12:17")).toBe(0);
  });

  it("rings the owner of a lead in Growth first, then everyone, and no client's", async () => {
    const NEHA = "neha@maneman.test";
    await listStaff(NEHA, []);
    await holdRole(NEHA, "growth");
    await env.DB.prepare(
      "INSERT INTO lead_owners (person_id, email, since, assigned_by) VALUES ('p1', ?1, ?2, 'system')",
    )
      .bind(NEHA, at("09:30"))
      .run();
    await onShift(ASHA);
    await chatFrom("cv1", "12:00", { personId: "p1" });
    // Nobody in Growth takes alerts yet, so whoever is on shift hears.
    await ring();
    expect(rungAt()).toEqual([phoneOf(ASHA)]);

    await phone(NEHA);
    await env.DB.prepare("UPDATE conversations SET rang_at = NULL, rang_for = NULL WHERE id = 'cv1'").run();
    await chatFrom("cv2", "12:00");
    await ring("12:01");
    expect(rungAt()).toEqual([phoneOf(ASHA), phoneOf(NEHA)]);
    const told = async (email: string) => {
      const answer = await request(opsAs(person(email)), "/api/message-alerts");
      return (await answer.json<{ rings: boolean; priority: unknown[] }>()).rings;
    };
    expect([await told(NEHA), await told(ASHA)]).toEqual([true, true]);
    await ring("12:16");
    expect(rungAt()).toEqual([ASHA, ASHA, NEHA, OWNER, OWNER, RAVI, RAVI].map(phoneOf));
  });

  it("tells a lead's owner alone of their priority chat, until it has waited 15 minutes", async () => {
    const NEHA = "neha@maneman.test";
    await listStaff(NEHA, []);
    await holdRole(NEHA, "growth");
    await phone(NEHA);
    await env.DB.prepare(
      "INSERT INTO lead_owners (person_id, email, since, assigned_by) VALUES ('p1', ?1, ?2, 'system')",
    )
      .bind(NEHA, at("09:30"))
      .run();
    await onShift(ASHA);
    await chatFrom("cv1", "11:50", { personId: "p1", asked: true });
    await chatFrom("cv2", "11:50", { asked: true });
    const told = async (email: string) => {
      const answer = await request(opsAs(person(email)), "/api/message-alerts");
      const { priority } = await answer.json<{ priority: { conversation_id: string }[] }>();
      return priority.map((chat) => chat.conversation_id).sort();
    };
    expect([await told(NEHA), await told(ASHA)]).toEqual([["cv1"], ["cv2"]]);
    await env.DB.prepare("UPDATE chat_messages SET sent_at = ?1 WHERE conversation_id = 'cv1'").bind(at("11:40")).run();
    await env.DB.prepare("UPDATE conversations SET opened_at = ?1, last_inbound_at = ?1 WHERE id = 'cv1'")
      .bind(at("11:40"))
      .run();
    expect([await told(NEHA), await told(ASHA)]).toEqual([["cv1"], ["cv1", "cv2"]]);
  });

  it("rings nobody once we have replied, and is no reply where one never went", async () => {
    await onShift(ASHA);
    await chatFrom("cv1", "11:50", { asked: true });
    await said("cv1", "out", "auto", "11:50").run();
    expect(await ring()).toBe(1);
    await said("cv1", "out", ASHA, "12:01").run();
    expect(await ring("12:10")).toBe(0);
  });

  it("counts the 15 minutes from their words, not from a button pressed before them, Talk to us apart", async () => {
    await onShift(ASHA);
    await chatFrom("cv1", "11:59");
    await said("cv1", "in", "client", "11:30", "questions").run();
    await ring();
    expect(rungAt()).toEqual([phoneOf(ASHA)]);
    await chatFrom("cv2", "11:59", { asked: true });
    await said("cv2", "in", "client", "11:30", "talk").run();
    await env.DB.prepare("UPDATE conversations SET opened_at = ?1 WHERE id = 'cv2'").bind(at("11:30")).run();
    await ring();
    expect(rungAt()).toEqual([phoneOf(ASHA), phoneOf(OWNER), phoneOf(RAVI)]);
  });

  it("is nobody's to answer once its client is erased", async () => {
    await chatFrom("cv1", "11:50", { personId: "p1", mobile: "+919810000001" });
    await said("cv1", "in", "app", "11:51").run();
    await eraseByMobile("+919810000001");
    expect(await ring()).toBe(0);
    const alerts = await request(opsAs(person(ASHA)), "/api/message-alerts");
    expect(await alerts.json()).toMatchObject({ rings: true, priority: [], waiting: 0 });
    const chat = await env.DB.prepare("SELECT state, closed_at FROM conversations WHERE id = 'cv1'").first();
    expect(chat).toEqual({ state: "closed", closed_at: NOW.toISOString() });
  });

  it("is never a technician's, which Operations answer", async () => {
    await onShift(ASHA);
    await aTechnician({ mobile_e164: "+919811110000" });
    await chatFrom("cv1", "11:59", { mobile: "+919811110000", asked: true });
    expect(await ring()).toBe(0);
  });

  it("rings nobody off the Staff list's Care team, with a city's role alone, or switched off", async () => {
    await listStaff("city@maneman.test", ["customer_care:act:city:Delhi"]);
    await onShift("city@maneman.test");
    await phone("city@maneman.test");
    await env.DB.prepare("UPDATE staff SET active = 0 WHERE email = ?1").bind(RAVI).run();
    await env.DB.prepare("DELETE FROM staff_roles WHERE email = ?1").bind(ASHA).run();
    await chatFrom("cv1", "11:59");
    await ring();
    expect(rungAt()).toEqual([phoneOf(OWNER)]);
  });
});

describe("what a push says", () => {
  it("is why the chat waits and for how long, never whose it is, the priority one first", async () => {
    await onShift(ASHA);
    await chatFrom("cv1", "11:40", { mobile: "+919811110009" });
    await aVisit({ person_id: "p1", window_start: at("16:00") });
    await chatFrom("cv2", "11:55", { personId: "p1", mobile: "+919810000001" });
    await ring();
    expect(pushed.filter(({ endpoint }) => endpoint === phoneOf(ASHA)).map(({ says }) => says)).toEqual([
      { chat: "cv2", reason: "visit_today", waited: 5 },
      { chat: "cv1", reason: null, waited: 20 },
    ]);
    const words = JSON.stringify(pushed);
    for (const name of ["Arjun", "Mehta", "98100", "98111"]) expect(words).not.toContain(name);
  });

  it("names a problem they reported in the app", async () => {
    await onShift(ASHA);
    await chatFrom("cv1", "11:58", { personId: "p1", mobile: "+919810000001" });
    await said("cv1", "in", "app", "11:59").run();
    await ring();
    expect(pushed).toMatchObject([{ says: { reason: "problem" } }]);
  });
});

describe("a phone that cannot be reached", () => {
  it("is forgotten where the push service says it is gone", async () => {
    await onShift(ASHA);
    gone.add(phoneOf(ASHA));
    await chatFrom("cv1", "11:59");
    expect(await ring()).toBe(0);
    expect((await subscriptions()).map((row) => row.email)).toEqual([OWNER, RAVI]);
    // Nobody heard it, so it is due again, and everyone left hears it.
    await ring("12:01");
    expect(rungAt()).toEqual([phoneOf(OWNER), phoneOf(RAVI)]);
  });

  it("is rung again the next minute where the push service is down, or the calls run out", async () => {
    await onShift(ASHA);
    await chatFrom("cv1", "11:59");
    down = true;
    expect(await ring()).toBe(0);
    down = false;
    expect(await ring("12:01", 0)).toBe(0);
    expect(await ring("12:02")).toBe(1);
  });
});

describe("the calls a minute's rings take", () => {
  it("are twenty at most, those on shift first, and a chat left over rings the next minute", async () => {
    await onShift(RAVI);
    for (let n = 0; n < 24; n += 1) await phone(ASHA, `${phoneOf(ASHA)}-${String(n)}`);
    await chatFrom("cv1", "11:40");
    await chatFrom("cv2", "11:41");
    expect(await ring("12:00", 40)).toBe(20);
    expect(pushed[0]?.endpoint).toBe(phoneOf(RAVI));
    expect(rungAt()).toContain(phoneOf(OWNER));
    expect(pushed.every(({ says }) => (says as { chat: string }).chat === "cv1")).toBe(true);
    expect(await ring("12:01", 40)).toBe(20);
    expect(pushed.every(({ says }) => (says as { chat: string }).chat === "cv2")).toBe(true);
  });

  it("are one to a phone its push service does not answer for", async () => {
    down = true;
    for (const n of [1, 2, 3, 4]) await chatFrom(`cv${String(n)}`, "11:59");
    expect(await ring("12:00", 40)).toBe(0);
    expect(rungAt()).toEqual([phoneOf(ASHA), phoneOf(OWNER), phoneOf(RAVI)]);
  });

  it("go to a chat no phone has rung for before one ringing again", async () => {
    await onShift(ASHA);
    await chatFrom("cv1", "11:50", { asked: true });
    await ring("11:50");
    await chatFrom("cv2", "11:55", { asked: true });
    await ring("11:55");
    expect(pushed.map(({ says }) => (says as { chat: string }).chat)).toEqual(["cv2", "cv1"]);
  });

  it("go to every chat in its turn, however many priority ones ring again", async () => {
    for (const n of [1, 2, 3]) await chatFrom(`cv${String(n)}`, `11:0${String(n)}`, { asked: true });
    const rang: string[] = [];
    // Calls for one chat a minute: everyone's three phones.
    const ringOne = async (time: string) => {
      await ring(time, 3);
      rang.push(...new Set(pushed.map(({ says }) => (says as { chat: string }).chat)));
    };
    for (const time of ["11:20", "11:21", "11:22"]) await ringOne(time);
    await chatFrom("cv4", "11:29");
    for (const time of ["11:30", "11:31", "11:32", "11:33"]) await ringOne(time);
    expect(rang).toEqual(["cv1", "cv2", "cv3", "cv4", "cv1", "cv2", "cv3"]);
  });

  it("wait for a phone that is off until a priority chat rings again, and an hour for any other", async () => {
    await onShift(ASHA);
    await chatFrom("cv1", "11:59", { asked: true });
    await chatFrom("cv2", "11:59");
    await ring();
    expect(pushed.map(({ ttl }) => ttl)).toEqual([5 * 60, 60 * 60]);
  });
});

describe("what every console page says", () => {
  const asked = async (email: string, query = "") =>
    (await request(opsAs(person(email)), `/api/message-alerts${query}`)).json();

  it("names the priority chats to whoever is told of them, and counts every one waiting", async () => {
    await onShift(RAVI);
    await chatFrom("cv1", "11:50", { personId: "p1", mobile: "+919810000001", asked: true });
    await chatFrom("cv2", "11:58");
    const first = {
      conversation_id: "cv1",
      name: "Arjun Mehta",
      mobile: "+919810000001",
      reason: "asked_for_person",
      since: at("11:50"),
    };
    const counted = { waiting: 2, urgent: true, push_key: null };
    expect(await asked(RAVI)).toEqual({ rings: true, priority: [first], ...counted });
    // Off shift, with someone on, she is told once it has waited 15 minutes.
    expect(await asked(ASHA)).toEqual({ rings: true, priority: [], ...counted });
    await env.DB.batch([
      env.DB.prepare("UPDATE conversations SET opened_at = ?1 WHERE id = 'cv1'").bind(at("11:44")),
      said("cv1", "in", "client", "11:44"),
    ]);
    expect(await asked(ASHA)).toMatchObject({ priority: [first] });
    expect(await asked(OWNER)).toMatchObject({ priority: [first] });
  });

  it("names them to everyone at once, as the phones ring, where nobody on shift has a phone to ring", async () => {
    await onShift(RAVI);
    await env.DB.prepare("DELETE FROM staff_push_subscriptions WHERE email = ?1").bind(RAVI).run();
    await chatFrom("cv1", "11:59", { asked: true });
    await ring();
    expect(rungAt()).toEqual([phoneOf(ASHA), phoneOf(OWNER)]);
    for (const email of [ASHA, RAVI, OWNER])
      expect(await asked(email)).toMatchObject({ priority: [{ conversation_id: "cv1" }] });
  });

  it("is no priority to someone who only reads the chats, whose phone never rings", async () => {
    await listStaff("viewer@maneman.test", ["customer_care:view:national"]);
    await chatFrom("cv1", "11:50", { asked: true });
    expect(await asked("viewer@maneman.test")).toMatchObject({ rings: false, priority: [], waiting: 1, urgent: true });
  });

  it("counts the chats of one city's clients where one is asked for", async () => {
    await env.DB.prepare(
      "INSERT INTO serviceable_pincodes (pincode, area, city, served) VALUES ('122018', 'Sector 65', 'Gurgaon', 1)",
    ).run();
    await anAddress("p1");
    await chatFrom("cv1", "11:58", { personId: "p1", mobile: "+919810000001" });
    await chatFrom("cv2", "11:00");
    expect(await asked(ASHA)).toMatchObject({ waiting: 2, urgent: true });
    expect(await asked(ASHA, "?city=Gurgaon")).toMatchObject({ waiting: 1, urgent: false });
    expect(await asked(ASHA, "?city=Delhi")).toMatchObject({ waiting: 0, urgent: false });
  });
});

describe("turning the alerts on for a phone", () => {
  // Any P-256 point is a phone's public key; its secret is sixteen bytes.
  const KEYS = {
    p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
    auth: "A".repeat(22),
  };
  const post = (email: string, endpoint: string, keys: object = KEYS) =>
    request(opsAs(person(email)), "/api/message-alerts/phone", {
      method: "POST",
      headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint, ...keys }),
    });

  beforeEach(async () => {
    await env.DB.prepare("DELETE FROM staff_push_subscriptions").run();
  });

  it("keeps the phone as the caller's with its keys, and one handed on as its new holder's", async () => {
    expect((await post(ASHA, phoneOf(ASHA))).status).toBe(204);
    expect(await env.DB.prepare("SELECT email, p256dh, auth FROM staff_push_subscriptions").first()).toEqual({
      email: ASHA,
      ...KEYS,
    });
    await post(RAVI, phoneOf(ASHA));
    expect(await subscriptions()).toEqual([{ endpoint: phoneOf(ASHA), email: RAVI }]);
  });

  it("refuses an address that is no push service's, and keys that are no phone's", async () => {
    const elsewhere = await post(ASHA, "https://example.com/not-a-push-service");
    expect(elsewhere.status).toBe(400);
    expect(await elsewhere.json()).toMatchObject({ error: { code: "invalid_request", fields: ["endpoint"] } });
    const keyless = await post(ASHA, phoneOf(ASHA), { ...KEYS, p256dh: "short" });
    expect(keyless.status).toBe(400);
    expect(await keyless.json()).toMatchObject({ error: { fields: ["p256dh", "auth"] } });
    expect(await subscriptions()).toEqual([]);
  });

  it("lets the caller's own phone go once it is turned off there, and nobody else's", async () => {
    const off = (email: string, endpoint: string) =>
      request(opsAs(person(email)), "/api/message-alerts/phone/off", {
        method: "POST",
        headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint }),
      });
    await post(ASHA, phoneOf(ASHA));
    expect((await off(RAVI, phoneOf(ASHA))).status).toBe(204);
    expect(await subscriptions()).toEqual([{ endpoint: phoneOf(ASHA), email: ASHA }]);
    expect((await off(ASHA, phoneOf(ASHA))).status).toBe(204);
    expect((await off(ASHA, phoneOf(ASHA))).status).toBe(204);
    expect(await subscriptions()).toEqual([]);
  });

  it("keeps a person's three newest phones, which the team's page counts", async () => {
    for (const n of [1, 2, 3, 4]) await post(ASHA, `${phoneOf(ASHA)}-${String(n)}`);
    expect((await subscriptions()).map((row) => row.endpoint)).toEqual(
      [2, 3, 4].map((n) => `${phoneOf(ASHA)}-${String(n)}`),
    );
    const { team } = await (
      await request(appFor("local", fakeDependencies({ now: () => NOW }), {}, "ops"), "/api/care-team")
    ).json<{ team: { email: string; alert_devices: number }[] }>();
    expect(team.map(({ email, alert_devices }) => [email, alert_devices]).sort()).toEqual([
      [ASHA, 3],
      [RAVI, 0],
    ]);
  });

  it("is refused for a caller not on the Staff list, and for one who only reads", async () => {
    expect((await post("stranger@maneman.test", phoneOf(ASHA))).status).toBe(403);
    await listStaff("viewer@maneman.test", ["customer_care:view:national"]);
    await enforce();
    expect((await post("viewer@maneman.test", phoneOf(ASHA))).status).toBe(403);
    expect(await subscriptions()).toEqual([]);
  });
});
