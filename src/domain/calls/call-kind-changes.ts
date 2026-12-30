// A kind of call changed, approved, discarded and taken back (docs/decisions/0453-kinds-of-call.md). Every change
// is a draft until it is approved, and names the revision it was made over, so of two people at once one is refused.
// Each write asks again that the kind is still its team's and not retired, as the caller was let in by that.

import {
  answersLost,
  changesBetween,
  CallKindShape,
  DETAILS,
  missingFrom,
  workedStill,
  type Find,
  type Line,
  type Needed,
  type Team,
} from "../../policy/call-kinds.ts";
import {
  findsWithKeys,
  kindRefusal,
  linesWithKeys,
  type Given,
  type KindRefusal,
  unreadOpening,
} from "../../policy/call-kind-words.ts";
import { countedIn, type Tried } from "../../policy/call-tries.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";
import type { AuditAction } from "../platform/audit-actions.ts";
import { ITS_OWN } from "../flows/drafts.ts";
import { asKept, callKind, newestOf, type KindVersion } from "./call-kinds.ts";
import { triedNow } from "./kind-tries.ts";
import { picksStand, picksStandSql, tonesAmong, tooLongTogether } from "./kind-library.ts";
import { branchesSql, flowsBranchingOn, type FlowNamed } from "./kind-uses.ts";

/** The audit entry of a change of a kind's, written only where the write before it in its batch was made. */
const entered = (db: D1Database, written: Written, { action, id, ...detail }: Entry): D1PreparedStatement =>
  auditStatementWhen(db, opsEntry(written, action, { kind: "call_kind", id }, detail), written.now, ITS_OWN);
interface Entry {
  readonly action: AuditAction;
  readonly id: string;
  readonly version: number;
  /** How the tries stood, of an approval. */
  readonly tries?: Tried["stands"];
}

/** What a change gives of a kind: the parts it changes, whole. An answer or a line that is new has no key yet. */
export type KindGiven = Partial<Omit<CallKindShape, "finds" | "scorecard">> & {
  readonly finds?: readonly Given<Find>[] | undefined;
  readonly scorecard?: readonly Given<Line>[] | undefined;
};

/** A change of a kind: `team` is the one the caller was let in by, `revision` the newest version they read. */
interface Move {
  readonly id: string;
  readonly team: Team;
  readonly revision: string;
}

export type KindMoved =
  /** `nothing` where there is no draft to approve or discard, or no such version to go back to. */
  | { readonly outcome: "done" | "conflict" | "retired" | "nothing" | "unknown_key" }
  | { readonly outcome: "wrong"; readonly why: KindRefusal }
  | { readonly outcome: "missing"; readonly parts: readonly Needed[] }
  /** A library file it uses is retired or not there, or they are too long together. */
  | { readonly outcome: "files" }
  /** Flows use it, or branch on an answer it would lose. */
  | { readonly outcome: "in_use"; readonly flows: readonly FlowNamed[] };

export type Unready = Extract<KindMoved, { outcome: "wrong" | "missing" | "files" }>;

/** Holds while the kind is not retired and still that team's: its ID and the team bound from `from`. */
export const stillTheirs = (from: number): string =>
  `EXISTS (SELECT 1 FROM call_kinds WHERE id = ?${String(from)} AND team = ?${String(from + 1)} AND retired_at IS NULL)`;

/** The kind as a move finds it; else why the move is not made. */
async function standing(db: D1Database, { id, team, revision }: Move) {
  const kind = await callKind(db, id);
  if (kind === null) return { outcome: "nothing" } as const;
  if (kind.retired !== null) return { outcome: "retired" } as const;
  if (kind.team !== team || newestOf(kind).revision !== revision) return { outcome: "conflict" } as const;
  return kind;
}

const trimmed = (text: string | undefined): string | undefined => text?.trim();
const evened = (given: KindGiven): KindGiven => ({
  ...given,
  opening_en: trimmed(given.opening_en),
  opening_hi: trimmed(given.opening_hi),
  brief: trimmed(given.brief),
  never: given.never?.map((rule) => rule.trim()),
  finds: given.finds?.map((find) =>
    find.type === "one_of"
      ? { ...find, name: find.name.trim(), options: find.options.map((choice) => choice.trim()) }
      : { ...find, name: find.name.trim() },
  ),
  told: given.told && DETAILS.filter((detail) => given.told?.includes(detail)),
  library: given.library && [...new Set(given.library)].sort(),
  scorecard: given.scorecard?.map((line) => ({
    ...line,
    question: line.question.trim(),
    yes_when: line.yes_when.trim(),
  })),
});

