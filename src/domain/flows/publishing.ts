// The write that puts a version of a flow in force, and the deletion of one that never was
// (docs/decisions/0436-flows-as-data.md).

import type { Rows } from "../../lib/rows.ts";
import { ENGINE, type FlowDefinition } from "../../policy/flows.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";
import {
  BESIDE,
  choicesRefused,
  flowsSharing,
  goingOff,
  leftToOthers,
  noneCameSince,
  switchingOff,
  withHadBy,
  type Others,
  type Unchosen,
} from "./sharing.ts";

interface Publishing extends Written {
  readonly id: string;
  readonly draft: { readonly version: number; readonly text: string; readonly definition: FlowDefinition };
  /** The version in force it was held against; null before the first publish. */
  readonly live: { readonly version: number; readonly definition: FlowDefinition } | null;
  readonly others: Others;
  /** How many changes it holds, for the log; null before the first publish. */
  readonly changes: number | null;
  /** Done once nothing refuses it, before it takes over: what it answers is written with it, after it. */
  readonly before: () => Promise<readonly D1PreparedStatement[]>;
}

/** The number a draft is published as: the highest is the one in force, and a release may have brought one since it was begun. */
export const publishedAs = (draft: { readonly version: number }, live: { readonly version: number } | null): number =>
  Math.max(draft.version, (live?.version ?? 0) + 1);

type Published =
  | { readonly kind: "done" }
  /** Someone changed, published or switched something since. */
  | { readonly kind: "moved" }
  | Unchosen;

/**
 * Puts a draft that passed its checks in force. The first publish switches the flow on, and only what comes about from
 * then on starts it. Where the flow is on, or goes on now, whatever flow it comes to share a start with is chosen for.
 * Its engine is this release's, whatever it holds: the one before serves only its own versions' waits, so it passes over
 * this one (docs/decisions/0441-calls-in-the-flows.md).
 */
export async function putInForce(db: D1Database, given: Publishing): Promise<Published> {
  const { id, draft, live, others, changes, now } = given;
  const flow = await db
    .prepare("SELECT is_on, made_at FROM flows WHERE id = ?1")
    .bind(id)
    .first<Pick<Rows["flows"], "is_on" | "made_at">>();
  if (flow === null) return { kind: "moved" };
  const wasOn = flow.is_on === 1;
  const goesOn = live === null || wasOn;
  const { sharing, beside } = await flowsSharing(db, id, {
    ...{ made: flow.made_at !== null, was: live?.definition ?? null, now: draft.definition },
  });
  const refused = choicesRefused(goesOn ? sharing : [], others);
  if (refused !== null) return refused;
  const entries = await given.before();
  const at = now.toISOString();
  const version = publishedAs(draft, live);
  const landed = {
    sql: (first: number) =>
      `EXISTS (SELECT 1 FROM flow_versions p WHERE p.flow_id = ?${String(first)}
         AND p.version = ?${String(first + 1)} AND p.live_at = ?${String(first + 2)})`,
    binds: [id, version, at],
  };
  const detail = { version, ...(changes === null ? {} : { changes }) };
  const made = flow.made_at !== null;
  const left = goesOn ? await leftToOthers(db, { id, made, goesOn: false }, others, now) : [];
  const [done] = await db.batch([
    db
      .prepare(
        `UPDATE flow_versions SET version = ?9, live_at = ?4, published_at = ?4, published_by = ?5,
           engine = ${String(ENGINE)}
         WHERE flow_id = ?1 AND version = ?2 AND live_at IS NULL AND definition = ?3
           AND (SELECT MAX(l.version) FROM flow_versions l WHERE l.flow_id = ?1 AND l.live_at IS NOT NULL) IS ?6
           AND (SELECT f.is_on FROM flows f WHERE f.id = ?1) = ?7 AND ${BESIDE} = ?8
           AND ${noneCameSince("?10", "?4")}`,
      )
      .bind(
        ...([id, draft.version, draft.text, at, given.actor.id, live?.version ?? null] as const),
        ...([wasOn ? 1 : 0, beside, version, JSON.stringify(goingOff(others))] as const),
      ),
    auditStatementWhen(db, opsEntry(given, "flow.publish", { kind: "flow", id }, detail), now, {
      sql: "changes() = 1",
      binds: [],
    }),
    ...(live === null
      ? [
          db
            .prepare(
              `UPDATE flows SET is_on = 1, begins_at = ?2 WHERE id = ?1 AND begins_at IS NULL AND ${landed.sql(3)}`,
            )
            .bind(id, at, ...landed.binds),
        ]
      : []),
    db
      .prepare(
        `UPDATE flows SET had_by = ${withHadBy("?2")} WHERE id = ?1 AND json_array_length(?2) > 0 AND ${landed.sql(3)}`,
      )
      .bind(id, JSON.stringify(left), ...landed.binds),
    ...switchingOff(db, given, others, landed),
    ...entries,
  ]);
  return { kind: done?.meta.changes === 1 ? "done" : "moved" };
}

/** Whether flow ?1 is one ops made and never published. */
const NEVER_PUBLISHED = `EXISTS (SELECT 1 FROM flows f WHERE f.id = ?1 AND f.made_at IS NOT NULL AND f.begins_at IS NULL)`;

/** Deletes a flow never published, so nobody was ever in it; one that was is only ever switched off. */
export async function deleteFlow(
  db: D1Database,
  change: Written & { readonly id: string },
): Promise<"deleted" | "gone" | "published"> {
  const { id, now } = change;
  const name = await db.prepare("SELECT name FROM flows WHERE id = ?1").bind(id).first<string>("name");
  if (name === null) return "gone";
  const [, , deleted] = await db.batch([
    db.prepare(`DELETE FROM call_wordings WHERE flow_id = ?1 AND ${NEVER_PUBLISHED}`).bind(id),
    db.prepare(`DELETE FROM flow_versions WHERE flow_id = ?1 AND ${NEVER_PUBLISHED}`).bind(id),
    db.prepare(`DELETE FROM flows WHERE id = ?1 AND ${NEVER_PUBLISHED}`).bind(id),
    auditStatementWhen(db, opsEntry(change, "flow.delete", { kind: "flow", id }, { name }), now, {
      sql: "changes() = 1",
      binds: [],
    }),
  ]);
  if (deleted?.meta.changes === 1) return "deleted";
  const kept = await db.prepare("SELECT 1 AS kept FROM flows WHERE id = ?1").bind(id).first();
  return kept === null ? "gone" : "published";
}
