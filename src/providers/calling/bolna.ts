// Bolna, who places the calls (https://www.bolna.ai/docs/). Each kind of call has an agent there (./bolna-agents.ts),
// whose words and results are ours: a call brings its script and questions, and its results come back under our names.

import { NO_NAME } from "../../policy/call-words.ts";
import { z } from "zod";

import type { CallingSettings } from "../../config/calling-settings.ts";
import type { ReadFor } from "../../policy/call-agents.ts";
import type { LineAnswer } from "../../policy/call-scores.ts";
import { SAID_RESULTS, SPOKE, type CallResult } from "../../policy/calls.ts";
import type { Ask } from "../../policy/flow-asks.ts";
import { CARE_AWAY, CARE_THERE } from "../../policy/words-to-us.ts";
import { vendorFetch, VendorUnreachable, type VendorCall, type VendorFetchDependencies } from "../vendor-fetch.ts";
import {
  callerAskedIn,
  callsHeardIn,
  callsToUsAt,
  HeardFields,
  heardFrom,
  isItsAddress,
  ITS_NAME,
} from "./bolna-heard.ts";
import { isStopHeard } from "./bolna-held.ts";
import { isSameId } from "./bolna-line.ts";
import { CATEGORIES, keyIn, NAME_KEY, namesOf, RESULT_KEY, SPOKE_KEY, TO_US_KEYS } from "./bolna-questions.ts";
import type {
  AgentsInUse,
  AgentVersion,
  CallerLookup,
  CallingProvider,
  CallNow,
  CallToPlace,
  LostCall,
  PlacedTry,
  Scored,
  ToldUs,
  Turn,
} from "./index.ts";

const API = "https://api.bolna.ai";
const TIMEOUT_MS = 10_000;
/** How long before and after we claimed it a call may be made there: its clock may be behind ours, and it is asked last. */
const MADE_BEFORE_MS = 60_000;
const MADE_AFTER_MS = 3 * 60_000;
/** "Maximum allowed is `50`": https://www.bolna.ai/docs/api-reference/agent/v2/get_all_agent_executions.md */
const PAGE = "50";

/** "prepared: Execution record created and validated": https://www.bolna.ai/docs/api-reference/errors.md */
const UNDER_WAY: ReadonlySet<string> = new Set([
  "prepared",
  "scheduled",
  "queued",
  "rescheduled",
  "initiated",
  "ringing",
  "in-progress",
  "call-disconnected",
]);
/** What a call that is over came to, by its final status; "completed" does not say. */
const ENDED: ReadonlyMap<string, CallResult | null> = new Map([
  ["completed", null],
  ["no-answer", "no_answer"],
  ["busy", "busy"],
  ...["failed", "canceled", "stopped", "error", "balance-low"].map((status) => [status, "failed"] as const),
]);

const Placed = z.object({ execution_id: z.string().min(1) });
const Execution = z.object({
  id: z.string().min(1),
  status: z.string(),
  conversation_duration: z.number().nullish(),
  transcript: z.string().nullish(),
  summary: z.string().nullish(),
  extracted_data: z.unknown().optional(),
  termination_reason: z.string().nullish(),
  answered_by_voice_mail: z.boolean().nullish().catch(null),
  // "Reported in cents": https://www.bolna.ai/docs/post-call/execution-payload. Its rates are in US dollars, "including
  // for accounts that pay in INR": https://www.bolna.ai/docs/pricing/call-pricing.md
  total_cost: z.number().nonnegative().nullish().catch(null),
  ...HeardFields,
  context_details: z.object({ recipient_data: z.object({ reference: z.string().nullish() }).nullish() }).nullish(),
});
type Execution = z.infer<typeof Execution>;
const Executions = z.object({
  data: z.array(
    Execution.pick({ id: true, context_details: true }).extend({
      telephony_data: z.object({ to_number: z.string().nullish() }).nullish(),
    }),
  ),
  has_more: z.boolean(),
});

