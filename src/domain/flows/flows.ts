// The flows as their rows have them (docs/decisions/0436-flows-as-data.md): each with its version in force and its
// draft, checked as they are read (src/policy/flows.ts). A row that is broken is told of beside the flow, never thrown,
// so one of them hides no other.

import { storedJson } from "../../lib/stored-json.ts";
import type { Rows } from "../../lib/rows.ts";
import type { Logger } from "../../log.ts";
import { linksOf, swappedWaits, swappedWords, type SettingLink, type Swapped } from "../../policy/flow-lengths.ts";
import { FlowDefinition, problemsOf, StepLocks } from "../../policy/flows.ts";
import { settingStates } from "../platform/ops-settings.ts";
import { TIMED_SOURCES } from "./sources.ts";
import { stepMessages, type StepMessage } from "./step-messages.ts";

interface FlowVersion {
  readonly version: number;
  /** Null for the draft. */
  readonly published_at: string | null;
  /** Null for the draft, and for one a release brought. */
  readonly published_by: string | null;
  /** Null where its row cannot be read. */
  readonly definition: FlowDefinition | null;
  /** What is wrong with it, as the settings it links to stand; none for one that can be walked from start to end. */
  readonly problems: string[];
  /** Of those, the waits out of order. */
  readonly swapped: Swapped[];
}

export interface Flow {
  readonly id: string;
  readonly name: string;
  readonly on: boolean;
  /** Whether no one may change it. */
  readonly locked: boolean;
  /** The steps no edit may change; null where the row cannot be read, so nothing of the flow may be. */
  readonly step_locks: StepLocks | null;
  /** The newest published. */
  readonly in_force: FlowVersion | null;
  readonly draft: FlowVersion | null;
  /** What is wrong with the flow as it stands, its draft aside. */
  readonly problems: string[];
  /** How many clients are in it now; null for a flow that holds nobody (`TIMED_SOURCES`), whose messages go at once. */
  readonly in_it: number | null;
}

type FlowRow = Pick<Rows["flows"], "id" | "name" | "is_on" | "locked" | "step_locks"> & {
  // Null together, for a flow with no version.
  readonly version: number | null;
  readonly definition: string | null;
} & Pick<Rows["flow_versions"], "published_at" | "published_by">;

// A version is in force from `in_force_at`; its other date is for the release before (docs/decisions/0440-flows-move-by-events.md).
const FIELDS = `f.id, f.name, f.is_on, f.locked, f.step_locks,
  v.version, v.definition, v.in_force_at AS published_at, v.published_by`;

/** What a column holds, or null and a line in the log where it cannot be read. */
function readable<T>(read: () => T, about: { readonly flow: string; readonly column: string }, log: Logger): T | null {
  try {
    return read();
  } catch (error) {
    log.error("flow_unreadable", { ...about, error });
    return null;
  }
}

/** The number a link stands at; null where it names none. */
type ValueOf = (link: SettingLink) => number | null;

async function settingValues(db: D1Database): Promise<ValueOf> {
  const states = new Map((await settingStates(db)).map(({ setting, value }) => [setting.name, value]));
  return ({ setting, key }) => {
    const held = states.get(setting);
    const value = typeof held === "object" && key !== undefined ? held[key] : held;
    return typeof value === "number" ? value : null;
  };
}

function versionOf(row: FlowRow, locks: StepLocks | null, valueOf: ValueOf, log: Logger): FlowVersion[] {
  const { id, version, definition: text, published_at, published_by } = row;
  if (version === null || text === null) return [];
  const definition = readable(
    () => storedJson(FlowDefinition, text, "flow_versions.definition"),
    { flow: id, column: `definition of version ${String(version)}` },
    log,
  );
  const swapped = definition === null ? [] : swappedWaits(definition, valueOf);
  const problems =
    definition === null
      ? [`version ${String(version)} cannot be read`]
      : [...problemsOf(definition, locks ?? {}), ...swapped.map(swappedWords)];
  return [{ version, published_at, published_by, definition, problems, swapped }];
}

/** A flow and the versions of it that were read, from its rows, newest version first. */
function flowOf(
  first: FlowRow,
  rows: readonly FlowRow[],
  clients: number,
  { valueOf, log }: { readonly valueOf: ValueOf; readonly log: Logger },
): Flow & { readonly versions: FlowVersion[] } {
  const locks = readable(
    () => storedJson(StepLocks, first.step_locks, "flows.step_locks"),
    { flow: first.id, column: "step_locks" },
    log,
  );
  const versions = rows.flatMap((row) => versionOf(row, locks, valueOf, log));
  const inForce = versions.find((each) => each.published_at !== null) ?? null;
  const draft = versions.find((each) => each.published_at === null) ?? null;
  // With nothing published, a draft that cannot be read is all there is to show of the flow.
  const told = inForce ?? (draft?.definition === null ? draft : null);
  const holds = TIMED_SOURCES.some(({ flow }) => flow === first.id);
  return {
    id: first.id,
    name: first.name,
    on: first.is_on === 1,
    locked: first.locked === 1,
    step_locks: locks,
    in_force: inForce,
    draft,
    problems: [
      ...(locks === null ? ["its locks cannot be read"] : []),
      ...(versions.length === 0 ? ["it has no version"] : (told?.problems ?? [])),
    ],
    in_it: holds || clients > 0 ? clients : null,
    versions,
  };
}

