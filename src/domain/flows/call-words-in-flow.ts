// A call's words approved, let go or taken back to those before, and the flow's draft with them in one write: a call is
// placed with the words its flow holds (docs/decisions/0441-calls-in-the-flows.md), so words approved are heard once the
// flow is published. A call the flow does not hold yet has its words alone changed.

import type { CallWordRefusal } from "../../policy/call-words.ts";
import { callWordsOf, sameCallWords } from "../../policy/flow-words.ts";
import { misreadIn, type CallWords, type FlowDefinition } from "../../policy/flows.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";
import { callHeard, callIn, inFlow, pastFrom, wordsBeneath, type InFlow } from "./call-standing.ts";
import {
  allCallWordings,
  callWordings,
  setCallWords,
  type CallAt,
  type CallWordsGiven,
  type Only,
  type WithWords,
} from "./call-wordings.ts";
import { markOf } from "./draft-state.ts";
import { both, draftWrites, ITS_OWN, kindsStand } from "./drafts.ts";
import { kindsNow } from "./kinds-now.ts";

export type CallWordsMoved =
  /** `nothing` where there is none to approve, let go or go back to; `locked` where no one may change the flow. */
  | { readonly outcome: "done" | "conflict" | "nothing" | "language_missing" | "locked" }
  /**
   * The flow cannot hold them: it `asks` after an answer they no longer find out, is `held` as it is by a lock, or its
   * newest version could be kept as no `draft` before them either.
   */
  | { readonly outcome: "refused"; readonly why: "asks" | "held" | "draft"; readonly problems: readonly string[] };

/** A change of a call's words, by the revision of the newest ones it was read at. */
type Move = CallAt & { readonly revision: string };

const saying = (definition: FlowDefinition, id: string, words: CallWords): FlowDefinition => ({
  ...definition,
  steps: definition.steps.map((step) =>
    // Words with no kind of their own, from before there were any, leave the step with none.
    step.kind === "call" && step.id === id ? { ...step, call_kind: undefined, ...callWordsOf(words) } : step,
  ),
});

/**
 * That the flow stands as it was read: the same version in force, and the same draft or still none. A publish leaves a
 * draft's text, and gives it a time.
 */
const stillStands =
  ({ flow }: CallAt, { text, version, liveAt, liveVersion }: InFlow): Only =>
  (from) => {
    const [id, its, says, at, live] = [0, 1, 2, 3, 4].map((nth) => `?${String(from + nth)}`);
    return {
      sql: `EXISTS (SELECT 1 FROM flow_versions v
              WHERE v.flow_id = ${id} AND v.version = ${its} AND v.definition = ${says} AND COALESCE(v.live_at, '') = ${at})
            AND NOT EXISTS (SELECT 1 FROM flow_versions o WHERE o.flow_id = ${id} AND o.version <> ${its}
              AND (o.live_at IS NULL OR o.version > ${live}))`,
      binds: [flow, version, text, liveAt ?? "", liveVersion],
    };
  };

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
  /** What is true once those landed, and only then: the draft's write, right after them, waits on it. */
  readonly then: Only;
}

