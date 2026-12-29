// What is said on a call while something else changes what it is about: another call from the same number, an erasure, a
// confirmation skipped (docs/decisions/0475-a-demo-booked-on-a-call.md). NOW is Monday 5 October 2026. Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { noToMessages } from "../../../src/domain/calls/calls-heard.ts";
import { agreedOnCall, refusedBeforeKnown } from "../../../src/domain/messages/said-on-a-call.ts";
import { recordConsent } from "../../../src/domain/privacy/consents.ts";
import { asksWith, CARE, erase, FRIDAY, NEW, rings, SERVED, setUp } from "./asked-on-a-call.ts";
import { heldAt } from "./slow-database.ts";
import { MOBILE, NOW, PERSON, run } from "./someone-to-call.ts";

const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);
const books = async (reference: string, more: object, seconds = 0, db?: D1Database) => {
  const asked = { reference, day: FRIDAY, time: "11:30", pincode: SERVED, name: "Vikram", ...more };
  return (await asksWith("demo", JSON.stringify(asked), { now: at(seconds), ...(db && { db }) })).body;
};
const words = async () =>
  (
    await env.DB.prepare(
      "SELECT granted, source FROM consents WHERE purpose = 'whatsapp_visits' ORDER BY created_at, rowid",
    ).all<{ granted: number; source: string }>()
  ).results.map(({ granted, source }) => [granted, source]);
const heard = (id: string, more: { mobile?: string | null; settled?: string; letGoBy?: string; no?: Date }) =>
  run(
    `INSERT INTO calls_to_us (id, provider, provider_call_id, mobile_e164, heard_at, settled_at, let_go_by, no_messages_at)
     VALUES (?1, 'bolna', 'theirs-' || ?1, ?2, ?3, ?4, ?5, ?6)`,
    ...[id, more.mobile ?? null, NOW.toISOString(), more.settled ?? null, more.letGoBy ?? null],
    more.no?.toISOString() ?? null,
  );

beforeEach(async () => {
  await setUp();
});

describe("a no kept by another call from the same number", () => {
  const said = { callId: "this", personId: PERSON, requestId: "r", now: NOW };

  it.each([
    ["is theirs while that call is open", {}, [[0, "on_call"]]],
    ["is another's where the number was given up since", { letGoBy: PERSON }, []],
  ])("%s", async (_what, more, kept) => {
    await heard("this", { mobile: MOBILE });
    await heard("other", { mobile: MOBILE, no: at(2), ...more });
    await env.DB.batch(refusedBeforeKnown(env.DB, said));
    expect(await words()).toEqual(kept);
  });

  it("is not read by a call whose own number was given up since", async () => {
    await heard("this", { mobile: MOBILE, letGoBy: PERSON });
    await heard("other", { mobile: MOBILE, no: at(2) });
    await env.DB.batch(refusedBeforeKnown(env.DB, said));
    expect(await words()).toEqual([]);
  });
});

describe("somebody erased while they are on a call", () => {
  it("has the erasure's no as their last word, though a first yes was said as it ran", async () => {
    // The yes lands after the erasure has read what they gave, and before it writes.
    const db = {
      prepare: (sql: string) => env.DB.prepare(sql),
      batch: async (statements: D1PreparedStatement[]) => {
        if (statements.length > 20)
          await env.DB.batch(agreedOnCall(env.DB, { callId: "this", personId: PERSON, requestId: "r", now: at(5) }));
        return env.DB.batch(statements);
      },
    } as unknown as D1Database;
    expect(await erase(db)).not.toBeNull();
    expect(await words()).toEqual([
      [1, "on_call"],
      [0, "erasure"],
    ]);
  });

  it("has the erasure's no as their last word on the app's own first yes, given as it ran", async () => {
    const yes = recordConsent(env.DB, {
      ...{ person: { id: PERSON }, purpose: "photos_marketing", granted: true, notice: "photos-marketing-v1" },
      ...{ source: "app_profile", rule: "if_changed", ipHash: null, givenAt: at(5).toISOString() },
    });
    const db = {
      prepare: (sql: string) => env.DB.prepare(sql),
      batch: async (statements: D1PreparedStatement[]) => {
        if (statements.length > 20) await yes.statement.run();
        return env.DB.batch(statements);
      },
    } as unknown as D1Database;
    expect(await erase(db)).not.toBeNull();
    const { results } = await env.DB.prepare("SELECT purpose, granted FROM consents ORDER BY created_at, rowid").all();
    expect(results).toEqual([
      { purpose: "photos_marketing", granted: 1 },
      { purpose: "photos_marketing", granted: 0 },
    ]);
  });

  it("has no word written where they never said yes", async () => {
    await erase();
    expect(await words()).toEqual([]);
  });

  it("has nothing put back on their call by a slow no, and somebody settled as usual has", async () => {
    await heard("gone", { settled: NOW.toISOString() });
    await noToMessages(env.DB, "gone", at(1)).run();
    expect(await env.DB.prepare("SELECT no_messages_at AS at FROM calls_to_us").first("at")).toBeNull();
    await run(
      `INSERT INTO calls (id, person_id, made_to_us, state, result, tries, tries_most, due_at, created_at)
       VALUES ('gone', ?1, 1, 'ended', 'done', 1, 1, ?2, ?2)`,
      ...[PERSON, NOW.toISOString()],
    );
    await noToMessages(env.DB, "gone", at(1)).run();
    expect(await env.DB.prepare("SELECT no_messages_at AS at FROM calls_to_us").first("at")).toBe(at(1).toISOString());
  });

  it("is Care's, and is offered no other time", async () => {
    const reference = await rings();
    // Erased once the hold is refused: at the second look for what this call booked.
    const theirs = "FROM slot_holds h WHERE h.call_id";
    const slow = heldAt(theirs);
    let looks = 0;
    const db = {
      prepare: (sql: string) => {
        if (!sql.includes(theirs) || (looks += 1) < 2) return env.DB.prepare(sql);
        void erase().then(() => {
          slow.letGo(undefined);
        });
        return slow.db.prepare(sql);
      },
      batch: env.DB.batch.bind(env.DB),
    } as unknown as D1Database;
    const asked = books(reference, { time: "11:07" }, 0, db);
    expect(await asked).toEqual(CARE);
  });
});

it("says no message can go where the confirmation was skipped just before their yes", async () => {
  const reference = await rings();
  await books(reference, { messages: null });
  const db = {
    prepare: (sql: string) => env.DB.prepare(sql),
    batch: async (statements: D1PreparedStatement[]) => {
      await run("UPDATE outbound_messages SET state = 'skipped'");
      return env.DB.batch(statements);
    },
  } as unknown as D1Database;
  expect(await books(reference, { messages: true }, 1, db)).toMatchObject({ answer: "booked", messages: "no" });
});

it("takes a word that is no answer for none", async () => {
  const reference = await rings(NEW);
  expect(await books(reference, { messages: "constructor" })).toMatchObject({ answer: "booked", messages: "yes" });
  expect(await words()).toEqual([]);
});
