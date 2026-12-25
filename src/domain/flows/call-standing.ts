// What a flow's call says now, the words that wait after those, and the ones it said before: its words are kept a
// version at a time (./call-wordings.ts), and a call is placed with the ones its flow holds, so where they stand is read
// from both.

import type { Rows } from "../../lib/rows.ts";
import { storedJson } from "../../lib/stored-json.ts";
import { callWordsOf, sameCallWords, type CallStep } from "../../policy/flow-words.ts";
import { FlowDefinition, type CallWords } from "../../policy/flows.ts";
import type { Did } from "../messages/wordings.ts";
import { allCallWordings, type CallAt, type CallWording } from "./call-wordings.ts";
import { kindsNow } from "./kinds-now.ts";

export interface InFlow {
  /** The draft as it is stored, or the version in force where there is none. */
  readonly text: string;
  readonly version: number;
  /** When that one was published; null for a draft. */
  readonly liveAt: string | null;
  readonly newest: FlowDefinition;
  /** The version in force and its number; null and 0 before the first publish of a flow ops made. */
  readonly liveVersion: number;
  readonly live: FlowDefinition | null;
}

/** The flow as its next version begins; null where there is none, or a version of it cannot be read. */
export async function inFlow(db: D1Database, flow: string): Promise<InFlow | null> {
  // By what each is and not by its number: a release may bring a version over a draft.
  const { results } = await db
    .prepare(
      `SELECT version, definition, live_at FROM flow_versions v WHERE v.flow_id = ?1 AND (v.live_at IS NULL OR
         v.version = (SELECT MAX(l.version) FROM flow_versions l WHERE l.flow_id = ?1 AND l.live_at IS NOT NULL))`,
    )
    .bind(flow)
    .all<Pick<Rows["flow_versions"], "version" | "definition" | "live_at">>();
  const live = results.find((row) => row.live_at !== null);
  const newest = results.find((row) => row.live_at === null) ?? live;
  if (newest === undefined) return null;
  const read = (text: string) => storedJson(FlowDefinition, text, "flow_versions.definition");
  try {
    return {
      text: newest.definition,
      version: newest.version,
      liveAt: newest.live_at,
      newest: read(newest.definition),
      liveVersion: live?.version ?? 0,
      live: live === undefined ? null : read(live.definition),
    };
  } catch {
    return null;
  }
}

export const callIn = (flow: FlowDefinition | null | undefined, id: string): CallStep | undefined =>
  flow?.steps.find((step): step is CallStep => step.kind === "call" && step.id === id);

/** What a call said in each version of its flow that went live, the newest first. */
export async function callHeard(db: D1Database, { flow, step }: CallAt): Promise<readonly CallStep[]> {
  const { results } = await db
    .prepare(
      `SELECT s.value AS step FROM flow_versions v, json_each(v.definition, '$.steps') s
       WHERE v.flow_id = ?1 AND v.live_at IS NOT NULL AND s.value ->> '$.id' = ?2 AND s.value ->> '$.kind' = 'call'
       ORDER BY v.version DESC`,
    )
    .bind(flow, step)
    .all<{ step: string }>();
  return results.map((row) => JSON.parse(row.step) as CallStep);
}

/** Words a flow holds, with who approved them; nobody and no revision for ones that came with the flow. */
interface Held {
  readonly words: CallWords;
  readonly approved: Did | null;
  readonly revision: string | null;
}

export interface CallStanding {
  /** What clients hear now; null where the version in force has no such call. */
  readonly going: Held | null;
  /**
   * The words after those: `isDraft` until they are approved, then waiting for the flow to be published. Null where
   * nothing waits.
   */
  readonly next: (Held & { readonly set: Did | null; readonly isDraft: boolean }) | null;
  /**
   * What discarding `next` leaves (`discardCallWords`, ./call-words-in-flow.ts): approved words that wait to be
   * published, or those heard now. Null where there is nothing to discard, or no approved words to leave.
   */
  readonly leaves: "waiting" | "heard" | null;
  /** The words in force, then the others clients heard or that were approved before them; none before the call is. */
  readonly past: readonly CallWording[];
  /** Every answer the call has had, by its key, as it last was: a branch may read one, so no other answer takes it. */
  readonly usedAsks: readonly CallWords["asks"][number][];
  /** The newest words as they stand, which a change names; null where there are none. */
  readonly revision: string | null;
}

/** Approved words by what they say; the newest of two that say the same. */
const wordingOf = (approved: readonly CallWording[], words: CallWords): CallWording | undefined =>
  approved.findLast((each) => sameCallWords(each.words, words));

