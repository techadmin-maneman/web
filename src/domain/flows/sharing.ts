// The flows that start from the same thing as another (docs/decisions/0436-flows-as-data.md): whoever puts the second in
// force says of each other one whether it stays on, and one write does both, from the moment it was asked for: nobody
// falls between them, and none is in both.

import type { Rows } from "../../lib/rows.ts";
import { storedJson } from "../../lib/stored-json.ts";
import { sharedStarts } from "../../policy/flow-starts.ts";
import { FlowDefinition } from "../../policy/flows.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";
import { WORKED_OUT, type HadBy } from "./runs.ts";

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

/** A version as it is kept; null for one that cannot be read. */
export function definitionOf(text: string): FlowDefinition | null {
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

/** Why the choices made do not stand: a flow nothing was said of, or one named that shares no start now. */
export function choicesRefused(
  sharing: readonly string[],
  others: Others,
): Unchosen | { readonly kind: "moved" } | null {
  const flows = sharing.filter((id) => others[id] === undefined);
  if (flows.length > 0) return { kind: "unchosen", flows };
  return Object.keys(others).every((id) => sharing.includes(id)) ? null : { kind: "moved" };
}

/** The flows ops chose to switch off. */
export const goingOff = (others: Others): string[] =>
  Object.entries(others).flatMap(([id, stays]) => (stays === "off" ? [id] : []));

/**
 * Whether no pass has entered anyone since `at` into the flows `ids` lists, those going off: the write lands only while
 * that holds, or whoever came in the moment between would be in both. Asked again, it is of a later moment.
 */
export const noneCameSince = (ids: string, at: string): string =>
  `NOT EXISTS (SELECT 1 FROM flow_runs n WHERE n.flow_id IN (SELECT value FROM json_each(${ids})) AND n.started_at > ${at})`;

const BY_DAY: ReadonlySet<string> = new Set(WORKED_OUT);

/**
 * What a flow leaves to every other that ever had a start of its own (`flows.had_by`): as it goes on, whoever they took
 * since it went off; and then and at a publish, whoever they ever took by a day that is worked out, which it may count from
 * a later hour of the same day, or a later day once ops' figures change, but for those ops keep on beside it.
 */
export async function leftToOthers(
  db: D1Database,
  { id, made, goesOn }: { readonly id: string; readonly made: boolean; readonly goesOn: boolean },
  others: Others,
  now: Date,
): Promise<HadBy[]> {
  const { results } = await db
    .prepare(
      `SELECT DISTINCT f.id AS flow, s.value ->> '$.event' AS event, f.made_at,
         f.is_on = 1 AND EXISTS (SELECT 1 FROM flow_versions n JOIN json_each(n.definition, '$.starts') has
           WHERE n.flow_id = f.id AND has.value ->> '$.event' = s.value ->> '$.event' AND n.version =
             (SELECT MAX(l.version) FROM flow_versions l WHERE l.flow_id = f.id AND l.live_at IS NOT NULL)) AS starts_now,
         (SELECT MAX(a.at) FROM audit_log a
           WHERE a.subject_kind = 'flow' AND a.subject_id = ?1 AND a.action = 'flow.off') AS went_off
       FROM flows f JOIN flow_versions v ON v.flow_id = f.id AND v.live_at IS NOT NULL
         JOIN json_each(v.definition, '$.starts') s
       WHERE f.id <> ?1 AND f.begins_at IS NOT NULL AND f.locked = 0 AND (?2 OR f.made_at IS NOT NULL)
         AND s.value ->> '$.event' IN (SELECT mine.value ->> '$.event' FROM flow_versions m
           JOIN json_each(m.definition, '$.starts') mine WHERE m.flow_id = ?1)
       ORDER BY f.id, event`,
    )
    .bind(id, made ? 1 : 0)
    .all<
      Pick<HadBy, "flow" | "event"> &
        Pick<Rows["flows"], "made_at"> & { readonly starts_now: number; readonly went_off: string | null }
    >();
  return results.flatMap(({ flow, event, made_at, starts_now, went_off }) => {
    // Nothing is asked again of one on with that start that ops kept beside it before.
    const isKeptBeside = starts_now === 1 && others[flow] !== "off";
    const isEver = BY_DAY.has(event) && !isKeptBeside;
    if (!isEver && !goesOn) return [];
    const alike = made && made_at !== null && !BY_DAY.has(event);
    return [{ flow, event, from: isEver ? "" : (went_off ?? ""), to: now.toISOString(), alike }];
  });
}

/** `flows.had_by` with the JSON list `param` added. */
export const withHadBy = (param: string): string =>
  `(SELECT json_group_array(json(h.value)) FROM (
     SELECT value FROM json_each(had_by) UNION ALL SELECT value FROM json_each(${param})) h)`;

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
