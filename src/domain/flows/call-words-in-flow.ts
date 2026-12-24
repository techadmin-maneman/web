// A call's words approved, let go or taken back to those before, and the flow's draft with them in one write: a call is
// placed with the words its flow holds (docs/decisions/0441-calls-in-the-flows.md), so words approved are heard once the
// flow is published. A call the flow does not hold yet has its words alone changed.

import type { CallWordRefusal } from "../../policy/call-words.ts";
import { callWordsOf, sameCallWords } from "../../policy/flow-words.ts";
import { misreadIn, type CallWords, type FlowDefinition } from "../../policy/flows.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";
import { callHeard, callIn, inFlow, pastFrom, type InFlow } from "./call-standing.ts";
import {
  allCallWordings,
  callWordings,
  setCallWords,
  type CallAt,
  type CallWording,
  type CallWordsGiven,
} from "./call-wordings.ts";
import { markOf } from "./draft-state.ts";
import { draftWrites, type Only } from "./drafts.ts";

export type CallWordsMoved =
  /** `nothing` where there is none to approve, let go or go back to; `locked` where no one may change the flow. */
  | { readonly outcome: "done" | "conflict" | "nothing" | "language_missing" | "locked" }
  /** The flow could not hold them, as one that asks after an answer they no longer find out. */
  | { readonly outcome: "refused"; readonly problems: readonly string[] };

/** A change of a call's words, by the revision of the newest ones it was read at. */
type Move = CallAt & { readonly revision: string };

const saying = (definition: FlowDefinition, id: string, words: CallWords): FlowDefinition => ({
  ...definition,
  steps: definition.steps.map((step) =>
    step.kind === "call" && step.id === id ? { ...step, ...callWordsOf(words) } : step,
  ),
});

/** Two conditions as one. */
const both =
  (one: Only, other: Only): Only =>
  (from) => {
    const first = one(from);
    const second = other(from + first.binds.length);
    return { sql: `${first.sql} AND ${second.sql}`, binds: [...first.binds, ...second.binds] };
  };

/** That the flow stands as it was read: a publish since leaves the newest version's text, and gives it a time. */
const stillStands =
  ({ flow }: CallAt, { text, liveAt }: InFlow): Only =>
  (from) => ({
    sql: `EXISTS (SELECT 1 FROM flow_versions v WHERE v.flow_id = ?${String(from)}
            AND v.version = (SELECT MAX(n.version) FROM flow_versions n WHERE n.flow_id = ?${String(from)})
            AND v.definition = ?${String(from + 1)} AND COALESCE(v.live_at, '') = ?${String(from + 2)})`,
    binds: [flow, text, liveAt ?? ""],
  });

/** That the call's newest words are the ones of that revision, not written over since. */
const newestAre =
  ({ flow, step }: CallAt, revision: string): Only =>
  (from) => ({
    sql: `(SELECT w.revision FROM call_wordings w WHERE w.flow_id = ?${String(from)} AND w.step = ?${String(from + 1)}
           ORDER BY w.version DESC LIMIT 1) = ?${String(from + 2)}`,
    binds: [flow, step, revision],
  });

interface Put {
  readonly flow: InFlow;
  /** What the call is to say in the draft; null where the flow has no such call. */
  readonly words: CallWords | null;
  /** Whether the same batch approves them. */
  readonly isApproval: boolean;
  /** The words' own writes, each landing only while the flow stands as it was read. The first tells whether they did. */
  readonly first: readonly D1PreparedStatement[];
  /** What is true once those landed, which the draft's write waits on. */
  readonly then: Only;
}

async function put(db: D1Database, at: CallAt, given: Put, written: Written): Promise<CallWordsMoved> {
  const { flow, words, isApproval, then } = given;
  const step = callIn(flow.newest, at.step);
  let writes: readonly D1PreparedStatement[] = [];
  if (words !== null && step !== undefined && !sameCallWords(step, words)) {
    const definition = saying(flow.newest, at.step, words);
    // A branch these would break is told of here: publishing would refuse the whole flow, naming nothing.
    const before = new Set(misreadIn(flow.newest));
    const broken = misreadIn(definition).filter((problem) => !before.has(problem));
    if (broken.length > 0) return { outcome: "refused", problems: broken };
    const edit = {
      ...written,
      id: at.flow,
      based_on: await markOf(flow.text),
      definition,
      ...(isApproval ? { approves: { step: at.step, words } } : {}),
    };
    const made = await draftWrites(db, edit, then);
    if (made.kind === "refused") return { outcome: "refused", problems: made.problems };
    if (made.kind !== "writes") return { outcome: made.kind === "moved" ? "conflict" : "locked" };
    writes = made.writes;
  }
  const [landed] = await db.batch([...given.first, ...writes]);
  return { outcome: landed?.meta.changes === 1 ? "done" : "conflict" };
}

const subjectOf = ({ flow }: CallAt) => ({ kind: "call_words", id: flow });

