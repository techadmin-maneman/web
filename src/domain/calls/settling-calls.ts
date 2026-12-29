// What came of each call made to us, once it is over (docs/decisions/0471-what-a-call-to-us-comes-to.md): the call, the lead
// it makes, a stop, a name and a time to call back, in one batch, so that all of it is kept or none.
// Whoever settles one first is the only one who does. What they said is dated by when their call ended, however late it is
// read, and takes the place of nothing newer: calls come to the same in whatever order they are read.

import type { CallBudget } from "../../lib/call-budget.ts";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../../lib/durations.ts";
import { personOfNumber, standingRecord } from "../../lib/second-numbers.ts";
import { refusedBeforeKnown } from "../messages/said-on-a-call.ts";
import type { Logger } from "../../log.ts";
import { ANSWERS_OUR_LINE, type CallKindShape } from "../../policy/call-kinds.ts";
import { firstScored, isScored, judgedAtFirst } from "../../policy/call-reviews.ts";
import { answersOf, HUNG_UP, isTheirOwn, keptNote } from "../../policy/calls.ts";
import { callBackAt, nextOf, numberGiven, resultToUs, type Next } from "../../policy/calls-to-us.ts";
import { firstNameSaid, NAME_SAID } from "../../policy/said-names.ts";
import type { CallingProvider, EndedCall } from "../../providers/calling/index.ts";
import { withAttribution } from "../attribution/attribution.ts";
import { lostWhoCalled } from "../attribution/lost-again.ts";
import { nameSaidOnCall } from "../clients/client-names.ts";
import { isLead } from "../clients/leads.ts";
import { leadByCalling, leadOwedByCall, leadSinceCall } from "../leads/call-lead.ts";
import { followUpAsked } from "../leads/lead-contacts.ts";
import { followUpSeenSql, isFollowUpSeen } from "../leads/lead-tasks.ts";
import { stopOfLead } from "../leads/stopped.ts";
import { toldToStop } from "../messages/stop-messages.ts";
import { versionShapes } from "./call-kinds.ts";
import { letGoSinceSql, type HeardRow } from "./calls-heard.ts";

const PER_MINUTE = 10;
/** How soon one still going on is read again, for how long before it is only each hour, and when it is given up. */
const AGAIN_MS = 2 * MINUTE_MS;
const READ_OFTEN_MS = HOUR_MS;
const READ_FOR_MS = DAY_MS;
/** For how long one that cannot be written is tried again before it is let go of, its number with it. */
const TRIED_FOR_MS = 7 * DAY_MS;

export interface Settling {
  readonly db: D1Database;
  /** Null while calls are off: one waiting for a day is then settled unread, so that no number is held for ever. */
  readonly provider: CallingProvider | null;
  readonly budget: CallBudget;
  readonly now: Date;
  readonly log: Logger;
  readonly requestId: string;
  /** When Care open, in minutes past midnight in India. */
  readonly opens: number;
  readonly isOurs: (mobileE164: string) => boolean;
  /** Whether a lead made now under this name is one of our tests. */
  readonly isTest: (name: string) => boolean;
}

/** What one settled call left to do outside: the lead the CRM is to hear of, and whether it came from a number of ours. */
export interface Settled {
  readonly leadId: string | null;
  readonly isOurNumber: boolean;
}
const NOTHING: Settled = { leadId: null, isOurNumber: false };

/** One nobody could read for a day: somebody called, and what they said is Care's to ask. */
const UNREAD: EndedCall = {
  ...{ state: "ended", reference: null, result: "failed", seconds: 1, transcript: [], note: null, answers: {} },
  scored: { lines: {}, broken: [] },
};