/**
 * One result: `objective` is an option of ours, `subjective` what was written, each text or null. One that fails its own
 * check holds nothing, nor does one skipped: "Treat a status you don't recognize as not answered", and "read a result
 * without status as completed". https://www.bolna.ai/docs/prompting/extraction-output.md
 */
const Found = z
  .object({
    objective: z.string().nullish().catch(null),
    subjective: z.string().nullish().catch(null),
    status: z.string().nullish().catch(null),
    validation: z.object({ is_valid: z.boolean() }).nullish().catch(null),
  })
  .transform(({ objective, subjective, status, validation }) => {
    const given = (objective ?? subjective ?? "").trim();
    const isAnswered = (status ?? "completed") === "completed" && validation?.is_valid !== false;
    return given === "" || given === "null" || !isAnswered ? null : given;
  });
/** "Brief explanations from the LLM explaining why it produced each answer": the page above. */
const Reasoned = z
  .object({ reasoning_objective: z.string().nullish().catch(null) })
  .transform(({ reasoning_objective: why }) => why?.trim() ?? "");
const Reasons = z
  .object({ [CATEGORIES.score]: z.record(z.string(), Reasoned.catch("")).nullish().catch(null) })
  .catch({ score: null });
const Category = z.record(z.string(), Found.nullable().catch(null)).nullish().catch(null);
/** Each category by our name, then each result by ours. A shape not known holds nothing, and the call stands. */
const Extracted = z
  .object({ [CATEGORIES.result]: Category, [CATEGORIES.answers]: Category, [CATEGORIES.score]: Category })
  .catch({ result: null, answers: null, score: null });

const SAID: ReadonlySet<string> = new Set(SAID_RESULTS);
const isSaid = (named: string): named is (typeof SAID_RESULTS)[number] => SAID.has(named);
const LINE_ANSWERS: ReadonlySet<string> = new Set<LineAnswer>(["yes", "partly", "no", "not_known"]);
const isLineAnswer = (given: string): given is LineAnswer => LINE_ANSWERS.has(given);

type Given = Readonly<Record<string, string | null>>;
/** The scorecard as it was answered: a line by its key, and a broken rule by its place in the version's list. */
function scoredOf(score: Given, reasons: Readonly<Record<string, string>>, asked: ReadFor): Scored {
  const names = namesOf(asked);
  const lines: Record<string, LineAnswer> = {};
  const broken: number[] = [];
  const why = { lines: {} as Record<string, string>, broken: {} as Record<number, string> };
  for (const [name, given] of Object.entries(score)) {
    const line = names.lines.get(name);
    const reason = reasons[name] ?? "";
    if (line !== undefined) {
      const isKnown = given !== null && isLineAnswer(given);
      lines[line] = isKnown ? given : "not_known";
      if (isKnown && reason !== "") why.lines[line] = reason;
    }
    const rule = names.rules.get(name);
    if (rule === undefined || given !== "true") continue;
    broken.push(rule);
    if (reason !== "") why.broken[rule] = reason;
  }
  return { lines, broken: broken.toSorted((one, other) => one - other), why };
}

/**
 * The answers by their keys: those of the version the call went on, or, where that is not known, those asked in one way
 * alone.
 */
function answersIn(given: Given, asked: ReadFor | null): Record<string, string> {
  const keys = asked === null ? null : namesOf(asked).answers;
  const byKey = Map.groupBy(Object.entries(given), ([name]) => (keys === null ? keyIn(name) : keys.get(name)));
  return Object.fromEntries(
    [...byKey].flatMap(([key, [first, ...others]]) => {
      const answer = first?.[1] ?? null;
      return key === undefined || answer === null || others.length > 0 ? [] : [[key, answer] as const];
    }),
  );
}

/** What Bolna writes as the summary of a call nobody spoke on. */
const NO_SUMMARY = /^summary not generated/i;

