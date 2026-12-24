// A flow switched off and on again from the console (docs/decisions/0437-locked-flows.md). Off, it takes nobody new, and
// whoever is in it finishes, or is stopped with it where ops say so, those with their first wait still to come among
// them. On again, it takes whoever started meanwhile too, for what is still to come of it: no message goes late. That
// is whoever started by the version it went off with, as one published meanwhile may put their start before the flow's.

import { storedJson } from "../../lib/stored-json.ts";
import type { Logger } from "../../log.ts";
import { FlowDefinition } from "../../policy/flows.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";
import { enterStarted, newlyStarted, type ComingReads } from "./coming.ts";
import { settingValues } from "./flows.ts";
import { NO_PLACE } from "./runs.ts";

interface Switch extends Written {
  readonly id: string;
  readonly on: boolean;
  /** Whether whoever is in it as it goes off is stopped. */
  readonly stop_them: boolean;
}

/** The newest version of flow ?1 to come into force. */
const NEWEST = `SELECT v.version, v.definition FROM flow_versions v WHERE v.flow_id = ?1 AND v.live_at IS NOT NULL`;
/** The one in force as it last went off. */
const WENT_OFF_WITH = `${NEWEST} AND v.live_at <= (SELECT MAX(a.at) FROM audit_log a
  WHERE a.subject_kind = 'flow' AND a.subject_id = ?1 AND a.action = 'flow.off')`;

/** A version of a flow, as it is entered; null without one that can be read, as such a one serves nobody. */
async function versionBy(db: D1Database, id: string, sql: string) {
  const row = await db
    .prepare(`${sql} ORDER BY v.version DESC LIMIT 1`)
    .bind(id)
    .first<{ version: number; definition: string }>();
  if (row === null) return null;
  try {
    return {
      id,
      version: row.version,
      definition: storedJson(FlowDefinition, row.definition, "flow_versions.definition"),
    };
  } catch {
    return null;
  }
}

/** As a flow goes on, the writes that enter whom a version published while it was off would else pass over. */
async function passedOver(reads: ComingReads, id: string): Promise<D1PreparedStatement[]> {
  const [was, now] = [await versionBy(reads.db, id, WENT_OFF_WITH), await versionBy(reads.db, id, NEWEST)];
  return was === null || now === null || was.version === now.version ? [] : newlyStarted(reads, was, now);
}

/** `moved` where it is so already. */
export async function switchFlow(
  db: D1Database,
  change: Switch,
  log: Logger,
): Promise<{ readonly kind: "done" | "gone" | "locked" | "moved" }> {
  const { id, on, stop_them, now } = change;
  const locked = await db.prepare("SELECT locked FROM flows WHERE id = ?1").bind(id).first<number>("locked");
  if (locked === null) return { kind: "gone" };
  if (locked === 1) return { kind: "locked" };
  const at = now.toISOString();
  const stops = !on && stop_them;
  const entry = opsEntry(
    change,
    on ? "flow.on" : "flow.off",
    { kind: "flow", id },
    on ? {} : { stopped: stops ? 1 : 0 },
  );
  // Before it goes off, as nobody is entered after: they finish it, or are stopped with the rest and never start over.
  const reads = { db, now, log, valueOf: await settingValues(db) };
  const live = on ? null : await versionBy(db, id, NEWEST);
  if (live !== null) await enterStarted(reads, live);
  const [done] = await db.batch([
    db.prepare("UPDATE flows SET is_on = ?2 WHERE id = ?1 AND is_on <> ?2 AND locked = 0").bind(id, on ? 1 : 0),
    auditStatementWhen(db, entry, now, { sql: "changes() = 1", binds: [] }),
    // Held to that entry, so to the switch having landed: one refused, as another was first, stops nobody.
    ...(stops
      ? [
          db
            .prepare(
              `UPDATE flow_runs SET ended_at = ?2, outcome = 'left', ${NO_PLACE}
               WHERE flow_id = ?1 AND ended_at IS NULL AND changes() = 1`,
            )
            .bind(id, at),
        ]
      : []),
    ...(on ? await passedOver(reads, id) : []),
  ]);
  return { kind: done?.meta.changes === 1 ? "done" : "moved" };
}
