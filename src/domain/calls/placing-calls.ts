// The minute's work on the flows' calls (docs/decisions/0441-calls-in-the-flows.md): what the calls came to is read back,
// what follows them goes on, and those due are placed. Each step is worked out from the rows, so what one minute left
// half done the next makes good.

import { mayCallNumber, type CallingSettings } from "../../config/calling-settings.ts";
import type { CallBudget } from "../../lib/call-budget.ts";
import { firstNameOf } from "../../lib/names.ts";
import { standingRecord } from "../../lib/second-numbers.ts";
import { withTheirName } from "../../policy/call-told.ts";
import { scriptFor, withoutName } from "../../policy/call-words.ts";
import { answersOf, isTheirOwn, isTriedAgain, keptNote, SOMEBODY_ELSE, type CallResult } from "../../policy/calls.ts";
import { firstScored, isScored } from "../../policy/call-reviews.ts";
import type { Ask } from "../../policy/flow-asks.ts";
import type { CallKindShape } from "../../policy/call-kinds.ts";
import type { FlowStep } from "../../policy/flows.ts";
import { firstNameSaid, NAME_SAID } from "../../policy/said-names.ts";
import type { CallingProvider } from "../../providers/calling/index.ts";
import { nameSaidOnCall } from "../clients/client-names.ts";
import { goOn, letGo, type Pass, type Source } from "../flows/pass.ts";
import { loadFlows, type TimedDone } from "../flows/timed.ts";
import { leadStopStatements } from "../leads/stopped.ts";
import { readsHindi } from "../messages/message-language.ts";
import { toldToStop } from "../messages/stop-messages.ts";
import { agentMissing } from "./call-agents.ts";
import { passAsks, settleAsks } from "./call-asks.ts";
import { versionShapes } from "./call-kinds.ts";
import {
  askAgain,
  callPlaced,
  callsToFind,
  callsToLookAt,
  callsToPlace,
  callsToRead,
  claimCall,
  isStillTheirs,
  dropCalls,
  endTry,
  endUnanswered,
  endUnrung,
  giveBack,
  giveResults,
  kindsDue,
  makeCalls,
  newsOfCall,
  referenceOf,
  toldOf,
  type CallLimits,
  type Claimed,
  type PlacedCallRow,
  type Served,
  type Try,
} from "./calls.ts";
import { isStillSo, whatItIsTold } from "./what-is-known.ts";
import { kindsHeard } from "./hearing-stops.ts";
import { neverRung, type FlowHours } from "./calls-never-rung.ts";
import { endPastTries } from "./ending-calls.ts";

/** Who places the calls, null while nobody does, and the only numbers that may be called. */
export interface Calling {
  readonly provider: CallingProvider | null;
  readonly settings: Pick<CallingSettings, "allowlist"> | null;
  readonly requestId: string;
  /** Read only in a minute with a call to look at. */
  readonly limits: () => Promise<CallLimits>;
  /** The minute's outside calls, shared with its other jobs: one refused waits for the next minute. */
  readonly budget: CallBudget;
}

type CallStep = Extract<FlowStep, { kind: "call" }>;

/** The version of its kind a call went on; null where it named none. */
async function versionOfCall(
  db: D1Database,
  { kind_id: kind, kind_version: version }: Pick<PlacedCallRow, "kind_id" | "kind_version">,
): Promise<CallKindShape | null> {
  if (kind === null || version === null) return null;
  const [found] = await versionShapes(db, [{ kind, version }]);
  return found?.shape ?? null;
}

/**
 * Finds one whose placing was never answered among the calls the provider has, to be read with the others: they may have
 * said on it not to be called again. One of several it may be is not guessed at: Care are asked to call.
 */
async function findLost(
  { db, now }: Pass,
  { provider, budget }: Calling & { readonly provider: CallingProvider },
  call: Awaited<ReturnType<typeof callsToFind>>[number],
): Promise<void> {
  if (!budget.spend(1)) return;
  const reference = referenceOf(call);
  const found = await provider.find({
    reference,
    agent: call.agent_id,
    mobileE164: call.mobile_e164,
    placedAt: new Date(call.placed_at),
  });
  const [id, ...others] = found ?? [];
  const isFound =
    id !== undefined && others.length === 0 && (await newsOfCall(db, provider.name, { id, reference }, now));
  if (!isFound) await askAgain(db, call, now);
}

