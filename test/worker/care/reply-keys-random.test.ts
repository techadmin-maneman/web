// Replies sent under their keys by chance, the same for each seed (src/http/idempotency.ts, keyedWrite), by two people on
// the real route: answered, their answer lost, refused by WhatsApp, their key not kept, pressed again, a key left as one
// kept by its body alone, and a key sent by someone else. Whatever comes, a reply goes once for each time it was meant,
// the person who sent it is never told it did not go when it did, and nobody else is told anything of it.
// Every name, number and word is made up.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { sha256Hex } from "../../../src/lib/hash.ts";
import type { MessagingProvider } from "../../../src/providers/messaging/index.ts";
import { appFor, captureLogs, fakeDependencies, fakeQueue, markDatabase, NOW, request } from "../helpers.ts";
import { insertPerson } from "../tryon-fixtures.ts";

const THREAD = "8c1d9f4b-5e6a-4b7c-9d8e-3f4a5b6c7d8e";
const PEOPLE = ["meera@maneman.test", "kabir@maneman.test"] as const;

/** A reply as its writer's console holds it: its key is kept until an answer says what became of it. */
interface Meant {
  readonly by: string;
  readonly text: string;
  readonly key: string;
}

/** The answers that leave it unknown, after which the console keeps the key (packages/web-kit/api.ts, saysNothing). */
const UNKNOWN = new Set(["unconfirmed", "idempotency_in_progress"]);

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** The words of each reply the provider was asked to send. */
let asked: string[];
let isRefused: boolean;
const messaging: MessagingProvider = {
  send: () => Promise.resolve({ ok: true, providerMessageId: "wa-1" }),
  connection: () => Promise.resolve({ open: true }),
  reply: (_to: string, text: string) => {
    asked.push(text);
    return Promise.resolve(
      isRefused
        ? { ok: false, transient: false, detail: "HTTP 400 not on WhatsApp" }
        : { ok: true, providerMessageId: `wa-${String(asked.length)}` },
    );
  },
};

async function sendAs(by: string, { key, text }: Pick<Meant, "key" | "text">) {
  const access = {
    verify: () => Promise.resolve({ ok: true as const, identity: { kind: "staff" as const, email: by } }),
  };
  const answer = await request(
    appFor("local", fakeDependencies({ messaging, access }), {}, "ops"),
    `/api/conversations/${THREAD}/replies`,
    {
      method: "POST",
      headers: { Origin: "https://maneman.test", "Content-Type": "application/json", "Idempotency-Key": key },
      body: JSON.stringify({ text }),
    },
    { CRM_QUEUE: fakeQueue() },
  );
  const body = await answer.json<{ error?: { code: string } }>();
  return { body, code: answer.status === 200 ? "done" : (body.error?.code ?? "") };
}

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await insertPerson("p1", "+919810000001", "Arjun Mehta");
  await env.DB.prepare(
    `INSERT INTO conversations (id, person_id, mobile_e164, state, opened_at, last_message_at, last_inbound_at,
       created_at, updated_at)
     VALUES (?1, 'p1', '+919810000001', 'open', ?2, ?2, ?2, ?2, ?2)`,
  )
    .bind(THREAD, NOW.toISOString())
    .run();
  [asked, isRefused] = [[], false];
});

it.each(Array.from({ length: 24 }, (_, nth) => nth + 1))("sends each reply once, seed %i", async (seed) => {
  const next = numbers(seed);
  const pick = <T>(from: readonly T[]) => from[Math.floor(next() * from.length)] as T;
  const steps: string[] = [];
  const trail = () => `seed ${String(seed)}: ${steps.join(", ")}`;
  /** Every reply sent so far, and each person's that is still in doubt. */
  const every: Meant[] = [];
  const inDoubt = new Map<string, Meant>();
  const timesAsked = (text: string) => asked.filter((each) => each === text).length;

  const press = async (by: string, way: "answered" | "lost" | "unkept") => {
    const meant = inDoubt.get(by) ?? { by, text: `Reply ${String(every.length + 1)}`, key: crypto.randomUUID() };
    if (!every.includes(meant)) every.push(meant);
    if (way === "unkept") {
      const failing = "CREATE TRIGGER failing BEFORE UPDATE ON idempotency BEGIN SELECT RAISE(ABORT, 'failing'); END";
      await env.DB.prepare(failing).run();
    }
    const { code } = await sendAs(by, meant);
    if (way === "unkept") await env.DB.prepare("DROP TRIGGER failing").run();
    expect(timesAsked(meant.text), `${trail()}: sent more than once`).toBeLessThanOrEqual(1);
    if (way === "lost" || UNKNOWN.has(code)) {
      inDoubt.set(by, meant);
      return;
    }
    // Its key is let go here, so what was said has to be so.
    inDoubt.delete(by);
    expect(timesAsked(meant.text), `${trail()}: told "${code}"`).toBe(code === "done" ? 1 : 0);
  };

  const events: Record<string, () => Promise<void>> = {
    answered: () => press(pick(PEOPLE), "answered"),
    lost: () => press(pick(PEOPLE), "lost"),
    unkept: () => press(pick(PEOPLE), "unkept"),
    refuses: () => {
      isRefused = !isRefused;
      return Promise.resolve();
    },
    /** Each key kept so far as one compared by its body alone. */
    bodyAlone: async () => {
      for (const { key, text } of every) {
        await env.DB.prepare("UPDATE idempotency SET request_hash = ?2 WHERE key = ?1")
          .bind(key, await sha256Hex(JSON.stringify({ text })))
          .run();
      }
    },
    /** A key still held, sent by the other person, with its words or with others. */
    another: async () => {
      const held = (await env.DB.prepare("SELECT key FROM idempotency").all<{ key: string }>()).results;
      const theirs = every.filter(({ key }) => held.some((each) => each.key === key));
      if (theirs.length === 0) return;
      const meant = pick(theirs);
      const text = pick([meant.text, "Other words"]);
      const before = asked.length;
      const { body, code } = await sendAs(PEOPLE.find((each) => each !== meant.by) ?? "", { key: meant.key, text });
      expect(asked.length, `${trail()}: sent by another's key`).toBe(before);
      expect(Object.keys(body), `${trail()}: told of it`).toEqual(["error"]);
      expect(["unconfirmed", "idempotency_key_reused"], trail()).toContain(code);
    },
  };
  const names = ["answered", "lost", "lost", ...Object.keys(events)];
  for (let nth = 0; nth < 14; nth += 1) {
    const name = pick(names);
    steps.push(name);
    await events[name]?.();
  }
});