/** Not where its number was given up since the row was read: it is read again, as the call of whoever gave it up. */
const settledNow = (db: D1Database, call: HeardRow, now: Date, isLeftToCare = false): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE calls_to_us SET settled_at = ?2, mobile_e164 = NULL, let_go_by = NULL, ask_at = NULL, maybe_erased = ?3
       WHERE id = ?1 AND settled_at IS NULL AND let_go_by IS ?4`,
    )
    .bind(call.id, now.toISOString(), isLeftToCare ? 1 : 0, call.let_go_by);

/** When it began, as its own record says, else the provider's list; one with neither, as we heard of it. */
const beganAt = ({ heard_at: heard, began_at: listed }: HeardRow, found: EndedCall): Date =>
  new Date(Math.min(Date.parse(heard), found.heardFrom?.at?.getTime() ?? Date.parse(listed ?? heard)));

const isAnyLetGoSince = async (db: D1Database, began: Date): Promise<boolean> =>
  (await db
    .prepare(`SELECT ${letGoSinceSql("?1")} AS so`)
    .bind(began.toISOString())
    .first("so")) === 1;

/** Whether a call whose number was not written down yet may be somebody's who was erased, or gave a number up, since it began. */
const maybeErased = async (db: D1Database, call: HeardRow, began: Date): Promise<boolean> =>
  call.maybe_erased === 1 || (call.mobile_e164 === null && (await isAnyLetGoSince(db, began)));

/** Whether the number was on this record as the call began. */
const wasTheirsBy = async (
  db: D1Database,
  { personId, mobileE164, began }: { readonly personId: string; readonly mobileE164: string; readonly began: Date },
): Promise<boolean> =>
  (await db
    .prepare(
      `SELECT 1 FROM people p WHERE p.id = ?1 AND p.created_at <= ?3
         AND NOT EXISTS (SELECT 1 FROM second_numbers s WHERE s.mobile_e164 = ?2 AND s.added_at > ?3)
         AND NOT EXISTS (SELECT 1 FROM number_change_requests n
           WHERE n.person_id = ?1 AND n.new_mobile_e164 = ?2 AND n.state = 'confirmed' AND n.decided_at > ?3)
         -- A record merged in since gives this one its own, older date, so that date says nothing of the number.
         AND NOT EXISTS (SELECT 1 FROM people m WHERE m.merged_into = ?1 AND m.erased_at > ?3)`,
    )
    .bind(personId, mobileE164, began.toISOString())
    .first()) !== null;

/** Whether the number is a technician's or a member of staff's, of whom nothing is kept. */
export const isStaffs = async (db: D1Database, mobileE164: string): Promise<boolean> =>
  (await db
    .prepare(
      `SELECT 1 WHERE EXISTS (SELECT 1 FROM technicians WHERE mobile_e164 = ?1 AND active = 1)
         OR EXISTS (SELECT 1 FROM staff WHERE mobile_e164 = ?1 AND active = 1)`,
    )
    .bind(mobileE164)
    .first()) !== null;

/** The version of its kind the call went on; null where that is not known. */
async function shapeOfCall(db: D1Database, { kind_version: version }: HeardRow): Promise<CallKindShape | null> {
  if (version === null) return null;
  const [found] = await versionShapes(db, [{ kind: ANSWERS_OUR_LINE, version }]);
  return found?.shape ?? null;
}

interface Kept {
  readonly call: HeardRow;
  readonly personId: string;
  readonly found: EndedCall;
  readonly answers: Readonly<Record<string, unknown>>;
  readonly shape: CallKindShape | null;
  readonly began: Date;
  readonly ended: Date;
  /** What was asked for on it, and who has that next. */
  readonly next: Next;
  /** The number it was on; null where that is not the one they called from, or they have given it up since. */
  readonly number: string | null;
}

/**
 * The call as a row of its person's. It has no person where it is settled already, its number was given up as it was read,
 * they are erased or merged into another by now, or a follow-up they asked for would no longer be seen: all of it is refused
 * then, and read again goes on the record that stands, the time being Care's.
 */
function callKept({ db, now }: Settling, kept: Kept): D1PreparedStatement {
  const { call, personId, found, next, answers, shape } = kept;
  const { result } = next;
  const isHeard = result !== HUNG_UP;
  const isToScore = shape !== null && result !== HUNG_UP && isScored({ ...found, result, spoke: null });
  const scored = isToScore ? firstScored(shape, found.scored) : null;
  const seconds = isHeard ? Math.max(1, found.seconds) : found.seconds;
  const json = (value: object) => (Object.keys(value).length === 0 ? null : JSON.stringify(value));
  return db
    .prepare(
      `INSERT INTO calls (id, person_id, made_to_us, state, tries, tries_most, due_at, placed_at, provider, provider_call_id,
         result, seconds, transcript, note, answers, created_at, ended_at, kind_id, kind_version, scored, score, judged,
         score_now, broken_now, cost_cents, passed, told_problem, first_placed_at,
         settled_at, call_back_at, on_their_number)
       VALUES (?1, (SELECT p.id FROM calls_to_us h JOIN people p ON p.id = ?2
           WHERE h.id = ?1 AND h.settled_at IS NULL AND h.let_go_by IS ?24 AND p.erased_at IS NULL
             AND (?23 = 0 OR ${followUpSeenSql("p.id", "?11")})),
         1, 'ended', 1, 1, ?3, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?3, ?11, ?12, ?13, ?14, ?15, ?16, ?15, ?17, ?18, ?19, ?20, ?3, ?21,
         ?22, COALESCE((SELECT p.mobile_e164 = ?25 FROM people p WHERE p.id = ?2), 0))`,
    )
    .bind(
      ...[call.id, personId, kept.began.toISOString(), call.provider, call.provider_call_id, result, seconds],
      isHeard ? json(found.transcript) : null,
      isHeard ? keptNote(found.note) : null,
      json(answers),
      kept.ended.toISOString(),
      ...(shape === null ? [null, null] : [ANSWERS_OUR_LINE, call.kind_version]),
      ...[scored === null ? null : JSON.stringify(scored.kept), scored?.score ?? null],
      ...[scored === null ? null : JSON.stringify(judgedAtFirst(scored.kept)), scored?.kept.broken.length ?? 0],
      ...[found.costCents ?? null, found.heardFrom?.passed ?? null],
      isHeard && found.toldUs?.problem === true ? 1 : 0,
      ...[now.toISOString(), next.careAt?.toISOString() ?? null, next.followUp === null ? 0 : 1],
      call.let_go_by,
      kept.number,
    );
}

interface Caller {
  readonly mobileE164: string | null;
  readonly known: string | null;
  readonly isOurNumber: boolean;
  /** Whether the number was only said on the call. */
  readonly isSaid: boolean;
}

/** The record the call goes on, if any. */
async function callerOf({ db, isOurs }: Settling, call: HeardRow, found: EndedCall): Promise<Caller> {
  const shown = found.heardFrom?.mobileE164 ?? call.mobile_e164;
  const isOurNumber = shown !== null && isOurs(shown);
  const given = numberGiven(found.toldUs?.number ?? null);
  const own = isOurNumber ? null : shown;
  const mobileE164 = own ?? (given !== null && !isOurs(given) ? given : null);
  // A number they have given up since was theirs as they called, whoever has it now.
  const was = call.let_go_by === null ? null : await standingRecord(db, call.let_go_by);
  const known = was ?? (mobileE164 === null ? null : await personOfNumber(db, mobileE164));
  return { mobileE164, known, isOurNumber, isSaid: own === null && was === null && mobileE164 !== null };
}

async function settle(settling: Settling, call: HeardRow, found: EndedCall): Promise<Settled> {
  const { db, now, log, requestId, opens, isTest } = settling;
  const { mobileE164, known, isOurNumber, isSaid } = await callerOf(settling, call, found);
  const passed = found.heardFrom?.passed ?? null;
  const result = resultToUs({ ...found, passed });
  const isNew = known === null;
  const isTalk = result !== HUNG_UP && result !== "wrong_number";
  const isKept =
    (!isNew && !isSaid) || (mobileE164 !== null && isTalk && (!isNew || !(await isStaffs(db, mobileE164))));
  if (!isKept) {
    // One nobody could read, with no number: somebody called, which only Care can now find out about.
    await settledNow(db, call, now, found === UNREAD && mobileE164 === null).run();
    return { leadId: null, isOurNumber };
  }
  const began = beganAt(call, found);
  const isSurelyTheirs =
    call.let_go_by !== null ||
    (known !== null && mobileE164 !== null && (await wasTheirsBy(db, { personId: known, mobileE164, began })));
  if (!isSurelyTheirs && (await maybeErased(db, call, began))) {
    log.warn("call_to_us_left_to_care", { call: call.id });
    await settledNow(db, call, now, true).run();
    return { leadId: null, isOurNumber };
  }
  const personId = known ?? crypto.randomUUID();
  const shape = await shapeOfCall(db, call);
  const isOfThem = result !== HUNG_UP && isTheirOwn(result) && found.spoke === "them";
  const name = isOfThem ? firstNameSaid(found.saidName ?? null, found.transcript) : null;
  const answers = {
    ...(isOfThem && shape !== null ? answersOf(shape.finds, found.answers) : {}),
    ...(name === null ? {} : { [NAME_SAID]: name }),
  };
  // Of a number only said, the record that has it is given the call and a task of Care's, and nothing else is changed.
  const isTheirs = isNew || !isSaid;
  const isOfLead = isTheirs && isTalk && (isNew || (await isLead(db, personId)));
  const isStop = isTheirs && result === "asked_not_to_be_called";
  const ended = new Date(Math.min(now.getTime(), began.getTime() + found.seconds * 1000));
  const next = nextOf({
    ...{ result, passed, problem: found.toldUs?.problem === true, ended, now },
    back: isTalk && found.toldUs ? callBackAt(found.toldUs, { ended, opens }) : null,
    isSaid: !isTheirs,
    isFollowedUp: isOfLead && (await isFollowUpSeen(db, personId, ended)),
  });
  // Whoever was on no record as they called is a lead by it, though they have come to be on one since.
  const owed = isNew || !isTheirs || !isTalk ? null : await leadOwedByCall(db, { personId, at: ended });
  const caller = { id: call.id, personId, name, testRecord: isTest(name ?? ""), requestId, now, at: ended };
  const lead =
    (isNew || owed === "new") && mobileE164 !== null
      ? leadByCalling(db, { ...caller, mobileE164, isOnRecord: !isNew })
      : null;
  const number = isSaid || call.let_go_by !== null ? null : mobileE164;
  const writes = [
    ...(lead?.statements ?? []),
    callKept(settling, { call, personId, found, next, answers, shape, began, ended, number }),
    ...(owed === "theirs" ? leadSinceCall(db, { personId, at: ended }) : []),
    ...(isTheirs ? refusedBeforeKnown(db, { callId: call.id, personId, requestId, now }) : []),
    ...(isNew || !isTheirs ? [] : nameSaidOnCall(db, { personId, name, callId: call.id, at: ended, now })),
    ...(isOfLead && !isNew && !isStop ? [lostWhoCalled(db, personId, ended.toISOString())] : []),
    ...(next.followUp === null ? [] : [followUpAsked(db, { personId, at: next.followUp, said: ended })]),
    ...(isStop ? toldToStop(db, { personId, source: "on_call", requestId, now: ended }) : []),
    ...(isStop && isOfLead ? stopOfLead(db, { personId, now, said: ended }) : []),
    settledNow(db, call, now),
  ];
  if (lead === null) await db.batch(writes);
  else await withAttribution(db, personId, writes, now);
  return { leadId: lead?.id ?? null, isOurNumber };
}

/** Has one still open read again later, the sooner the less long ago we heard of it. */
async function readLater({ db, now }: Settling, call: HeardRow): Promise<void> {
  const age = now.getTime() - Date.parse(call.heard_at);
  const next = new Date(now.getTime() + (age < READ_OFTEN_MS ? AGAIN_MS : READ_OFTEN_MS)).toISOString();
  await db.prepare("UPDATE calls_to_us SET ask_at = ?2 WHERE id = ?1 AND settled_at IS NULL").bind(call.id, next).run();
}

/** Reads one back and settles it where it is over; one that is not is read again later. */
async function readOne(settling: Settling, call: HeardRow): Promise<Settled> {
  const { db, provider, budget, now, log } = settling;
  // Its provider is asked no more: calls are off, or placed by another.
  if (provider?.name !== call.provider) return settle(settling, call, UNREAD);
  if (!budget.spend(1)) return NOTHING;
  const found = await provider.read(call.provider_call_id, await shapeOfCall(db, call));
  if (found.state === "ended" && (found.heardFrom ?? null) !== null) return settle(settling, call, found);
  if (found.state === "ended") {
    log.error("call_not_to_us", { call: call.id });
    await settledNow(db, call, now).run();
    return NOTHING;
  }
  if (now.getTime() - Date.parse(call.heard_at) >= READ_FOR_MS) {
    log.error("call_to_us_not_read", { call: call.id });
    return settle(settling, call, UNREAD);
  }
  await readLater(settling, call);
  return NOTHING;
}

/** The same for one that fails: it waits its turn again behind the others, and is left to Care once it has failed for days. */
async function takeOne(settling: Settling, call: HeardRow): Promise<Settled> {
  const { db, now, log } = settling;
  try {
    return await readOne(settling, call);
  } catch (error) {
    log.error("call_to_us_failed", { call: call.id, error });
    if (now.getTime() - Date.parse(call.heard_at) < TRIED_FOR_MS) await readLater(settling, call);
    else await settledNow(db, call, now, true).run();
    return NOTHING;
  }
}

/** Settles the calls to us whose time to be read has come, and those of a provider no longer asked once a day old. */
export async function settleCalls(settling: Settling): Promise<readonly Settled[]> {
  const { db, provider, now, log } = settling;
  const { results } = await db
    .prepare(
      `SELECT * FROM calls_to_us WHERE ask_at <= ?1 AND (provider IS ?2 OR heard_at <= ?4) ORDER BY ask_at LIMIT ?3`,
    )
    .bind(
      ...[now.toISOString(), provider?.name ?? null, PER_MINUTE],
      new Date(now.getTime() - READ_FOR_MS).toISOString(),
    )
    .all<HeardRow>();
  const all = await Promise.allSettled(results.map((call) => takeOne(settling, call)));
  for (const done of all) if (done.status === "rejected") log.error("call_to_us_not_moved_on", { error: done.reason });
  return all.flatMap((done) => (done.status === "fulfilled" ? [done.value] : []));
}
