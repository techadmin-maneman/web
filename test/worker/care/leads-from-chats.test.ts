// Whoever writes to our number is a lead (src/domain/care/leads-from-chats.ts;
// docs/decisions/0396-whoever-writes-is-a-lead.md): at their first message, under their WhatsApp name, with the chat
// theirs and a Care person; and by the cron, for those who wrote and are none yet. Every name and number is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { fileInbound } from "../../../src/domain/care/file-inbound.ts";
import { leadsFromChats } from "../../../src/domain/care/leads-from-chats.ts";
import { pincodeTold } from "../../../src/domain/clients/people.ts";
import { stopBeforeKnown } from "../../../src/domain/messages/stop-messages.ts";
import { MINUTE_MS } from "../../../src/lib/durations.ts";
import { createLogger } from "../../../src/log.ts";
import { MESSAGE_PURPOSES } from "../../../src/policy/consents.ts";
import { aPerson, aTechnician } from "../fixtures/index.ts";
import { captureLogs, eraseByMobile, fakeQueue, markDatabase, NOW, request } from "../helpers.ts";
import { listStaff, opsAs, person } from "../ops/staff-fixtures.ts";
import { post, site } from "../site/consultations-fixtures.ts";
import { rows, WRITER, writerOf, writes } from "./whatsapp-writer.ts";

const CARE = "care@maneman.test";
const later = (minutes: number) => new Date(NOW.getTime() + minutes * MINUTE_MS);
const sweep = (now = NOW, db = env.DB) =>
  leadsFromChats(db, { environment: "local", requestId: "chat-leads", now, log: createLogger(), stopBeforeKnown });

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await listStaff(CARE, ["customer_care:manage:national"]);
});

