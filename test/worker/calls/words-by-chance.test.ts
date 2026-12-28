// What somebody says on a call of messages about their visit, by a seeded chance: yes, no or nothing, in requests that overlap
// and land in any order, for whoever had agreed before, refused before or never answered (src/domain/messages/said-on-a-call.ts).
// What stands in the end is the last they said that was kept. Everyone is made up.

import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { chanceOf } from "./agents-by-chance.ts";
import { asksWith, FRIDAY, rings, SERVED, setUp } from "./asked-on-a-call.ts";
import { aConsent } from "../fixtures/index.ts";
import { heldAt } from "./slow-database.ts";
import { NOW, PERSON } from "./someone-to-call.ts";

/** Where a request may be held up: before it looks for its own demo, or before it books one. */
const STOPS = ["slot_holds h WHERE h.call_id", "trim(name)"];

it.each(Array.from({ length: 24 }, (_, seed) => seed + 1))("the last word stands, by chance %i", async (seed) => {
  const chance = chanceOf(seed);
  const pick = <T>(each: readonly T[]): T => each[Math.floor(chance() * each.length)] as T;
  await setUp();
  const before = pick([null, 0, 1]);
  if (before !== null) {
    await aConsent(PERSON, { purpose: "whatsapp_visits", granted: before, created_at: "2026-09-01T06:00:00.000Z" });
  }
  const reference = await rings();
  const going: { letGo: () => void; answer: Promise<string> }[] = [];
  const said: { word: boolean | null; answer: Promise<string> }[] = [];
  const finish = async () => {
    const [one] = going.splice(Math.floor(chance() * going.length), 1);
    one?.letGo();
    await one?.answer;
  };
  for (let nth = 1; nth <= 4; nth += 1) {
    const messages = pick([true, true, false, false, null]);
    const asked = { reference, day: FRIDAY, time: pick(["11:30", "11:30", "11:07"]), pincode: SERVED, messages };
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
    // A no is heard as its request comes in, which the next one follows.
    await env.DB.prepare("SELECT 1").first();
    if (chance() < 0.4) await finish();
  }
  while (going.length > 0) await finish();

  let stands = before;
  // A yes is kept with the visit it is for, a no whatever comes of the time.
  for (const { word, answer } of said) {
    if (word === false) stands = 0;
    if (word === true && (await answer) === "booked") stands = 1;
  }
  const last = await env.DB.prepare(
    "SELECT granted FROM consents WHERE purpose = 'whatsapp_visits' ORDER BY created_at DESC, rowid DESC LIMIT 1",
  ).first<number>("granted");
  expect(last).toBe(stands);
});
