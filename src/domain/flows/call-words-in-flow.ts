// A call's words approved, let go or taken back to those before, and the flow's draft with them in one write: a call is
// placed with the words its flow holds (docs/decisions/0441-calls-in-the-flows.md), so words approved are heard once the
// flow is published. A call the flow does not hold yet has its words alone changed.

import type { CallWordRefusal } from "../../policy/call-words.ts";
import { callWordsOf, sameCallWords } from "../../policy/flow-words.ts";
import type { CallWords, FlowDefinition } from "../../policy/flows.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";
import { callIn, inFlow, pastFrom, type InFlow } from "./call-standing.ts";
import { allCallWordings, callWordings, setCallWords, type CallAt, type CallWordsGiven } from "./call-wordings.ts";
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

interface Put {
  readonly flow: InFlow;
  /** What the call is to say in the draft; null where the flow has no such call. */
  readonly words: CallWords | null;
  /** Whether the same batch approves them. */
  readonly isApproval: boolean;
  /** The words' own writes, each landing only while the flow stands as it was read. The first tells whether they did. */
  readonly first: (still: Only) => readonly D1PreparedStatement[];
  /** What is true once those landed, which the draft's write waits on. */
  readonly then: Only;
}

async function put(db: D1Database, at: CallAt, given: Put, written: Written): Promise<CallWordsMoved> {
  const { flow, words, isApproval, then } = given;
  const step = callIn(flow.newest, at.step);
  let writes: readonly D1PreparedStatement[] = [];
  if (words !== null && step !== undefined && !sameCallWords(step, words)) {
    const edit = {
      ...written,
      id: at.flow,
      based_on: await markOf(flow.text),
      definition: saying(flow.newest, at.step, words),
      ...(isApproval ? { approves: { step: at.step, words } } : {}),
    };
    const made = await draftWrites(db, edit, then);
    if (made.kind === "refused") return { outcome: "refused", problems: made.problems };
    if (made.kind !== "writes") return { outcome: made.kind === "moved" ? "conflict" : "locked" };
    writes = made.writes;
  }
  const still: Only = (from) => ({
    sql: `(SELECT v.definition FROM flow_versions v WHERE v.flow_id = ?${String(from)}
           ORDER BY v.version DESC LIMIT 1) = ?${String(from + 1)}`,
    binds: [at.flow, flow.text],
  });
  const [landed] = await db.batch([...given.first(still), ...writes]);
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
  const first = (still: Only) => {
    const { sql, binds } = still(5);
    return [
      db
        .prepare(
          `UPDATE call_wordings SET approved_by = ?1, approved_at = ?2, revision = ?3
           WHERE revision = ?4 AND approved_at IS NULL AND ${sql}`,
        )
        .bind(written.actor.id, written.now.toISOString(), next, move.revision, ...binds),
      auditStatementWhen(db, entry, written.now, isApproved(10)),
    ];
  };
  return put(db, move, { flow, words: draft.words, isApproval: true, first, then: isApproved }, written);
}

/** Has the flow's draft say `words`, those not approved yet let go: the entry is the first write, and tells of it. */
function putBack(
  db: D1Database,
  move: Move,
  given: Pick<Put, "flow" | "words"> & { readonly action: "call_words.set" | "call_words.discard" | "call_words.back" },
  written: Written,
): Promise<CallWordsMoved> {
  const entry = opsEntry(written, given.action, subjectOf(move), { step: move.step });
  const isGone: Only = (from) => ({
    sql: `NOT EXISTS (SELECT 1 FROM call_wordings WHERE revision = ?${String(from)} AND approved_at IS NULL)`,
    binds: [move.revision],
  });
  const first = (still: Only) => {
    const { sql, binds } = still(2);
    return [
      auditStatementWhen(db, entry, written.now, still(10)),
      db
        .prepare(`DELETE FROM call_wordings WHERE revision = ?1 AND approved_at IS NULL AND ${sql}`)
        .bind(move.revision, ...binds),
    ];
  };
  return put(db, move, { ...given, isApproval: false, first, then: isGone }, written);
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
  return putBack(db, move, { flow, words: live ?? null, action: "call_words.discard" }, written);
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
  const [wordings, flow] = await Promise.all([allCallWordings(db, move), inFlow(db, move.flow)]);
  if (wordings.at(-1)?.revision !== move.revision) return { outcome: "conflict" };
  if (flow === null) return { outcome: "locked" };
  const live = callIn(flow.live, move.step);
  const approved = wordings.filter((each) => each.approved !== null);
  const [inForce, before] = live === undefined ? [] : pastFrom(approved, live);
  if (inForce !== undefined && inForce.revision !== move.going) return { outcome: "conflict" };
  if (before === undefined) return { outcome: "nothing" };
  return putBack(db, move, { flow, words: before.words, action: "call_words.back" }, written);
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
  const wasApproved = wordings.some((each) => each.approved !== null && sameCallWords(each.words, words));
  if (flow !== null && inDraft !== undefined && wasApproved && newest !== undefined && revision !== null) {
    if (newest.revision !== revision) return { outcome: "conflict" };
    if (newest.approved !== null && sameCallWords(inDraft, words)) return { outcome: "done" };
    return putBack(db, { ...given, revision }, { flow, words, action: "call_words.set" }, written);
  }
  const set = await setCallWords(db, given, written);
  if (set.outcome === "refused") return { outcome: "wrong", why: set.why };
  return { outcome: set.outcome === "set" ? "done" : "conflict" };
}