/** A question as the agent is given it, one a line. */
function askedAs(ask: Ask): string {
  const kinds = {
    yes_no: "true or false",
    day: "a date as YYYY-MM-DD",
    time: "a time as HH:MM, on a 24-hour clock",
    number: "a number",
    words: "a few words",
  } as const;
  const kind = ask.type === "one_of" ? `exactly one of: ${ask.options.join("; ")}` : kinds[ask.type];
  return `${ask.key}: ${ask.name} (${kind})`;
}

const TURN = /^\s*(assistant|user)\s*:\s*(.*)$/i;

/** The transcript as turns: a line with no name goes on with the turn before it. */
function turnsOf(transcript: string): Turn[] {
  const turns: { who: Turn["who"]; said: string }[] = [];
  for (const line of transcript.split("\n")) {
    const [, who, said = ""] = TURN.exec(line) ?? [];
    const last = turns.at(-1);
    if (who !== undefined)
      turns.push({ who: who.toLowerCase() === "user" ? "person" : "assistant", said: said.trim() });
    else if (last !== undefined && line.trim() !== "") last.said = `${last.said} ${line.trim()}`.trim();
  }
  return turns.filter(({ said }) => said !== "");
}

const referenceOf = ({ context_details }: Pick<Execution, "context_details">): string | null =>
  context_details?.recipient_data?.reference ?? null;

/** Where an agent's calls made about the time of a lost one are listed. */
function callsNear({ agent, placedAt }: LostCall): string {
  const near = new URLSearchParams({
    from: new Date(placedAt.getTime() - MADE_BEFORE_MS).toISOString(),
    to: new Date(placedAt.getTime() + MADE_AFTER_MS).toISOString(),
    page_size: PAGE,
  });
  return `/v2/agent/${encodeURIComponent(agent)}/executions?${near.toString()}`;
}

/** The IDs of those listed that may be the lost one; null where the list does not say. */
function whichMayBe(body: unknown, { reference, mobileE164 }: LostCall): readonly string[] | null {
  const listed = Executions.safeParse(body);
  if (!listed.success) return null;
  const { data, has_more: hasMore } = listed.data;
  const ours = data.find((call) => referenceOf(call) === reference);
  if (ours !== undefined) return [ours.id];
  // Which is ours cannot be told by the number where some are not shown.
  if (hasMore) return null;
  return data
    .filter((call) => referenceOf(call) === null && call.telephony_data?.to_number === mobileE164)
    .map(({ id }) => id);
}

const hasSpoken = (turns: readonly Turn[]): boolean => turns.some(({ who }) => who === "person");

interface Said {
  readonly seconds: number;
  readonly result: CallResult | null;
  /** They spoke, and the agent named what came of it in a word that is none of ours. */
  readonly isNotKnown: boolean;
}

/**
 * What a final status comes to. A wish not to be called again counts however the call ended, and what they said that
 * nobody can tell is Care's to ask. A rejected call may be "completed" too, so that alone never counts as done.
 */
function resultOf(call: Execution, { seconds, result: said, isNotKnown }: Said): CallResult {
  if (said === "asked_not_to_be_called") return said;
  if (isNotKnown) return "failed";
  if (call.answered_by_voice_mail === true || /voice ?-?_?mail/i.test(call.termination_reason ?? ""))
    return "voicemail";
  const ended = ENDED.get(call.status) ?? null;
  if (ended !== null) return ended;
  return seconds === 0 ? "no_answer" : (said ?? "failed");
}

/**
 * How long they spoke: at least a second where the transcript has them, or where a result is named, be it none of ours,
 * and no length given.
 */
function secondsOf({ conversation_duration: given }: Execution, turns: readonly Turn[], isNamed: boolean): number {
  const isTalk = hasSpoken(turns) || (typeof given !== "number" && isNamed);
  return Math.max(isTalk ? 1 : 0, Math.round(given ?? 0));
}

