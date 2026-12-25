// A provider that holds agents, made up: what it has is looked at, and any call to it may be made to fail, before it did
// what was asked or after.

import type { AgentSpec } from "../../../src/policy/call-agents.ts";
import type { AgentKeeper, Answered } from "../../../src/providers/calling/agents.ts";

type Fails = "unreachable" | "lost" | "refused" | "busy";
export interface HeldAgent {
  readonly kind: string;
  /** What calls go by now, and what each version saved holds. */
  live: string;
  readonly versions: Map<string, string>;
  /** What its calls are read for, by name. */
  readonly results: Map<string, string>;
}

const textOf = (spec: AgentSpec): string => JSON.stringify([spec.words, spec.opening, spec.model, spec.voice]);
const resultsOf = ({ finds }: AgentSpec) => new Map(finds.map((find) => [find.key, JSON.stringify(find)]));
export const heldAs = (spec: AgentSpec) => ({ words: textOf(spec), results: resultsOf(spec) });

export function madeUpAgents() {
  const agents = new Map<string, HeldAgent>();
  const asked: string[] = [];
  let made = 0;
  const line = { agents, asked, fails: (_step: string): Fails | null => null };
  /** `lost` does what was asked, and its answer never comes. */
  const answer = <Value>(step: string, act: () => Value | null): Promise<Answered<Value>> => {
    asked.push(step);
    const fails = line.fails(step);
    if (fails === "refused") return Promise.resolve({ state: "refused", code: "400" });
    if (fails === "unreachable" || fails === "busy") return Promise.resolve({ state: fails });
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
    remove: (id) => tell("remove", () => (agents.delete(id) ? true : null)),
  };
  return Object.assign(line, { keeper });
}
