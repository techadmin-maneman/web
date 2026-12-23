// A flow's draft, saved, discarded and published from the console (docs/decisions/0436-flows-as-data.md). Nothing a client
// gets is read from a draft. Each write names the text it was made from, and lands only while that text still stands, so
// two people on one draft never lose a change to each other, and one publishes only what they were shown.

import type { Rows } from "../../lib/rows.ts";
import { storedJson } from "../../lib/stored-json.ts";
import type { Logger } from "../../log.ts";
import type { PublishFault } from "../../policy/flow-checks.ts";
import { unansweredIn } from "../../policy/flow-answers.ts";
import { flowChanges } from "../../policy/flow-diff.ts";
import { editProblems } from "../../policy/flow-edits.ts";
import { ENGINE, FlowDefinition, StepLocks } from "../../policy/flows.ts";
import { auditStatementWhen, opsEntry, type AuditAction, type Written } from "../platform/audit.ts";
import { enterStarted, newlyStarted } from "./coming.ts";
import { faultsNow, markOf } from "./draft-state.ts";
import { settingValues } from "./flows.ts";
import { publishWordProblems } from "./publish-words.ts";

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
  readonly live: { readonly version: number; readonly definition: FlowDefinition };
  /** Null without one; its text as it is stored. */
  readonly draft: { readonly version: number; readonly text: string } | null;
}

type Row = Pick<Rows["flows"], "locked" | "step_locks"> &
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
      `SELECT f.locked, f.step_locks, v.version, v.definition, v.live_at FROM flows f
       JOIN flow_versions v ON v.flow_id = f.id WHERE f.id = ?1 ORDER BY v.version DESC`,
    )
    .bind(id)
    .all<Row>();
  const [first] = results;
  if (first === undefined) return { kind: "gone" };
  const live = results.find((row) => row.live_at !== null);
  const definition =
    live === undefined ? null : read(() => storedJson(FlowDefinition, live.definition, "flow_versions.definition"));
  if (first.locked === 1 || live === undefined || definition === null) return { kind: "locked" };
  const draft = results.find((row) => row.live_at === null) ?? null;
  if ((await markOf((draft ?? live).definition)) !== based_on) return { kind: "moved" };
  return {
    locks: read(() => storedJson(StepLocks, first.step_locks, "flows.step_locks")),
    live: { version: live.version, definition },
    draft: draft === null ? null : { version: draft.version, text: draft.definition },
  };
}

/** Whether the version in force is still the one the edit was held against, for a write's WHERE. */
const STILL_LIVE = `(SELECT MAX(l.version) FROM flow_versions l WHERE l.flow_id = ?1 AND l.live_at IS NOT NULL)`;

/** True right after a change that landed: another's, which left the rows as this one would have, writes no entry here. */
const ITS_OWN = { sql: "changes() = 1", binds: [] };

/** Writes one change with its entry, and what goes `also` with it, all or none; false where another came first. */
async function wrote(
  db: D1Database,
  edit: Edit,
  {
    change,
    action,
    detail,
  }: {
    readonly change: D1PreparedStatement;
    readonly action: AuditAction;
    readonly detail: Readonly<Record<string, string | number>>;
  },
  also: readonly D1PreparedStatement[] = [],
): Promise<boolean> {
  const entry = opsEntry(edit, action, { kind: "flow", id: edit.id }, detail);
  const [done] = await db.batch([change, auditStatementWhen(db, entry, edit.now, ITS_OWN), ...also]);
  return done?.meta.changes === 1;
}

const landedOr = (landed: boolean): { readonly kind: "done" } | Refused => ({ kind: landed ? "done" : "moved" });

function discard(db: D1Database, edit: Edit, draft: NonNullable<Standing["draft"]>): Promise<boolean> {
  return wrote(db, edit, {
    change: db
      .prepare("DELETE FROM flow_versions WHERE flow_id = ?1 AND version = ?2 AND live_at IS NULL AND definition = ?3")
      .bind(edit.id, draft.version, draft.text),
    action: "flow.discard",
    detail: { version: draft.version },
  });
}

/** Why an edit of a flow may not stand beside the version in force; empty where it may. */
const refusedBy = (id: string, { live, locks }: Standing, now: FlowDefinition): string[] => [
  ...editProblems(live.definition, now, locks),
  ...unansweredIn(id, live.definition, now),
];