/** The parts a change gives, as the checks read them: a key is not looked at. */
const read = ({ finds, scorecard, ...rest }: KindGiven) => ({
  ...rest,
  finds: finds?.map((find): Find => ({ ...find, key: find.key ?? "" })),
  scorecard: scorecard?.map((line): Line => ({ ...line, key: line.key ?? "" })),
});

/** Changes parts of a kind, which waits as its draft. One back at the version calls go by leaves no draft. */
export async function changeCallKind(
  db: D1Database,
  move: Move & { readonly given: KindGiven },
  written: Written,
): Promise<KindMoved> {
  const kind = await standing(db, move);
  if ("outcome" in kind) return kind;
  const given = evened(move.given);
  const why = kindRefusal(read(given));
  if (why !== null) return { outcome: "wrong", why };

  const { shape } = newestOf(kind);
  const had = kind.versions.map((version) => version.shape);
  const finds =
    given.finds === undefined ? shape.finds : findsWithKeys(given.finds, had.flatMap((each) => each.finds).reverse());
  const scorecard =
    given.scorecard === undefined
      ? shape.scorecard
      : linesWithKeys(given.scorecard, had.flatMap((each) => each.scorecard).reverse());
  if (finds === null || scorecard === null) return { outcome: "unknown_key" };
  // One it has already may be a file since retired, which its approval asks about.
  const picks = (given.library ?? []).filter((id) => !shape.library.includes(id));
  if (!(await picksStand(db, picks))) return { outcome: "files" };
  // Whoever changes the files is not shown a picked brand tone, so it is not theirs to let go.
  const library = given.library && [...new Set([...given.library, ...(await tonesAmong(db, shape.library))])].sort();
  const said = Object.fromEntries(
    Object.entries<unknown>({ ...given, library }).filter(([, value]) => value !== undefined),
  );
  const asGiven = CallKindShape.parse({ ...shape, ...said, finds, scorecard });
  const next = { ...asGiven, worked: workedStill(asGiven) };
  return keep(db, { ...move, kind, shape: next, picks }, written);
}

interface Kept extends Move {
  readonly kind: { readonly live: KindVersion | null; readonly draft: KindVersion | null };
  readonly shape: CallKindShape;
  /** The library files it takes up. */
  readonly picks?: readonly string[];
  readonly action?: AuditAction;
}
/** Writes a shape as the draft: over the one there, or as the next version. */
async function keep(
  db: D1Database,
  { id, team, kind, shape, picks = [], action = "call_kind.set" }: Kept,
  written: Written,
): Promise<KindMoved> {
  const { live, draft } = kind;
  const newest = newestOf(kind);
  if (changesBetween(newest.shape, shape).length === 0) return { outcome: "done" };
  if (live !== null && draft !== null && changesBetween(live.shape, shape).length === 0) {
    return letGo(db, { id, team, draft, action }, written);
  }
  const revision = crypto.randomUUID();
  const kept = asKept(shape);
  const values = [kept.shape, revision, written.actor.id, written.now.toISOString()];
  const version = draft?.version ?? newest.version + 1;
  const [made] = await db.batch([
    draft === null
      ? db
          .prepare(
            `INSERT INTO call_kind_versions (shape, revision, set_by, set_at, id, version, kind_id, worked, moves_too)
             SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?10, ?11 WHERE ${stillTheirs(7)} AND ${picksStandSql(9)}
             ON CONFLICT (kind_id, version) DO NOTHING`,
          )
          .bind(...values, crypto.randomUUID(), version, id, team, JSON.stringify(picks), kept.worked, kept.moves_too)
      : db
          .prepare(
            `UPDATE call_kind_versions SET shape = ?1, revision = ?2, set_by = ?3, set_at = ?4, worked = ?9, moves_too = ?10
             WHERE revision = ?5 AND approved_at IS NULL AND ${stillTheirs(6)} AND ${picksStandSql(8)}`,
          )
          .bind(...values, draft.revision, id, team, JSON.stringify(picks), kept.worked, kept.moves_too),
    entered(db, written, { action, id, version }),
  ]);
  return { outcome: made?.meta.changes === 1 ? "done" : "conflict" };
}

