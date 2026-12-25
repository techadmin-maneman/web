// A flow's draft, saved, discarded and published from the console (docs/decisions/0436-flows-as-data.md). Nothing a client
// gets is read from a draft. Each write names the text it was made from, and lands only while that text still stands, so
// two people on one draft never lose a change to each other, and one publishes only what they were shown.

import type { Rows } from "../../lib/rows.ts";
import { storedJson } from "../../lib/stored-json.ts";
import type { Logger } from "../../log.ts";
import type { PublishFault } from "../../policy/flow-checks.ts";
import { unansweredIn, unansweredInMade } from "../../policy/flow-answers.ts";
import { nightProblems } from "../../policy/flow-daytime.ts";
import { flowChanges } from "../../policy/flow-diff.ts";
import { editProblems, madeEditProblems, textOf, type CallsMaySay } from "../../policy/flow-edits.ts";
import { kindProblems, withKindsAnswers } from "../../policy/flow-kinds.ts";
import { FlowDefinition, StepLocks, type CallWords } from "../../policy/flows.ts";
import { auditStatementWhen, opsEntry, type AuditAction, type Written } from "../platform/audit.ts";
import { approvedCallWords, type Only } from "./call-wordings.ts";
import { enterStarted, newlyStarted } from "./coming.ts";
import { faultsNow, markOf } from "./draft-state.ts";
import { settingValues } from "./flows.ts";
import { kindsNow, noneRetiredSql } from "./kinds-now.ts";
import { publishedAs, putInForce } from "./publishing.ts";
import { goingOff, type Others, type Unchosen } from "./sharing.ts";
import { enterIfAble } from "./switching.ts";

/** An edit of a flow, by the mark of the text it was made from. */
interface Edit extends Written {
  readonly id: string;
  readonly based_on: string;
}

type Refused =
  /** No such flow. */
  | { readonly kind: "gone" }
  /** No one may change it. */
  | { readonly kind: "locked" }
  /** Someone changed or published it since. */
  | { readonly kind: "moved" };

interface Standing {
  readonly locks: StepLocks | null;
  /** Whether ops made it, rather than a release. */
  readonly made: boolean;
  /** Null before the first publish of one ops made. */
  readonly live: { readonly version: number; readonly definition: FlowDefinition } | null;
  /** Null without one; its text as it is stored. */
  readonly draft: { readonly version: number; readonly text: string } | null;
}

type Row = Pick<Rows["flows"], "locked" | "step_locks" | "made_at" | "begins_at"> &
  Pick<Rows["flow_versions"], "version" | "definition" | "live_at">;

function read<T>(parse: () => T): T | null {
  try {
    return parse();
  } catch {
    return null;
  }
}

/** The flow as an edit finds it, or why it may not be made. One whose version in force cannot be read is changed by no one. */
async function standingOf(db: D1Database, { id, based_on }: Edit): Promise<Standing | Refused> {
  const { results } = await db
    .prepare(
      `SELECT f.locked, f.step_locks, f.made_at, f.begins_at, v.version, v.definition, v.live_at FROM flows f
       JOIN flow_versions v ON v.flow_id = f.id WHERE f.id = ?1 ORDER BY v.version DESC`,
    )
    .bind(id)
    .all<Row>();
  const [first] = results;
  if (first === undefined) return { kind: "gone" };
  const made = first.made_at !== null;
  const live = results.find((row) => row.live_at !== null) ?? null;
  const definition =
    live === null ? null : read(() => storedJson(FlowDefinition, live.definition, "flow_versions.definition"));
  const neverPublished = made && first.begins_at === null;
  if (first.locked === 1 || (definition === null && !neverPublished)) return { kind: "locked" };
  const draft = results.find((row) => row.live_at === null) ?? null;
  if ((await markOf((draft ?? live ?? first).definition)) !== based_on) return { kind: "moved" };
  return {
    locks: read(() => storedJson(StepLocks, first.step_locks, "flows.step_locks")),
    made,
    live: live === null || definition === null ? null : { version: live.version, definition },
    draft: draft === null ? null : { version: draft.version, text: draft.definition },
  };
}

/** True right after a change that landed: another's, which left the rows as this one would have, writes no entry here. */
export const ITS_OWN = { sql: "changes() = 1", binds: [] };

interface Change {
  readonly change: D1PreparedStatement;
  readonly action: AuditAction;
  readonly detail: Readonly<Record<string, string | number>>;
}
/** One change and its entry, for a batch: the change comes first. */
function withEntry(db: D1Database, edit: Edit, { change, action, detail }: Change): D1PreparedStatement[] {
  const entry = opsEntry(edit, action, { kind: "flow", id: edit.id }, detail);
  return [change, auditStatementWhen(db, entry, edit.now, ITS_OWN)];
}