/** Keeps an edit as the flow's draft. One that says what the version in force says leaves no draft. */
export async function saveDraft(
  db: D1Database,
  edit: Edit & { readonly definition: FlowDefinition },
): Promise<{ readonly kind: "done" } | Refused | { readonly kind: "refused"; readonly problems: string[] }> {
  const standing = await standingOf(db, edit);
  if ("kind" in standing) return standing;
  const { live, draft } = standing;
  const problems = refusedBy(edit.id, standing, edit.definition);
  if (problems.length > 0) return { kind: "refused", problems };
  const changes = flowChanges(live.definition, edit.definition).length;
  if (changes === 0) return draft === null ? { kind: "done" } : landedOr(await discard(db, edit, draft));
  const text = JSON.stringify(edit.definition);
  if (text === draft?.text) return { kind: "done" };
  const change =
    draft === null
      ? db
          .prepare(
            `INSERT INTO flow_versions (flow_id, version, definition)
             SELECT ?1, ?2 + 1, ?3 WHERE ?2 = (SELECT MAX(version) FROM flow_versions WHERE flow_id = ?1)`,
          )
          .bind(edit.id, live.version, text)
      : db
          .prepare(
            `UPDATE flow_versions SET definition = ?3
             WHERE flow_id = ?1 AND version = ?2 AND live_at IS NULL AND definition = ?4`,
          )
          .bind(edit.id, draft.version, text, draft.text);
  return landedOr(
    await wrote(db, edit, {
      change,
      action: "flow.draft",
      detail: { version: draft?.version ?? live.version + 1, changes },
    }),
  );
}

export async function discardDraft(db: D1Database, edit: Edit): Promise<{ readonly kind: "done" } | Refused> {
  const standing = await standingOf(db, edit);
  if ("kind" in standing) return standing;
  return standing.draft === null ? { kind: "moved" } : landedOr(await discard(db, edit, standing.draft));
}

/**
 * Puts the draft in force, held once more to the locks and to every check, as they stand now. A client part-way goes on
 * by the version they started on, one whose first wait is still to come among them. Its engine is this release's, whatever it holds: the one before serves only its
 * own versions' waits, so it passes over this one (docs/decisions/0441-calls-in-the-flows.md).
 */
export async function publishDraft(
  db: D1Database,
  edit: Edit,
  log: Logger,
): Promise<{ readonly kind: "done" } | Refused | { readonly kind: "faults"; readonly faults: PublishFault[] }> {
  const standing = await standingOf(db, edit);
  if ("kind" in standing) return standing;
  const { locks, live, draft } = standing;
  if (draft === null) return { kind: "moved" };
  const definition = read(() => storedJson(FlowDefinition, draft.text, "flow_versions.definition"));
  if (definition === null) return { kind: "faults", faults: [{ check: "whole", problem: "it cannot be read" }] };
  const valueOf = await settingValues(db);
  const faults: PublishFault[] = [
    ...(await faultsNow(db, definition, { locks, valueOf })),
    ...[...refusedBy(edit.id, standing, definition), ...(await publishWordProblems(db, edit.id, definition))].map(
      (problem) => ({ check: "whole" as const, problem }),
    ),
  ];
  if (faults.length > 0) return { kind: "faults", faults };
  const reads = { db, now: edit.now, log, valueOf };
  await enterStarted(reads, { id: edit.id, ...live });
  const at = edit.now.toISOString();
  // A release may have brought a version since the draft was begun: the highest is the one in force.
  const version = Math.max(draft.version, live.version + 1);
  const entered = await newlyStarted(reads, { id: edit.id, ...live }, { id: edit.id, version, definition });
  const publish = {
    change: db
      .prepare(
        `UPDATE flow_versions SET version = ?7, live_at = ?4, published_at = ?4, published_by = ?5,
             engine = ${String(ENGINE)}
           WHERE flow_id = ?1 AND version = ?2 AND live_at IS NULL AND definition = ?3 AND ?6 = ${STILL_LIVE}`,
      )
      .bind(edit.id, draft.version, draft.text, at, edit.actor.id, live.version, version),
    action: "flow.publish",
    detail: { version, changes: flowChanges(live.definition, definition).length },
  } as const;
  return landedOr(await wrote(db, edit, publish, entered));
}
