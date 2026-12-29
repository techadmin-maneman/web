// The one rule for a message about a client's own visit (docs/decisions/0479-told-of-their-own-visit.md): it goes unless
// they said no. Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { bookingUnderWay } from "../../../src/domain/booking/holds.ts";
import { contactableOnceBooked } from "../../../src/domain/clients/people.ts";
import { stopOfLead } from "../../../src/domain/leads/stopped.ts";
import { stopByReply, toldToStop } from "../../../src/domain/messages/stop-messages.ts";
import { recordConsent } from "../../../src/domain/privacy/consents.ts";
import { hearsOfTheirOwn, saidNoToVisits } from "../../../src/domain/privacy/own-visit-messages.ts";
import { markDatabase, NOW } from "../basics.ts";
import { chanceOf } from "../calls/agents-by-chance.ts";
import { aCustomOrder, aHold, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";

/** Whoever the test is about: the ledger only gains rows, so each of the 300 is somebody new. */
let person = "p";
let mobile = "+919810000061";
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

const answers = (granted: boolean, at: Date) =>
  env.DB.batch([
    recordConsent(env.DB, {
      ...({ person: { id: person }, purpose: "whatsapp_visits", granted, source: "app_profile" } as const),
      ...({ notice: "whatsapp-visits-v1", rule: "if_changed", ipHash: null, givenAt: at.toISOString() } as const),
    }).statement,
  ]);

/** What somebody may do, each as the code itself writes it. */
const DOES = {
  yes: (at: Date) => answers(true, at),
  no: (at: Date) => answers(false, at),
  stop: (at: Date) => stopByReply(env.DB, { mobileE164: mobile, requestId: "r", now: at }, () => Promise.resolve([])),
  tellsStaff: (at: Date) =>
    env.DB.batch(
      toldToStop(env.DB, {
        ...({ personId: person, source: "told_staff", requestId: "r", now: at } as const),
        staff: { kind: "staff", id: "care@example.com" },
      }),
    ),
  stopsOnACall: (at: Date) =>
    env.DB.batch(toldToStop(env.DB, { personId: person, source: "on_call", requestId: "r", now: at })),
  stopsOnACallAsALead: (at: Date) =>
    env.DB.batch([
      ...toldToStop(env.DB, { personId: person, source: "on_call", requestId: "r", now: at }),
      ...stopOfLead(env.DB, { personId: person, now: at }),
    ]),
  isAWrongNumberToStaff: (at: Date) =>
    env.DB.prepare(
      `INSERT INTO person_attribution (person_id, lost_reason, lost_at, updated_at) VALUES (?1, 'wrong_number', ?2, ?2)
       ON CONFLICT (person_id) DO UPDATE SET lost_reason = excluded.lost_reason, lost_at = excluded.lost_at`,
    )
      .bind(person, at.toISOString())
      .run(),
  isAWrongNumberOnACall: (at: Date) =>
    env.DB.prepare(
      `INSERT INTO calls (id, person_id, flow_id, flow_step, flow_version, state, tries, tries_most, due_at, provider,
         placed_at, provider_call_id, ended_at, result, seconds, created_at)
       VALUES (?1, ?2, 'waitlist', 'first', 1, 'ended', 1, 2, ?3, 'bolna', ?3, ?1, ?3, 'wrong_number', 9, ?3)`,
    )
      .bind(crypto.randomUUID(), person, at.toISOString())
      .run(),
  books: async (at: Date) => {
    const id = crypto.randomUUID();
    await aHold({
      ...{ id, person_id: person, technician_id: "t1", state: "booked", booked_from: "app" },
      confirmed_at: at.toISOString(),
    });
    await contactableOnceBooked(env.DB, id).run();
  },
} as const;
type Does = keyof typeof DOES;

/**
 * The rule in a few words: the last answer decides; with none, a stop or a call that found a wrong number does, until they
 * book in the app themselves, and so does staff's note of one.
 */
function modelOf(done: readonly Does[]) {
  let word: "yes" | "no" | null = null;
  let isStopped = false;
  let isBooked = false;
  let isWrong = false;
  for (const each of done) {
    if (each === "yes") word = "yes";
    else if (each === "no" || each === "stop" || each === "tellsStaff") word = "no";
    else if (each === "books") [isStopped, isBooked] = [false, true];
    else if (each === "isAWrongNumberToStaff") isWrong = true;
    else isStopped = true;
  }
  const saidNo = word === "no" || (word === null && (isStopped || isWrong));
  return { saidNo, hears: word === "yes" || (!saidNo && isBooked) };
}

const stands = async () => ({
  saidNo: await saidNoToVisits(env.DB, person),
  hears: await hearsOfTheirOwn(env.DB, person),
});

beforeEach(async () => {
  await markDatabase();
  await aTechnician({ id: "t1" });
  [person, mobile] = ["p", "+919810000061"];
  await aPerson({ id: person, mobile_e164: mobile });
});

describe("a message about their own visit", () => {
  it("goes to somebody never asked who has a visit, and to nobody who has none", async () => {
    expect(await stands()).toEqual({ saidNo: false, hears: false });
    await aVisit({ id: "v", person_id: person, technician_id: "t1", status: "scheduled" });
    expect(await stands()).toEqual({ saidNo: false, hears: true });
  });

  it("does not count a visit called off as something of theirs, which is still no no", async () => {
    await aVisit({ id: "v", person_id: person, technician_id: "t1", status: "cancelled" });
    expect(await stands()).toEqual({ saidNo: false, hears: false });
  });

  it("counts a hair patch being made, and not one whose order was cancelled", async () => {
    await aCustomOrder({ person_id: person });
    expect(await stands()).toEqual({ saidNo: false, hears: true });
    await env.DB.prepare("UPDATE custom_orders SET state = 'cancelled'").run();
    expect(await stands()).toEqual({ saidNo: false, hears: false });
  });

  it("is what Home promises of a free visit still being booked, unless they said no", async () => {
    await aHold({ person_id: person, technician_id: "t1", confirmed_at: NOW.toISOString() });
    expect(await bookingUnderWay(env.DB, person)).toMatchObject({ paid: false, told: true });
    await DOES.no(later(1));
    expect(await bookingUnderWay(env.DB, person)).toMatchObject({ paid: false, told: false });
  });

  it("agrees with the rule for 300 people of mixed answers", async () => {
    const all = Object.keys(DOES) as Does[];
    const wrong: string[] = [];
    for (let seed = 1; seed <= 300; seed += 1) {
      const chance = chanceOf(seed);
      const done = Array.from(
        { length: Math.floor(chance() * 6) },
        () => all[Math.floor(chance() * all.length)] ?? "no",
      );
      [person, mobile] = [`p${String(seed)}`, `+9198100${String(10_000 + seed)}`];
      await aPerson({ id: person, mobile_e164: mobile });
      for (const [nth, each] of done.entries()) await DOES[each](later(nth + 1));
      const [is, should] = [await stands(), modelOf(done)];
      if (is.saidNo !== should.saidNo || is.hears !== should.hears)
        wrong.push(`${String(seed)}: ${done.join(", ")} is ${JSON.stringify(is)}`);
    }
    expect(wrong).toEqual([]);
  }, 120_000);
});
