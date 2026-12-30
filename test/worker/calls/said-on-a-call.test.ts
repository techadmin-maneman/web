// What somebody says of messages about their visit on a call, where answers land out of turn (docs/decisions/0475-a-demo-booked-on-a-call.md):
// each is dated when it was said, and the latest said stands. NOW is Monday 5 October 2026. Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import {
  agreedOnCall,
  refusedBeforeKnown,
  refusedOnCall,
  hearsOfTheVisit,
} from "../../../src/domain/messages/said-on-a-call.ts";
import { stopByReply } from "../../../src/domain/messages/stop-messages.ts";
import { timelineOf } from "../../../src/domain/timeline/timeline.ts";
import { createLogger } from "../../../src/log.ts";
import type { MessagingProvider } from "../../../src/providers/messaging/index.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { aConsent } from "../fixtures/index.ts";
import { fakeDependencies, LOCAL_CONFIG } from "../basics.ts";
import { merge } from "../merging/merged.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { asksWith, FRIDAY, NEW, rings, SERVED, setUp } from "./asked-on-a-call.ts";
import { lineToUs, over } from "./line-to-us.ts";
import { heldAt, heldFor } from "./slow-database.ts";
import { aCallTo, MOBILE, NOW, PERSON, run } from "./someone-to-call.ts";

const OTHER = "00000000-0000-4000-8000-0000000000aa";
const PERSON_NEW = "00000000-0000-4000-8000-0000000000bb";
/** The look for whose call it is, and the look for a name, which comes just before the hold. */
const [WHOSE, NAMED] = ["FROM calls_to_us h", "trim(name)"];
const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);

beforeEach(async () => {
  await setUp();
});

/** Their words on it, the oldest first. */
const words = async () =>
  (
    await env.DB.prepare(
      `SELECT granted, created_at AS at FROM consents WHERE purpose = 'whatsapp_visits' ORDER BY created_at, rowid`,
    ).all<{ granted: number; at: string }>()
  ).results.map(({ granted, at: said }) => [granted, (Date.parse(said) - NOW.getTime()) / 1000]);
/** What becomes of the confirmation as it is sent. */
async function confirmation() {
  const messageId = (await env.DB.prepare("SELECT id FROM outbound_messages").first<string>("id")) ?? "";
  const messaging: MessagingProvider = {
    send: () => Promise.resolve({ ok: true, providerMessageId: "wa" }),
    connection: () => Promise.resolve({ open: true }),
  };
  const deps = fakeDependencies({ now: () => at(10), messaging });
  await sendMessage({ db: env.DB, config: LOCAL_CONFIG, deps, log: createLogger(), messageId });
  return env.DB.prepare("SELECT state FROM outbound_messages").first<string>("state");
}

let reference = "";
async function says(messages: boolean | null, seconds: number, more: { db?: D1Database; asked?: object } = {}) {
  const asked = { reference, day: FRIDAY, time: "11:30", pincode: SERVED, name: "Vikram", messages, ...more.asked };
  const by = { now: at(seconds), ...(more.db && { db: more.db }) };
  return (await asksWith("demo", JSON.stringify(asked), by)).body;
}

