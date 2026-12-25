// The flows as their rows have them (docs/decisions/0436-flows-as-data.md): each with its version in force and its
// draft, checked as they are read (src/policy/flows.ts). A row that is broken is told of beside the flow, never thrown,
// so one of them hides no other.

import { storedJson } from "../../lib/stored-json.ts";
import type { Rows } from "../../lib/rows.ts";
import type { Logger } from "../../log.ts";
import type { CallTimes } from "../../policy/calls.ts";
import { linksOf, swappedWaits, swappedWords, type SettingLink, type Swapped } from "../../policy/flow-lengths.ts";
import { callTimesNow } from "../../policy/flow-place-by.ts";
import { FlowDefinition, problemsOf, StepLocks } from "../../policy/flows.ts";
import { flowChanges } from "../../policy/flow-diff.ts";
import { isPromotionTime, PROMOTION_TIMES, type PromotionTimes } from "../../policy/promotion-times.ts";
import { settingStates } from "../platform/ops-settings.ts";
import { callsToApprove } from "./call-wordings.ts";
import { kindsOfFlow, type FlowKinds } from "./kinds-now.ts";
import { comingInto, type Coming, type ComingReads } from "./coming.ts";
import { draftState, faultsNow, markOf, type DraftState } from "./draft-state.ts";
import { hoursNow } from "./promotion-hours.ts";
import { stepOf, versionOf as runVersionOf } from "./runs.ts";
import { TIMED_SOURCES } from "./sources.ts";
import type { WordingStanding } from "../../policy/wording-standings.ts";
import { wordingStandings } from "../messages/wordings.ts";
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
  /** Whether ops made it, rather than a release. */
  readonly made: boolean;
  /** The newest published. */
  readonly in_force: FlowVersion | null;
  readonly draft: FlowVersion | null;
  /** What is wrong with the flow as it stands, its draft aside. */
  readonly problems: string[];
  /**
   * How many clients are in it now, from what starts it on; null for a flow that holds nobody: one a release brought
   * whose messages go at once (`TIMED_SOURCES`), or one never published.
   */
  readonly in_it: number | null;
}

type FlowRow = Pick<Rows["flows"], "id" | "name" | "is_on" | "locked" | "step_locks" | "made_at"> & {
  // Null together, for a flow with no version.
  readonly version: number | null;
  readonly definition: string | null;
} & Pick<Rows["flow_versions"], "published_at" | "published_by">;

// A version is in force from `live_at`; its other dates are for the releases before (docs/decisions/0441-calls-in-the-flows.md).
const FIELDS = `f.id, f.name, f.is_on, f.locked, f.step_locks, f.made_at,
  v.version, v.definition, v.live_at AS published_at, v.published_by`;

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

export async function settingValues(db: D1Database): Promise<ValueOf> {
  const states = new Map((await settingStates(db)).map(({ setting, value }) => [setting.name, value]));
  return ({ setting, key }) => {
    const held = states.get(setting);
    const value = typeof held === "object" && key !== undefined ? held[key] : held;
    return typeof value === "number" ? value : null;
  };
}

/** What flows are read, and people entered, with: the figures and the hours, as they stand now. */
export async function readsNow(db: D1Database, now: Date, log: Logger): Promise<ComingReads> {
  const [valueOf, hours] = await Promise.all([settingValues(db), hoursNow({ db, now, log })]);
  return { db, now, log, valueOf, ...hours };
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
  { valueOf, log }: Pick<ComingReads, "valueOf" | "log">,
): Omit<Flow, "in_it"> & { readonly versions: FlowVersion[] } {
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
  return {
    id: first.id,
    name: first.name,
    on: first.is_on === 1,
    locked: first.locked === 1,
    step_locks: locks,
    made: first.made_at !== null,
    in_force: inForce,
    draft,
    problems: [
      ...(locks === null ? ["its locks cannot be read"] : []),
      ...(versions.length === 0 ? ["it has no version"] : (told?.problems ?? [])),
    ],
    versions,
  };
}

/** Someone in a flow: by a run, or by what started it, whose run is not entered yet. One client can be in it twice. */
interface InIt {
  readonly person_id: string;
}

/** How many clients those are, each once; null where the flow holds nobody, as one never published does. */
function clientsIn(
  { id, made_at }: Pick<FlowRow, "id" | "made_at">,
  { in_force }: Pick<Flow, "in_force">,
  all: readonly InIt[],
): number | null {
  if (in_force === null) return null;
  const clients = new Set(all.map(({ person_id }) => person_id)).size;
  return clients > 0 || made_at !== null || TIMED_SOURCES.some(({ flow }) => flow === id) ? clients : null;
}

