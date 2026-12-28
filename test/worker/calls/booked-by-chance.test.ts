// Demos booked on calls by a seeded chance: asked for once, twice together or again, beside the site, the app and another
// call, with visits called off and calls settled in between (docs/decisions/0475-a-demo-booked-on-a-call.md). After every
// step nobody has two demos to come, and `booked` was said only where that call's own visit is there. Everyone is made up.

import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { bookPaidHold } from "../../../src/domain/booking/book-paid-hold.ts";
import { startBooking } from "../../../src/domain/booking/bookings.ts";
import { holdSlot } from "../../../src/domain/booking/hold-slot.ts";
import { cameToUsSql } from "../../../src/domain/calls/told-of-calls.ts";
import { createLogger } from "../../../src/log.ts";
import { SANDEEP, technician } from "../booking/client-booking-fixtures.ts";
import { fakeDependencies } from "../basics.ts";
import { chanceOf } from "./agents-by-chance.ts";
import { type Answer, asksWith, calls, FRIDAY, NEW, SERVED, setUp, TUESDAY } from "./asked-on-a-call.ts";
import { lineToUs, over } from "./line-to-us.ts";
import { after, MOBILE, NOW, PERSON, run } from "./someone-to-call.ts";

const all = async <Row>(sql: string, ...values: string[]): Promise<Row[]> =>
  (
    await env.DB.prepare(sql)
      .bind(...values)
      .all<Row>()
  ).results;

/** Each demo to come: whose it is, the call that booked it and when it starts. */
const toCome = () =>
  all<{ person: string; call: string | null; at: string }>(
    `SELECT person_id AS person, call_id AS call, starts_at AS at FROM slot_holds WHERE state = 'held' AND confirmed_at IS NOT NULL
     UNION ALL SELECT a.person_id, h.call_id, a.window_start FROM appointments a LEFT JOIN slot_holds h ON h.appointment_id = a.id
     WHERE a.status = 'scheduled' AND a.type = 'consultation'`,
  );

async function holds(what: string): Promise<void> {
  const people = (await toCome()).map(({ person }) => person);
  expect(new Set(people).size, `${what}: two demos to come`).toBe(people.length);
  const told = await all("SELECT subject_id FROM outbound_messages GROUP BY subject_id, kind HAVING COUNT(*) > 1");
  expect(told, `${what}: a visit confirmed twice`).toEqual([]);
  const twice = await all("SELECT mobile_e164 FROM people GROUP BY 1 HAVING COUNT(*) > 1");
  expect(twice, `${what}: two people with one number`).toEqual([]);
  const leads = await all("SELECT person_id FROM leads GROUP BY 1 HAVING COUNT(*) > 1");
  expect(leads, `${what}: two leads of one person`).toEqual([]);
}

/** A demo as the site books one, or the app, which confirms it in a write of its own. */
async function elsewhere(personId: string, from: "site" | "app", date: string): Promise<void> {
  const { payments, alertOnce } = fakeDependencies();
  const service = { type: "consultation", tier: "standard", minutes: 60 } as const;
  const price = { amount_ex_gst: 0, amount: 0, gst_percent: 0 };
  const input = { ...({ personId, service, date, window: "morning", price, from } as const), pincode: SERVED };
  const hold = await holdSlot({ db: env.DB, input, now: NOW, holdSeconds: 600 });
  if (hold === null) return;
  const basis = { db: env.DB, payments, now: NOW };
  if (from === "app" && (await startBooking(basis, hold.id, personId)) === null) return;
  const notify = () => Promise.resolve();
  await bookPaidHold({ ...basis, notify, alertOnce, log: createLogger() }, hold.id);
}

