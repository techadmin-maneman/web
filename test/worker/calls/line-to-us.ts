// A calling provider whose calls are all made to us, for the tests of what becomes of them: each is as its record says
// once it is over, and the list has those it is given.

import { env } from "cloudflare:workers";
import { ASKED_FOR_PERSON } from "../../../src/domain/calls/call-tasks.ts";
import { heardOf, lookForCalls } from "../../../src/domain/calls/calls-heard.ts";
import { settleCalls } from "../../../src/domain/calls/settling-calls.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import type {
  CallHeard,
  CallingProvider,
  CallNow,
  EndedCall,
  ToldUs,
  Turn,
} from "../../../src/providers/calling/index.ts";
import { createStubCalling } from "../../../src/providers/calling/stub.ts";
import { after } from "./someone-to-call.ts";

/** A number of ours, as a forward shows it. */
export const OURS = "+919810000099";

const said = (...lines: string[]): Turn[] =>
  lines.map((line, at) => ({ who: at % 2 === 0 ? "assistant" : "person", said: line }));
/** A talk in which they ask something, and one in which they give a name. */
export const TALK = said("Hello, this is Asha.", "I want to know how a patch is fitted");
export const named = (name: string) => said("Hello, this is Asha. May I have your name?", `My name is ${name}`);
export const SILENT = said("Hello, this is Asha.");

/** Care's open tasks for who asked for a person, as the board reads them. */
export const askedForPerson = async () =>
  (
    await env.DB.prepare(ASKED_FOR_PERSON)
      .bind(after(-60 * 24 * 60).toISOString(), 4)
      .all<{ readonly person_id: string; readonly due_by: string; readonly since: string }>()
  ).results;

type Over = Partial<Omit<EndedCall, "toldUs" | "heardFrom">> & {
  readonly from?: string | null;
  readonly passed?: "taken" | "missed" | null;
  /** When the provider says it began. */
  readonly at?: Date | null;
  readonly told?: Partial<ToldUs>;
};
/** The provider's record of a call that is over. */
export const over = ({ from = null, passed = null, at = null, told = {}, ...more }: Over): EndedCall => ({
  ...{ state: "ended", reference: null, result: "done", seconds: 40, transcript: TALK, note: "Asked how it is fitted" },
  ...{ answers: {}, spoke: "them", scored: { lines: {}, broken: [] } },
  heardFrom: { mobileE164: from, passed, at },
  toldUs: { problem: false, day: null, time: null, number: null, ...told },
  ...more,
});

export function lineToUs() {
  const calls = new Map<string, CallNow>();
  const world = {
    calls,
    listed: [] as CallHeard[],
    /** The provider does not say what it lists. */
    isListDown: false,
    /** Done as a call is read, before its answer comes. */
    asRead: () => Promise.resolve(),
    reads: 0,
  };
  const provider: CallingProvider = {
    ...createStubCalling(),
    name: "bolna",
    read: async (id) => {
      world.reads += 1;
      await world.asRead();
      return calls.get(id) ?? { state: "unread" };
    },
    heard: ({ from, to, page }) => {
      const all = world.listed.filter(({ at }) => at >= from && at <= to);
      const calls = all.slice((page - 1) * 50, page * 50);
      return Promise.resolve(world.isListDown ? null : { calls, unread: 0, hasMore: all.length > page * 50 });
    },
  };
  const common = (at: number, asks = 40) => ({
    ...{ db: env.DB, provider, now: after(at), budget: createCallBudget(asks), log: createLogger() },
    isOurs: (number: string) => number === OURS,
  });
  return Object.assign(world, {
    provider,
    /** A call the provider's list had, with its number where that is shown. */
    rings: (id: string, mobileE164: string | null, at = 0) =>
      heardOf(env.DB, {
        ...{ provider: "bolna", id, mobileE164 },
        ...{ at: after(at), heardAt: after(at), askAt: after(at) },
      }).run(),
    /** `asks`: how many of the minute's are left. */
    looks: (at: number, asks?: number) => lookForCalls(common(at, asks)),
    settles: (at: number, asked: CallingProvider | null = provider, db = env.DB) =>
      settleCalls({
        ...{ ...common(at), db, provider: asked, requestId: "to-us", opens: 570 },
        isTest: () => false,
      }),
  });
}