/** Who has started a flow and has no run yet, by its version in force. */
function comingOf(reads: ComingReads, { id, in_force }: Omit<Flow, "in_it">): Promise<Coming[]> {
  const definition = in_force?.definition ?? null;
  if (in_force === null || definition === null) return Promise.resolve([]);
  return comingInto(reads, { id, version: in_force.version, definition });
}

/** Every flow in the list's order, with its version in force and its draft. */
export async function listFlows(db: D1Database, now: Date, log: Logger): Promise<Flow[]> {
  const rows = db
    .prepare(
      `SELECT ${FIELDS} FROM flows f LEFT JOIN flow_versions v ON v.flow_id = f.id AND (v.live_at IS NULL OR
         v.version = (SELECT MAX(p.version) FROM flow_versions p WHERE p.flow_id = f.id AND p.live_at IS NOT NULL))
       ORDER BY f.position, f.id, v.version DESC`,
    )
    .all<FlowRow>();
  const open = db
    .prepare("SELECT DISTINCT flow_id, person_id FROM flow_runs WHERE ended_at IS NULL")
    .all<InIt & { readonly flow_id: string }>();
  const [{ results }, reads, runs] = await Promise.all([rows, readsNow(db, now, log), open]);
  const inThem = Map.groupBy(runs.results, ({ flow_id }) => flow_id);
  const listed = [...Map.groupBy(results, (row) => row.id).values()].flatMap((rows) =>
    rows.slice(0, 1).map(async (first) => {
      const { versions: _, ...flow } = flowOf(first, rows, reads);
      const all = [...(inThem.get(first.id) ?? []), ...(await comingOf(reads, flow))];
      return { ...flow, in_it: clientsIn(first, flow, all) };
    }),
  );
  return Promise.all(listed);
}

/** How many changes a flow's draft holds; null without one, or where either version cannot be read. */
export function changesIn({ in_force, draft }: Pick<Flow, "in_force" | "draft">): number | null {
  const [was, now] = [in_force?.definition ?? null, draft?.definition ?? null];
  return was === null || now === null ? null : flowChanges(was, now).length;
}

/** A setting a length links to, with the number it stands at now; null where it names none. */
type LinkNow = SettingLink & { readonly value: number | null };

/** What each setting the versions link to stands at, each link once. */
function linksNow(versions: readonly FlowVersion[], valueOf: ValueOf): LinkNow[] {
  const links = versions.flatMap(({ definition }) => (definition === null ? [] : linksOf(definition)));
  const once = new Map(links.map((link) => [`${link.setting}.${link.key ?? ""}`, link]));
  return [...once.values()].map((link) => ({ ...link, value: valueOf(link) }));
}

type LinkNamed = Pick<Rows["campaign_links"], "id" | "name">;

/** The names of the campaign links any of the versions is only for, but one deleted since. */
async function linksNamed(db: D1Database, versions: readonly FlowVersion[]): Promise<LinkNamed[]> {
  const only = versions.flatMap(({ definition }) => definition?.only_for ?? []);
  const ids = new Set(only.flatMap((each) => (typeof each === "string" ? [] : [each.came_by])));
  if (ids.size === 0) return [];
  const { results } = await db
    .prepare("SELECT id, name FROM campaign_links WHERE id IN (SELECT value FROM json_each(?1)) ORDER BY id")
    .bind(JSON.stringify([...ids]))
    .all<LinkNamed>();
  return results;
}

export interface FlowInFull extends Flow, FlowKinds {
  /** Newest first. */
  readonly versions: FlowVersion[];
  readonly links: LinkNow[];
  readonly campaign_links: LinkNamed[];
  /** The hour in India a message that goes from the reminder hour waits for, where a city has none of its own. */
  readonly reminder_hour: number | null;
  /** The times its promotional messages go between, in minutes past midnight in India, and whether they may go now. */
  readonly promotion_hours: PromotionTimes & { readonly now: boolean };
  /** The times ops set for every call. */
  readonly call_hours: CallTimes;
  /** How many clients stand at each step of the version in force, by step; one still on another version is in none. */
  readonly waiting: Readonly<Record<string, number>>;
  /** Of those, how many stand at a call that waits for Growth to say whether their number may be rung. */
  readonly awaiting_yes: Readonly<Record<string, number>>;
  /** Whether nobody has come to it since it was first published; false for one a release brought, which cannot tell. */
  readonly nobody_yet: boolean;
  /** How many clients are still on a version before the one in force, which they finish on. */
  readonly on_older: number;
  /** What the messages of the version in force and of the draft say now. */
  readonly messages: (StepMessage & { readonly new_words: WordingStanding | null })[];
  /** The calls whose new words no one has approved, by step. */
  readonly calls_to_approve: string[];
  /** What an edit made now is made from: the draft, or the version in force without one; null with neither. */
  readonly mark: string | null;
  /** Null without a draft. */
  readonly draft_state: DraftState | null;
}

