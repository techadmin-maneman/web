// Two messages that wait for calls, one of them written before any call, through two days of the real jobs a minute at a
// time: the sweeper every five, and the queue by the delays it was given. Calls are placed, read and answered by Care, and
// WhatsApp goes down, at moments a seed picks. Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { heldByCallSql } from "../../../src/domain/messages/calls-that-hold.ts";
import { grantCredits } from "../../../src/domain/money/credits.ts";
import { indiaTime } from "../../../src/lib/india-time.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { captureLogs, fakeDependencies, LOCAL_CONFIG, markDatabase } from "../basics.ts";
import { chanceOf } from "../calls/agents-by-chance.ts";
import { aCallTo, run } from "../calls/someone-to-call.ts";
import { aConsent, aPerson } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { log, swept } from "./messaging-fixtures.ts";

/** Two in the afternoon in India. */
const START = new Date("2026-09-21T08:30:00.000Z");
const at = (minute: number) => new Date(START.getTime() + minute * 60_000);
const MINUTES = 2 * 24 * 60;
/** A sweep comes every five minutes, and one that found WhatsApp down waits five before the next takes it. */
const SOON = 12;
const DOWN = { open: false, fault: "unreachable", detail: "made up" } as const;

const isOpen = (now: Date) => indiaTime(now) >= "09:00" && indiaTime(now) < "21:00";
const isHeld = async () => (await env.DB.prepare(`SELECT ${heldByCallSql("'p'")} AS held`).first("held")) === 1;

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  await aPerson({ id: "p", mobile_e164: "+919810000001" });
  await aPerson({ id: "friend", name: "Kabir Rao", mobile_e164: "+919876544444" });
  const long = at(-9 * 24 * 60).toISOString();
  for (const purpose of ["whatsapp_visits", "whatsapp_launches"] as const)
    await aConsent("p", { purpose, created_at: long });
  const row = { created_at: long, updated_at: long };
  await writeRow("referral_codes", { code: "INVITE1", person_id: "friend", ...row }, {});
  const invited = { id: "r", code: "INVITE1", referred_person_id: "p", first_touch_at: long };
  await writeRow("referral_attributions", { ...invited, via: "consultation", ...row }, { grant_state: "granted" });
  await grantCredits(env.DB, { personId: "p", visits: 1, source: "referral", sourceId: "r", now: START }).run();
  await run(
    "INSERT INTO usage_cohorts (posthog_id, name, posthog_count, synced_at) VALUES (41, 'Made up', 9, ?1)",
    long,
  );
  await run(
    `INSERT INTO cohort_sends (id, cohort_id, person_id, template, created_at) VALUES ('s', 41, 'p', 'cohort_app_v1', ?1)`,
    long,
  );
});

const written = (id: string, kind: string, subject: string, minute: number) =>
  run(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
     VALUES (?1, ?2, 'p', ?3, 'made_up', ?4, 'queued', ?2)`,
    ...[id, at(minute).toISOString(), kind, subject],
  );

it.each([1, 2, 3, 4, 5, 6, 7, 8])(
  "goes to nobody held, and soon after the hold, by the queue's clock: seed %d",
  async (seed) => {
    const next = chanceOf(seed);
    const turns = new Map<number, string[]>([
      [0, ["a"]],
      [30, ["b"]],
    ]);
    await written("a", "friend_credited", "r", 0);
    await written("b", "cohort_message", "s", 30);
    await aCallTo("p", { state: "placed" }, at(-5));
    let holds = true;
    let isUp = true;
    /** Since when all that a message waits for has been over. */
    let clearSince = 0;
    const sent = new Map<string, number>();
    for (let minute = 0; minute < MINUTES && sent.size < 2; minute += 1) {
      const now = at(minute);
      if (next() < 1 / 400) isUp = !isUp;
      if (next() < 1 / 300) {
        await (holds
          ? run("UPDATE calls SET state = 'ended', result = 'done', seconds = 40")
          : run("UPDATE calls SET state = 'placed', result = NULL, seconds = NULL, placed_at = ?1", now.toISOString()));
        holds = await isHeld();
      }
      if (holds || !isUp || !isOpen(now)) clearSince = minute + 1;
      if (minute % 5 === 4) {
        for (const { id, seconds } of await swept(now, isUp ? undefined : DOWN)) {
          const turn = minute + Math.ceil(seconds / 60);
          turns.set(turn, [...(turns.get(turn) ?? []), id]);
        }
      }
      for (const id of turns.get(minute) ?? []) {
        const send = () => {
          if (!isUp)
            return Promise.resolve({ ok: false, transient: true, bridgeDown: true, detail: "made up" } as const);
          expect({ id, seed, minute, holds, open: isOpen(now) }).toMatchObject({ holds: false, open: true });
          expect(sent.has(id)).toBe(false);
          sent.set(id, minute);
          return Promise.resolve({ ok: true, providerMessageId: `wa-${id}` } as const);
        };
        const deps = fakeDependencies({
          now: () => now,
          messaging: { send, connection: () => Promise.resolve({ open: true }) },
        });
        await sendMessage({ db: env.DB, config: LOCAL_CONFIG, deps, log, messageId: id });
      }
      const due = (minute < 30 ? ["a"] : ["a", "b"]).filter((id) => !sent.has(id));
      const waited = minute - Math.max(clearSince, due.includes("b") ? 30 : 0);
      if (due.length > 0) expect(waited, `${due.join()} at ${String(minute)}`).toBeLessThan(SOON);
    }
    // Whatever did not go is waiting still, held or by night, and nothing is lost.
    const { results } = await env.DB.prepare("SELECT id, state FROM outbound_messages ORDER BY id").all<{
      id: string;
      state: string;
    }>();
    for (const { id, state } of results) expect(state).toBe(sent.has(id) ? "sent" : "queued");
  },
);
