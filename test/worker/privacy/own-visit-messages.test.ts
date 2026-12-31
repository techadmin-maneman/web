// The one rule for a message about a client's own visit (docs/decisions/0479-told-of-their-own-visit.md): it goes unless
// they said no. Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { bookingUnderWay, clientHold } from "../../../src/domain/booking/holds.ts";
import { contactableOnceBooked } from "../../../src/domain/clients/people.ts";
import { lostWhoWrote } from "../../../src/domain/attribution/lost-again.ts";
import { setLost } from "../../../src/domain/leads/lead-stages.ts";
import { stopOfLead } from "../../../src/domain/leads/stopped.ts";
import { mergeClients } from "../../../src/domain/merging/merge.ts";
import { stopByReply, toldToStop } from "../../../src/domain/messages/stop-messages.ts";
import { recordConsent } from "../../../src/domain/privacy/consents.ts";
import { hearsOfTheirOwn, saidNoToVisits } from "../../../src/domain/privacy/own-visit-messages.ts";
import { markDatabase, NOW } from "../basics.ts";
import { chanceOf } from "../calls/agents-by-chance.ts";
import { aCustomOrder, aHold, aLead, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { askToChange, confirmChange } from "../merging/merged.ts";

/** Whoever the test is about: the ledger only gains rows, so each of the 300 is somebody new. */
let person = "p";
let mobile = "+919810000061";
let numbers = 0;
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

const answers = (granted: boolean, at: Date) =>
  env.DB.batch([
    recordConsent(env.DB, {
      ...({ person: { id: person }, purpose: "whatsapp_visits", granted, source: "app_profile" } as const),
      ...({ notice: "whatsapp-visits-v1", rule: "if_changed", ipHash: null, givenAt: at.toISOString() } as const),
    }).statement,
  ]);

const staffSay = (reason: string | null, at: Date, personId = person) =>
  setLost(env.DB, {
    ...({ personId, actor: { kind: "staff", id: "care@example.com" }, requestId: "r", now: at } as const),
    lost: reason === null ? null : { reason, objection: null, tryOn: null, noContact: false },
  });

const booksInTheApp = async (id: string, at: Date) => {
  const hold = crypto.randomUUID();
  await aHold({
    ...{ id: hold, person_id: id, technician_id: "t1", state: "booked", booked_from: "app" },
    confirmed_at: at.toISOString(),
  });
  await contactableOnceBooked(env.DB, hold).run();
};

/** Another record of theirs, on a number of its own. */
const anotherRecord = async () => {
  numbers += 1;
  const other = { id: `other${String(numbers)}`, mobile_e164: `+9198300${String(10_000 + numbers)}` };
  await aPerson(other);
  return other;
};

const merges = async (kept: string, merged: string, now: Date) => {
  const by = { actor: { kind: "staff", id: "care@example.com" }, requestId: "r" } as const;
  expect(await mergeClients(env.DB, { ...by, kept, merged, now })).toBe("merged");
};

const aWrongNumberOnACall = (id: string, at: Date) =>
  env.DB.prepare(
    `INSERT INTO calls (id, person_id, flow_id, flow_step, flow_version, state, tries, tries_most, due_at, provider,
       placed_at, provider_call_id, ended_at, result, seconds, created_at)
     VALUES (?1, ?2, 'waitlist', 'first', 1, 'ended', 1, 2, ?3, 'bolna', ?3, ?1, ?3, 'wrong_number', 9, ?3)`,
  )
    .bind(crypto.randomUUID(), id, at.toISOString())
    .run();

/** The number `to` made that of the record `id` as ops confirm the change, both codes entered. */
const changesTo = async (id: string, to: string, at: Date) => {
  const change = crypto.randomUUID();
  await askToChange(change, id, to, at);
  expect(await confirmChange(change, at)).toEqual({ personId: id });
};

const hasNumber = () => mobile.startsWith("+");
/** The number they sign in with now, as a merge or a change left it. */
const readsMobile = async () => {
  mobile =
    (await env.DB.prepare("SELECT mobile_e164 AS m FROM people WHERE id = ?1").bind(person).first<string>("m")) ?? "";
};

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
  isAWrongNumberToStaff: (at: Date) => staffSay("wrong_number", at),
  isLostForAnotherReason: (at: Date) => staffSay("never_answered", at),
  isLostNoMoreToStaff: (at: Date) => staffSay(null, at),
  writes: (at: Date) => lostWhoWrote(env.DB, mobile, at.toISOString()).run(),
  changesNumber: async () => {
    numbers += 1;
    mobile = `+9198200${String(10_000 + numbers)}`;
    await env.DB.prepare("UPDATE people SET mobile_e164 = ?2 WHERE id = ?1").bind(person, mobile).run();
  },
  isAWrongNumberOnACall: async (at: Date) => {
    if (hasNumber()) await aWrongNumberOnACall(person, at);
  },
  provesNumber: (at: Date) =>
    aLead(person, { source: "form", created_at: at.toISOString(), number_proved_at: at.toISOString() }),
  books: (at: Date) => booksInTheApp(person, at),
  gainsARecordThatProvedItsNumber: async (at: Date) => {
    const { id } = await anotherRecord();
    await aLead(id, { source: "form", created_at: at.toISOString(), number_proved_at: at.toISOString() });
    await merges(person, id, at);
    await readsMobile();
  },
  gainsARecordWhoseNumberStaffFoundWrong: async (at: Date) => {
    const { id } = await anotherRecord();
    await staffSay("wrong_number", at, id);
    await merges(person, id, at);
    await readsMobile();
  },
  gainsARecordWhoseNumberACallFoundWrong: async (at: Date) => {
    const { id } = await anotherRecord();
    await aWrongNumberOnACall(id, at);
    await merges(person, id, at);
    await readsMobile();
  },
  gainsARecordThatBooked: async (at: Date) => {
    const { id } = await anotherRecord();
    await booksInTheApp(id, at);
    await merges(person, id, at);
    await readsMobile();
  },
  isMergedIntoAnother: async (at: Date) => {
    const other = await anotherRecord();
    await merges(other.id, person, at);
    [person, mobile] = [other.id, other.mobile_e164];
  },
  isMergedIntoOneWithNoNumber: async (at: Date) => {
    const other = await anotherRecord();
    await changesTo((await anotherRecord()).id, other.mobile_e164, at);
    await merges(other.id, person, at);
    person = other.id;
    await readsMobile();
  },
  givesTheirNumberUp: async (at: Date) => {
    if (hasNumber()) await changesTo((await anotherRecord()).id, mobile, at);
    await readsMobile();
  },
  changesToTheirSecondNumber: async (at: Date) => {
    const second = env.DB.prepare(
      "SELECT mobile_e164 AS m FROM second_numbers WHERE person_id = ?1 ORDER BY added_at DESC, mobile_e164 LIMIT 1",
    );
    const to = await second.bind(person).first<string>("m");
    if (to !== null) await changesTo(person, to, at);
    await readsMobile();
  },
} as const;
type Does = keyof typeof DOES;
/** Half of what they do is of a number, or a note of one could seldom meet a merge. */
const OF_A_NUMBER: readonly Does[] = [
  ...([
    "isAWrongNumberToStaff",
    "isAWrongNumberOnACall",
    "isMergedIntoAnother",
    "isMergedIntoOneWithNoNumber",
  ] as const),
  ...(["givesTheirNumberUp", "changesToTheirSecondNumber", "gainsARecordWhoseNumberStaffFoundWrong"] as const),
  "gainsARecordWhoseNumberACallFoundWrong",
];