/** Writes them, all or none; false where another came first. */
const wrote = async (db: D1Database, statements: D1PreparedStatement[]): Promise<boolean> =>
  (await db.batch(statements))[0]?.meta.changes === 1;

const landedOr = (landed: boolean): { readonly kind: "done" } | Refused => ({ kind: landed ? "done" : "moved" });

const ALWAYS: Only = () => ({ sql: "1", binds: [] });
/** Two conditions as one. */
export const both =
  (one: Only, other: Only): Only =>
  (from) => {
    const first = one(from);
    const second = other(from + first.binds.length);
    return { sql: `${first.sql} AND ${second.sql}`, binds: [...first.binds, ...second.binds] };
  };
/** That no kind its calls are of was retired since it was read. */
export const kindsStand =
  ({ steps }: Pick<FlowDefinition, "steps">): Only =>
  (from) => ({
    sql: noneRetiredSql(from),
    binds: [JSON.stringify(steps.flatMap((step) => (step.kind === "call" ? (step.call_kind ?? []) : [])))],
  });

function discard(db: D1Database, edit: Edit, draft: NonNullable<Standing["draft"]>, only = ALWAYS) {
  const { sql, binds } = only(4);
  return withEntry(db, edit, {
    change: db
      .prepare(
        `DELETE FROM flow_versions
         WHERE flow_id = ?1 AND version = ?2 AND live_at IS NULL AND definition = ?3 AND ${sql}`,
      )
      .bind(edit.id, draft.version, draft.text, ...binds),
    action: "flow.discard",
    detail: { version: draft.version },
  });
}

/** Why an edit of a flow may not stand beside the version in force; empty where it may. */
function refusedBy(
  id: string,
  { live, locks, made }: Standing,
  now: FlowDefinition,
  calls: CallsMaySay,
): readonly string[] {
  if (made || live === null) {
    return [...madeEditProblems(now, live?.definition ?? null, calls), ...unansweredInMade(now)];
  }
  return [...editProblems(live.definition, now, locks, calls), ...unansweredIn(id, live.definition, now)];
}

/** How many changes a version holds; null with none in force to hold it against. */
const changesOf = ({ live }: Standing, now: FlowDefinition): number | null =>
  live === null ? null : flowChanges(live.definition, now).length;

/** A flow as text, but for the copy each call has of its kind's answers, which a kind that gains one changes by itself. */
const ownTextOf = (flow: FlowDefinition): string =>
  textOf({
    ...flow,
    steps: flow.steps.map((step) =>
      step.kind === "call" && step.call_kind !== undefined ? { ...step, asks: [] } : step,
    ),
  });
/** Whether an edit says what the version in force does. What starts one ops made is no change the page counts. */
const saysTheSame = ({ live, made }: Standing, now: FlowDefinition): boolean =>
  live !== null &&
  flowChanges(live.definition, now).length === 0 &&
  (!made || ownTextOf(live.definition) === ownTextOf(now));

type NotKept = Refused | { readonly kind: "refused"; readonly problems: string[] };
interface DraftEdit extends Edit {
  readonly definition: FlowDefinition;
  /** A call's words that the same batch approves. */
  readonly approves?: { readonly step: string; readonly words: CallWords };
  /** The call whose words are changed, and so its kind may be. */
  readonly words?: string;
}

