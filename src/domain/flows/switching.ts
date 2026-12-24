// A flow switched off and on again from the console (docs/decisions/0437-locked-flows.md). Off, it takes nobody new, and
// whoever is in it finishes, or is stopped with it where ops say so, those with their first wait still to come among
// them. On again, it takes whoever started meanwhile too, for what is still to come of it, but for those another flow
// with the same start took (./sharing.ts).

import { storedJson } from "../../lib/stored-json.ts";
import type { Rows } from "../../lib/rows.ts";
import type { Logger } from "../../log.ts";
import { FlowDefinition } from "../../policy/flows.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";
import { enterStarted, newlyStarted, type ComingReads } from "./coming.ts";
import { settingValues } from "./flows.ts";
import { enterMadeFlow } from "./made-flows.ts";
import { NO_PLACE, type HadBy } from "./runs.ts";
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

interface Switch extends Written {
  readonly id: string;
  readonly on: boolean;
  /** Whether whoever is in it as it goes off is stopped. */
  readonly stop_them: boolean;
  /** Whether each flow on that shares a start with it stays on as it goes on. */
  readonly others: Others;
}

type Flow = Pick<Rows["flows"], "locked" | "made_at" | "begins_at">;
interface InForce {
  readonly version: number;
  readonly definition: FlowDefinition;
}

/** The newest version of flow ?1 to come into force. */
const NEWEST = `SELECT v.version, v.definition FROM flow_versions v WHERE v.flow_id = ?1 AND v.live_at IS NOT NULL`;
/** The one in force as it last went off. */
const WENT_OFF_WITH = `${NEWEST} AND v.live_at <= (SELECT MAX(a.at) FROM audit_log a
  WHERE a.subject_kind = 'flow' AND a.subject_id = ?1 AND a.action = 'flow.off')`;

/** The version in force; null where that cannot be read, as it serves none. */
async function inForceOf(db: D1Database, id: string, sql = NEWEST): Promise<InForce | null> {
  const live = await db
    .prepare(`${sql} ORDER BY v.version DESC LIMIT 1`)
    .bind(id)
    .first<Pick<Rows["flow_versions"], "version" | "definition">>();
  if (live === null) return null;
  try {
    return {
      version: live.version,
      definition: storedJson(FlowDefinition, live.definition, "flow_versions.definition"),
    };
  } catch {
    return null;
  }
}

/** A flow, null for none of that ID. */
const flowOf = (db: D1Database, id: string): Promise<Flow | null> =>
  db.prepare("SELECT locked, made_at, begins_at FROM flows WHERE id = ?1").bind(id).first<Flow>();

/** Enters everyone who has started flow `id` and is in no run of it yet. */
async function enterAll(reads: ComingReads, id: string, flow: Flow, live: InForce): Promise<void> {
  await (flow.made_at === null ? enterStarted(reads, { id, ...live }) : enterMadeFlow(reads, id));
}

/**
 * The same, for a flow that must not hold up the switch: what it cannot do now, its jobs do, if they can. Tried again
 * where it fails, as no job of a flow that is off takes whoever had come by a day that is worked out.
 */
export async function enterIfAble(reads: ComingReads, id: string, isAgain = false): Promise<void> {
  try {
    const [flow, live] = [await flowOf(reads.db, id), await inForceOf(reads.db, id)];
    if (flow !== null && live !== null) await enterAll(reads, id, flow, live);
  } catch (error) {
    if (!isAgain) return enterIfAble(reads, id, true);
    reads.log.error("flow_entry_failed", { flow: id, error });
  }
}

/** As a flow goes on, the writes that enter whom a version published while it was off would else pass over. */
async function passedOver(reads: ComingReads, id: string, live: InForce): Promise<D1PreparedStatement[]> {
  const was = await inForceOf(reads.db, id, WENT_OFF_WITH);
  return was === null || was.version === live.version ? [] : newlyStarted(reads, { id, ...was }, { id, ...live });
}

function turnOff(db: D1Database, change: Switch): D1PreparedStatement[] {
  const { id, stop_them: stops, now } = change;
  const at = now.toISOString();
  const entry = opsEntry(change, "flow.off", { kind: "flow", id }, { stopped: stops ? 1 : 0 });
  return [
    // Whoever started it before this moment and is told of late is in it too, unless all are stopped.
    db
      .prepare("UPDATE flows SET is_on = 0, takes_until = ?2 WHERE id = ?1 AND is_on = 1 AND locked = 0")
      .bind(id, stops ? null : at),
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
  ];
}

function turnOn(
  db: D1Database,
  change: Switch,
  { beside, had }: { readonly beside: string; readonly had: readonly HadBy[] },
): D1PreparedStatement[] {
  const { id, requestId, now } = change;
  const landed = {
    sql: (first: number) =>
      `EXISTS (SELECT 1 FROM audit_log l WHERE l.subject_kind = 'flow' AND l.subject_id = ?${String(first)}
         AND l.at = ?${String(first + 1)} AND l.action = 'flow.on' AND l.request_id = ?${String(first + 2)})`,
    binds: [id, now.toISOString(), requestId],
  };
  return [
    db
      .prepare(
        `UPDATE flows SET is_on = 1, takes_until = NULL, had_by = ${withHadBy("?2")}
         WHERE id = ?1 AND is_on = 0 AND locked = 0 AND ${BESIDE} = ?3
           AND ${noneCameSince("?4", "?5")}`,
      )
      .bind(id, JSON.stringify(had), beside, JSON.stringify(goingOff(change.others)), now.toISOString()),
    auditStatementWhen(db, opsEntry(change, "flow.on", { kind: "flow", id }, {}), now, {
      sql: "changes() = 1",
      binds: [],
    }),
    ...switchingOff(db, change, change.others, landed),
  ];
}

/** `moved` where it is so already, or what it was asked beside has changed since. */
export async function switchFlow(
  db: D1Database,
  change: Switch,
  log: Logger,
): Promise<{ readonly kind: "done" | "gone" | "locked" | "moved" } | Unchosen> {
  const { id, on, others, now } = change;
  const flow = await flowOf(db, id);
  if (flow === null) return { kind: "gone" };
  // One never published has nothing to serve: its first publish is what switches it on (./publishing.ts).
  if (flow.locked === 1 || flow.begins_at === null) return { kind: "locked" };
  const live = await inForceOf(db, id);
  const made = flow.made_at !== null;
  const { sharing, beside } = await flowsSharing(db, id, { made, was: null, now: live?.definition ?? null });
  const refused = choicesRefused(on ? sharing : [], others);
  if (refused !== null) return refused;
  const reads = { db, now, log, valueOf: await settingValues(db) };
  const had = on ? await leftToOthers(db, { id, made, goesOn: true }, others, now) : [];
  // Whoever others took meanwhile is known by being in them, which a flow a release brought has them only hours later.
  for (const other of new Set(had.map((each) => each.flow))) await enterIfAble(reads, other);
  // Going off is what stops a flow that fails, so it does all the same.
  if (!on) await enterIfAble(reads, id);
  const passed = on && live !== null ? await passedOver(reads, id, live) : [];
  const [done] = await db.batch(on ? [...turnOn(db, change, { beside, had }), ...passed] : turnOff(db, change));
  return { kind: done?.meta.changes === 1 ? "done" : "moved" };
}