/**
 * The rule in a few words: the last answer decides; with none, a stop does, until they book in the app themselves, or a number
 * found wrong. That ends only as they have another number, and staff's note of one as they take back that very loss, or give
 * it another reason. What makes the lead lost no more, a proof of a number and a booking end neither, on their own record or
 * on one merged in. Each number has its own note, and takes it along: a record with no number signs in with its last second
 * one, note and all, unless they changed to it themselves.
 */
function modelOf(done: readonly Does[]) {
  let word: "yes" | "no" | null = null;
  let isStopped = false;
  let asksNoCalls = false;
  let isBooked = false;
  let isWrongByCall = false;
  let isWrongByStaff = false;
  let lostFor: "wrong" | "other" | null = null;
  let hasANumber = true;
  /** Whether each of their second numbers is noted wrong, the last theirs last. */
  const seconds: boolean[] = [];
  const signsIn = () => {
    const last = hasANumber ? undefined : seconds.pop();
    if (last !== undefined) [hasANumber, isWrongByCall, isWrongByStaff] = [true, false, last];
  };
  const gains = (isWrong: boolean) => {
    seconds.push(isWrong);
    signsIn();
  };
  for (const each of done) {
    if (each === "yes") word = "yes";
    else if (each === "no" || each === "stop" || each === "tellsStaff") word = "no";
    else if (each === "books") [isStopped, asksNoCalls, isBooked] = [false, false, true];
    else if (each === "gainsARecordThatBooked") {
      [isStopped, isBooked] = [false, true];
      gains(false);
    } else if (each === "provesNumber") lostFor = null;
    else if (each === "gainsARecordThatProvedItsNumber") {
      lostFor = null;
      gains(false);
    } else if (each === "gainsARecordWhoseNumberStaffFoundWrong" || each === "gainsARecordWhoseNumberACallFoundWrong")
      gains(true);
    else if (each === "isMergedIntoAnother" || each === "isMergedIntoOneWithNoNumber") {
      if (hasANumber) seconds.push(isWrongByCall || isWrongByStaff);
      [isWrongByCall, isWrongByStaff, lostFor] = [false, false, null];
      hasANumber = each === "isMergedIntoAnother";
      signsIn();
    } else if (each === "givesTheirNumberUp") {
      [hasANumber, isWrongByCall, isWrongByStaff] = [false, false, false];
      signsIn();
    } else if (each === "changesToTheirSecondNumber") {
      if (seconds.pop() !== undefined) [isWrongByCall, isWrongByStaff] = [false, false];
    } else if (each === "changesNumber") [hasANumber, isWrongByCall, isWrongByStaff] = [true, false, false];
    else if (each === "isAWrongNumberOnACall") isWrongByCall ||= hasANumber;
    else if (each === "isAWrongNumberToStaff") [isWrongByStaff, lostFor] = [true, "wrong"];
    else if (each === "writes") lostFor = null;
    else if (each === "isLostForAnotherReason" || each === "isLostNoMoreToStaff") {
      if (lostFor === "wrong") isWrongByStaff = false;
      lostFor = each === "isLostNoMoreToStaff" ? null : "other";
    } else {
      isStopped = true;
      asksNoCalls ||= each === "stopsOnACallAsALead";
    }
  }
  const saidNo = word === "no" || (word === null && (isStopped || asksNoCalls || isWrongByCall || isWrongByStaff));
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

  it("is what the hold promises too: a message for a free visit unless they said no, and for a payment always", async () => {
    const of = { person_id: person, technician_id: "t1", confirmed_at: NOW.toISOString() };
    await aHold({ ...of, id: "free", amount: 0, amount_ex_gst: 0 });
    await aHold({ ...of, id: "credit", amount: 200_000, amount_ex_gst: 200_000, use_credit: 1 });
    await aHold({ ...of, id: "paid", amount: 200_000, amount_ex_gst: 200_000 });
    const promised = async () => {
      const holds = await Promise.all(["free", "credit", "paid"].map((id) => clientHold(env.DB, id, person, NOW)));
      return holds.map((hold) => hold?.told);
    };
    expect(await promised()).toEqual([true, true, true]);
    await staffSay("wrong_number", later(1));
    expect(await promised()).toEqual([false, false, true]);
    await DOES.yes(later(2));
    expect(await promised()).toEqual([true, true, true]);
    await DOES.no(later(3));
    expect(await promised()).toEqual([false, false, true]);
  });

  it("agrees with the rule for 300 people of mixed answers, records merged and numbers given up among them", async () => {
    const all = Object.keys(DOES) as Does[];
    const wrong: string[] = [];
    for (let seed = 1; seed <= 300; seed += 1) {
      const chance = chanceOf(seed);
      const done = Array.from({ length: Math.floor(chance() * 10) }, () => {
        const some = chance() < 0.5 ? OF_A_NUMBER : all;
        return some[Math.floor(chance() * some.length)] ?? "no";
      });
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
