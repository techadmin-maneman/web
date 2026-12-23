// The flows that start from the same thing as another (docs/decisions/0436-flows-as-data.md): whoever puts the second in
// force says of each other one whether it stays on, and one write does both, so nobody falls between them or into both.

import { storedJson } from "../../lib/stored-json.ts";
import { sharedStarts, type FlowEvent } from "../../policy/flow-starts.ts";
import { FlowDefinition } from "../../policy/flows.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";

/** What ops say of each other flow with a start of this one's, by its ID. */
export type Others = Readonly<Record<string, "on" | "off">>;

/** The flows on beside flow ?1, each with its version in force. */
const ON_BESIDE = `SELECT f.id, f.locked, f.made_at, MAX(v.version) AS version, v.definition FROM flows f
  JOIN flow_versions v ON v.flow_id = f.id AND v.live_at IS NOT NULL
  WHERE f.is_on = 1 AND f.id <> ?1 GROUP BY f.id ORDER BY f.id`;

/** Those flows as one text, for a write's WHERE: it differs once any is switched, published or added. */
export const BESIDE = `(SELECT COALESCE(group_concat(b.id || ' ' || b.version), '') FROM (${ON_BESIDE}) b)`;

/** Nothing was said of these, which start from the same thing. */
export interface Unchosen {
  readonly kind: "unchosen";
  readonly flows: readonly string[];
}

interface Beside {
  /** Those that start from the same thing for the same person, by ID. */
  readonly sharing: readonly string[];
  /** What `BESIDE` was as they were read. */
  readonly beside: string;
}

function definitionOf(text: string): FlowDefinition | null {
  try {
    return storedJson(FlowDefinition, text, "flow_versions.definition");
  } catch {
    return null;
  }
}

interface OtherFlow {
  readonly id: string;
  readonly locked: number;
  readonly made_at: string | null;
  readonly definition: string;
}

/**
 * Another flow's version in force, where the two may be asked of each other. A locked one is never switched off, so
 * nothing is asked of it; one that cannot be read takes nobody. Two that a release brought are meant to start from one
 * thing, as a booking's message and the visit's own do.
 */
const askedOf = (made: boolean, { locked, made_at, definition }: OtherFlow): FlowDefinition | null =>
  locked === 1 || (!made && made_at === null) ? null : definitionOf(definition);

/**
 * The flows on that share a start with `now` and did not with `was`, the version it takes over from where it is on; none
 * where `now` cannot be read.
 */
export async function flowsSharing(
  db: D1Database,
  id: string,
  {
    made,
    was,
    now,
  }: { readonly made: boolean; readonly was: FlowDefinition | null; readonly now: FlowDefinition | null },
): Promise<Beside> {
  const { results } = await db.prepare(ON_BESIDE).bind(id).all<OtherFlow & { readonly version: number }>();
  const sharing = results.filter((flow) => {
    const other = askedOf(made, flow);
    if (other === null || now === null) return false;
    const before = was === null ? [] : sharedStarts(was, other);
    return sharedStarts(now, other).some((event) => !before.includes(event));
  });
  return {
    sharing: sharing.map((flow) => flow.id),
    beside: results.map((flow) => `${flow.id} ${String(flow.version)}`).join(","),
  };
}

/** When flow `f` last went off, by the activity log; empty where it never did. */
const LAST_OFF = `COALESCE((SELECT MAX(l.at) FROM audit_log l
  WHERE l.subject_kind = 'flow' AND l.subject_id = f.id AND l.action = 'flow.off'), '')`;

/**
 * Until when other flows took whoever came about since one that is off went off, by each event that starts both: `at`
 * while one of them is on, else when the last of them went off. None for an event no other had.
 */
export async function othersTookUntil(
  db: D1Database,
  id: string,
  { made, now, at }: { readonly made: boolean; readonly now: FlowDefinition; readonly at: Date },
): Promise<Readonly<Partial<Record<FlowEvent, string>>>> {
  const { results } = await db
    .prepare(
      `SELECT f.id, f.locked, f.made_at, f.is_on, ${LAST_OFF} AS off_at, MAX(v.version) AS version, v.definition
       FROM flows f JOIN flow_versions v ON v.flow_id = f.id AND v.live_at IS NOT NULL
       WHERE f.id <> ?1 AND (f.is_on = 1 OR ${LAST_OFF} > (SELECT ${LAST_OFF} FROM flows f WHERE f.id = ?1))
       GROUP BY f.id`,
    )
    .bind(id)
    .all<OtherFlow & { readonly is_on: number; readonly off_at: string }>();
  const until = results.flatMap((flow) => {
    const other = askedOf(made, flow);
    const till = flow.is_on === 1 ? at.toISOString() : flow.off_at;
    return other === null ? [] : sharedStarts(now, other).map((event) => [event, till] as const);
  });
  return Object.fromEntries(until.toSorted(([, one], [, other]) => (one < other ? -1 : 1)));
}

/** Why the choices made do not stand: a flow nothing was said of, or one named that shares no start now. */
export function choicesRefused(
  sharing: readonly string[],
  others: Others,
): Unchosen | { readonly kind: "moved" } | null {
  const flows = sharing.filter((id) => others[id] === undefined);
  if (flows.length > 0) return { kind: "unchosen", flows };
  return Object.keys(others).every((id) => sharing.includes(id)) ? null : { kind: "moved" };
}

/**
 * Switches off each flow ops chose to, for the batch that puts the other in force, where `landed`, an SQL test, holds.
 * Whoever started one before this moment is in it and finishes; from this moment on they are in the other alone.
 */
export function switchingOff(
  db: D1Database,
  written: Written,
  others: Others,
  landed: { readonly sql: (first: number) => string; readonly binds: readonly (string | number)[] },
): D1PreparedStatement[] {
  const at = written.now.toISOString();
  return Object.entries(others).flatMap(([id, stays]) => {
    if (stays === "on") return [];
    const entry = opsEntry(written, "flow.off", { kind: "flow", id }, { stopped: 0 });
    return [
      db
        .prepare(
          `UPDATE flows SET is_on = 0, takes_until = ?2 WHERE id = ?1 AND is_on = 1 AND locked = 0 AND ${landed.sql(3)}`,
        )
        .bind(id, at, ...landed.binds),
      auditStatementWhen(db, entry, written.now, { sql: "changes() = 1", binds: [] }),
    ];
  });
}
