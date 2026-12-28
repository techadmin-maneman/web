// A kind approved and changed, one of the team with a phone, and a provider that rings by any version, for the tests of
// the tries asked for on the console. Everybody and every word is made up.

import { env } from "cloudflare:workers";
import { callKind, newestOf } from "../../../src/domain/calls/call-kinds.ts";
import { followTries } from "../../../src/domain/calls/ending-tries.ts";
import { keepAgents } from "../../../src/domain/calls/keeping-agents.ts";
import { tryKind } from "../../../src/domain/calls/placing-tries.ts";
import {
  approveCallKind,
  changeCallKind,
  discardCallKind,
  type KindGiven,
} from "../../../src/domain/calls/call-kind-changes.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import type {
  CallToPlace,
  CallingProvider,
  CallNow,
  EndedCall,
  PlacedTry,
} from "../../../src/providers/calling/index.ts";
import { NOW } from "../basics.ts";
import { approve, madeUpAgents } from "./made-up-agents.ts";

export const DEMO = "demo_booking";
export const NEHA = "neha.kapoor@maneman.test";
export const ARJUN = "arjun.rao@maneman.test";
export const MOBILE = "+919810004417";
const by = (minutes: number, id = NEHA) =>
  ({ actor: { kind: "staff", id }, requestId: "made-up", now: new Date(NOW.getTime() + minutes * 60_000) }) as const;
export const LINES = ["asked", "facts"].map((key) => ({ key, question: `Was it ${key}?`, yes_when: `It ${key}` }));

export async function staffed(email: string, mobile: string | null): Promise<void> {
  await env.DB.prepare("INSERT INTO staff (email, active, added_by, added_at, mobile_e164) VALUES (?1, 1, 'o', ?2, ?3)")
    .bind(email, NOW.toISOString(), mobile)
    .run();
}
export const kindNow = async () => {
  const kind = await callKind(env.DB, DEMO);
  if (kind === null) throw new Error("no such kind");
  return kind;
};
const move = async () => ({ id: DEMO, team: "growth" as const, revision: newestOf(await kindNow()).revision });

/** The database, with something done once an approval has read all it goes by, just before it is written. */
export function beforeItIsApproved(act: () => Promise<unknown>): D1Database {
  let isWritten = false;
  return {
    prepare: (sql: string) => {
      isWritten ||= sql.includes("SET approved_by");
      return env.DB.prepare(sql);
    },
    batch: async (statements: D1PreparedStatement[]) => {
      if (isWritten) await act();
      return env.DB.batch(statements);
    },
  } as D1Database;
}

export async function aKindToTry() {
  await staffed(NEHA, MOBILE);
  const words = {
    opening_en: "Hello {{1}}.",
    opening_hi: "नमस्ते {{1}}।",
    brief: "Ask one thing.",
    voice: "asha" as const,
  };
  await approve(DEMO, { ...words, scorecard: LINES, never: ["Say a price"], told: ["first_name", "area_served"] });
  // The draft it came with is behind the one approved now.
  await env.DB.prepare("DELETE FROM call_kind_versions WHERE kind_id = ?1 AND approved_at IS NULL").bind(DEMO).run();
  const line = madeUpAgents();
  const keeping = (minutes: number) => ({
    ...{ db: env.DB, keeper: line.keeper, budget: createCallBudget(60), log: createLogger() },
    now: new Date(NOW.getTime() + minutes * 60_000),
  });
  await keepAgents(keeping(0));
  const rung: Omit<CallToPlace, "kind">[] = [];
  /** What the provider says of each call, by its ID; one it says nothing of is under way. */
  const said = new Map<string, CallNow>();
  const world = {
    line,
    rung,
    said,
    isOn: true,
    times: { opens: 0, closes: 24 * 60 },
    allowlist: [] as readonly string[],
    /** The time once a try has waited; null for the one it was asked at. */
    clock: null as Date | null,
    /** What happens while a try waits for another. */
    waits: () => Promise.resolve() as Promise<unknown>,
    answers: (): PlacedTry => ({ state: "placed", id: `call-${String(rung.length)}` }),
    found: (): readonly string[] | null => [],
    /** What the provider was asked, apart from the ring. */
    looked: [] as string[],
    ends: (id: string, ended: Partial<EndedCall> = {}) => {
      said.set(id, {
        ...{ state: "ended", reference: null, result: "done", seconds: 60, note: "They agreed.", answers: {} },
        transcript: [{ who: "person", said: "Hello" }],
        scored: { lines: { asked: "yes", facts: "yes" }, broken: [] },
        ...ended,
      });
    },
    get provider() {
      return provider;
    },
    /** One rung with a caller, `minutes` after the start. */
    ring: async (id: string, minutes = 0, asked: object = {}) =>
      tryKind(
        {
          ...{ ...keeping(minutes), provider: world.isOn ? provider : null, keeper: world.isOn ? line.keeper : null },
          ...{
            settings: { allowlist: world.allowlist },
            times: world.times,
            pause: async () => {
              await world.waits();
            },
            clock: () => world.clock ?? by(minutes).now,
          },
        },
        { ...(await asks()), id, ...asked },
        by(minutes),
      ),
    minute: (minutes: number, budget = 60) =>
      followTries({ ...keeping(minutes), provider: world.isOn ? provider : null, budget: createCallBudget(budget) }),
    change: async (given: KindGiven, minutes = 0) => changeCallKind(env.DB, { ...(await move()), given }, by(minutes)),
    approve: async (tries?: readonly string[], minutes = 0, id = NEHA, db = env.DB) =>
      approveCallKind(db, { ...(await move()), tries }, by(minutes, id)),
    discard: async (minutes: number) => discardCallKind(env.DB, await move(), by(minutes)),
    /** What the job that keeps the agents does, with the kind held as it does. */
    sync: (minutes: number) => keepAgents(keeping(minutes)),
    row: (id: string) => env.DB.prepare("SELECT * FROM call_tries WHERE id = ?1").bind(id).first(),
  };
  const asks = async () => {
    const { id: kind, ...rest } = await move();
    return { ...rest, kind, caller: "demo_booking_1", to: NEHA, language: "hi" as const };
  };
  const provider: CallingProvider = {
    name: "sparrow",
    kindsReady: () => Promise.resolve([DEMO]),
    hearsStop: () => Promise.resolve({ state: "yes" }),
    place: () => Promise.reject(new Error("no client is rung here")),
    placeTry: (call) => {
      rung.push(call);
      return Promise.resolve(world.answers());
    },
    heard: () => Promise.resolve({ calls: [], unread: 0, hasMore: false }),
    find: ({ reference }) => {
      world.looked.push(`find ${reference}`);
      return Promise.resolve(world.found());
    },
    stop: () => Promise.resolve(false),
    read: (id) => {
      world.looked.push(`read ${id}`);
      return Promise.resolve(said.get(id) ?? { state: "under_way" });
    },
    newsOf: () => null,
  };
  return { ...world, provider, world };
}