/** The writes that keep an edit as the flow's draft, none where it stands so already, each landing `only` where that holds. */
export async function draftWrites(
  db: D1Database,
  given: DraftEdit,
  only: Only = ALWAYS,
): Promise<{ readonly kind: "writes"; readonly writes: D1PreparedStatement[] } | NotKept> {
  const [standing, kinds] = await Promise.all([standingOf(db, given), kindsNow(db)]);
  if ("kind" in standing) return standing;
  const { live, draft } = standing;
  const edit = { ...given, definition: withKindsAnswers(given.definition, kinds) };
  const stands =
    (draft === null ? null : read(() => storedJson(FlowDefinition, draft.text, "flow_versions.definition"))) ??
    live?.definition ??
    null;
  const calls = new Map<string, readonly CallWords[]>(await approvedCallWords(db, edit.id));
  if (edit.approves !== undefined) {
    const { step, words } = edit.approves;
    calls.set(step, [...(calls.get(step) ?? []), words]);
  }
  const problems = [
    ...refusedBy(edit.id, standing, edit.definition, calls),
    ...nightProblems(edit.definition),
    ...kindProblems(stands, edit.definition, { kinds, moves: edit.words ?? null }),
  ];
  if (problems.length > 0) return { kind: "refused", problems };
  if (saysTheSame(standing, edit.definition)) {
    return { kind: "writes", writes: draft === null ? [] : discard(db, edit, draft, only) };
  }
  const text = JSON.stringify(edit.definition);
  if (text === draft?.text) return { kind: "writes", writes: [] };
  const last = live?.version ?? 0;
  const { sql, binds } = both(only, kindsStand(edit.definition))(draft === null ? 4 : 5);
  const change =
    draft === null
      ? db
          .prepare(
            `INSERT INTO flow_versions (flow_id, version, definition)
             SELECT ?1, ?2 + 1, ?3 WHERE ?2 = (SELECT MAX(version) FROM flow_versions WHERE flow_id = ?1) AND ${sql}`,
          )
          .bind(edit.id, last, text, ...binds)
      : db
          .prepare(
            `UPDATE flow_versions SET definition = ?3
             WHERE flow_id = ?1 AND version = ?2 AND live_at IS NULL AND definition = ?4 AND ${sql}`,
          )
          .bind(edit.id, draft.version, text, draft.text, ...binds);
  const changes = changesOf(standing, edit.definition);
  const detail = { version: draft?.version ?? last + 1, ...(changes === null ? {} : { changes }) };
  return { kind: "writes", writes: withEntry(db, edit, { change, action: "flow.draft", detail }) };
}

/** Keeps an edit as the flow's draft. One that says what the version in force says leaves no draft. */
export async function saveDraft(db: D1Database, edit: DraftEdit): Promise<{ readonly kind: "done" } | NotKept> {
  const made = await draftWrites(db, edit);
  if (made.kind !== "writes") return made;
  return made.writes.length === 0 ? { kind: "done" } : landedOr(await wrote(db, made.writes));
}

export async function discardDraft(db: D1Database, edit: Edit): Promise<{ readonly kind: "done" } | Refused> {
  const standing = await standingOf(db, edit);
  if ("kind" in standing) return standing;
  // The draft is all there is of a flow never published: it is deleted instead (./publishing.ts).
  if (standing.live === null) return { kind: "locked" };
  return standing.draft === null ? { kind: "moved" } : landedOr(await wrote(db, discard(db, edit, standing.draft)));
}

/**
 * Puts the draft in force, held once more to the locks and to every check, as they stand now. A client part-way goes on
 * by the version they started on, one whose first wait is still to come among them. `callsOn` is whether calls are placed
 * at all: a flow that has one is not published where nobody says they are.
 */
export async function publishDraft(
  db: D1Database,
  edit: Edit & { readonly others: Others; readonly callsOn?: boolean },
  log: Logger,
): Promise<
  { readonly kind: "done" } | Refused | Unchosen | { readonly kind: "faults"; readonly faults: PublishFault[] }
> {
  const standing = await standingOf(db, edit);
  if ("kind" in standing) return standing;
  const { locks, made, live, draft } = standing;
  if (draft === null) return { kind: "moved" };
  const definition = read(() => storedJson(FlowDefinition, draft.text, "flow_versions.definition"));
  if (definition === null) return { kind: "faults", faults: [{ check: "whole", problem: "it cannot be read" }] };
  const valueOf = await settingValues(db);
  const faults: PublishFault[] = [
    ...(await faultsNow(db, edit.id, definition, {
      ...{ locks, made, valueOf, was: live?.definition ?? null },
      callsOn: edit.callsOn ?? false,
    })),
    ...refusedBy(edit.id, standing, definition, await approvedCallWords(db, edit.id)).map((problem) => ({
      check: "whole" as const,
      problem,
    })),
  ];
  if (faults.length > 0) return { kind: "faults", faults };
  const [reads, was] = [{ db, now: edit.now, log, valueOf }, live === null ? null : { id: edit.id, ...live }];
  return putInForce(db, {
    ...{ id: edit.id, actor: edit.actor, requestId: edit.requestId, now: edit.now, others: edit.others },
    ...{ draft: { ...draft, definition }, live, changes: changesOf(standing, definition) },
    before: async () => {
      for (const other of goingOff(edit.others)) await enterIfAble(reads, other);
      if (was === null) return [];
      await enterStarted(reads, was);
      return newlyStarted(reads, was, { id: edit.id, version: publishedAs(draft, live), definition });
    },
  });
}