const toldUsOf = (given: Given): ToldUs => ({
  problem: given[TO_US_KEYS.problem] === "true",
  day: given[TO_US_KEYS.day] ?? null,
  time: given[TO_US_KEYS.time] ?? null,
  number: given[TO_US_KEYS.number] ?? null,
});

function callNow(call: Execution, asked: ReadFor | null): CallNow {
  if (UNDER_WAY.has(call.status)) return { state: "under_way" };
  const found = Extracted.parse(call.extracted_data);
  const named = found.result?.[RESULT_KEY] ?? null;
  const result = named !== null && isSaid(named) ? named : null;
  const transcript = turnsOf(call.transcript ?? "");
  const seconds = secondsOf(call, transcript, named !== null);
  const isNotKnown = named !== null && result === null && hasSpoken(transcript);
  const note = call.summary?.trim() ?? "";
  const heard = heardFrom(call);
  return {
    state: "ended",
    reference: referenceOf(call),
    result: resultOf(call, { seconds, result, isNotKnown }),
    seconds,
    transcript,
    note: note === "" || NO_SUMMARY.test(note) ? null : note,
    answers: answersIn(found.answers ?? {}, asked),
    saidName: found.answers?.[NAME_KEY] ?? null,
    spoke: SPOKE.find((each) => each === found.answers?.[SPOKE_KEY]) ?? null,
    scored:
      asked === null
        ? { lines: {}, broken: [] }
        : scoredOf(found.score ?? {}, Reasons.parse(call.extracted_data).score ?? {}, asked),
    costCents: call.total_cost ?? null,
    heardFrom: heard,
    toldUs: heard === null ? null : toldUsOf(found.answers ?? {}),
  };
}

/** Told with each call, as an agent is given the day and the time it is by this. */
const ITS_TIME_ZONE = "Asia/Kolkata";

/** A first name as our words hold it, alone and after a space or a comma, which go with it where there is none. */
const namedAs = (firstName: string | null) => ({
  first_name: firstName ?? NO_NAME,
  space_name: firstName === null ? "" : ` ${firstName}`,
  comma_name: firstName === null ? "" : `, ${firstName}`,
});

/**
 * "Each top-level key" of what we answer is a variable of the agent's words:
 * https://www.bolna.ai/docs/customizations/identify-incoming-callers.md
 */
const CALLERS: CallerLookup = {
  isItsAddress,
  isSame: isSameId,
  read: callerAskedIn,
  answer: ({ firstName, about, isCareThere, reference }) => ({
    ...namedAs(firstName),
    about,
    reference: reference ?? "",
    care: isCareThere ? CARE_THERE : CARE_AWAY,
    timezone: ITS_TIME_ZONE,
  }),
};

type AskBolna = (step: string, path: string, body?: unknown) => ReturnType<typeof vendorFetch>;
const read = async (response: Response): Promise<unknown> => response.json().catch(() => null);

/** Rings by a version of an agent, named so that one changed as this is placed does not take it over half way. */
const ringerOf =
  (ask: AskBolna, fromNumber: string | null) =>
  async (
    { reference, firstName, mobileE164, language, script, asks, about }: Omit<CallToPlace, "kind">,
    agent: AgentVersion,
  ): Promise<PlacedTry> => {
    const response = await ask("place", "/call", {
      agent_id: agent.id,
      agent_version_id: agent.version,
      agent_data: { language },
      recipient_phone_number: mobileE164,
      ...(fromNumber === null ? {} : { from_phone_number: fromNumber }),
      user_data: {
        reference,
        ...namedAs(firstName),
        script,
        questions: asks.map(askedAs).join("\n"),
        about,
        timezone: ITS_TIME_ZONE,
      },
    });
    // Only a refusal says that nobody was called: a failure of theirs may have come after they dialled.
    if (response instanceof VendorUnreachable || response.status >= 500) return { state: "unknown" };
    // "A version that doesn't exist, belongs to another agent or was deleted returns 404":
    // https://www.bolna.ai/docs/api-reference/calls/make.md
    if (response.status === 404) return { state: "gone" };
    if (response.status === 401) return { state: "key_refused" };
    if (!response.ok) return { state: "refused", code: String(response.status) };
    const placed = Placed.safeParse(await read(response));
    return placed.success ? { state: "placed", id: placed.data.execution_id } : { state: "unknown" };
  };