async function put(db: D1Database, at: CallAt, given: Put, written: Written): Promise<CallWordsMoved> {
  const { flow, words, isApproval, then } = given;
  const step = callIn(flow.newest, at.step);
  let writes: readonly D1PreparedStatement[] = [];
  if (words !== null && step !== undefined && !sameCallWords(step, words)) {
    const definition = saying(flow.newest, at.step, words);
    // A branch these would break is told of here: publishing would refuse the whole flow, naming nothing. What a kind
    // does not find out is told on the branch, which may be changed after it.
    const before = new Set(misreadIn(flow.newest));
    const broken = words.call_kind === undefined ? misreadIn(definition).filter((problem) => !before.has(problem)) : [];
    if (broken.length > 0) return { outcome: "refused", why: "asks", problems: broken };
    const edit = {
      ...written,
      id: at.flow,
      based_on: await markOf(flow.text),
      definition,
      words: at.step,
      ...(isApproval ? { approves: { step: at.step, words } } : {}),
    };
    const made = await draftWrites(db, edit, then);
    if (made.kind === "refused") {
      const asItWas = await draftWrites(db, {
        ...written,
        id: at.flow,
        based_on: edit.based_on,
        definition: flow.newest,
      });
      const had = new Set(asItWas.kind === "refused" ? asItWas.problems : []);
      const why = made.problems.every((problem) => had.has(problem)) ? "draft" : "held";
      return { outcome: "refused", why, problems: made.problems };
    }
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
  /** Whether the newest words are not approved yet, and so go. */
  readonly hasNew: boolean;
  readonly action: "call_words.set" | "call_words.discard" | "call_words.back";
}

/** Has the flow's draft say `words`, those not approved yet let go: the entry is the first write, and tells of it. */
function putBack(db: D1Database, move: Move, given: Back, written: Written): Promise<CallWordsMoved> {
  const entry = opsEntry(written, given.action, subjectOf(move), { step: move.step });
  const asRead = both(newestAre(move, move.revision), stillStands(move, given.flow));
  // Each lands only right after the one before it did, so where the entry does not, nothing of the move does.
  const gone = db.prepare(`DELETE FROM call_wordings WHERE revision = ?1 AND ${ITS_OWN.sql}`).bind(move.revision);
  const first = [auditStatementWhen(db, entry, written.now, asRead(10)), ...(given.hasNew ? [gone] : [])];
  return put(db, move, { ...given, isApproval: false, first, then: () => ITS_OWN }, written);
}

/**
 * Lets go of a call's new words. Ones not approved go alone, as approved ones may wait beneath them in the flow's draft;
 * with none of those, the draft says the words in force again.
 */
export async function discardCallWords(db: D1Database, move: Move, written: Written): Promise<CallWordsMoved> {
  const [wordings, flow] = await Promise.all([allCallWordings(db, move), inFlow(db, move.flow)]);
  const all = wordings.filter((each) => each.approved !== null);
  const [approved, draft] = [all.at(-1) ?? null, wordings.find((each) => each.approved === null) ?? null];
  if (approved === null) return { outcome: "nothing" };
  if ((draft ?? approved).revision !== move.revision) return { outcome: "conflict" };
  if (flow === null) return { outcome: "locked" };
  const live = callIn(flow.live, move.step);
  const drafted = callIn(flow.newest, move.step);
  const isDrafted = live !== undefined && drafted !== undefined && !sameCallWords(live, drafted);
  if (draft === null && !isDrafted) return { outcome: "nothing" };
  const given = {
    flow,
    hasNew: draft !== null,
    words: draft === null ? (live ?? null) : wordsBeneath(all, { live, drafted }),
    action: "call_words.discard",
  } as const;
  return putBack(db, move, given, written);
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
  const newest = wordings.at(-1);
  if (newest?.revision !== move.revision) return { outcome: "conflict" };
  if (flow === null) return { outcome: "locked" };
  const live = callIn(flow.live, move.step);
  const approved = wordings.filter((each) => each.approved !== null);
  const [inForce, before] = live === undefined ? [] : pastFrom(approved, live, heard);
  if (inForce !== undefined && inForce.revision !== move.going) return { outcome: "conflict" };
  if (before === undefined) return { outcome: "nothing" };
  const hasNew = newest.approved === null;
  return putBack(db, move, { flow, hasNew, words: before.words, action: "call_words.back" }, written);
}

/**
 * The flow's draft with a call of another kind, which it has at once: the branches after it ask what that kind finds out.
 * What it says stays as it was until the words are approved for the kind.
 */
async function kindInDraft(
  db: D1Database,
  { flow, kind, ...at }: { readonly id: string; readonly step: string; readonly flow: InFlow; readonly kind: string },
  written: Written,
): Promise<WithWords | CallWordsMoved> {
  const revision = crypto.randomUUID();
  const areKept: Only = (from) => ({
    sql: `EXISTS (SELECT 1 FROM call_wordings WHERE revision = ?${String(from)})`,
    binds: [revision],
  });
  const steps = flow.newest.steps.map((step) => (step.id === at.step ? { ...step, call_kind: kind } : step));
  const definition = { ...flow.newest, steps };
  const edit = { ...written, id: at.id, based_on: await markOf(flow.text), definition, words: at.step };
  const made = await draftWrites(db, edit, areKept);
  if (made.kind === "refused") return { outcome: "refused", why: "held", problems: made.problems };
  if (made.kind !== "writes") return { outcome: made.kind === "moved" ? "conflict" : "locked" };
  return {
    revision,
    only: both(stillStands({ flow: at.id, step: at.step }, flow), kindsStand(definition)),
    writes: made.writes,
  };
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
  const [wordings, flow, kinds] = await Promise.all([allCallWordings(db, given), inFlow(db, given.flow), kindsNow(db)]);
  const newest = wordings.at(-1);
  const { call_kind: kind } = words;
  if (kind !== undefined && !kinds.has(kind)) return { outcome: "wrong", why: { at: "call_kind", why: "gone" } };
  const inDraft = callIn(flow?.newest, given.step);
  const wasApproved = wordings.some((each) => each.approved !== null && sameCallWords(each.words, words));
  if (flow !== null && inDraft !== undefined && wasApproved && revision !== null) {
    if (newest?.revision !== revision) return { outcome: "conflict" };
    const hasNew = newest.approved === null;
    if (!hasNew && sameCallWords(inDraft, words)) return { outcome: "done" };
    return putBack(db, { ...given, revision }, { flow, hasNew, words, action: "call_words.set" }, written);
  }
  const moves = flow !== null && inDraft !== undefined && kind !== undefined && kind !== inDraft.call_kind;
  const its = moves ? await kindInDraft(db, { id: given.flow, step: given.step, flow, kind }, written) : undefined;
  if (its !== undefined && "outcome" in its) return its;
  const set = await setCallWords(db, given, written, its);
  if (set.outcome === "refused") return { outcome: "wrong", why: set.why };
  return { outcome: set.outcome === "set" ? "done" : "conflict" };
}
