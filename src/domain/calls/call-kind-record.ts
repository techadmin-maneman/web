// A kind of call added, retired and brought back (docs/decisions/0453-kinds-of-call.md). None of the three is a draft: a
// kind added waits with its first version, and one retired keeps every version it had.

import { ANSWERS_OUR_LINE, newKind, type Team } from "../../policy/call-kinds.ts";
import { kindNameRefusal } from "../../policy/call-kind-words.ts";
import { ITS_OWN } from "../flows/drafts.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";
import { asKept, listCallKinds, newestOf } from "./call-kinds.ts";
import { liveFilesStand, liveFilesStandSql } from "./kind-library.ts";
import { flowsUsing, usesSql, type FlowNamed } from "./kind-uses.ts";

const subjectOf = (id: string) => ({ kind: "call_kind", id });

/** A kind, and the team its caller was let in by. */
interface Theirs {
  readonly id: string;
  readonly team: Team;
}

export type KindAdded =
  | { readonly outcome: "added"; readonly id: string }
  /** `why` is of the name: `twice` where a kind has it already, a retired one included. */
  | { readonly outcome: "refused"; readonly why: string }
  | { readonly outcome: "no_copy" };

/** Adds a kind as a draft: as every kind begins, or as another now reads, its draft where it has one. */
export async function addCallKind(
  db: D1Database,
  given: { readonly name: string; readonly team: Team; readonly copyFrom: string | null },
  written: Written,
): Promise<KindAdded> {
  const name = given.name.trim();
  const kinds = await listCallKinds(db);
  const why = kindNameRefusal(
    name,
    kinds.map((kind) => kind.name),
  );
  if (why !== null) return { outcome: "refused", why };
  const copied = kinds.find(({ id }) => id === given.copyFrom);
  if (given.copyFrom !== null && copied === undefined) return { outcome: "no_copy" };
  const shape = copied === undefined ? newKind(given.team) : { ...newestOf(copied).shape, team: given.team };

  const versioned = asKept(shape);
  const id = `kind_${crypto.randomUUID()}`;
  const [by, at] = [written.actor.id, written.now.toISOString()];
  const [kept] = await db.batch([
    db
      .prepare(
        `INSERT INTO call_kinds (id, name, position, team, added_by, added_at)
         SELECT ?1, ?2, COALESCE(max(position), 0) + 1, ?3, ?4, ?5 FROM call_kinds WHERE true
         ON CONFLICT DO NOTHING`,
      )
      .bind(id, name, given.team, by, at),
    db
      .prepare(
        `INSERT INTO call_kind_versions (id, kind_id, version, shape, revision, set_by, set_at, worked, moves_too)
         SELECT ?1, id, 1, ?3, ?4, ?5, ?6, ?7, ?8 FROM call_kinds WHERE id = ?2`,
      )
      .bind(
        ...[crypto.randomUUID(), id, versioned.shape, crypto.randomUUID(), by, at],
        ...[versioned.worked, versioned.moves_too],
      ),
    auditStatementWhen(
      db,
      opsEntry(written, "call_kind.add", subjectOf(id), { team: given.team }),
      written.now,
      ITS_OWN,
    ),
  ]);
  return kept?.meta.changes === 1 ? { outcome: "added", id } : { outcome: "refused", why: "twice" };
}

export type KindRetired =
  /** `answers_our_line` where it is the kind that answers our line. */
  | { readonly outcome: "done" | "conflict" | "answers_our_line" }
  | { readonly outcome: "in_use"; readonly flows: readonly FlowNamed[] };

/** Retires a kind no flow uses. Its versions and its calls stay, and it can be brought back. */
export async function retireCallKind(db: D1Database, { id, team }: Theirs, written: Written): Promise<KindRetired> {
  if (id === ANSWERS_OUR_LINE) return { outcome: "answers_our_line" };
  const [retired] = await db.batch([
    db
      .prepare(
        `UPDATE call_kinds SET retired_by = ?3, retired_at = ?4
         WHERE id = ?1 AND team = ?2 AND retired_at IS NULL AND NOT EXISTS (${usesSql(1)})`,
      )
      .bind(id, team, written.actor.id, written.now.toISOString()),
    auditStatementWhen(db, opsEntry(written, "call_kind.retire", subjectOf(id)), written.now, ITS_OWN),
  ]);
  if (retired?.meta.changes === 1) return { outcome: "done" };
  const flows = await flowsUsing(db, id);
  return flows.length > 0 ? { outcome: "in_use", flows } : { outcome: "conflict" };
}

/** Brings a retired kind back as it was: not while calls would go by a library file since retired, which is `files`. */
export async function restoreCallKind(
  db: D1Database,
  { id, team }: Theirs,
  written: Written,
): Promise<{ readonly outcome: "done" | "conflict" | "files" }> {
  const [back] = await db.batch([
    db
      .prepare(
        `UPDATE call_kinds SET retired_by = NULL, retired_at = NULL
         WHERE id = ?1 AND team = ?2 AND retired_at IS NOT NULL AND ${liveFilesStandSql(1)}`,
      )
      .bind(id, team),
    auditStatementWhen(db, opsEntry(written, "call_kind.restore", subjectOf(id)), written.now, ITS_OWN),
  ]);
  if (back?.meta.changes === 1) return { outcome: "done" };
  return { outcome: (await liveFilesStand(db, id)) ? "conflict" : "files" };
}
