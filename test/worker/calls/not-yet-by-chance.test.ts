// What is answered to a demo or a move that takes too long to tell (src/routes/hooks/call-bookings.ts), by a seeded chance: days and
// times that can be read and not, whoever is on the call, and what they said of messages. A message is spoken of only where the yes
// that will have it sent, or have Care told, is kept. Everyone is made up.

import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { IMRAN, visit } from "../booking/client-booking-fixtures.ts";
import { aConsent } from "../fixtures/index.ts";
import { savedAddress } from "../helpers.ts";
import { chanceOf } from "./agents-by-chance.ts";
import { asksWith, FRIDAY, NEW, rings, SERVED, setUp } from "./asked-on-a-call.ts";
import { approve } from "./made-up-agents.ts";
import { heldAt, heldFor } from "./slow-database.ts";
import { MOBILE, PERSON, run } from "./someone-to-call.ts";

const DAYS = { read: [FRIDAY, "2026-10-10", "2026-09-01"], not: ["Friday", "2026-02-30", "%(day)s", "", null] };
const TIMES = { read: ["11:30", "11:07"], not: ["9:30", "24:00", "3:00 pm", "%(time)s", "", null] };

it.each(Array.from({ length: 48 }, (_, seed) => seed + 1))(
  "speaks of a message only where the yes is kept, by chance %i",
  async (seed) => {
    const chance = chanceOf(seed);
    const pick = <T>(each: readonly T[]): T => each[Math.floor(chance() * each.length)] as T;
    await setUp();
    await approve("calls_to_us", { books: "both" });
    await run(
      "UPDATE call_agents SET kind_version = (SELECT MAX(version) FROM call_kind_versions WHERE kind_id = 'calls_to_us')",
    );
    await savedAddress(PERSON, SERVED);
    const what = pick(["demo", "move"] as const);
    if (what === "move") await visit(PERSON, "service", "scheduled", "2026-10-08T06:00:00.000Z", IMRAN);
    const refused = chance() < 0.3;
    const word = { granted: 0, notice_version: "withdrawal", source: "app", created_at: "2026-09-01T06:00:00.000Z" };
    if (refused) await aConsent(PERSON, { purpose: "whatsapp_visits", ...word });
    const [isDay, isTime] = [chance() < 0.7, chance() < 0.7];
    const from = what === "move" ? MOBILE : pick([MOBILE, MOBILE, NEW]);
    const asked = {
      reference: await rings(from),
      ...{ day: pick(DAYS[isDay ? "read" : "not"]), time: pick(TIMES[isTime ? "read" : "not"]) },
      ...{ pincode: SERVED, name: "Vikram", messages: pick(["yes", "no", null]) },
    };
    const slow = heldAt("FROM serviceable_pincodes p");
    const { body } = await heldFor(slow, () => asksWith(what, JSON.stringify(asked), { db: slow.db }));
    const kept = (await env.DB.prepare("SELECT what FROM late_yeses").all()).results;

    const of = JSON.stringify({ what, asked, body, kept });
    expect(body.answer, of).toBe("not_yet");
    expect(kept, of).toEqual(isDay && isTime ? [{ what }] : []);
    const canGo = !refused && from === MOBILE && asked.messages !== "no";
    expect(body.messages, of).toBe(kept.length === 1 && canGo ? "yes" : "no");
  },
);