/** Every flow in the list's order, with its version in force and its draft. */
export async function listFlows(db: D1Database, log: Logger): Promise<Flow[]> {
  const rows = db
    .prepare(
      `SELECT ${FIELDS} FROM flows f LEFT JOIN flow_versions v ON v.flow_id = f.id AND (v.in_force_at IS NULL OR
         v.version = (SELECT MAX(p.version) FROM flow_versions p WHERE p.flow_id = f.id AND p.in_force_at IS NOT NULL))
       ORDER BY f.position, f.id, v.version DESC`,
    )
    .all<FlowRow>();
  // One client can be in a flow twice, for two visits.
  const open = db
    .prepare(
      "SELECT flow_id, COUNT(DISTINCT person_id) AS clients FROM flow_runs WHERE ended_at IS NULL GROUP BY flow_id",
    )
    .all<{ flow_id: string; clients: number }>();
  const [{ results }, valueOf, inThem] = await Promise.all([rows, settingValues(db), open]);
  const clientsIn = new Map(inThem.results.map(({ flow_id, clients }) => [flow_id, clients]));
  return [...Map.groupBy(results, (row) => row.id).values()].flatMap((rows) =>
    rows.slice(0, 1).map((first) => {
      const { versions: _, ...flow } = flowOf(first, rows, clientsIn.get(first.id) ?? 0, { valueOf, log });
      return flow;
    }),
  );
}

/** A setting a length links to, with the number it stands at now; null where it names none. */
type LinkNow = SettingLink & { readonly value: number | null };

/** What each setting the versions link to stands at, each link once. */
function linksNow(versions: readonly FlowVersion[], valueOf: ValueOf): LinkNow[] {
  const links = versions.flatMap(({ definition }) => (definition === null ? [] : linksOf(definition)));
  const once = new Map(links.map((link) => [`${link.setting}.${link.key ?? ""}`, link]));
  return [...once.values()].map((link) => ({ ...link, value: valueOf(link) }));
}

export interface FlowInFull extends Flow {
  /** Newest first. */
  readonly versions: FlowVersion[];
  readonly links: LinkNow[];
  /** The hour in India a message that goes from the reminder hour waits for, where a city has none of its own. */
  readonly reminder_hour: number | null;
  /** How many clients stand at each step of the version in force, by step; one still on another version is in none. */
  readonly waiting: Readonly<Record<string, number>>;
  /** What the messages of the version in force and of the draft say now. */
  readonly messages: StepMessage[];
}

interface OpenRun {
  readonly person_id: string;
  /** Null before its first pass. */
  readonly step: string | null;
  readonly version: number;
}
/** One client can be in a flow twice, for two visits. */
const clientsOf = (runs: readonly OpenRun[]): number => new Set(runs.map(({ person_id }) => person_id)).size;

/** One flow with every version it has had, and what the settings they link to stand at. */
export async function flowInFull(db: D1Database, id: string, log: Logger): Promise<FlowInFull | null> {
  const rows = db
    .prepare(
      `SELECT ${FIELDS} FROM flows f LEFT JOIN flow_versions v ON v.flow_id = f.id
       WHERE f.id = ?1 ORDER BY v.version DESC`,
    )
    .bind(id)
    .all<FlowRow>();
  const open = db
    .prepare(
      `SELECT person_id, step, COALESCE(walked_version, version) AS version FROM flow_runs
       WHERE flow_id = ?1 AND ended_at IS NULL`,
    )
    .bind(id)
    .all<OpenRun>();
  const [{ results }, valueOf, runs] = await Promise.all([rows, settingValues(db), open]);
  const [first] = results;
  if (first === undefined) return null;
  const flow = flowOf(first, results, clientsOf(runs.results), { valueOf, log });
  const here = runs.results.filter(({ version }) => version === flow.in_force?.version);
  const byStep = Map.groupBy(here, ({ step }) => step);
  return {
    ...flow,
    links: linksNow(flow.versions, valueOf),
    reminder_hour: valueOf({ setting: "reminder_hour" }),
    messages: await stepMessages(
      db,
      [flow.in_force, flow.draft].flatMap((version) => version?.definition ?? []),
    ),
    waiting: Object.fromEntries(
      [...byStep].flatMap(([step, at]) => (step === null ? [] : [[step, clientsOf(at)] as const])),
    ),
  };
}