it.each(Array.from({ length: 16 }, (_, seed) => seed + 1))(
  "leaves each with one demo at most, and says what is so, by chance %i",
  async (seed) => {
    const chance = chanceOf(seed);
    const pick = <T>(each: readonly T[]): T => each[Math.floor(chance() * each.length)] as T;
    await setUp();
    await technician(SANDEEP, "Sandeep Rawat", "SR");
    const line = lineToUs();
    const from = { "known-1": MOBILE, "known-2": MOBILE, "new-1": NEW, "new-2": NEW };
    /** When each began, a minute apart in either order, so that no two of one caller end together. */
    const began = {
      "known-1": -1,
      "known-2": -2,
      ...(chance() < 0.5 ? { "new-1": -3, "new-2": -4 } : { "new-1": -4, "new-2": -3 }),
    };
    const ids = Object.keys(from) as (keyof typeof from)[];
    const isOver = (id: keyof typeof from) => line.calls.set(id, over({ from: from[id], at: after(began[id]) }));
    for (const id of ids) await line.rings(id, from[id], began[id]);
    const heard = await all<{ id: string; theirs: string }>("SELECT id, provider_call_id AS theirs FROM calls_to_us");
    const references = [...heard.map(({ id }) => `${id}.0`), await calls()];
    const said = new Set<string>();

    const asksFor = () => ({
      ...{ reference: pick(references), day: pick([TUESDAY, FRIDAY]), time: pick(["11:30", "15:00"]) },
      ...{ pincode: SERVED, name: "Vikram", messages: pick([true, false, null]) },
    });
    let asks = 0;
    const ask = async (asked: ReturnType<typeof asksFor>): Promise<Answer> => {
      asks += 1;
      const { body } = await asksWith("demo", JSON.stringify(asked), { now: new Date(NOW.getTime() + asks * 100) });
      said.add(body.answer);
      return body;
    };
    /** What was asked for alone is there as it was said, and nothing is there that was not. */
    const once = async (asked = asksFor()) => {
      const before = await toCome();
      const { answer, visit } = await ask(asked);
      const now = await toCome();
      const at = new Date(`${asked.day}T${asked.time}:00+05:30`).toISOString();
      const [call = null] = asked.reference.split(".");
      const own = now.filter((each) => each.call === call && each.at === at);
      const settled = await all("SELECT id FROM calls_to_us WHERE id = ?1 AND settled_at IS NOT NULL", call ?? "");
      // Of a call that is over nothing is said, whatever it booked.
      if (settled.length > 0) expect(answer).toBe("call_care");
      else expect(own, `${answer} on ${asked.reference}`).toHaveLength(answer === "booked" ? 1 : 0);
      if (answer !== "booked") expect(now).toEqual(before);
      if (asked.messages === false && settled.length === 0) {
        const toUs = heard.find(({ id }) => id === call);
        const number = toUs === undefined ? MOBILE : from[toUs.theirs as keyof typeof from];
        const [last] = await all<{ granted: number }>(
          `SELECT granted FROM consents WHERE person_id = (SELECT id FROM people WHERE mobile_e164 = ?1)
             AND purpose = 'whatsapp_visits' ORDER BY created_at DESC, rowid DESC LIMIT 1`,
          number,
        );
        expect(last, `a no said with ${answer}`).toEqual({ granted: 0 });
      }
      if (answer === "has_visit") {
        const theirs = now.map((each) => each.at);
        expect(theirs).toContain(new Date(`${visit?.day ?? ""}T${visit?.time ?? ""}:00+05:30`).toISOString());
      }
    };
    const whose = async () =>
      (await env.DB.prepare("SELECT id FROM people WHERE mobile_e164 = ?1")
        .bind(pick([MOBILE, NEW]))
        .first<string>("id")) ?? PERSON;
    const steps = {
      once: () => once(),
      again: async () => {
        const asked = asksFor();
        await once(asked);
        await once(asked);
      },
      twice: async () => {
        const asked = asksFor();
        const both = await Promise.all([ask(asked), ask(asked)]);
        expect(new Set(both.map(({ answer }) => answer)).size).toBe(1);
      },
      beside: async () => {
        const [asked, other] = [asksFor(), asksFor()];
        await Promise.all([
          ask(asked),
          ask(other),
          elsewhere(await whose(), pick(["site", "app"]), pick([TUESDAY, FRIDAY])),
        ]);
      },
      elsewhere: async () => {
        await elsewhere(await whose(), pick(["site", "app"]), pick([TUESDAY, FRIDAY]));
      },
      callOff: async () => {
        const [visit] = await all<{ id: string }>("SELECT id FROM appointments WHERE status = 'scheduled' ORDER BY id");
        if (visit === undefined) return;
        await run("UPDATE appointments SET status = 'cancelled' WHERE id = ?1", visit.id);
        await run(
          "DELETE FROM slot_claims WHERE hold_id IN (SELECT id FROM slot_holds WHERE appointment_id = ?1)",
          visit.id,
        );
      },
      settle: async () => {
        isOver(pick(ids));
        await Promise.all([line.settles(1), ...(chance() < 0.5 ? [ask(asksFor())] : [])]);
      },
    };
    const order = [
      ...(["once", "once", "again", "twice", "beside", "beside"] as const),
      ...(["elsewhere", "callOff", "callOff", "callOff", "settle"] as const),
    ];
    for (let step = 1; step <= 18; step += 1) {
      const what = pick(order);
      await steps[what]();
      await holds(`step ${String(step)}, ${what}`);
    }

    // In the end every call to us is settled, and one of them alone says it made the lead.
    for (const id of ids) isOver(id);
    for (const hours of [1, 2, 3]) await line.settles(hours * 61);
    await holds("in the end");
    expect(await all("SELECT id FROM calls_to_us WHERE settled_at IS NULL")).toEqual([]);
    const [{ made } = { made: 0 }] = await all<{ made: number }>(
      `SELECT SUM(new_lead) AS made FROM (SELECT ${cameToUsSql("c")} FROM calls c JOIN people p ON p.id = c.person_id
       WHERE p.mobile_e164 = ?1)`,
      NEW,
    );
    expect(made).toBe(1);
    expect(said).toContain("booked");
  },
);
