// The flows that start from the same thing as another (docs/decisions/0436-flows-as-data.md): whoever puts the second in
// force says of each other one whether it stays on, and one write does both, from the moment it was asked for: nobody
// falls between them, and only someone a pass enters in the moment before the write lands may be in both.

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

interface Switched {
  readonly flow: string;
  readonly action: "flow.on" | "flow.off";
  readonly at: string;
}
interface Span {
  readonly from: string;
  readonly to: string;
}

const inBoth = (one: Span, other: Span): Span => ({
  from: one.from > other.from ? one.from : other.from,
  to: one.to < other.to ? one.to : other.to,
});

/** When a flow was on, up to `at`: from its first publish, and between the times the activity log has it switched. */
function timesOn(
  { is_on, begins_at }: { readonly is_on: number; readonly begins_at: string },
  switched: readonly Switched[],
  at: string,
): Span[] {
  const [first] = switched;
  const wasOn = first === undefined ? is_on === 1 : first.action === "flow.off";
  const turns = [...(wasOn ? [{ action: "flow.on", at: begins_at }] : []), ...switched];
  return turns.flatMap((turn, index) =>
    turn.action === "flow.on" ? [{ from: turn.at, to: turns[index + 1]?.at ?? at }] : [],
  );
}

/**
 * When other flows had which starts since one that is off went off, up to `at`, by each version they had in force: what
 * they took then is theirs (`flows.had_by`), whether or not this one still has that start.
 */
export async function hadByOthers(
  db: D1Database,
  id: string,
  { made, at }: { readonly made: boolean; readonly at: Date },
): Promise<HadBy[]> {
  const now = at.toISOString();
  const [versions, log] = await Promise.all([
    db
      .prepare(
        `SELECT f.id, f.locked, f.made_at, f.is_on, f.begins_at, v.definition,
           IIF(LAG(v.version) OVER (PARTITION BY f.id ORDER BY v.version) IS NULL, f.begins_at, v.live_at) AS since,
           COALESCE(LEAD(v.live_at) OVER (PARTITION BY f.id ORDER BY v.version), ?2) AS until
         FROM flows f JOIN flow_versions v ON v.flow_id = f.id AND v.live_at IS NOT NULL
         WHERE f.id <> ?1 AND f.begins_at IS NOT NULL ORDER BY f.id, v.version`,
      )
      .bind(id, now)
      .all<OtherFlow & Readonly<{ is_on: number; begins_at: string; since: string; until: string }>>(),
    db
      .prepare(
        `SELECT subject_id AS flow, action, at FROM audit_log
         WHERE subject_kind = 'flow' AND action IN ('flow.on', 'flow.off') ORDER BY at, rowid`,
      )
      .all<Switched>(),
  ]);
  const switched = Map.groupBy(log.results, ({ flow }) => flow);
  const wentOff = switched.get(id)?.findLast(({ action }) => action === "flow.off")?.at ?? "";
  const had = versions.results.flatMap((version) => {
    const starts = askedOf(made, version)?.starts ?? [];
    const inForce = inBoth({ from: version.since, to: version.until }, { from: wentOff, to: now });
    const spans = timesOn(version, switched.get(version.id) ?? [], now)
      .map((on) => inBoth(on, inForce))
      .filter(({ from, to }) => from < to);
    const alike = made && version.made_at !== null;
    return spans.flatMap((span) => starts.map(({ event }) => ({ flow: version.id, event, ...span, alike })));
  });
  return had.toSorted((one, other) => (one.to < other.to ? -1 : 1));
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
 * What a flow going on leaves to each that ever had a start by a day that is worked out, but for those ops keep on beside
 * it: whoever they took already, which it may count from a later hour of the same day, or from a later day once ops'
 * figures change.
 */
export async function tookAlready(db: D1Database, id: string, others: Others, now: Date): Promise<HadBy[]> {
  const { results } = await db
    .prepare(
      `SELECT DISTINCT f.id AS flow, s.value ->> '$.event' AS event
       FROM flows f JOIN flow_versions v ON v.flow_id = f.id AND v.live_at IS NOT NULL
         JOIN json_each(v.definition, '$.starts') s
       WHERE f.id <> ?1 AND f.begins_at IS NOT NULL AND s.value ->> '$.event' IN (SELECT value FROM json_each(?2))
       ORDER BY f.id, event`,
    )
    .bind(id, JSON.stringify(WORKED_OUT))
    .all<Pick<HadBy, "flow" | "event">>();
  return results
    .filter(({ flow }) => others[flow] !== "on")
    .map((had) => ({ ...had, from: "", to: now.toISOString(), alike: false }));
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
