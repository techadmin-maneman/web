// The words of a flow's call, as ops write and approve them: its script, what it finds out, its tries and its longest
// wait, a version at a time. They are approved with us alone, both languages at once, and a flow is published only with
// the approved ones (src/policy/flow-words.ts). Every write names the revision it was made on, so of two people at once
// one is refused. They are approved with the flow's draft (./call-words-in-flow.ts).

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

/** Every version of a call's words, oldest first; only the last may be one not approved yet. */
export async function allCallWordings(db: D1Database, { flow, step }: CallAt): Promise<readonly CallWording[]> {
  const { results } = await db
    .prepare(
      `SELECT version, revision, words, set_by, set_at, approved_by, approved_at FROM call_wordings
       WHERE flow_id = ?1 AND step = ?2 ORDER BY version`,
    )
    .bind(flow, step)
    .all<Row>();
  return results.map(wordingOf);
}

/** All the words ever approved for each call of a flow, by its step: a flow may say any of them. */
export async function approvedCallWords(
  db: D1Database,
  flow: string,
): Promise<ReadonlyMap<string, readonly CallWords[]>> {
  const { results } = await db
    .prepare(
      `SELECT step, words FROM call_wordings WHERE flow_id = ?1 AND approved_at IS NOT NULL ORDER BY step, version`,
    )
    .bind(flow)
    .all<Pick<Rows["call_wordings"], "step" | "words">>();
  const read = ({ words }: { readonly words: string }) => storedJson(CallWords, words, "call_wordings.words");
  return new Map([...Map.groupBy(results, ({ step }) => step)].map(([step, rows]) => [step, rows.map(read)]));
}

/** The calls whose newest words no one has approved, by flow and step. */
export async function callsToApprove(db: D1Database): Promise<ReadonlyMap<string, ReadonlySet<string>>> {
  // Only the newest version may be a draft.
  const { results } = await db
    .prepare("SELECT flow_id, step FROM call_wordings WHERE approved_at IS NULL ORDER BY flow_id, step")
    .all<Pick<Rows["call_wordings"], "flow_id" | "step">>();
  const byFlow = Map.groupBy(results, ({ flow_id: flow }) => flow);
  return new Map([...byFlow].map(([flow, calls]) => [flow, new Set(calls.map(({ step }) => step))]));
}

export interface CallWordsGiven extends CallAt {
  readonly words: CallWords;
  /** The revision of the newest words they were written over; null where there were none. */
  readonly revision: string | null;
}

/** What else a write waits on, its places numbered from the one given. */
export type Only = (from: number) => { readonly sql: string; readonly binds: readonly (string | number)[] };

export type CallWordsSet =
  { readonly outcome: "set" | "conflict" } | { readonly outcome: "refused"; readonly why: CallWordRefusal };

const subjectOf = ({ flow }: CallAt) => ({ kind: "call_words", id: flow });

/** What lands with new words, or not at all: writes that wait on the revision the words are given, while `only` holds. */
export interface WithWords {
  readonly revision: string;
  readonly only: Only;
  readonly writes: readonly D1PreparedStatement[];
}
const ALONE: Only = () => ({ sql: "1", binds: [] });

/** Gives a call new words: into the draft there is, else as the next version. Ones back at those approved are let go. */
export async function setCallWords(
  db: D1Database,
  given: CallWordsGiven,
  written: Written,
  { revision, only, writes }: WithWords = { revision: crypto.randomUUID(), only: ALONE, writes: [] },
): Promise<CallWordsSet> {
  const { flow, step } = given;
  const { approved, draft } = await callWordings(db, given);
  const newest = draft ?? approved;
  if ((newest?.revision ?? null) !== given.revision) return { outcome: "conflict" };
  const words = callWordsOf(given.words);
  const why = callWordRefusal(words);
  if (why !== null) return { outcome: "refused", why };
  // The same words may still have a kind to put back in the flow's draft, discarded since without them.
  if (newest !== null && writes.length === 0 && sameCallWords(newest.words, words)) return { outcome: "set" };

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

  const { sql, binds } = only(draft === null ? 9 : 6);
  const by = [JSON.stringify(words), revision, written.actor.id, now.toISOString()];
  const [kept] = await db.batch([
    draft === null
      ? db
          .prepare(
            `INSERT INTO call_wordings (words, revision, set_by, set_at, id, flow_id, step, version)
             SELECT ?1, ?2, ?3, ?4, ?5, id, ?7, ?8 FROM flows WHERE id = ?6 AND ${sql}
             ON CONFLICT (flow_id, step, version) DO NOTHING`,
          )
          .bind(...by, crypto.randomUUID(), flow, step, (approved?.version ?? 0) + 1, ...binds)
      : db
          .prepare(
            `UPDATE call_wordings SET words = ?1, revision = ?2, set_by = ?3, set_at = ?4
             WHERE revision = ?5 AND approved_at IS NULL AND ${sql}`,
          )
          .bind(...by, draft.revision, ...binds),
    auditStatementWhen(db, entry, now, {
      sql: "EXISTS (SELECT 1 FROM call_wordings WHERE revision = ?10)",
      binds: [revision],
    }),
    ...writes,
  ]);
  return { outcome: kept?.meta.changes === 1 ? "set" : "conflict" };
}