export function createBolnaCalling(
  settings: Pick<CallingSettings, "apiKey" | "fromNumber">,
  deps: VendorFetchDependencies & { readonly agents: AgentsInUse },
): CallingProvider {
  const ask: AskBolna = (step, path, body) => {
    const call: VendorCall = { vendor: "calling", step, timeoutMs: TIMEOUT_MS };
    return vendorFetch(deps, call, `${API}${path}`, {
      ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
      headers: { authorization: `Bearer ${settings.apiKey}`, "content-type": "application/json" },
    });
  };
  const ring = ringerOf(ask, settings.fromNumber);

  return {
    name: ITS_NAME,
    callers: CALLERS,
    kindsReady: async () => (await deps.agents()).map(({ kind }) => kind),
    hearsStop: async (kind) => {
      const agent = (await deps.agents()).find((each) => each.kind === kind);
      if (agent === undefined) return { state: "not_known" };
      const response = await ask("hears", `/agent/${encodeURIComponent(agent.id)}/extraction-categories`);
      if (response instanceof VendorUnreachable) return { state: "not_known" };
      if (response.status === 401) return { state: "key_refused" };
      // 403 is of an agent it does not have, as 404 is.
      if (response.status === 403 || response.status === 404) return { state: "no", agent };
      const notGiven: string[] = [];
      const isHeard = response.ok ? isStopHeard(kind, await read(response), notGiven) : null;
      if (notGiven.length > 0) deps.log.warn("call_agent_settings_not_given", { kind, settings: notGiven });
      if (isHeard === null) return { state: "not_known" };
      return isHeard ? { state: "yes" } : { state: "no", agent };
    },
    place: async ({ kind, ...call }) => {
      const agent = (await deps.agents()).find((each) => each.kind === kind);
      if (agent === undefined) return { state: "no_agent", missing: null };
      const rung = await ring(call, agent);
      if (rung.state === "gone") return { state: "no_agent", missing: agent };
      return rung.state === "placed" ? { ...rung, kindVersion: agent.kindVersion } : rung;
    },
    placeTry: ring,
    find: async (lost) => {
      const response = await ask("find", callsNear(lost));
      return response instanceof VendorUnreachable || !response.ok ? null : whichMayBe(await read(response), lost);
    },
    heard: async (asked) => {
      const response = await ask("heard", callsToUsAt(asked, PAGE));
      return response instanceof VendorUnreachable || !response.ok ? null : callsHeardIn(await read(response));
    },
    stop: async (id) => {
      const response = await ask("stop", `/call/${encodeURIComponent(id)}/stop`, {});
      return !(response instanceof VendorUnreachable) && response.ok;
    },
    read: async (id, asked) => {
      const response = await ask("read", `/executions/${encodeURIComponent(id)}`);
      if (response instanceof VendorUnreachable || !response.ok) return { state: "unread" };
      const call = Execution.safeParse(await read(response));
      if (!call.success || call.data.id !== id) return { state: "unread" };
      // A status not known here may be of a call still going on: taken for its end, they would be rung again.
      if (!UNDER_WAY.has(call.data.status) && !ENDED.has(call.data.status)) {
        deps.log.error("call_status_not_known", { status: call.data.status.slice(0, 40) });
        return { state: "unread" };
      }
      return callNow(call.data, asked);
    },
    newsOf: (body) => {
      const call = Execution.pick({ id: true, context_details: true }).safeParse(body);
      return call.success ? { id: call.data.id, reference: referenceOf(call.data) } : null;
    },
  };
}
