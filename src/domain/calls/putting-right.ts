// One agent held against what its calls go by now, and put right where somebody changed it at the provider
// (docs/decisions/0457-an-agent-for-each-kind-of-call.md). That is so whatever its next change is in: one on its way,
// refused or too long has its calls on the words before meanwhile. ./keeping-agents.ts sends what is new.

import type { CallKindShape } from "../../policy/call-kinds.ts";
import { agentOf, filesFor, type AgentFile, type AgentSpec } from "../../policy/call-agents.ts";
import { OWN_ITEM } from "../../policy/library.ts";
import type { Answered, Edited, ResultChange } from "../../providers/calling/agents.ts";
import { asEdits, keepEdits, ourWordsBack } from "./agent-edits.ts";
import { versionShapes } from "./call-kinds.ts";
import { rulesSent } from "./call-rules.ts";
import {
  askOf,
  change,
  hashOf,
  hold,
  LET_GO,
  Stopped,
  write,
  type AgentRow,
  type Failed,
  type Keeping,
  type Wanted,
} from "./keeping-agents.ts";

/** The texts of some library items, and of those every kind has, as they were in use at a time. */
async function filesAt(db: D1Database, at: string, picked: readonly string[]): Promise<readonly AgentFile[]> {
  const { results } = await db
    .prepare(
      `SELECT i.id, i.name, v.role, i.added_by IS NULL AS own, v.text FROM library_items i
       CROSS JOIN library_versions v ON v.item_id = i.id AND v.set_at <= ?1 AND (v.replaced_at IS NULL OR v.replaced_at > ?1)
       WHERE i.id IN (SELECT value FROM json_each(?2)
                      UNION SELECT n.item_id FROM library_versions n WHERE n.replaced_at IS NULL AND n.role = 'tone')
         AND (i.retired_at IS NULL OR i.retired_at > ?1)`,
    )
    .bind(at, JSON.stringify([OWN_ITEM, ...picked]))
    .all<AgentFile>();
  return results;
}

interface Carried {
  /** The version its calls go by, whose questions they are read by. */
  readonly shape: CallKindShape;
  /** All it was sent; null where it can't be made again just as it was. */
  readonly sent: AgentSpec | null;
}

/** What a kind's calls go by now. Its files may have changed since, so its hash says whether they were found as they were. */
async function carriedBy(
  { db, keeper }: Keeping,
  row: AgentRow,
  { made }: Pick<Wanted, "made">,
): Promise<Carried | null> {
  const { kind_id: kind, kind_version: version, synced_at: at, live_hash: live } = row;
  if (version === null || at === null) return null;
  const [found] = await versionShapes(db, [{ kind, version }]);
  if (found === undefined) return null;
  const { shape } = found;
  if (made.state === "made" && live === (await hashOf(keeper, made.spec))) return { shape, sent: made.spec };
  const files = await filesAt(db, at, shape.library);
  const then = agentOf(kind, shape, filesFor(files, shape.library), rulesSent(row.rules_sent));
  const isAsItWas = then.state === "made" && live === (await hashOf(keeper, then.spec));
  return { shape, sent: isAsItWas ? then.spec : null };
}

/** Has every new call go by our words again. Calls name their version, so they are on them before it is current. */
async function wordsBack(
  keeping: Keeping,
  agent: string,
  { at, sent }: { readonly at: { kind: string; job: string }; readonly sent: AgentSpec },
): Promise<void> {
  const { keeper } = keeping;
  const version = await askOf(keeping, agent, () => keeper.save(agent, sent));
  // The version saved for the next change may be the one somebody changed: it is saved again when that is sent.
  if (!(await write(keeping, at, { live_version: version, next_version: null }))) throw new Stopped({ state: "later" });
  await askOf(keeping, agent, () => keeper.goLive(agent, version));
}

/** Whether a row is still as it was read: another job may have had it since. */
const isAsRead = (held: AgentRow, row: AgentRow): boolean =>
  (["agent_id", "live_version", "live_hash", "kind_version", "next_hash", "next_version", "asks_old"] as const).every(
    (name) => held[name] === row[name],
  );

