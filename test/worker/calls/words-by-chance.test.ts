// What somebody says on a call of messages about their visit, by a seeded chance: yes, no or nothing, in requests that overlap
// and land in any order, for whoever had agreed before, on the site or on a call, refused before, never answered or was on no record
// (src/domain/messages/said-on-a-call.ts). What stands in the end is the last they said that was kept. Everyone is made up.

import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { chanceOf } from "./agents-by-chance.ts";
import { asksWith, FRIDAY, NEW, rings, SERVED, setUp } from "./asked-on-a-call.ts";
import { aConsent } from "../fixtures/index.ts";
import { heldAt } from "./slow-database.ts";
import { MOBILE, NOW, PERSON } from "./someone-to-call.ts";

/** Where a request may be held up: before it looks whose call it is, for its own demo, at the area, or for a name. */
const STOPS = ["FROM calls_to_us h", "slot_holds h WHERE h.call_id", "serviceable_pincodes", "trim(name)"];
/** Where they started: their word, and the notice they gave it under. */
const STARTS = [
  null,
  [0, "withdrawal", "app"],
  [1, "whatsapp-visits-v1", "whatsapp_booking"],
  [1, "whatsapp-visits-call-v1", "on_call"],
  "on no record",
] as const;

it.each(Array.from({ length: 32 }, (_, seed) => seed + 1))("the last word stands, by chance %i", async (seed) => {
  const chance = chanceOf(seed);
  const pick = <T>(each: readonly T[]): T => each[Math.floor(chance() * each.length)] as T;
  await setUp();
  const start = pick(STARTS);
  const isNew = start === "on no record";
  const before = start === null || isNew ? null : start[0];
  if (start !== null && !isNew) {
    const [granted, notice_version, source] = start;
    const on = { granted, notice_version, source, created_at: "2026-09-01T06:00:00.000Z" };
    await aConsent(PERSON, { purpose: "whatsapp_visits", ...on });
  }
  const reference = await rings(isNew ? NEW : MOBILE);
  const going: { letGo: () => void; answer: Promise<string> }[] = [];
  const said: { word: boolean | null; answer: Promise<string> }[] = [];
  const finish = async () => {
    const [one] = going.splice(Math.floor(chance() * going.length), 1);
    one?.letGo();
    await one?.answer;
  };
  for (let nth = 1; nth <= 4; nth += 1) {
    const messages = pick([true, true, false, false, null]);
    const time = pick(["11:30", "11:30", "11:07"]);
    const asked = { reference, day: FRIDAY, time, pincode: SERVED, name: pick(["Vikram", "Vikram", null]), messages };
    const slow = heldAt(pick(STOPS));
    const by = { db: slow.db, now: new Date(NOW.getTime() + nth * 1000) };
    const answer = asksWith("demo", JSON.stringify(asked), by).then(({ body }) => body.answer);
    going.push({
      answer,
      letGo: () => {
        slow.letGo(undefined);
      },
    });
    said.push({ word: messages, answer });
    if (chance() < 0.4) await finish();
  }
  while (going.length > 0) await finish();

  let stands = before;
  let kept = before === null ? 0 : 1;
  let noes = 0;
  // A yes is kept with the visit it is for, a no whatever comes of the time.
  for (const { word, answer } of said) {
    if (word === null || (word && (await answer) !== "booked")) continue;
    stands = word ? 1 : 0;
    kept += 1;
    if (!word) noes += 1;
  }
  const { results: rows } = await env.DB.prepare(
    "SELECT granted FROM consents WHERE purpose = 'whatsapp_visits' ORDER BY created_at DESC, rowid DESC",
  ).all<{ granted: number }>();
  const isOnRecord =
    (await env.DB.prepare("SELECT 1 FROM people WHERE mobile_e164 = ?1")
      .bind(isNew ? NEW : MOBILE)
      .first()) !== null;
  // Of the noes said before there was a record, at least the last is kept.
  if (!isNew) expect(rows).toHaveLength(kept);
  else if (isOnRecord && noes > 0) expect(rows.filter(({ granted }) => granted === 0).length).toBeGreaterThan(0);
  if (isOnRecord) expect(rows[0]?.granted ?? null).toBe(stands);
});
