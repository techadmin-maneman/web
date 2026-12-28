// One kind of call whose agent is brought to any state it can stand in, whatever somebody can do to it at the provider,
// and a call of it from end to end: our real adapters, against the provider as its documentation has it
// (./documented-bolna.ts). Everyone and every word in it is made up.

import { env } from "cloudflare:workers";
import { tryAgentAgain } from "../../../src/domain/calls/agent-standing.ts";
import { agentsInUse } from "../../../src/domain/calls/call-agents.ts";
import { checkAgents } from "../../../src/domain/calls/checking-agents.ts";
import { keepAgents } from "../../../src/domain/calls/keeping-agents.ts";
import { serveCalls } from "../../../src/domain/calls/placing-calls.ts";
import { callStep } from "../../../src/domain/flows/step-kinds.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import type { ReadFor } from "../../../src/policy/call-agents.ts";
import { ENGINE } from "../../../src/policy/flows.ts";
import { PROMOTION_TIMES } from "../../../src/policy/promotion-times.ts";
import { createBolnaCalling } from "../../../src/providers/calling/bolna.ts";
import { captureLogs, markDatabase } from "../basics.ts";
import type { Standing } from "../../fixtures/agent-standings.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { documentedBolna, type DocumentedBolna, type Fail } from "./documented-bolna.ts";
import { aFileTooLong, approve, TOO_LONG } from "./made-up-agents.ts";
import { after, FLOW, limits, run, SOURCE } from "./someone-to-call.ts";
import { nested } from "./two-providers.ts";

export const KIND = "service_due";
/** One more, whose agent is made only where a test approves it. */
export const OTHER_KIND = "demo_booking";
const STEPS = { [KIND]: "first", [OTHER_KIND]: "of-another" } as const;
const find = (key: string, name: string) => ({ key, name, type: "yes_no" });
const line = (key: string, question: string) => ({ key, question, yes_when: "It did" });
const FIRST = {
  brief: "First words.",
  finds: [find("busy", "Whether they are busy"), find("day", "Whether a day suits")],
  scorecard: [line("named", "Did it say who calls?")],
  never: ["Said a price"],
};
const SECOND = { ...FIRST, brief: "Second words.", finds: [find("busy", "Whether now is a bad time")] };

type PlacedAnswer = "placed" | "lost" | "error";
interface Rung {
  readonly agentId: string;
  readonly words: string;
  readonly to: string;
  readonly at: Date;
  /** Given back with the call; null where the provider gives none, as it does not say whether it does. */
  readonly reference: string | null;
}

/**
 * An agent's calls between two times, both of which it must be given: "created_at >= from", "created_at <= to", and
 * `telephony_data.to_number` in E.164 (https://www.bolna.ai/docs/api-reference/agent/v2/get_all_agent_executions.md).
 */
function listOf(rung: ReadonlyMap<string, Rung>, agentId: string, asked: URLSearchParams) {
  const [from, to] = [asked.get("from") ?? "", asked.get("to") ?? ""];
  const size = Number(asked.get("page_size") ?? 20);
  const all = [...rung].filter(
    ([, call]) => call.agentId === agentId && call.at.toISOString() >= from && call.at.toISOString() <= to,
  );
  const data = all.slice(0, size).map(([id, call]) => ({
    ...{ id, agent_id: agentId, status: "completed", created_at: call.at.toISOString() },
    telephony_data: { to_number: call.to, call_type: "outbound" },
    context_details: call.reference === null ? null : { recipient_data: { reference: call.reference } },
  }));
  return { page_number: 1, page_size: size, total: all.length, has_more: all.length > size, data };
}

export type World = Awaited<ReturnType<typeof aKind>>;