/**
 * Those in force, then each approved before them, newest first, so that going back again goes further back; then each
 * after them that clients heard, as where the flow went back from them. None where nobody approved the ones in force.
 */
export function pastFrom(
  approved: readonly CallWording[],
  live: CallWords,
  heard: readonly CallWords[],
): readonly CallWording[] {
  const inForce = wordingOf(approved, live);
  if (inForce === undefined) return [];
  const newestFirst = approved.toReversed();
  const before = newestFirst.filter(({ version }) => version < inForce.version);
  const left = newestFirst.filter(
    ({ version, words }) => version > inForce.version && heard.some((said) => sameCallWords(said, words)),
  );
  return [inForce, ...before, ...left];
}

/**
 * What a call says once new words not approved yet go: what its draft does, or, where that has its kind from them, the
 * words approved before with what the draft says beside it. Null where the draft stays as it is.
 */
export function wordsBeneath(
  approved: readonly CallWording[],
  { live, drafted }: { readonly live: CallWords | undefined; readonly drafted: CallWords | undefined },
): CallWords | null {
  const known = [...(live === undefined ? [] : [live]), ...approved.toReversed().map(({ words }) => words)];
  if (drafted === undefined || known.some((words) => sameCallWords(words, drafted))) return null;
  const { call_kind: _, ...said } = callWordsOf(drafted);
  const isSaid = (words: CallWords) => sameCallWords({ ...words, call_kind: "any" }, { ...said, call_kind: "any" });
  return known.find(isSaid) ?? approved.at(-1)?.words ?? null;
}

export async function callStanding(db: D1Database, at: CallAt): Promise<CallStanding> {
  const [wordings, flow, heard, kinds] = await Promise.all([
    allCallWordings(db, at),
    inFlow(db, at.flow),
    callHeard(db, at),
    kindsNow(db),
  ]);
  // What one of a kind finds out is what the kind does now.
  const inFull = <Words extends CallWords>(words: Words): Words => ({
    ...words,
    asks: [...(kinds.get(words.call_kind ?? "") ?? words.asks)],
  });
  const read = standingFrom({ wordings, flow, heard }, at);
  const full = <Kept extends { readonly words: CallWords }>(kept: Kept): Kept => ({
    ...kept,
    words: inFull(kept.words),
  });
  const { going, next, past } = read;
  return {
    ...read,
    going: going === null ? null : full(going),
    next: next === null ? null : full(next),
    past: past.map(full),
  };
}

interface Read {
  readonly wordings: readonly CallWording[];
  readonly flow: InFlow | null;
  readonly heard: readonly CallStep[];
}
function standingFrom({ wordings, flow, heard }: Read, at: CallAt): CallStanding {
  const approved = wordings.filter((each) => each.approved !== null);
  const newest = wordings.at(-1) ?? null;
  const live = callIn(flow?.live, at.step);
  const drafted = callIn(flow?.newest, at.step);
  // The draft's own last: its branches stand beside those.
  const said = [
    ...heard.toReversed(),
    ...wordings.map(({ words }) => words),
    ...(drafted === undefined ? [] : [drafted]),
  ];
  const heldAs = (step: CallStep) => {
    const {
      words,
      approved: by,
      revision,
      set,
    } = wordingOf(approved, step) ?? {
      words: callWordsOf(step),
      approved: null,
      revision: null,
      set: null,
    };
    return { words, approved: by, revision, set };
  };
  const nextOf = (): CallStanding["next"] => {
    if (newest?.approved === null) return { ...newest, isDraft: true };
    if (drafted !== undefined) {
      return live !== undefined && sameCallWords(live, drafted) ? null : { ...heldAs(drafted), isDraft: false };
    }
    // Written before the flow has the step, which takes them as it comes.
    return live === undefined && newest !== null ? { ...newest, isDraft: false } : null;
  };
  const next = nextOf();
  const leavesOf = (): CallStanding["leaves"] => {
    if (next === null || approved.length === 0) return null;
    const stays = (next.isDraft ? wordsBeneath(approved, { live, drafted }) : null) ?? drafted;
    const isHeard = live !== undefined && (stays === undefined || sameCallWords(live, stays));
    if (next.isDraft) return isHeard ? "heard" : "waiting";
    return live === undefined ? null : "heard";
  };
  return {
    going: live === undefined ? null : heldAs(live),
    next,
    leaves: leavesOf(),
    past: live === undefined ? [] : pastFrom(approved, live, heard),
    usedAsks: [...new Map(said.flatMap(({ asks }) => asks.map((ask) => [ask.key, ask]))).values()],
    revision: newest?.revision ?? null,
  };
}
