// The words of a flow's call, as ops write and approve them: its script, what it finds out, its tries and its longest
// wait, a version at a time. They are approved with us alone, both languages at once, and a flow is published only with
// the approved ones (src/policy/flow-words.ts). Every write names the revision it was made on, so of two people at once
// one is refused.

import type { Rows } from "../../lib/rows.ts";
import { storedJson } from "../../lib/stored-json.ts";
import { callWordRefusal, type CallWordRefusal } from "../../policy/call-words.ts";
import { callWordsOf, sameCallWords } from "../../policy/flow-words.ts";
import { CallWords } from "../../policy/flows.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";
import type { Did } from "../messages/wordings.ts";

/** A call of a flow, by its step. */
export interface CallAt {
  readonly flow: string;
  readonly step: string;
}

export interface CallWording {
  readonly version: number;
  readonly revision: string;
  readonly words: CallWords;
  readonly set: Did;
  /** Who approved it, both languages at once; null until someone does. */
  readonly approved: Did | null;
}

export interface CallWordings {
  /** The words a flow may be published with; null where no one has approved any. */
  readonly approved: CallWording | null;
  /** Those after them, not approved yet; null where there are none. */
  readonly draft: CallWording | null;
}

type Row = Pick<
  Rows["call_wordings"],
  "version" | "revision" | "words" | "set_by" | "set_at" | "approved_by" | "approved_at"
>;

const wordingOf = (row: Row): CallWording => ({
  version: row.version,
  revision: row.revision,
  words: storedJson(CallWords, row.words, "call_wordings.words"),
  set: { by: row.set_by, at: row.set_at },
  approved: row.approved_by === null || row.approved_at === null ? null : { by: row.approved_by, at: row.approved_at },
});

/** The words of a call: those approved, and those after them. */
export async function callWordings(db: D1Database, { flow, step }: CallAt): Promise<CallWordings> {
  // Only the newest version may be a draft, so the two newest hold both.
  const { results } = await db
    .prepare(
      `SELECT version, revision, words, set_by, set_at, approved_by, approved_at FROM call_wordings
       WHERE flow_id = ?1 AND step = ?2 ORDER BY version DESC LIMIT 2`,
    )
    .bind(flow, step)
    .all<Row>();
  const wordings = results.map(wordingOf);
  return {
    approved: wordings.find(({ approved }) => approved !== null) ?? null,
    draft: wordings.find(({ approved }) => approved === null) ?? null,
  };
}

/** The words approved for each call of a flow, by its step. */
export async function approvedCallWords(db: D1Database, flow: string): Promise<ReadonlyMap<string, CallWords>> {
  const { results } = await db
    .prepare(
      `SELECT c.step, c.words FROM call_wordings c WHERE c.flow_id = ?1 AND c.approved_at IS NOT NULL
         AND c.version = (SELECT MAX(n.version) FROM call_wordings n
           WHERE n.flow_id = c.flow_id AND n.step = c.step AND n.approved_at IS NOT NULL)`,
    )
    .bind(flow)
    .all<Pick<Rows["call_wordings"], "step" | "words">>();
  return new Map(results.map(({ step, words }) => [step, storedJson(CallWords, words, "call_wordings.words")]));
}

interface CallWordsGiven extends CallAt {
  readonly words: CallWords;
  /** The revision of the newest words they were written over; null where there were none. */
  readonly revision: string | null;
}

export type CallWordsSet =
  { readonly outcome: "set" | "conflict" } | { readonly outcome: "refused"; readonly why: CallWordRefusal };

const subjectOf = ({ flow }: CallAt) => ({ kind: "call_words", id: flow });

/** Gives a call new words: into the draft there is, else as the next version. Ones back at those approved are let go. */
export async function setCallWords(db: D1Database, given: CallWordsGiven, written: Written): Promise<CallWordsSet> {
  const { flow, step } = given;
  const { approved, draft } = await callWordings(db, given);
  const newest = draft ?? approved;
  if ((newest?.revision ?? null) !== given.revision) return { outcome: "conflict" };
  const words = callWordsOf(given.words);
  const why = callWordRefusal(words);
  if (why !== null) return { outcome: "refused", why };
  if (newest !== null && sameCallWords(newest.words, words)) return { outcome: "set" };

  const { now } = written;
  const entry = opsEntry(written, "call_words.set", subjectOf(given), { step });
  if (draft !== null && approved !== null && sameCallWords(approved.words, words)) {
    const [, gone] = await db.batch([
      auditStatementWhen(db, entry, now, {
        sql: "EXISTS (SELECT 1 FROM call_wordings WHERE revision = ?10 AND approved_at IS NULL)",
        binds: [draft.revision],
      }),
      db.prepare("DELETE FROM call_wordings WHERE revision = ?1 AND approved_at IS NULL").bind(draft.revision),
    ]);
    return { outcome: gone?.meta.changes === 1 ? "set" : "conflict" };
  }

  const revision = crypto.randomUUID();
  const by = [JSON.stringify(words), revision, written.actor.id, now.toISOString()];
  const [kept] = await db.batch([
    draft === null
      ? db
          .prepare(
            `INSERT INTO call_wordings (words, revision, set_by, set_at, id, flow_id, step, version)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) ON CONFLICT (flow_id, step, version) DO NOTHING`,
          )
          .bind(...by, crypto.randomUUID(), flow, step, (approved?.version ?? 0) + 1)
      : db
          .prepare(
            `UPDATE call_wordings SET words = ?1, revision = ?2, set_by = ?3, set_at = ?4
             WHERE revision = ?5 AND approved_at IS NULL`,
          )
          .bind(...by, draft.revision),
    auditStatementWhen(db, entry, now, {
      sql: "EXISTS (SELECT 1 FROM call_wordings WHERE revision = ?10)",
      binds: [revision],
    }),
  ]);
  return { outcome: kept?.meta.changes === 1 ? "set" : "conflict" };
}

export type CallWordsApproved = { readonly outcome: "approved" | "conflict" | "nothing_new" | "language_missing" };

/** Approves a call's new words, both languages at once, by the revision they were read at. */
export async function approveCallWords(
  db: D1Database,
  { revision, ...at }: CallAt & { readonly revision: string },
  written: Written,
): Promise<CallWordsApproved> {
  const { draft } = await callWordings(db, at);
  if (draft === null) return { outcome: "nothing_new" };
  if (draft.revision !== revision) return { outcome: "conflict" };
  if (draft.words.script.hi.trim() === "") return { outcome: "language_missing" };
  const next = crypto.randomUUID();
  const detail = { step: at.step, version: draft.version };
  const [approved] = await db.batch([
    db
      .prepare(
        `UPDATE call_wordings SET approved_by = ?1, approved_at = ?2, revision = ?3
         WHERE revision = ?4 AND approved_at IS NULL`,
      )
      .bind(written.actor.id, written.now.toISOString(), next, revision),
    auditStatementWhen(db, opsEntry(written, "call_words.approve", subjectOf(at), detail), written.now, {
      sql: "EXISTS (SELECT 1 FROM call_wordings WHERE revision = ?10)",
      binds: [next],
    }),
  ]);
  return { outcome: approved?.meta.changes === 1 ? "approved" : "conflict" };
}
