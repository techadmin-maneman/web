// A flow switched off and on again from the console (docs/decisions/0437-locked-flows.md). Off, it takes nobody new, and
// whoever is in it finishes, or is stopped with it where ops say so, those with their first wait still to come among
// them. On again, it takes whoever started meanwhile too, for what is still to come of it: no message goes late.

import { storedJson } from "../../lib/stored-json.ts";
import type { Logger } from "../../log.ts";
import { FlowDefinition } from "../../policy/flows.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";
import { enterStarted } from "./coming.ts";
import { settingValues } from "./flows.ts";
import { NO_PLACE } from "./runs.ts";

interface Switch extends Written {
  readonly id: string;
  readonly on: boolean;
  /** Whether whoever is in it as it goes off is stopped. */
  readonly stop_them: boolean;
}

/** Enters everyone who has started a flow on the version in force; nobody where that cannot be read, as it serves none. */
async function enterAll(db: D1Database, { id, now }: Switch, log: Logger): Promise<void> {
  const live = await db
    .prepare(
      `SELECT version, definition FROM flow_versions WHERE flow_id = ?1 AND live_at IS NOT NULL
       ORDER BY version DESC LIMIT 1`,
    )
    .bind(id)
    .first<{ version: number; definition: string }>();
  if (live === null) return;
  let definition: FlowDefinition;
  try {
    definition = storedJson(FlowDefinition, live.definition, "flow_versions.definition");
  } catch {
    return;
  }
  const valueOf = await settingValues(db);
  await enterStarted({ db, now, log, valueOf }, { id, version: live.version, definition });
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
  if (!on) await enterAll(db, change, log);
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
  ]);
  return { kind: done?.meta.changes === 1 ? "done" : "moved" };
}