/** The kind in a flow, and a provider that rings: each call ends with "Never call me again", heard only where it is asked of. */
export async function aKind() {
  captureLogs();
  await markDatabase();
  await aFileTooLong();
  const world: DocumentedBolna = documentedBolna();
  const [step, ...others] = FLOW.steps;
  await run(
    `INSERT INTO flow_versions (flow_id, version, live_at, engine, definition) VALUES ('credits', 3, ?1, ?2, ?3)`,
    after(0).toISOString(),
    ENGINE,
    JSON.stringify({
      ...FLOW,
      steps: [{ ...step, call_kind: KIND }, ...others, { ...step, id: STEPS[OTHER_KIND], call_kind: OTHER_KIND }],
    }),
  );
  const ofKind = () => [...world.agents.values()].filter(({ name }) => name === `maneman/staging/${KIND}`);
  const agent = () => {
    const [first] = ofKind();
    if (first === undefined) throw new Error("there is no agent");
    return first;
  };

  /** What each call that rang was told, by the provider's ID of it. */
  const rung = new Map<string, Rung>();
  /** What placing a call is answered with once it has rung: `lost` is no answer, `error` a failure of theirs. */
  const placing = { answers: "placed" as PlacedAnswer, clock: after(0), isReferenceGiven: false };
  /** Done before each answer of the provider's. */
  const hooks = { slow: (_path: string) => Promise.resolve() };
  /** Answers come back by category and name, so of two of one name either may be kept: heard only where each hears it. */
  const heard = (agentId: string): boolean => {
    const asked = (world.agents.get(agentId)?.categories ?? [])
      .filter(({ name }) => name === "result")
      .flatMap(({ rules, questions }) =>
        questions.filter(({ name }) => name === "result").map((question) => ({ rules, question })),
      );
    const isHeardBy = ({ rules, question }: (typeof asked)[number]) =>
      question.question === "What did the call come to?" &&
      ((question.objective_options ?? []) as readonly { value: string }[]).some(
        ({ value }) => value === "asked_not_to_be_called",
      ) &&
      Object.values(rules).every((rule) => rule === null || rule === false);
    return asked.length > 0 && asked.every(isHeardBy);
  };
  const http: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const { pathname, searchParams } = new URL(request.url);
    await hooks.slow(pathname);
    const listed = /^\/v2\/agent\/([^/]+)\/executions$/.exec(pathname)?.[1];
    const isOfCall = pathname === "/call" || pathname.startsWith("/executions/") || listed !== undefined;
    if (!isOfCall) return world.http(request);
    if (world.fails(request.method, pathname) !== null) throw new TypeError("no route");
    if (listed !== undefined) return Response.json(listOf(rung, listed, searchParams));
    if (pathname !== "/call") {
      const id = pathname.replace("/executions/", "");
      const extracted = heard(rung.get(id)?.agentId ?? "") ? nested("asked_not_to_be_called") : {};
      const said = { transcript: "user: Never call me again", conversation_duration: 9, extracted_data: extracted };
      return Response.json({ id, status: "completed", ...said });
    }
    const body = await request.json<{
      agent_id: string;
      agent_version_id: string;
      recipient_phone_number: string;
      user_data: { reference: string };
    }>();
    const version = world.agents.get(body.agent_id)?.versions.get(body.agent_version_id);
    if (version === undefined) return Response.json({ message: "Agent version not found." }, { status: 404 });
    const id = `exec-${String(rung.size + 1)}`;
    rung.set(id, {
      agentId: body.agent_id,
      words: wordsIn(version),
      to: body.recipient_phone_number,
      at: placing.clock,
      reference: placing.isReferenceGiven ? body.user_data.reference : null,
    });
    if (placing.answers === "lost") throw new DOMException("late", "TimeoutError");
    return placing.answers === "error" ? new Response("", { status: 502 }) : Response.json({ execution_id: id });
  };
  const provider = createBolnaCalling(
    { apiKey: "a-key", fromNumber: null },
    { fetch: http, log: createLogger(), agents: () => agentsInUse(env.DB, "bolna") },
  );
  const keeping = () => ({
    ...{ db: env.DB, keeper: world.keeper, budget: createCallBudget(40), now: after(0), log: createLogger() },
  });
  const minute = (at: number) => {
    placing.clock = after(at);
    const pass = {
      ...{
        db: env.DB,
        now: after(at),
        log: createLogger(),
        hours: 18,
        valueOf: () => null,
        promotionTimes: PROMOTION_TIMES,
      },
      kinds: { call: callStep },
    };
    const calling = { provider, settings: null, requestId: "calls", limits, budget: createCallBudget(40) };
    return serveCalls(env.DB, () => Promise.resolve(pass), [SOURCE], calling);
  };

  let people = 0;
  /** Somebody new is due a call of a kind. */
  const callDue = async (kind: keyof typeof STEPS = KIND, due = after(0)) => {
    people += 1;
    const nth = String(people).padStart(3, "0");
    const [person, call, at] = [`55555555-5555-4555-8555-555555555${nth}`, `call-${nth}`, after(0).toISOString()];
    const step = STEPS[kind];
    await insertPerson(person, `+919810000${nth}`, "Karan Bhatia");
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO leads (id, person_id, created_at, source, loss_extent, request_id, number_proved_at)
         VALUES (?1, ?1, ?2, 'form', 'crown', ?1, ?2)`,
      ).bind(person, after(-200).toISOString()),
      env.DB.prepare(
        `INSERT INTO flow_runs (id, flow_id, version, on_version, person_id, subject_kind, subject_id, event, counted_from,
           moment_at, started_at, on_step) VALUES (?1, 'credits', 2, 3, ?1, 'person', ?1, 'number_left', ?2, ?2, ?2, ?3)`,
      ).bind(person, after(-180).toISOString(), step),
      env.DB.prepare(
        `INSERT INTO flow_steps_done (run_id, step, kind, state, made_id, at, due_at)
         VALUES (?1, ?5, 'call', 'waiting', ?2, ?3, ?4)`,
      ).bind(person, call, at, after(24 * 60).toISOString(), step),
      env.DB.prepare(
        `INSERT INTO calls (id, person_id, flow_run_id, flow_id, flow_step, flow_version, state, tries_most, due_at, created_at)
         VALUES (?1, ?2, ?2, 'credits', ?4, 3, 'due', 2, ?3, ?3)`,
      ).bind(call, person, due.toISOString(), step),
    ]);
    return { person, call };
  };
  /** Somebody new is due a call: what it said, null where nobody was rung, and whether their wish then stops us. */
  const rings = async (
    answers: PlacedAnswer = "placed",
  ): Promise<{ readonly words: string | null; readonly isStopped: boolean }> => {
    const { person } = await callDue();
    const before = rung.size;
    placing.answers = answers;
    await minute(0);
    placing.answers = "placed";
    const words = [...rung.values()].slice(before).map((each) => each.words);
    if (words.length > 1) throw new Error("they were rung twice");
    if (words.length > 0) await minute(3);
    const stopped = await env.DB.prepare("SELECT 1 FROM call_stops WHERE person_id = ?1").bind(person).first();
    // One that waits is nobody's any more, so that the next to be due is alone.
    await run(
      "UPDATE calls SET state = 'ended', result = 'failed', ended_at = ?1 WHERE state <> 'ended'",
      after(0).toISOString(),
    );
    return { words: words[0] ?? null, isStopped: stopped !== null };
  };

  /** The names of all the version its calls go by has them read for; none before one is live. */
  const asksNow = async (): Promise<ReadonlySet<string>> => {
    const live = await env.DB.prepare(
      `SELECT v.kind_id AS kind, v.shape FROM call_agents a
       JOIN call_kind_versions v ON v.kind_id = a.kind_id AND v.version = a.kind_version`,
    ).first<{ kind: string; shape: string }>();
    if (live === null) return new Set();
    return new Set(world.keeper.asks({ ...(JSON.parse(live.shape) as ReadFor), kind: live.kind }));
  };
  /** The words of the version a call placed now would name; null where it would wait. */
  const saidNow = async (): Promise<string | null> => {
    const [use] = await agentsInUse(env.DB, "bolna");
    const version = use === undefined ? undefined : world.agents.get(use.id)?.versions.get(use.version);
    return version === undefined ? null : wordsIn(version);
  };
  /** All its calls are told and read for, however it came there. */
  const carries = (asks: ReadonlySet<string>): string => {
    const { agent_config: settings, composition_by_language: words } = world.liveOf(agent());
    const results = agent().categories.map(({ name, model, rules, questions }) => [
      ...[name, model, Object.entries(rules).filter(([, rule]) => rule !== null && rule !== false)],
      questions
        .filter((each) => asks.has(`${name}/${each.name}`))
        .map(({ id: _id, agent_id: _agent, ...each }) => JSON.stringify(Object.entries(each).toSorted()))
        .toSorted(),
    ]);
    // One with none of theirs is of the words before, there until the calls on those are over.
    const theirs = results.filter(([, , , asked]) => (asked as readonly string[]).length > 0);
    return JSON.stringify([settings, words, theirs.map((each) => JSON.stringify(each)).toSorted()]);
  };

  return {
    ...{ ...world, world, agent, ofKind, hooks, rung, placing, callDue, minute, rings, asksNow, carries, saidNow },
    keep: () => keepAgents(keeping()),
    look: () => checkAgents(keeping()),
  };
}

/** Which words a version has, by its brief and its opening line. */
const wordsIn = (body: { agent_config: unknown; composition_by_language: unknown }): string => {
  const all = JSON.stringify([body.agent_config, body.composition_by_language]);
  return ["By hand", "First words.", "Second words."].find((words) => all.includes(words)) ?? "none we know";
};

const failing = (fail: Fail, of: (method: string, path: string) => boolean) => (method: string, path: string) =>
  of(method, path) ? fail : null;

/** The steps of a change at which the provider may refuse it. */
export const STEPS_REFUSED = {
  "as it was saved": (method, path) => method === "POST" && path.endsWith("/versions"),
  "as its questions were read": (_method, path) => path.endsWith("/extraction-categories"),
  "at a question": (method, path) => method === "POST" && path === "/dispositions/",
  "as it went live": (_method, path) => path.endsWith("set_current"),
} as const satisfies Record<string, (method: string, path: string) => boolean>;

/** Brings a kind to a state, from nothing or from where the last look left it. */
export async function bringTo(
  standing: Standing,
  made: World,
  refusedAt: keyof typeof STEPS_REFUSED = "as it was saved",
): Promise<void> {
  const { world, keep } = made;
  const stopsAt = async (fail: Fail, of: (method: string, path: string) => boolean) => {
    await run("UPDATE call_agents SET try_at = NULL");
    world.fails = failing(fail, of);
    await keep();
    world.fails = () => null;
  };
  const isNew = world.agents.size === 0;
  const saves = (_method: string, path: string) => path.endsWith("/versions");
  if (isNew) {
    await approve(KIND, FIRST, after(-9));
    if (standing === "first being made") return stopsAt("down", saves);
    if (standing === "refused before any words were live") return stopsAt("refused", saves);
    if (standing === "too long before any words were live") {
      await approve(KIND, TOO_LONG, after(-8));
      await keep();
      return;
    }
    await keep();
    const next = standing === "too long" ? { ...SECOND, ...TOO_LONG } : SECOND;
    const changes: readonly Standing[] = ["in step", "found missing by a call", "with a draft that waits"];
    if (!changes.includes(standing)) await approve(KIND, next, after(-8));
  }
  switch (standing) {
    case "first being made":
    case "in step":
    case "on its way":
    case "refused before any words were live":
    case "too long before any words were live":
      return;
    case "stopped before its words were saved":
      return stopsAt("down", saves);
    case "half changed":
      return stopsAt("down", (_method, path) => path.endsWith("set_current"));
    case "with the questions of the words before":
      return stopsAt("down", (method) => method === "DELETE");
    case "refused":
      return isNew ? stopsAt("refused", STEPS_REFUSED[refusedAt]) : undefined;
    case "refused again": {
      if (!isNew) return;
      await stopsAt("refused", saves);
      const by = { actor: { kind: "staff", id: "neha" }, requestId: "again", now: after(0) };
      await tryAgentAgain(env.DB, { id: KIND, team: "care", provider: "bolna" }, by as never);
      return stopsAt("refused", saves);
    }
    case "too long":
      await keep();
      return;
    case "found missing by a call":
      await run("UPDATE call_agents SET live_version = NULL");
      return;
    case "with a draft that waits":
      await run(
        `INSERT OR IGNORE INTO call_kind_versions (id, kind_id, version, shape, revision, set_at)
         SELECT 'a-draft', kind_id, version + 1, json_set(shape, '$.brief', 'Third words.'), 'd', ?2 FROM call_kind_versions
         WHERE kind_id = ?1 AND approved_at IS NOT NULL ORDER BY version DESC LIMIT 1`,
        KIND,
        after(-7).toISOString(),
      );
      return;
  }
}

/** One thing somebody can do to an agent at the provider, by hand. */
export interface Hand {
  readonly what: string;
  readonly does: (made: World) => void;
  /** Of a question no new call is read for: somebody's, or one of the words before or the next. */
  readonly isBeside?: boolean;
  readonly isOfResults?: boolean;
}

type Json = Record<string, unknown>;
const isJson = (value: unknown): value is Json => typeof value === "object" && value !== null;
const setAt = (held: unknown, path: readonly string[], set: (value: unknown) => unknown): void => {
  const [key = "", ...rest] = path;
  if (!isJson(held)) return;
  if (rest.length === 0) held[key] = set(held[key]);
  else {
    held[key] ??= {};
    setAt(held[key], rest, set);
  }
};
const leavesOf = (value: unknown, path: readonly string[] = []): string[][] =>
  isJson(value) ? Object.entries(value).flatMap(([key, each]) => leavesOf(each, [...path, key])) : [[...path]];
const otherwise = (value: unknown): unknown => {
  if (typeof value === "number") return value + 1;
  return typeof value === "boolean" ? !value : "By hand";
};

interface Hands {
  /** Each field we send, changed, and each we expect empty, filled: by the provider's own name. */
  readonly settings: readonly Hand[];
  /** Each part of a prompt, and each question and rule of the results, taken out, changed or added. */
  readonly others: readonly Hand[];
}
export function handsOn(made: World, neverOurs: readonly string[], asks: ReadonlySet<string>): Hands {
  const { agent, liveOf } = made;
  const body = () => liveOf(agent());
  const settings = leavesOf(body().agent_config).filter(([first]) => first !== "agent_name");
  const prompts = Object.entries(body().composition_by_language).flatMap(([language, blocks]) =>
    blocks.flatMap((_block, index) => [
      {
        what: `the ${language} prompt's part ${String(index)} written again`,
        does: () => void body().composition_by_language[language]?.splice(index, 1, { type: "text", text: "By hand" }),
      },
      {
        what: `the ${language} prompt's part ${String(index)} taken out`,
        does: () => void body().composition_by_language[language]?.splice(index, 1),
      },
    ]),
  );
  const category = (name: string) => agent().categories.find((each) => each.name === name);
  const results = agent().categories.flatMap(({ name, questions, rules }): Hand[] => [
    {
      what: `${name}: taken out`,
      does: () => void (agent().categories = agent().categories.filter((c) => c.name !== name)),
    },
    {
      what: `${name}: read by another model`,
      does: () => void Object.assign(category(name) ?? {}, { model: "theirs" }),
    },
    {
      what: `${name}: there twice, the second asked another way`,
      does: () => {
        const again = questions.map((each) => ({ ...each, id: `other-${each.name}`, question: "By hand?" }));
        agent().categories.push({ id: `other-${name}`, name, model: "theirs", rules, questions: again });
      },
    },
    {
      what: `${name}: one more question`,
      isBeside: true,
      does: () => void category(name)?.questions.push({ id: `more-${name}`, name: "more", question: "By hand?" }),
    },
    ...["min_duration_s", "skip_voicemail", "parent_disposition_id", ...Object.keys(rules)].map((rule) => ({
      what: `${name}: ${rule} set`,
      does: () => {
        setAt(category(name), ["rules", rule], () => (rule === "skip_voicemail" ? true : 60));
      },
    })),
    ...questions.flatMap((question): Hand[] => {
      const held = () => category(name)?.questions.find((each) => each.name === question.name);
      const isBeside = !asks.has(`${name}/${question.name}`);
      return [
        {
          what: `${name}: ${question.name} taken out`,
          does: () => {
            setAt(category(name), ["questions"], (all) =>
              (all as { name: string }[]).filter((q) => q.name !== question.name),
            );
          },
        },
        {
          what: `${name}: ${question.name} asked another way`,
          does: () => void Object.assign(held() ?? {}, { question: "By hand?" }),
        },
        {
          what: `${name}: ${question.name} there twice`,
          does: () => void category(name)?.questions.push({ ...question, id: `copy-${question.name}` }),
        },
        ...(["after", "before"] as const).map((place) => ({
          what: `${name}: ${question.name} there twice, one asked another way ${place} ours`,
          does: () => {
            const theirs = { ...question, id: `theirs-${question.name}`, question: "By hand?" };
            const all = category(name)?.questions;
            if (place === "after") all?.push(theirs);
            else all?.unshift(theirs);
          },
        })),
        ...(!Array.isArray(question.objective_options)
          ? []
          : [
              {
                what: `${name}: an option of ${question.name} taken out`,
                does: () => {
                  setAt(held(), ["objective_options"], (all) => (all as unknown[]).slice(1));
                },
              },
              {
                what: `${name}: an option of ${question.name} changed`,
                does: () => {
                  setAt(held(), ["objective_options"], (all) => [
                    { value: "by_hand", condition: "By hand" },
                    ...(all as unknown[]).slice(1),
                  ]);
                },
              },
            ]),
      ].map((hand) => ({ ...hand, isBeside }));
    }),
  ]);
  return {
    settings: [
      ...settings.map((path) => ({
        what: path.join("."),
        does: () => {
          setAt(body().agent_config, path, otherwise);
        },
      })),
      ...neverOurs
        .filter((path) => path !== "webhook_url")
        .map((path) => ({
          what: path,
          does: () => {
            setAt(body().agent_config, path.split("."), () => ({ theirs: "By hand" }));
          },
        })),
    ],
    others: [
      {
        what: "a prompt in a third language",
        does: () => void (body().composition_by_language.ta = [{ type: "text", text: "By hand" }]),
      },
      ...prompts,
      ...results.map((hand) => ({ ...hand, isOfResults: true })),
    ],
  };
}