describe("answers that land out of turn", () => {
  it("are yes after yes, a slow no, and yes again", async () => {
    reference = await rings();
    await says(true, 1);
    const slow = heldAt(WHOSE);
    const no = says(false, 2, { db: slow.db });
    expect(await says(true, 3)).toMatchObject({ answer: "booked", messages: "yes" });
    slow.letGo(undefined);
    expect(await no).toMatchObject({ answer: "booked", messages: "yes" });
    expect(await words()).toEqual([
      [1, 1],
      [0, 2],
      [1, 3],
    ]);
  });

  it("are yes after a slow no, for one who said yes on an earlier call", async () => {
    await aConsent(PERSON, {
      ...{ purpose: "whatsapp_visits", granted: 1, source: "on_call", notice_version: "whatsapp-visits-call-v1" },
      created_at: "2026-09-01T06:00:00.000Z",
    });
    reference = await rings();
    const slow = heldAt(WHOSE);
    const no = says(false, 1, { db: slow.db });
    await says(true, 2);
    slow.letGo(undefined);
    await no;
    expect((await words()).slice(1)).toEqual([
      [0, 1],
      [1, 2],
    ]);
  });

  it("are one row for a yes that a hold was made with", async () => {
    reference = await rings();
    await says(true, 1);
    expect(await words()).toEqual([[1, 1]]);
    expect(await confirmation()).toBe("sent");
  });

  it("are dated when they came in, however long the database takes to say whose it is", async () => {
    reference = await rings();
    let seconds = 1;
    const slow = heldAt("deployment_identity");
    const yes = asksWith(
      "demo",
      JSON.stringify({ reference, day: FRIDAY, time: "11:30", pincode: SERVED, messages: true }),
      {
        ...{ db: slow.db, clock: () => at(seconds) },
      },
    );
    seconds = 3;
    await says(false, 2);
    slow.letGo(undefined);
    expect((await yes).body).toMatchObject({ answer: "booked", messages: "no" });
  });

  it("are told as they stand where the visit is still being booked", async () => {
    reference = await rings();
    const [before, booking] = [heldAt(NAMED), heldAt("person_erased_at")];
    const db = {
      prepare: (sql: string) => (sql.includes(NAMED) ? before.db : booking.db).prepare(sql),
      batch: env.DB.batch.bind(env.DB),
    } as D1Database;
    const yes = async () => {
      const asked = says(true, 1, { db });
      await before.reached;
      await says(false, 2, { asked: { time: "11:07" } });
      before.letGo(undefined);
      return asked;
    };
    expect(await heldFor(booking, yes)).toEqual({ answer: "not_yet", messages: "no" });
    expect(await confirmation()).toBe("skipped");
  });

  it("are no where STOP came after a slow yes, though it wrote no word of its own over an older no", async () => {
    await aConsent(PERSON, { purpose: "whatsapp_visits", granted: 0, created_at: "2026-09-01T06:00:00.000Z" });
    reference = await rings();
    const slow = heldAt(NAMED);
    const yes = says(true, 1, { db: slow.db });
    await stopByReply(env.DB, { mobileE164: MOBILE, requestId: "stop", now: at(2) }, () => Promise.resolve([]));
    slow.letGo(undefined);
    expect(await yes).toMatchObject({ answer: "booked", messages: "no" });
    expect(await confirmation()).toBe("skipped");
  });
});

describe("a no said before we have a record of them", () => {
  beforeEach(async () => {
    reference = await rings(NEW);
  });

  it.each([
    ["before we look whose call it is", WHOSE],
    ["before the area is looked at", "serviceable_pincodes"],
  ])("stands over a yes said before it, held %s", async (_what, held) => {
    const slow = heldAt(held);
    const yes = says(true, 1, { db: slow.db });
    expect((await says(false, 2, { asked: { name: null } })).answer).toBe("need_name");
    slow.letGo(undefined);
    expect(await yes).toMatchObject({ answer: "booked", messages: "no" });
    expect((await words()).at(-1)).toEqual([0, 2]);
    expect(await confirmation()).toBe("skipped");
  });

  it("stands over the yes of somebody made a record by another request before it was heard", async () => {
    const slow = heldAt(WHOSE);
    const yes = says(true, 1, { db: slow.db });
    // Nothing is free then: they are a lead, and the no is theirs with it.
    await says(false, 2, { asked: { time: "11:07" } });
    expect(await words()).toEqual([[0, 2]]);
    slow.letGo(undefined);
    expect(await yes).toMatchObject({ answer: "booked", messages: "no" });
  });

  it("stands over the yes of a request that makes them a record as it is heard", async () => {
    // The look at our own team is the last before the no is kept.
    const slow = heldAt("FROM technicians WHERE mobile_e164");
    const no = says(false, 2, { db: slow.db });
    expect(await says(true, 1)).toMatchObject({ answer: "booked", messages: "yes" });
    slow.letGo(undefined);
    expect(await no).toMatchObject({ messages: "no" });
    expect(await words()).toEqual([
      [1, 1],
      [0, 2],
    ]);
  });

  it("stands over a yes said before it by one a chat has put on record since", async () => {
    await says(false, 2, { asked: { name: null } });
    await insertPerson(PERSON_NEW, NEW, "Vikram");
    expect(await says(true, 1)).toMatchObject({ answer: "booked", messages: "no" });
  });

  it("is the last of two that land the other way round", async () => {
    await says(false, 3, { asked: { name: null } });
    await says(false, 1, { asked: { name: null } });
    expect(await says(true, 2)).toMatchObject({ answer: "booked", messages: "no" });
    expect((await words()).at(-1)).toEqual([0, 3]);
  });

  it("stands over a yes given on the site before it that lands after, where a later request says nothing of it", async () => {
    await says(false, 2, { asked: { name: null } });
    await insertPerson(PERSON_NEW, NEW, "Vikram");
    await aConsent(PERSON_NEW, { purpose: "whatsapp_visits", granted: 1, created_at: at(1).toISOString() });
    expect(await says(null, 3)).toMatchObject({ answer: "booked", messages: "no" });
    expect(await confirmation()).toBe("skipped");
  });

  it("is theirs once the call is settled, though nothing was booked", async () => {
    await says(false, 2, { asked: { name: null } });
    expect(await words()).toEqual([]);
    const line = lineToUs();
    line.calls.set("theirs", over({ from: NEW }));
    await line.settles(3);
    expect(await words()).toEqual([[0, 2]]);
  });
});

