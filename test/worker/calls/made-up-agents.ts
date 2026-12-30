// A provider that holds agents, made up: what it has is looked at, and any call to it may be made to fail, before it did
// what was asked or after.

import { env } from "cloudflare:workers";
import { AGENT_WORDS_AT_MOST, type AgentSpec, type ReadFor } from "../../../src/policy/call-agents.ts";
import type { AgentKeeper, Answered, LineNumber } from "../../../src/providers/calling/agents.ts";
import { NOW } from "../basics.ts";

const WRITTEN = {
  opening_en: "Hello {{1}}",
  opening_hi: "नमस्ते {{1}}",
  brief: "Ask how it is.",
  voice: "asha",
  library: [],
};
/**
 * Approves a kind's next version: written out, with these changes. The answer that says a call worked is a column of its own, and
 * so is that one that books a demo moves visits too.
 */
export const approve = (kind: string, changes: Readonly<Record<string, unknown>> = {}, at = NOW) => {
  const { worked, ...rest } = changes;
  const isBoth = rest.books === "both";
  const shape = { ...rest, ...(isBoth && { books: "demo" }) };
  return env.DB.prepare(
    `INSERT INTO call_kind_versions (id, kind_id, version, shape, revision, set_at, approved_by, approved_at, worked, moves_too)
     SELECT ?2, kind_id, version + 1, json_patch(shape, ?3), ?2, ?4, 'neha', ?4, IIF(?5 = 'as it was', worked, NULLIF(?5, 'null')), ?6
     FROM call_kind_versions WHERE kind_id = ?1 ORDER BY version DESC LIMIT 1`,
  )
    .bind(
      ...[kind, crypto.randomUUID(), JSON.stringify({ ...WRITTEN, ...shape }), at.toISOString()],
      ...[worked === undefined ? "as it was" : JSON.stringify(worked), isBoth ? 1 : 0],
    )
    .run();
};

/** What a kind is approved with to be too long for a call: a library file that is, as its brief has a limit. */
export const TOO_LONG = { library: ["too-long"] };
/** That file, in the library since long before. */
export const aFileTooLong = async (): Promise<void> => {
  const at = "2026-01-05T06:00:00.000Z";
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO library_items (id, name, name_key, role, revision, added_by, added_at, checked_at)
       VALUES ('too-long', 'Every question', 'every question', 'knowledge', 'r', 'neha', ?1, ?1)`,
    ).bind(at),
    env.DB.prepare(
      `INSERT INTO library_versions (id, item_id, version, role, text, text_hash, set_at)
       VALUES ('too-long-1', 'too-long', 1, 'knowledge', ?2, 'too-long', ?1)`,
    ).bind(at, "a".repeat(AGENT_WORDS_AT_MOST)),
  ]);
};

type Fails = "unreachable" | "lost" | "refused" | "busy" | "key_refused";
export interface HeldAgent {
  readonly kind: string;
  /** What calls go by now, and what each version saved holds. */
  live: string;
  readonly versions: Map<string, string>;
  /** What its calls are read for, by name. */
  readonly results: Map<string, string>;
}

const textOf = ({ words, opening, model, voice, toUs }: AgentSpec): string =>
  JSON.stringify([words, opening, model, voice, ...(toUs === undefined ? [] : [toUs.care_number])]);
/** By name, as each question has one of its own for each way it is asked. */
const resultsOf = ({ finds }: ReadFor) => new Map(finds.map((find) => [JSON.stringify(find), find.key]));
export const heldAs = (spec: AgentSpec) => ({ words: textOf(spec), results: resultsOf(spec) });

export function madeUpAgents() {
  const agents = new Map<string, HeldAgent>();
  const asked: string[] = [];
  let made = 0;
  /** The numbers on the account, by their own IDs, and the agents on it that are not ours. */
  const numbers = new Map<string, LineNumber>();
  const others = new Set<string>();
  const answeredBy = (id: string, agent: string | null): true | null => {
    const held = numbers.get(id);
    if (held === undefined) return null;
    numbers.set(id, { ...held, agent });
    return true;
  };
  const line = { agents, numbers, others, asked, fails: (_step: string): Fails | null => null };
  /** `lost` does what was asked, and its answer never comes. */
  const answer = <Value>(step: string, act: () => Value | null): Promise<Answered<Value>> => {
    asked.push(step);
    const fails = line.fails(step);
    if (fails === "refused") return Promise.resolve({ state: "refused", code: "400" });
    if (fails === "unreachable" || fails === "busy" || fails === "key_refused")
      return Promise.resolve({ state: fails });
    const value = act();
    if (fails === "lost") return Promise.resolve({ state: "unreachable" });
    return Promise.resolve(value === null ? { state: "gone" } : { state: "done", value });
  };
  const done = (act: () => unknown) => () => (act(), true as const);
  const tell = async (step: string, act: () => true | null): Promise<Answered<null>> => {
    const answered = await answer(step, act);
    return answered.state === "done" ? { state: "done", value: null } : answered;
  };
  const keeper: AgentKeeper = {
    name: "sparrow",
    carries: (spec) => JSON.stringify([textOf(spec), [...resultsOf(spec)]]),
    asks: (version) => [...resultsOf(version).keys()],
    list: () => answer("list", () => [...agents].map(([id, { kind }]) => ({ id, kind }))),
    make: (spec) =>
      answer("make", () => {
        const id = `agent-${String((made += 1))}`;
        agents.set(id, { kind: spec.kind, live: textOf(spec), versions: new Map(), results: new Map() });
        return id;
      }),
    save: (id, spec) =>
      answer("save", () => {
        const agent = agents.get(id);
        if (agent === undefined) return null;
        const version = `${id}.v${String((made += 1))}`;
        agent.versions.set(version, textOf(spec));
        return version;
      }),
    goLive: (id, version) =>
      tell("live", () => {
        const agent = agents.get(id);
        const words = agent?.versions.get(version);
        if (agent === undefined || words === undefined) return null;
        agent.live = words;
        return true;
      }),
    resultChanges: (id, spec) =>
      answer("results", () => {
        const agent = agents.get(id);
        if (agent === undefined) return null;
        const { results } = agent;
        const wanted = resultsOf(spec);
        return [
          ...[...wanted]
            .filter(([name, held]) => results.get(name) !== held)
            .map(([name, held]) => ({
              name,
              after: false,
              run: () =>
                tell(
                  "result",
                  done(() => results.set(name, held)),
                ),
            })),
          ...[...results.keys()]
            .filter((name) => !wanted.has(name))
            .map((name) => ({
              name,
              after: true,
              run: () =>
                tell(
                  "drop",
                  done(() => results.delete(name)),
                ),
            })),
        ];
      }),
    edited: (id, spec) =>
      answer("read", () => {
        const agent = agents.get(id);
        if (agent === undefined) return null;
        return agent.live === textOf(spec) ? [] : [{ part: "words", now: agent.live }];
      }),
    tellNobody: (id) => tell("quiet", () => (agents.has(id) ? true : null)),
    remove: (id) => tell("remove", () => (agents.delete(id) ? true : null)),
    numbers: () => answer("numbers", () => [...numbers.values()]),
    isSame: (one, other) => one === other,
    link: (agent, { id }) => tell("link", () => answeredBy(id, agent)),
    unlink: ({ id }) => tell("unlink", () => answeredBy(id, null)),
    isThere: (id) => tell("there", () => (agents.has(id) || others.has(id) ? true : null)),
  };
  return Object.assign(line, { keeper });
}