describe("a first message", () => {
  it("makes its writer a lead under their WhatsApp name, with the chat theirs and a Care person", async () => {
    await writes("Do you come to Sector 57?", { name: "🔥 Rohit Verma 🔥" });

    const writer = await writerOf();
    expect(writer).toMatchObject({
      name: "Rohit Verma",
      created_at: NOW.toISOString(),
      contactable: 0,
      name_unproved: 1,
    });
    expect(await rows("SELECT person_id, source, created_at, city FROM leads")).toEqual([
      { person_id: writer?.id, source: "whatsapp", created_at: NOW.toISOString(), city: null },
    ]);
    expect(await rows("SELECT name, payload_json FROM events")).toEqual([
      { name: "lead_created", payload_json: JSON.stringify({ source: "whatsapp", city: null }) },
    ]);
    expect(await rows("SELECT person_id, state FROM conversations")).toEqual([
      { person_id: writer?.id, state: "open" },
    ]);
    expect(await rows("SELECT person_id, email FROM care_owners")).toEqual([{ person_id: writer?.id, email: CARE }]);
    expect(await rows("SELECT t.via, t.channel, t.person_id FROM leads l JOIN touches t ON t.id = l.touch_id")).toEqual(
      [{ via: "whatsapp", channel: "whatsapp", person_id: writer?.id }],
    );
  });

  it("makes one lead, however many follow or come at once", async () => {
    await Promise.all([writes("Hello", { name: "Rohit" }), writes("Anyone there?", { name: "Rohit" })]);
    await writes("Hello again", { name: "Rohit", at: later(5) });

    expect(await rows("SELECT COUNT(*) AS n FROM people")).toEqual([{ n: 1 }]);
    expect(await rows("SELECT COUNT(*) AS n FROM leads")).toEqual([{ n: 1 }]);
    expect(await rows("SELECT COUNT(*) AS n FROM chat_messages")).toEqual([{ n: 3 }]);
  });

  it("keeps the name empty where WhatsApp gives none, until a message brings one, and never changes it after", async () => {
    await writes("Hello");
    expect(await writerOf()).toMatchObject({ name: "", name_unproved: 1 });
    await writes("It's Rohit", { name: "Rohit" });
    expect(await writerOf()).toMatchObject({ name: "Rohit", name_unproved: 1 });
    await writes("Hello?", { name: "The Boss" });
    expect(await writerOf()).toMatchObject({ name: "Rohit" });
  });

  it("makes no lead when it is a STOP; their first words after one do", async () => {
    await writes("STOP", { name: "Rohit" });
    expect(await writerOf()).toBeNull();
    await writes("Actually, do you come to Noida?", { name: "Rohit", at: later(3) });
    expect(await writerOf()).toMatchObject({ name: "Rohit", created_at: later(3).toISOString() });
  });

  it("keeps the STOP they sent before it as their no to our messages, from when they sent it", async () => {
    await writes("STOP", { name: "Rohit" });
    await writes("Actually, do you come to Noida?", { name: "Rohit", at: later(3) });

    const writer = await writerOf();
    const saidNo = { person_id: writer?.id, granted: 0, source: "whatsapp_stop", created_at: NOW.toISOString() };
    expect(await rows("SELECT person_id, granted, source, created_at, purpose FROM consents ORDER BY purpose")).toEqual(
      MESSAGE_PURPOSES.toSorted().map((purpose) => ({ ...saidNo, purpose })),
    );
    expect(await rows("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'consent.switch'")).toEqual([
      { n: MESSAGE_PURPOSES.length },
    ]);
    expect(await rows("SELECT kind FROM outbound_messages")).toEqual([]);
  });

  it("from one of our technicians, or one who has left, makes no lead", async () => {
    await aTechnician({ mobile_e164: WRITER });
    await aTechnician({ mobile_e164: "+919811113333", active: 0 });
    await writes("Running late", { name: "Sohail" });
    await writes("My last salary?", { name: "Imran", from: "+919811113333" });

    expect(await rows("SELECT id FROM people")).toEqual([]);
    expect(await sweep()).toBe(0);
  });

  it("from someone we know adds no lead and leaves their name", async () => {
    await aPerson({ mobile_e164: WRITER, name: "Rohit Malhotra" });
    await writes("Hello", { name: "Rohit M" });
    expect(await writerOf()).toMatchObject({ name: "Rohit Malhotra", name_unproved: 0 });
    expect(await rows("SELECT id FROM leads")).toEqual([]);
  });

  it("is kept and answered where the lead could not be made, which the cron then makes", async () => {
    const failing = new Proxy(env.DB, {
      get(db, key) {
        if (key !== "prepare") {
          const value: unknown = Reflect.get(db, key);
          return typeof value === "function" ? (value.bind(db) as unknown) : value;
        }
        return (sql: string) => {
          if (sql.includes("INSERT INTO leads")) throw new Error("D1 is away");
          return db.prepare(sql);
        };
      },
    });
    expect((await writes("Hello", { name: "Rohit", db: failing })).status).toBe(204);
    expect(await rows("SELECT text FROM chat_messages")).toEqual([{ text: "Hello" }]);
    expect(await writerOf()).toBeNull();

    expect(await sweep(later(15))).toBe(1);
    expect(await writerOf()).toMatchObject({ name: "", created_at: NOW.toISOString() });
  });

  it("is kept and answered where whose tasks it clears cannot be read, the exits left to the night's look", async () => {
    const logs = captureLogs();
    const failing = new Proxy(env.DB, {
      get(db, key) {
        if (key !== "prepare") {
          const value: unknown = Reflect.get(db, key);
          return typeof value === "function" ? (value.bind(db) as unknown) : value;
        }
        return (sql: string) => {
          if (sql.includes("SELECT wc.person_id FROM conversations wc")) throw new Error("D1 is away");
          return db.prepare(sql);
        };
      },
    });
    expect((await writes("Hello", { name: "Rohit", db: failing })).status).toBe(204);
    expect(await rows("SELECT text FROM chat_messages")).toEqual([{ text: "Hello" }]);
    expect(await writerOf()).toMatchObject({ name: "Rohit" });
    expect(logs.lines()).toContainEqual(
      expect.objectContaining({ event: "task_exits_not_written", how: "wrote_back", error: "Error" }),
    );
  });

  it("reads the board only where it can clear a task: not one after another from a lead we never wrote to", async () => {
    let boards = 0;
    const counting = new Proxy(env.DB, {
      get(db, key) {
        if (key !== "prepare") {
          const value: unknown = Reflect.get(db, key);
          return typeof value === "function" ? (value.bind(db) as unknown) : value;
        }
        return (sql: string) => {
          if (sql.includes(`'lead_to_contact' AS "group"`)) boards += 1;
          return db.prepare(sql);
        };
      },
    });
    for (const [minutes, text] of ["Hello", "Anyone there?", "Hello?"].entries())
      expect((await writes(text, { at: later(minutes), db: counting })).status).toBe(204);
    expect(boards).toBe(0);

    await writes("STOP", { at: later(5), db: counting });
    expect(boards).toBeGreaterThan(0);
    boards = 0;
    await writes("STOP", { at: later(6), db: counting });
    expect(boards).toBe(0);
  });
});

