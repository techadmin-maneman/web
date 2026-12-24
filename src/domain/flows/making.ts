// A flow ops make, empty or a copy of another, and a flow given another name (docs/decisions/0436-flows-as-data.md). One
// made is a draft of a flow never published: nothing is sent from it. A copy has messages and call words of its own from
// the start, so that no change to it reaches the flow it was made from.

import type { Rows } from "../../lib/rows.ts";
import { callWordsOf } from "../../policy/flow-words.ts";
import { FlowDefinition, type FlowStep, type StepLocks } from "../../policy/flows.ts";
import { isOwnMessage, LONGEST_MESSAGE_NAME } from "../../policy/own-messages.ts";
import { nameKey } from "../../policy/word-checks.ts";
import { copyingMessage, ownMessages } from "../messages/own-messages.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";

/**
 * Whether another flow has the name ?1; ?2 is the flow asked for, or null for a new one. The write asks this, for two people
 * giving one at once: the database knows no capitals but the plain letters', which `isTaken` does.
 */
const NAME_TAKEN = "EXISTS (SELECT 1 FROM flows o WHERE lower(o.name) = lower(?1) AND o.id IS NOT ?2)";

/** Whether another flow has a name that reads the same, however it is written. */
async function isTaken(db: D1Database, name: string, id: string | null): Promise<boolean> {
  const { results } = await db.prepare("SELECT id, name FROM flows").all<Pick<Rows["flows"], "id" | "name">>();
  return results.some((flow) => flow.id !== id && nameKey(flow.name) === nameKey(name));
}

const JUST_WRITTEN = { sql: "changes() = 1", binds: [] };

type Started = Pick<FlowDefinition, "starts" | "only_for">;

/** A flow with no step but its end. */
export const emptyFlow = (started: Started): FlowDefinition => ({
  ...started,
  leaves: [],
  steps: [{ id: "end", kind: "end", outcome: "done" }],
  falls: [],
});

interface Made {
  readonly name: string;
  readonly definition: FlowDefinition;
  readonly action: "flow.add" | "flow.copy";
  readonly detail: Readonly<Record<string, string>>;
}

/**
 * Writes a new flow as a draft, with what goes `beside` it, all or none. Of two people giving one name at once the second
 * writes no flow, so its version belongs to none and the database undoes the whole.
 */
async function written(
  db: D1Database,
  { name, definition, action, detail }: Made,
  beside: (id: string) => readonly D1PreparedStatement[],
  by: Written,
): Promise<string | null> {
  const id = crypto.randomUUID();
  try {
    await db.batch([
      db
        .prepare(
          `INSERT INTO flows (id, name, position, is_on, locked, step_locks, made_at)
           SELECT ?2, ?1, (SELECT COALESCE(MAX(position), 0) + 1 FROM flows), 0, 0, '{}', ?3 WHERE NOT ${NAME_TAKEN}`,
        )
        .bind(name, id, by.now.toISOString()),
      auditStatementWhen(db, opsEntry(by, action, { kind: "flow", id }, detail), by.now, JUST_WRITTEN),
      db
        .prepare("INSERT INTO flow_versions (flow_id, version, definition) VALUES (?1, 1, ?2)")
        .bind(id, JSON.stringify(definition)),
      ...beside(id),
    ]);
  } catch (error) {
    if (await isTaken(db, name, null)) return null;
    throw error;
  }
  return id;
}

type Added = { readonly kind: "added"; readonly id: string } | { readonly kind: "taken" };

export async function addFlow(
  db: D1Database,
  { name, ...started }: Started & { readonly name: string },
  by: Written,
): Promise<Added> {
  if (await isTaken(db, name, null)) return { kind: "taken" };
  const made = { name, definition: emptyFlow(started), action: "flow.add", detail: { name } } as const;
  const id = await written(db, made, () => [], by);
  return id === null ? { kind: "taken" } : { kind: "added", id };
}

/** Whether a flow may be copied, as read for the list; the copy itself asks the row again (`copiedOf`). */
export const mayCopy = ({ locked, step_locks: locks }: { locked: boolean; step_locks: StepLocks | null }): boolean =>
  !locked && locks !== null && Object.keys(locks).length === 0;

type SourceRow = Pick<Rows["flows"], "locked" | "step_locks"> & Pick<Rows["flow_versions"], "definition">;

/**
 * The version a copy is made from: the one in force, or the draft of a flow never published. Null where none may be made,
 * as of a flow with a locked step, whose clients would be told the same thing twice, or of a version that only a later
 * release reads.
 */
async function copiedOf(db: D1Database, from: string): Promise<FlowDefinition | "gone" | null> {
  const row = await db
    .prepare(
      `SELECT f.locked, f.step_locks, v.definition FROM flows f JOIN flow_versions v ON v.flow_id = f.id
       WHERE f.id = ?1 ORDER BY v.live_at IS NULL, v.version DESC LIMIT 1`,
    )
    .bind(from)
    .first<SourceRow>();
  if (row === null) return "gone";
  if (row.locked === 1 || row.step_locks !== "{}") return null;
  return FlowDefinition.safeParse(JSON.parse(row.definition)).data ?? null;
}