/** What was found: nothing, or what somebody did, put right. `why` is of an outside call that did not go well. */
export type PutRight =
  | { readonly state: "as_it_was" | "edited" | "gone" }
  | { readonly state: "stopped"; readonly why: Failed; readonly isEdited: boolean };
const stopped = (why: Failed, isEdited = false): PutRight => ({ state: "stopped", why, isEdited });

interface Found {
  /** What of its words is not as its calls are to have them, and whose doing that is. */
  readonly words: readonly Edited[];
  readonly by: "somebody" | "maybe_us";
  /** What its calls are to be read for that is not there, or not as we asked it. */
  readonly results: readonly ResultChange[];
}

/** Reads the agent back: its questions always, and its words where we know them to the letter. */
async function readBack(
  { keeper, budget }: Keeping,
  { agent, row, made }: { readonly agent: string; readonly row: AgentRow; readonly made: Wanted["made"] },
  { shape, sent }: Carried,
): Promise<{ readonly found: Found } | { readonly why: Failed }> {
  const ask = async <Value>(call: () => Promise<Answered<Value>>): Promise<Answered<Value> | { state: "later" }> =>
    budget.spend(1) ? call() : { state: "later" };
  const results = await ask(() => keeper.resultChanges(agent, { ...shape, kind: row.kind_id }));
  if (results.state !== "done") return { why: results };
  // Those beside may be of the words before or the next, until a change is done and the calls on the old are over.
  const changed = results.value.filter(({ after }) => !(after && row.asks_old === 1));
  const found = { words: [], by: "somebody", results: changed } as const;
  if (sent === null) return { found };
  const words = await ask(() => keeper.edited(agent, sent));
  if (words.state !== "done") return { why: words };
  if (words.value.length === 0 || row.next_version === null) return { found: { ...found, words: words.value } };
  // The next change may be current, by a step whose answer was lost: that is ours, on its way or given up since.
  if (made.state !== "made" || row.next_hash !== (await hashOf(keeper, made.spec)))
    return { found: { ...found, words: words.value, by: "maybe_us" } };
  const next = await ask(() => keeper.edited(agent, made.spec));
  if (next.state !== "done") return { why: next };
  return { found: next.value.length === 0 ? found : { ...found, words: words.value } };
}

/** Holds an agent against what its calls go by, and puts back what is not as it was: the questions first. */
export async function putRight(keeping: Keeping, row: AgentRow, wanted: Pick<Wanted, "made">): Promise<PutRight> {
  const { agent_id: agent, kind_id: kind } = row;
  const before = agent === null ? null : await carriedBy(keeping, row, wanted);
  if (agent === null || before === null) return { state: "as_it_was" };
  const read = await readBack(keeping, { agent, row, made: wanted.made }, before);
  if ("why" in read) return stopped(read.why);
  const { words, by, results } = read.found;
  const { sent } = before;
  const edits = [...(by === "somebody" ? words : []), ...asEdits(results)];
  // A call found its version gone: only that was deleted, as the agent itself is there.
  const isVersionGone = row.live_version === null && sent !== null;
  const isToSend = sent !== null && (words.length > 0 || isVersionGone);
  if (edits.length === 0 && !isToSend) {
    if (sent !== null) await ourWordsBack(keeping, kind).run();
    return { state: "as_it_was" };
  }
  const job = crypto.randomUUID();
  const held = await hold(keeping, kind, job);
  if (held === null) return stopped({ state: "later" });
  const at = { kind, job };
  try {
    if (!isAsRead(held, row)) return stopped({ state: "later" });
    const kept = { kind, edits, sent: { brief: before.shape.brief, words: sent?.words ?? [] } };
    const isNew = edits.length > 0 && (await keepEdits(keeping, kept).run()).meta.changes === 1;
    for (const each of results) await change(keeping, agent, each);
    if (isToSend) await wordsBack(keeping, agent, { at, sent });
    // One kept before may be of words, which are not known to be back where we can't tell what they were.
    if (sent !== null || isNew) await ourWordsBack(keeping, kind).run();
    if (edits.length > 0) return { state: "edited" };
    return { state: isVersionGone ? "gone" : "as_it_was" };
  } catch (error) {
    if (!(error instanceof Stopped)) throw error;
    return stopped(error.why, edits.length > 0);
  } finally {
    await write(keeping, at, LET_GO);
  }
}