/** Takes a draft away, which leaves the version calls go by. */
async function letGo(
  db: D1Database,
  {
    id,
    team,
    draft,
    action,
  }: Pick<Move, "id" | "team"> & { readonly draft: KindVersion; readonly action: AuditAction },
  written: Written,
): Promise<KindMoved> {
  const [gone] = await db.batch([
    db
      .prepare(`DELETE FROM call_kind_versions WHERE revision = ?1 AND approved_at IS NULL AND ${stillTheirs(2)}`)
      .bind(draft.revision, id, team),
    entered(db, written, { action, id, version: draft.version }),
  ]);
  return { outcome: gone?.meta.changes === 1 ? "done" : "conflict" };
}

/** Discards a draft. A kind never approved has nothing to go back to, so its draft stays. */
export async function discardCallKind(db: D1Database, move: Move, written: Written): Promise<KindMoved> {
  const kind = await standing(db, move);
  if ("outcome" in kind) return kind;
  if (kind.draft === null || kind.live === null) return { outcome: "nothing" };
  return letGo(db, { ...move, draft: kind.draft, action: "call_kind.discard" }, written);
}

/** Brings an approved version back as the draft, in place of any there, to be read and approved. */
export async function goBackCallKind(
  db: D1Database,
  move: Move & { readonly version: number },
  written: Written,
): Promise<KindMoved> {
  const kind = await standing(db, move);
  if ("outcome" in kind) return kind;
  const before = kind.versions.find(({ version, approved }) => version === move.version && approved !== null);
  if (before === undefined || before.version === kind.live?.version) return { outcome: "nothing" };
  return keep(db, { ...move, kind, shape: before.shape, action: "call_kind.back" }, written);
}

/** Why no call can go by a version as it stands; null where one can. */
export async function unready(db: D1Database, shape: CallKindShape): Promise<Unready | null> {
  const parts = missingFrom(shape);
  if (parts.length > 0) return { outcome: "missing", parts };
  // It may be from before an opening had to read without a name.
  const unread = unreadOpening(shape);
  if (unread !== null) return { outcome: "wrong", why: unread };
  const { library } = shape;
  const isInOrder = (await picksStand(db, library)) && (await tooLongTogether(db, library)) === null;
  return isInOrder ? null : { outcome: "files" };
}

/** Approves a kind's draft as it was read. Calls go by it from then, and the team it names has the kind. */
export async function approveCallKind(
  db: D1Database,
  /** `tries` has every try that counted as the draft was read: one that ended since is to be read first. None given is none read. */
  move: Move & { readonly tries?: readonly string[] | undefined },
  written: Written,
): Promise<KindMoved> {
  const kind = await standing(db, move);
  if ("outcome" in kind) return kind;
  const { live, draft } = kind;
  if (draft === null) return { outcome: "nothing" };
  const why = await unready(db, draft.shape);
  if (why !== null) return why;
  const lost = JSON.stringify(live === null ? [] : answersLost(live.shape, draft.shape));
  const flows = await flowsBranchingOn(db, move.id, lost);
  if (flows.length > 0) return { outcome: "in_use", flows };
  const { library } = draft.shape;
  const { tried, stillSo } = await triedNow(db, kind);
  if (JSON.stringify(countedIn(tried.callers)) !== JSON.stringify([...new Set(move.tries ?? [])].toSorted()))
    return { outcome: "conflict" };

  const revision = crypto.randomUUID();
  const [approved] = await db.batch([
    db
      .prepare(
        `UPDATE call_kind_versions SET approved_by = ?1, approved_at = ?2, revision = ?3
         WHERE revision = ?4 AND approved_at IS NULL AND ${stillTheirs(5)} AND NOT EXISTS (${branchesSql(5, 7)})
           AND ${picksStandSql(8)} AND ${stillSo.sql(9)}`,
      )
      .bind(
        ...[written.actor.id, written.now.toISOString(), revision, draft.revision],
        ...[move.id, move.team, lost, JSON.stringify(library), ...stillSo.binds],
      ),
    entered(db, written, { action: "call_kind.approve", id: move.id, version: draft.version, tries: tried.stands }),
    db
      .prepare(
        `UPDATE call_kinds SET team = ?1
         WHERE id = ?2 AND EXISTS (SELECT 1 FROM call_kind_versions WHERE revision = ?3)`,
      )
      .bind(draft.shape.team, move.id, revision),
  ]);
  return { outcome: approved?.meta.changes === 1 ? "done" : "conflict" };
}