describe("somebody erased or merged between the look and the write", () => {
  const said = { callId: "none", personId: PERSON, requestId: "r", now: at(1) };
  const entries = () =>
    env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'consent.switch'").first<number>("n");

  it("is written nothing once erased", async () => {
    await run("UPDATE people SET erased_at = ?2 WHERE id = ?1", PERSON, NOW.toISOString());
    await env.DB.batch([...agreedOnCall(env.DB, said), ...refusedOnCall(env.DB, said)]);
    expect([await words(), await entries()]).toEqual([[], 0]);
  });

  it("has a no kept on the record it was merged into, and no yes", async () => {
    await insertPerson(OTHER, "+919810000088", "Karan Bhatia");
    expect(await merge(OTHER, PERSON, NOW)).toBe("merged");
    await env.DB.batch([...agreedOnCall(env.DB, { ...said, now: at(0) }), ...refusedOnCall(env.DB, said)]);
    expect(await words()).toEqual([[0, 1]]);
    expect(await env.DB.prepare("SELECT person_id FROM consents").first("person_id")).toBe(OTHER);
    expect(await hearsOfTheVisit(env.DB, PERSON)).toBe(false);
    await aConsent(OTHER, { purpose: "whatsapp_visits", granted: 1, created_at: at(5).toISOString() });
    expect(await hearsOfTheVisit(env.DB, PERSON)).toBe(true);
  });

  it("is written nothing of a call that kept no no", async () => {
    await rings();
    const call = (await env.DB.prepare("SELECT id FROM calls_to_us").first<string>("id")) ?? "";
    await env.DB.batch(refusedBeforeKnown(env.DB, { ...said, callId: call }));
    expect(await words()).toEqual([]);
  });
});

describe("the Timeline", () => {
  const told = async () =>
    (await timelineOf(env.DB, PERSON, { taskGroups: [], now: NOW, lapseDays: 30 }))
      .filter((line) => line.kind === "consent")
      .map((line) => [line.state === "given", (Date.parse(line.at) - NOW.getTime()) / 1000]);
  const word = (granted: boolean, seconds: number) => {
    const said = { callId: "none", personId: PERSON, requestId: "r", now: at(seconds) };
    return env.DB.batch((granted ? agreedOnCall : refusedOnCall)(env.DB, said));
  };

  it("tells the same answer said again on a call once, as it was first said, and each change of it", async () => {
    for (const [nth, granted] of [true, true, false, false, true].entries()) await word(granted, nth * 20);
    expect(await words()).toHaveLength(5);
    expect(await told()).toEqual([
      [true, 80],
      [false, 40],
      [true, 0],
    ]);
  });

  it("tells it of each call: one that began between, or half an hour later", async () => {
    await word(true, 0);
    await aCallTo(PERSON, { state: "placed" }, at(300));
    await word(true, 400);
    await word(true, 400 + 1801);
    expect(await told()).toHaveLength(3);
    // Tried again since, that call goes on parting them from when it was first placed.
    await run("UPDATE calls SET placed_at = ?1, first_placed_at = ?2", at(9000).toISOString(), at(300).toISOString());
    expect(await told()).toHaveLength(3);
  });

  it("tells every one given elsewhere", async () => {
    for (const seconds of [1, 2]) {
      await aConsent(PERSON, { purpose: "whatsapp_visits", granted: 1, created_at: at(seconds).toISOString() });
    }
    expect(await told()).toHaveLength(2);
  });
});