/** Approves a call's new words, both languages at once, and has the flow's draft say them. */
export async function approveCallWords(db: D1Database, move: Move, written: Written): Promise<CallWordsMoved> {
  const [{ draft }, flow] = await Promise.all([callWordings(db, move), inFlow(db, move.flow)]);
  if (draft === null) return { outcome: "nothing" };
  if (draft.revision !== move.revision) return { outcome: "conflict" };
  if (draft.words.script.hi.trim() === "") return { outcome: "language_missing" };
  if (flow === null) return { outcome: "locked" };
  const next = crypto.randomUUID();
  const isApproved: Only = (from) => ({
    sql: `EXISTS (SELECT 1 FROM call_wordings WHERE revision = ?${String(from)})`,
    binds: [next],
  });
  const entry = opsEntry(written, "call_words.approve", subjectOf(move), { step: move.step, version: draft.version });
  const { sql, binds } = stillStands(move, flow)(5);
  const first = [
    db
      .prepare(
        `UPDATE call_wordings SET approved_by = ?1, approved_at = ?2, revision = ?3
         WHERE revision = ?4 AND approved_at IS NULL AND ${sql}`,
      )
      .bind(written.actor.id, written.now.toISOString(), next, move.revision, ...binds),
    auditStatementWhen(db, entry, written.now, isApproved(10)),
  ];
  return put(db, move, { flow, words: draft.words, isApproval: true, first, then: isApproved }, written);
}

interface Back extends Pick<Put, "flow" | "words"> {
  /** The words last approved, which are the newest once those not approved yet are gone. */
  readonly approved: CallWording;
  readonly action: "call_words.set" | "call_words.discard" | "call_words.back";
}

/** Has the flow's draft say `words`, those not approved yet let go: the entry is the first write, and tells of it. */
function putBack(db: D1Database, move: Move, given: Back, written: Written): Promise<CallWordsMoved> {
  const entry = opsEntry(written, given.action, subjectOf(move), { step: move.step });
  const still = stillStands(move, given.flow);
  const { sql, binds } = still(2);
  const first = [
    auditStatementWhen(db, entry, written.now, both(newestAre(move, move.revision), still)(10)),
    db
      .prepare(`DELETE FROM call_wordings WHERE revision = ?1 AND approved_at IS NULL AND ${sql}`)
      .bind(move.revision, ...binds),
  ];
  const then = both(newestAre(move, given.approved.revision), still);
  return put(db, move, { ...given, isApproval: false, first, then }, written);
}

/** Lets go of a call's new words, and has the flow's draft say those in force again. */
export async function discardCallWords(db: D1Database, move: Move, written: Written): Promise<CallWordsMoved> {
  const [{ draft, approved }, flow] = await Promise.all([callWordings(db, move), inFlow(db, move.flow)]);
  if (approved === null) return { outcome: "nothing" };
  if ((draft ?? approved).revision !== move.revision) return { outcome: "conflict" };
  if (flow === null) return { outcome: "locked" };
  const live = callIn(flow.live, move.step);
  const drafted = callIn(flow.newest, move.step);
  const isDrafted = live !== undefined && drafted !== undefined && !sameCallWords(live, drafted);
  if (draft === null && !isDrafted) return { outcome: "nothing" };
  return putBack(db, move, { flow, approved, words: live ?? null, action: "call_words.discard" }, written);
}

/**
 * Has the flow's draft say the words approved before those in force, which `going` names as they were read: another may
 * have published since. They need no second approval.
 */
export async function goBackCallWords(
  db: D1Database,
  move: Move & { readonly going: string },
  written: Written,
): Promise<CallWordsMoved> {
  const [wordings, flow, heard] = await Promise.all([
    allCallWordings(db, move),
    inFlow(db, move.flow),
    callHeard(db, move),
  ]);
  if (wordings.at(-1)?.revision !== move.revision) return { outcome: "conflict" };
  if (flow === null) return { outcome: "locked" };
  const live = callIn(flow.live, move.step);
  const approved = wordings.filter((each) => each.approved !== null);
  const [inForce, before] = live === undefined ? [] : pastFrom(approved, live, heard);
  if (inForce !== undefined && inForce.revision !== move.going) return { outcome: "conflict" };
  const last = approved.at(-1);
  if (before === undefined || last === undefined) return { outcome: "nothing" };
  return putBack(db, move, { flow, approved: last, words: before.words, action: "call_words.back" }, written);
}

/**
 * Gives a call new words, to approve. Words back at any approved before need no second approval: the flow's draft says
 * them, and what was written after them goes.
 */
export async function changeCallWords(
  db: D1Database,
  given: CallWordsGiven,
  written: Written,
): Promise<CallWordsMoved | { readonly outcome: "wrong"; readonly why: CallWordRefusal }> {
  const { revision, words } = given;
  const [wordings, flow] = await Promise.all([allCallWordings(db, given), inFlow(db, given.flow)]);
  const newest = wordings.at(-1);
  const inDraft = flow === null ? undefined : callIn(flow.newest, given.step);
  const allApproved = wordings.filter((each) => each.approved !== null);
  const approved = allApproved.at(-1);
  const wasApproved = allApproved.some((each) => sameCallWords(each.words, words));
  if (flow !== null && inDraft !== undefined && wasApproved && approved !== undefined && revision !== null) {
    if (newest?.revision !== revision) return { outcome: "conflict" };
    if (newest.approved !== null && sameCallWords(inDraft, words)) return { outcome: "done" };
    return putBack(db, { ...given, revision }, { flow, approved, words, action: "call_words.set" }, written);
  }
  const set = await setCallWords(db, given, written);
  if (set.outcome === "refused") return { outcome: "wrong", why: set.why };
  return { outcome: set.outcome === "set" ? "done" : "conflict" };
}