async function readBack(
  pass: Pass,
  { provider, requestId, budget }: Calling & { readonly provider: CallingProvider },
  call: PlacedCallRow,
): Promise<void> {
  const { db, now, log } = pass;
  if (!budget.spend(1)) return;
  const version = await versionOfCall(db, call);
  const found = await provider.read(call.provider_call_id, version);
  const isOurs = found.state === "ended" && (found.reference === null || found.reference === referenceOf(call));
  if (!isOurs) {
    if (found.state === "ended") log.error("call_not_ours", { call: call.id });
    if (found.state === "under_way" && call.goes_on === 0 && budget.spend(1))
      await provider.stop(call.provider_call_id);
    await askAgain(db, call, now);
    return;
  }
  const isAgain = call.is_wanted === 1 && isTriedAgain(found, { made: call.tries, most: call.tries_most });
  const theirs = answersOf(version?.finds ?? (JSON.parse(call.asks) as Ask[]), found.answers);
  const isOfThem = isTheirOwn(found.result) && found.spoke === "them";
  // Of a call somebody took for them, nothing is kept but what it came to, whatever that is, and that it was somebody else.
  const kept = found.spoke === "somebody_else" ? { transcript: [], note: SOMEBODY_ELSE } : {};
  const name = isOfThem ? firstNameSaid(found.saidName ?? null, found.transcript) : null;
  const answers = { ...(isOfThem ? theirs : {}), ...(name === null ? {} : { [NAME_SAID]: name }) };
  const ends = endTry(
    db,
    { ...call, from: "placed" },
    {
      ...{ ...found, note: keptNote(found.note), ...kept, answers },
      again: isAgain ? call.hours_apart : null,
      scored: version === null || !isScored(found) ? null : firstScored(version, found.scored),
    },
    now,
  );
  // Merged while the provider was asked: what they said is the kept record's.
  const personId = (await standingRecord(db, call.person_id)) ?? call.person_id;
  const stops =
    found.result === "asked_not_to_be_called"
      ? [
          ...toldToStop(db, { personId, source: "on_call", requestId, now }),
          ...(await leadStopStatements(db, { personId, now })),
        ]
      : [];
  // Rung about a visit moved meanwhile: that was looked at while it rang, so it is told of again, for the next try.
  const tells = isAgain && call.goes_on === 0 ? [toldOf(db, personId, now)] : [];
  const given = nameSaidOnCall(db, { personId, name, callId: call.id, now });
  await db.batch([ends, ...given, ...stops, ...tells]);
}

const REACHED_NOBODY = {
  ...{ result: "failed" as CallResult, seconds: 0, transcript: [], note: null, answers: {} },
  scored: null,
};

/** Places one, and answers whether the provider took our key; null where it was not asked, or did not say. */
async function place(
  served: Served,
  calling: Calling & { readonly provider: CallingProvider },
  due: Try,
): Promise<boolean | null> {
  const { db, now, log } = served.pass;
  const { provider, settings, budget } = calling;
  if (!budget.spend(1)) return null;
  const call: Claimed | null = await claimCall(served, due, provider.name);
  if (call === null) return null;
  const { script, asks, hours_apart: hoursApart, call_kind: kind = null } = JSON.parse(call.step) as CallStep;
  const theirs = (await readsHindi(db, call.person_id)) ? "hi" : "en";
  const other = theirs === "hi" ? "en" : "hi";
  const language = script[theirs].trim() === "" ? other : theirs;
  const version = await versionOfCall(db, call);
  const held = firstNameOf(call.name).trim();
  const firstName = held === "" || version?.told.includes("first_name") === false ? null : held;
  const said = scriptFor(script[language], firstName ?? "");
  // One approved before an opening had to read without a name may say one we cannot give it.
  const opens = version === null || firstName !== null || withoutName(version[`opening_${language}`]) !== null;
  if (said.trim() === "" || !opens || !mayCallNumber(settings, call.mobile_e164)) {
    await endUnrung(db, call, now).run();
    return null;
  }
  const { person_id: personId, name } = call;
  const to = { db, now, log, personId, name, callId: call.id };
  const picks = version?.told ?? [];
  const told = await whatItIsTold(to, picks);
  const about = withTheirName(told, { isHeld: held !== "", isGiven: firstName !== null });
  // Erased or merged as that was read, or their visit moved: it is true of nobody any more, and the next minute looks again.
  // Whether it is still theirs is asked last again, as the reads between take time.
  const isTheirs = () => isStillTheirs(db, call);
  if (!(await isTheirs()) || !(await isStillSo(to, picks, told)) || !(await isTheirs())) {
    await giveBack(db, call).run();
    return null;
  }
  const placed = await provider.place({
    reference: referenceOf(call),
    kind,
    firstName,
    mobileE164: call.mobile_e164,
    language,
    script: said,
    asks: version?.finds ?? asks,
    about,
  });
  if (placed.state === "placed" && !(await callPlaced(db, { ...call, kind }, placed, now)))
    await provider.stop(placed.id);
  if (placed.state === "unknown") log.error("call_not_known", { call: call.id });
  if (placed.state === "no_agent") {
    log.warn("call_agent_missing", { call: call.id, kind });
    await db.batch([
      giveBack(db, call),
      ...(placed.missing === null ? [] : [agentMissing(db, provider.name, placed.missing)]),
    ]);
  }
  if (placed.state === "key_refused") {
    log.error("call_key_refused", { call: call.id });
    await giveBack(db, call).run();
    return false;
  }
  if (placed.state === "refused") {
    log.error("call_refused", { call: call.id, code: placed.code });
    const again = isTriedAgain(REACHED_NOBODY, { made: call.tries, most: call.tries_most }) ? hoursApart : null;
    await endTry(db, { ...call, from: "placing" }, { ...REACHED_NOBODY, again }, now).run();
  }
  return placed.state === "placed" ? true : null;
}