type Copied =
  | Added
  | { readonly kind: "gone" }
  /** No copy may be made of it. */
  | { readonly kind: "locked" }
  /** Messages of the code's, by step, that were given no name. */
  | { readonly kind: "unnamed"; readonly steps: readonly string[] };

/** A copied message's name, as the console calls a copy: "Kit on its way (copy)", then "(copy 2)" where that is taken. */
function copyNamed(name: string, taken: ReadonlySet<string>): string {
  const own = name.replace(/ \(copy(?: \d+)?\)$/, "");
  for (let copy = 1; ; copy += 1) {
    const mark = copy === 1 ? " (copy)" : ` (copy ${String(copy)})`;
    const named = `${own.slice(0, LONGEST_MESSAGE_NAME - mark.length).trimEnd()}${mark}`;
    if (!taken.has(nameKey(named))) return named;
  }
}

/** The messages of a copy, each step's its own, with what writes them; a message two steps send is copied once. */
async function messagesOf(
  db: D1Database,
  steps: readonly FlowStep[],
  names: Readonly<Record<string, string>>,
  by: Written,
) {
  const own = new Map((await ownMessages(db)).map(({ id, name }) => [id as string, name]));
  const taken = new Set([...own.values()].map(nameKey));
  const copies = new Map<string, string>();
  const statements: D1PreparedStatement[] = [];
  const [unnamed, uncopied]: [string[], string[]] = [[], []];
  for (const step of steps) {
    if (step.kind !== "message" || copies.has(step.template)) continue;
    const name = isOwnMessage(step.template) ? own.get(step.template) : names[step.id];
    if (name === undefined) {
      unnamed.push(step.id);
      continue;
    }
    const named = copyNamed(name, taken);
    const copying = await copyingMessage(db, { from: step.template, name: named }, by);
    if (copying === null) uncopied.push(step.id);
    else {
      taken.add(nameKey(named));
      copies.set(step.template, copying.id);
      statements.push(...copying.statements);
    }
  }
  return { copies, statements, unnamed, uncopied };
}

/** A call's words in a copy, which wait for a yes of their own. */
const callWordsKept = (db: D1Database, flow: string, steps: readonly FlowStep[], by: Written): D1PreparedStatement[] =>
  steps.flatMap((step) =>
    step.kind === "call"
      ? [
          db
            .prepare(
              `INSERT INTO call_wordings (id, flow_id, step, version, words, revision, set_by, set_at)
               VALUES (?1, ?2, ?3, 1, ?4, ?5, ?6, ?7)`,
            )
            .bind(
              ...[crypto.randomUUID(), flow, step.id, JSON.stringify(callWordsOf(step)), crypto.randomUUID()],
              ...[by.actor.id, by.now.toISOString()],
            ),
        ]
      : [],
  );

/** Copies a flow under a name of its own. `names` has what ops call each message of the code's in it, by its step. */
export async function copyFlow(
  db: D1Database,
  {
    from,
    name,
    names,
  }: { readonly from: string; readonly name: string; readonly names: Readonly<Record<string, string>> },
  by: Written,
): Promise<Copied> {
  const source = await copiedOf(db, from);
  if (source === "gone") return { kind: "gone" };
  if (source === null) return { kind: "locked" };
  if (await isTaken(db, name, null)) return { kind: "taken" };
  const { copies, statements, unnamed, uncopied } = await messagesOf(db, source.steps, names, by);
  if (uncopied.length > 0) return { kind: "locked" };
  if (unnamed.length > 0) return { kind: "unnamed", steps: unnamed };
  const steps = source.steps.map((step) =>
    step.kind === "message" ? { ...step, template: copies.get(step.template) ?? step.template } : step,
  );
  const made = { name, definition: { ...source, steps }, action: "flow.copy", detail: { name, from } } as const;
  const id = await written(db, made, (flow) => [...statements, ...callWordsKept(db, flow, steps, by)], by);
  return id === null ? { kind: "taken" } : { kind: "added", id };
}

/** Gives a flow another name, from the one it was read with; one no one may change keeps its own. */
export async function renameFlow(
  db: D1Database,
  { id, was, name }: { readonly id: string; readonly was: string; readonly name: string },
  by: Written,
): Promise<"renamed" | "gone" | "locked" | "moved" | "taken"> {
  if (!(await isTaken(db, name, id))) {
    const [done] = await db.batch([
      db
        .prepare(`UPDATE flows SET name = ?1 WHERE id = ?2 AND name = ?3 AND locked = 0 AND NOT ${NAME_TAKEN}`)
        .bind(name, id, was),
      auditStatementWhen(db, opsEntry(by, "flow.rename", { kind: "flow", id }, { name, was }), by.now, JUST_WRITTEN),
    ]);
    if (done?.meta.changes === 1) return "renamed";
  }
  const flow = await db
    .prepare("SELECT name, locked FROM flows WHERE id = ?1")
    .bind(id)
    .first<Pick<Rows["flows"], "name" | "locked">>();
  if (flow === null) return "gone";
  if (flow.locked === 1) return "locked";
  return flow.name === was ? "taken" : "moved";
}