describe("the cron", () => {
  it("makes leads of those who wrote before the rule, from when they did, once", async () => {
    const wrote = (mobileE164: string, text: string, at: Date) =>
      fileInbound(env.DB, { mobileE164, text, providerMessageId: crypto.randomUUID(), at });
    await wrote(WRITER, "STOP", NOW);
    await wrote(WRITER, "Do you come to Noida?", later(1));
    await wrote("+919811113333", "Stop", later(2));

    expect(await sweep(later(60))).toBe(1);
    const writer = await writerOf();
    expect(writer).toMatchObject({ name: "", name_unproved: 1, created_at: later(1).toISOString() });
    expect(await rows("SELECT person_id, source, created_at FROM leads")).toEqual([
      { person_id: writer?.id, source: "whatsapp", created_at: later(1).toISOString() },
    ]);
    expect(await rows("SELECT person_id FROM conversations ORDER BY last_message_at")).toEqual([
      { person_id: writer?.id },
      { person_id: null },
    ]);
    expect(await sweep(later(75))).toBe(0);
  });

  it("is not held up by one it cannot make, whom it makes the next time", async () => {
    for (const mobileE164 of [WRITER, "+919811113333"])
      await fileInbound(env.DB, { mobileE164, text: "Hello", providerMessageId: crypto.randomUUID(), at: NOW });
    let failed = false;
    const failingOnce = new Proxy(env.DB, {
      get(db, key) {
        if (key === "batch" && !failed) {
          failed = true;
          return () => Promise.reject(new Error("UNIQUE constraint failed: people.mobile_e164"));
        }
        const value: unknown = Reflect.get(db, key);
        return typeof value === "function" ? (value.bind(db) as unknown) : value;
      },
    });
    expect(await sweep(later(15), failingOnce)).toBe(1);
    expect(await sweep(later(30))).toBe(1);
    expect(await rows("SELECT COUNT(*) AS n FROM leads")).toEqual([{ n: 2 }]);
  });

  it("fails where it can make none of them, so ops are told", async () => {
    await fileInbound(env.DB, { mobileE164: WRITER, text: "Hello", providerMessageId: crypto.randomUUID(), at: NOW });
    const failing = new Proxy(env.DB, {
      get(db, key) {
        if (key === "batch") return () => Promise.reject(new Error("D1 is away"));
        const value: unknown = Reflect.get(db, key);
        return typeof value === "function" ? (value.bind(db) as unknown) : value;
      },
    });
    await expect(sweep(later(15), failing)).rejects.toThrow("D1 is away");
  });
});

describe("a name typed later", () => {
  const formLead = (name: string) =>
    request(
      site(),
      "/api/lead",
      post({ name, mobile: WRITER.slice(3), consent: true, terms: true, turnstile_token: "token" }),
      { CRM_QUEUE: fakeQueue(), MESSAGE_QUEUE: fakeQueue() },
    );
  const call = (name: string, pincode?: string) =>
    request(
      opsAs(person(CARE)),
      "/api/leads/call",
      {
        method: "POST",
        headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
        body: JSON.stringify({ name, mobile: WRITER.slice(3), channel: "direct", pincode }),
      },
      { CRM_QUEUE: fakeQueue(), MESSAGE_QUEUE: fakeQueue() },
    );

  it("in a form anyone can fill in fills a missing name, and never takes the place of WhatsApp's", async () => {
    await writes("Hello");
    expect((await formLead("Rohit Verma")).status).toBe(201);
    expect(await writerOf()).toMatchObject({ name: "Rohit Verma", name_unproved: 1 });
    await formLead("Somebody Else");
    expect(await writerOf()).toMatchObject({ name: "Rohit Verma" });
  });

  it("on a call takes the place of one typed in a form with a number nobody had proved", async () => {
    expect((await formLead("Somebody Else")).status).toBe(201);
    expect(await writerOf()).toMatchObject({ name: "Somebody Else", name_unproved: 1 });
    await call("Rohit Verma");
    expect(await writerOf()).toMatchObject({ name: "Rohit Verma", name_unproved: 0 });
  });

  it("leaves the name a visit of theirs was booked under", async () => {
    await writes("Hello", { name: "Rohit" });
    await env.DB.prepare("UPDATE people SET client_since = ?1").bind(NOW.toISOString()).run();
    await call("Vikram Sethi");
    expect(await writerOf()).toMatchObject({ name: "Rohit", name_unproved: 1 });
  });

  it("puts no pincode told on a call on someone erased since the call was taken", async () => {
    await writes("Hello", { name: "Rohit" });
    const writer = await writerOf();
    await eraseByMobile(WRITER);
    await pincodeTold(env.DB, writer?.id ?? "", "122018").run();
    expect(await rows("SELECT name, pincode FROM people")).toEqual([{ name: "Erased", pincode: null }]);
  });

  it("on a call takes the place of WhatsApp's for good, with the pincode they gave", async () => {
    await writes("Hello", { name: "Ro" });
    expect(await (await call("Rohit Verma", "122018")).json()).toMatchObject({ known: true });
    expect(await writerOf()).toMatchObject({ name: "Rohit Verma", name_unproved: 0 });
    expect(await rows("SELECT pincode FROM people")).toEqual([{ pincode: "122018" }]);
    expect(await rows("SELECT source FROM leads")).toEqual([{ source: "whatsapp" }]);

    await call("Someone Else", "110001");
    expect(await writerOf()).toMatchObject({ name: "Rohit Verma" });
    expect(await rows("SELECT pincode FROM people")).toEqual([{ pincode: "122018" }]);
  });
});
