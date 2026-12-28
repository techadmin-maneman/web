// Somebody due a call of a kind whose agent is ready, and a provider that keeps all it was given, for the tests of what a
// call is told and of what it brings back. Everyone and everything in it is made up.

import { env } from "cloudflare:workers";
import { serveCalls } from "../../../src/domain/calls/placing-calls.ts";
import { callStep } from "../../../src/domain/flows/step-kinds.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import type { CallKindShape } from "../../../src/policy/call-kinds.ts";
import { PROMOTION_TIMES } from "../../../src/policy/promotion-times.ts";
import type { CallingProvider, CallToPlace, EndedCall } from "../../../src/providers/calling/index.ts";
import { approve } from "./made-up-agents.ts";
import { after, FLOW, limits, run, someoneToCall, SOURCE } from "./someone-to-call.ts";

export const KIND = "service_due";
const PROVIDER = "sparrow";

export interface Ringing {
  /** Every call the provider was asked for. */
  readonly asked: CallToPlace[];
  /** Whether anybody places calls, whether the kind has an agent, and whether the provider takes our key. */
  isOn: boolean;
  isReady: boolean;
  isKeyTaken: boolean;
  /** Whether the provider refuses the call itself, and the only numbers that may be called, null where any may. */
  isRefused: boolean;
  allowlist: readonly string[] | null;
  /** Done as a call is asked for, before it is answered. */
  meanwhile: () => Promise<unknown>;
  /** What the last call asked for came to, read in the next minutes. */
  readonly ends: (ended: Partial<EndedCall>) => void;
  /** One minute's work, so many minutes after the first, on a database that may be told apart. */
  readonly minute: (at: number, db?: D1Database) => Promise<unknown>;
}

/** The next approved version of the kind, which its agent carries. */
export async function kindSays(changes: Partial<CallKindShape>): Promise<void> {
  await approve(KIND, changes);
  await run(
    `INSERT INTO call_agents (kind_id, provider, agent_id, live_version, kind_version)
     SELECT ?1, ?2, 'an-agent', 'live', MAX(version) FROM call_kind_versions WHERE kind_id = ?1 AND approved_at IS NOT NULL
     ON CONFLICT DO UPDATE SET kind_version = excluded.kind_version`,
    KIND,
    PROVIDER,
  );
}

/** Someone in a flow whose first step is a call of the kind, its script and tries as given. */
export async function aCallOfAKind(
  changes: Partial<CallKindShape>,
  step: { readonly script?: { readonly en: string; readonly hi: string }; readonly tries?: number } = {},
): Promise<Ringing> {
  await someoneToCall();
  await kindSays(changes);
  const [first, ...rest] = FLOW.steps;
  const steps = [{ ...first, ...step, call_kind: KIND }, ...rest];
  await run("UPDATE flow_versions SET definition = ?1 WHERE flow_id = 'credits'", JSON.stringify({ ...FLOW, steps }));
  const held = new Map<string, EndedCall>();
  const asked: CallToPlace[] = [];
  const provider: CallingProvider = {
    name: PROVIDER,
    kindsReady: () => Promise.resolve(line.isReady ? [KIND] : []),
    hearsStop: () => Promise.resolve({ state: "yes" }),
    place: async (call) => {
      if (!line.isKeyTaken) return { state: "key_refused" };
      asked.push(call);
      if (line.isRefused) return { state: "refused", code: "400" };
      await line.meanwhile();
      const carried = "SELECT kind_version FROM call_agents WHERE kind_id = ?1";
      const kindVersion = await env.DB.prepare(carried).bind(KIND).first<number>("kind_version");
      return { state: "placed", id: `sparrow/${call.reference}`, kindVersion };
    },
    placeTry: () => Promise.reject(new Error("no try is rung here")),
    find: () => Promise.resolve([]),
    heard: () => Promise.resolve({ calls: [], unread: 0, hasMore: false }),
    stop: () => Promise.resolve(false),
    read: (id) => Promise.resolve(held.get(id) ?? { state: "under_way" }),
    newsOf: () => null,
  };
  const line: Ringing = {
    asked,
    isOn: true,
    isReady: true,
    isKeyTaken: true,
    isRefused: false,
    allowlist: null,
    meanwhile: () => Promise.resolve(),
    ends: (ended) => {
      const reference = asked.at(-1)?.reference ?? "";
      const nothing = { note: null, answers: {}, scored: { lines: {}, broken: [] } };
      const transcript = [{ who: "person" as const, said: "Hello" }];
      held.set(`sparrow/${reference}`, {
        ...{ state: "ended", reference, result: "done", seconds: 40, transcript, spoke: "them", ...nothing },
        ...ended,
      });
    },
    minute: (at, db = env.DB) => {
      const [now, log] = [after(at), createLogger()];
      const pass = {
        db,
        now,
        log,
        hours: 18,
        valueOf: () => null,
        promotionTimes: PROMOTION_TIMES,
        kinds: { call: callStep },
      };
      const by = line.isOn ? provider : null;
      const settings = line.allowlist === null ? null : { allowlist: line.allowlist };
      const calling = { provider: by, settings, requestId: "calls", limits, budget: createCallBudget(40) };
      return serveCalls(db, () => Promise.resolve(pass), [SOURCE], calling);
    },
  };
  return line;
}

/** The database, with something done just before the first statement that reads `named` is made. */
export function onceItReads(named: string, act: () => Promise<unknown>): D1Database {
  let isDone = false;
  const prepare = env.DB.prepare.bind(env.DB);
  const wrap = (statement: D1PreparedStatement): D1PreparedStatement =>
    new Proxy(statement, {
      get: (own, key) => {
        if (key === "bind") return (...values: unknown[]) => wrap(own.bind(...values));
        if (key !== "all" && key !== "first") return Reflect.get(own, key) as unknown;
        return async (...given: [string]) => {
          if (!isDone) {
            isDone = true;
            await act();
          }
          return own[key](...given);
        };
      },
    });
  return {
    prepare: (sql: string) => (sql.includes(named) ? wrap(prepare(sql)) : prepare(sql)),
    batch: env.DB.batch.bind(env.DB),
  } as D1Database;
}