interface OpenRun extends InIt {
  readonly subject_id: string;
  /** Null before its first pass. */
  readonly step: string | null;
  readonly version: number;
  readonly awaits_yes: number;
}

/**
 * One flow with every version it has had, and what the settings they link to stand at. `callsOn` is whether calls are
 * placed at all.
 */
export async function flowInFull(
  db: D1Database,
  id: string,
  { now, log, callsOn = false }: { readonly now: Date; readonly log: Logger; readonly callsOn?: boolean },
): Promise<FlowInFull | null> {
  const rows = db
    .prepare(
      `SELECT ${FIELDS}, EXISTS (SELECT 1 FROM flow_runs WHERE flow_id = ?1) AS has_run
       FROM flows f LEFT JOIN flow_versions v ON v.flow_id = f.id WHERE f.id = ?1 ORDER BY v.version DESC`,
    )
    .bind(id)
    .all<FlowRow & { readonly has_run: number }>();
  const open = db
    .prepare(
      `SELECT r.person_id, r.subject_id, ${stepOf("r")} AS step, ${runVersionOf("r")} AS version,
         EXISTS (SELECT 1 FROM calls c JOIN call_asks a ON a.call_id = c.id AND a.outcome IS NULL
           WHERE c.flow_run_id = r.id AND c.flow_step = ${stepOf("r")}) AS awaits_yes
       FROM flow_runs r WHERE r.flow_id = ?1 AND r.ended_at IS NULL`,
    )
    .bind(id)
    .all<OpenRun>();
  const [{ results }, reads, runs] = await Promise.all([rows, readsNow(db, now, log), open]);
  const [first] = results;
  if (first === undefined) return null;
  const { valueOf } = reads;
  const flow = flowOf(first, results, reads);
  const coming = await comingOf(reads, flow);
  // A visit moved starts again: where its old time had it stand is over.
  const again = new Set(coming.map(({ subject_id }) => subject_id));
  const standing = runs.results.filter(({ subject_id }) => !again.has(subject_id));
  const { here = [], older = [] } = Object.groupBy(standing, ({ version }) =>
    version === flow.in_force?.version ? "here" : "older",
  );
  const versions = [flow.in_force, flow.draft].flatMap((version) => version?.definition ?? []);
  const [said, standings, calls] = await Promise.all([
    stepMessages(db, versions),
    wordingStandings(db),
    callsToApprove(db).then((waiting) => waiting.get(id) ?? new Set<string>()),
  ]);
  const [was, draft] = [flow.in_force?.definition ?? null, flow.draft?.definition ?? null];
  const edited = results.find((row) => row.version === (flow.draft ?? flow.in_force)?.version)?.definition ?? null;
  const byStep = (at: readonly (InIt & { readonly step: string | null })[]) =>
    Object.fromEntries(
      [...Map.groupBy(at, ({ step }) => step)].flatMap(([step, those]) =>
        step === null ? [] : [[step, clientsIn(first, flow, those) ?? 0] as const],
      ),
    );
  const promotionTimes = {
    opens: valueOf({ setting: "promotion_hours", key: "opens" }) ?? PROMOTION_TIMES.opens,
    closes: valueOf({ setting: "promotion_hours", key: "closes" }) ?? PROMOTION_TIMES.closes,
  };
  const inIt = clientsIn(first, flow, [...runs.results, ...coming]);
  return {
    ...flow,
    in_it: inIt,
    nobody_yet: flow.made && inIt === 0 && first.has_run === 0,
    on_older: clientsIn(first, flow, older) ?? 0,
    links: linksNow(flow.versions, valueOf),
    reminder_hour: valueOf({ setting: "reminder_hour" }),
    promotion_hours: { ...promotionTimes, now: isPromotionTime(promotionTimes, now) },
    call_hours: callTimesNow(valueOf),
    messages: said.messages.map((each) => ({ ...each, new_words: standings.get(each.template) ?? null })),
    calls_to_approve: [...calls],
    ...(await kindsOfFlow(db)),
    campaign_links: await linksNamed(db, flow.versions),
    mark: edited === null ? null : await markOf(edited),
    draft_state: await draftState(db, id, {
      was: flow.in_force === null ? undefined : was,
      now: draft,
      faults:
        draft === null
          ? []
          : await faultsNow(db, id, draft, {
              ...{ locks: flow.step_locks, made: flow.made, valueOf, was, callsOn },
              said: { ...said, standings, callsToApprove: calls },
            }),
    }),
    waiting: byStep([...here, ...coming]),
    awaiting_yes: byStep(here.filter(({ awaits_yes }) => awaits_yes === 1)),
  };
}