/** Does one thing for each, side by side, for what each came to: one that fails is logged, and holds up no other. */
async function each<Item, Came>(
  { log }: Pass,
  items: readonly Item[],
  work: (item: Item) => Promise<Came>,
): Promise<readonly Came[]> {
  const all = await Promise.allSettled(items.map(work));
  for (const done of all) if (done.status === "rejected") log.error("call_failed", { error: done.reason });
  return all.flatMap((done) => (done.status === "fulfilled" ? [done.value] : []));
}

interface CallsDone extends TimedDone {
  /** Each flow with a call, and whether the hours ops set leave it no time for one. */
  readonly hours: readonly FlowHours[];
  /** Whether the provider took our key for the calls placed; null where none was, or it did not say. */
  readonly isKeyTaken: boolean | null;
}

/**
 * One minute's work, its pass made only where there is any. It answers the messages that follow a call, for the queue,
 * and each flow looked at. While nobody calls, a step waits as long as one could be placed.
 */
export async function serveCalls(
  db: D1Database,
  makePass: () => Promise<Pass>,
  sources: readonly Source[],
  calling: Calling,
): Promise<CallsDone> {
  const { provider } = calling;
  const { flows: ids, open } = await callsToLookAt(db);
  if (ids.length === 0 && !open) return { messages: [], flows: [], hours: [], isKeyTaken: null };
  const pass = await makePass();
  const { now } = pass;
  const served = { pass, sources, limits: await calling.limits() };
  if (open) {
    await passAsks(pass);
    await endUnanswered(served);
  }
  // What a call asked about came to in the minute before stands, though its step's time is over by now.
  await giveResults(db, "asked");
  await letGo(pass);
  if (provider !== null) {
    await each(pass, await callsToFind(served, provider.name), (call) =>
      findLost(pass, { ...calling, provider }, call),
    );
    await each(pass, await callsToRead(served, provider.name), (call) =>
      readBack(pass, { ...calling, provider }, call),
    );
  }
  await endPastTries(served);
  await giveResults(db, "all");
  const messages: string[] = [];
  const flows = await loadFlows(db, ids);
  for (const { id, flow } of flows) {
    const own = sources.filter((source) => source.flow === id);
    if (flow !== null) messages.push(...(await goOn(pass, flow, own)));
  }
  if (provider !== null) await makeCalls(db, now);
  await dropCalls(pass);
  await settleAsks(pass, provider !== null);
  let taken: readonly (boolean | null)[] = [];
  if (provider !== null) {
    const ready = await provider.kindsReady();
    // Asked before the calls are picked, so that a kind whose calls wait takes no other's place.
    const heard =
      ready && (await kindsHeard({ ...calling, db, provider, now, log: pass.log }, await kindsDue(served, ready)));
    const due = await callsToPlace(served, heard?.kinds ?? null);
    taken = await each(pass, due, (call) => place(served, { ...calling, provider }, call));
    if (heard?.isKeyRefused === true) taken = [...taken, false];
  }
  return {
    messages,
    flows: flows.map(({ id, name, problems }) => ({ id, name, problems })),
    hours: await neverRung(db, flows, { times: served.limits, valueOf: pass.valueOf }),
    isKeyTaken: taken.includes(false) ? false : (taken.find((is) => is !== null) ?? null),
  };
}
