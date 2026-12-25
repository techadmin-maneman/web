// The agent of a kind whose newest words wait for somebody, refused or too long
// (docs/decisions/0457-an-agent-for-each-kind-of-call.md). Its calls go by the words before until then, so the daily look
// holds it against those, and puts them back where somebody changed them. ./keeping-agents.ts has nothing to send for it.

import type { CallKindShape } from "../../policy/call-kinds.ts";
import { agentOf, type AgentFile, type AgentSpec } from "../../policy/call-agents.ts";
import type { Answered, Edited, ResultChange } from "../../providers/calling/agents.ts";
import { asEdits, keepEdits, ourWordsBack } from "./agent-edits.ts";
import { versionShapes } from "./call-kinds.ts";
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

/** Whether nothing is sent for a kind until somebody acts: what it is to carry was refused, or is too long. */
export const waitsForSomebody = (row: AgentRow, made: Wanted["made"], hash: string | null): boolean =>
  made.state === "too_long" || (row.fault === "refused" && row.next_hash === hash);

/** The library's texts as they were in use at a time. */
async function filesAt(db: D1Database, at: string): Promise<readonly (AgentFile & { id: string; own: number })[]> {
  const { results } = await db
    .prepare(
      `SELECT i.id, i.name, v.role, i.added_by IS NULL AS own, v.text FROM library_items i
       JOIN library_versions v ON v.item_id = i.id AND v.set_at <= ?1 AND (v.replaced_at IS NULL OR v.replaced_at > ?1)
       WHERE i.retired_at IS NULL OR i.retired_at > ?1`,
    )
    .bind(at)
    .all<AgentFile & { id: string; own: number }>();
  return results;
}

interface Before {
  /** The version its calls go by, whose questions they are read by. */
  readonly shape: CallKindShape;
  /** All it was sent, with its hash; null where it can't be made again just as it was. */
  readonly sent: { readonly spec: AgentSpec; readonly hash: string } | null;
}

/** What a kind's calls go by now. Its files may have changed since, so its hash says whether they were found as they were. */
async function carried({ db, keeper }: Keeping, row: AgentRow, { made }: Wanted): Promise<Before | null> {
  const { kind_id: kind, kind_version: version, synced_at: at } = row;
  if (version === null) return null;
  const [found] = await versionShapes(db, [{ kind, version }]);
  if (found === undefined) return null;
  const { shape } = found;
  // A change that got as far as being live before it stopped: `live_hash` is of the words before it.
  const isNextLive = row.next_version !== null && row.next_version === row.live_version;
  if (made.state === "made") {
    const hash = await hashOf(keeper, made.spec);
    if (row.live_hash === hash || isNextLive) return { shape, sent: { spec: made.spec, hash } };
  }
  if (at === null || row.live_hash === null || isNextLive) return { shape, sent: null };
  const files = await filesAt(db, at);
  const picked = shape.library.flatMap((id) => files.filter((file) => file.id === id));
  const then = agentOf(kind, shape, [...files.filter(({ own }) => own === 1), ...picked]);
  const hash = then.state === "made" ? await hashOf(keeper, then.spec) : null;
  return { shape, sent: then.state === "made" && hash === row.live_hash ? { spec: then.spec, hash } : null };
}

/** Has every new call go by the words before again. Calls name their version, so they are on them before it is current. */
async function wordsBack(
  keeping: Keeping,
  agent: string,
  { at, sent: { spec, hash } }: { at: { kind: string; job: string }; sent: NonNullable<Before["sent"]> },
): Promise<void> {
  const { keeper } = keeping;
  const version = await askOf(keeping, agent, () => keeper.save(agent, spec));
  // The version saved for the newest may be the one somebody changed: it is saved again when they are sent.
  if (!(await write(keeping, at, { live_version: version, live_hash: hash, next_version: null })))
    throw new Stopped({ state: "later" });
  await askOf(keeping, agent, () => keeper.goLive(agent, version));
}

/** Whether a row is still as it was read: another job may have had it since. */
const isAsRead = (held: AgentRow, row: AgentRow): boolean =>
  (["agent_id", "live_version", "live_hash", "next_hash", "next_version", "fault"] as const).every(
    (name) => held[name] === row[name],
  );

/** What was found: nothing, or what somebody did, put right. `why` is of an outside call that did not go well. */
export type PutRight =
  | { readonly state: "as_it_was" | "edited" | "gone" }
  | { readonly state: "stopped"; readonly why: Failed; readonly isEdited: boolean };
const stopped = (why: Failed, isEdited = false): PutRight => ({ state: "stopped", why, isEdited });

interface Found {
  readonly before: Before;
  readonly words: readonly Edited[];
  /** What its calls are to be read for that is not there, or not as we asked it. */
  readonly results: readonly ResultChange[];
}

/** Reads the agent back: its questions always, and its words where we know them to the letter. */
async function readBack(
  { keeper, budget }: Keeping,
  agent: string,
  before: Before,
): Promise<{ readonly found: Found } | { readonly why: Failed }> {
  const ask = async <Value>(call: () => Promise<Answered<Value>>): Promise<Answered<Value> | { state: "later" }> =>
    budget.spend(1) ? call() : { state: "later" };
  const results = await ask(() => keeper.resultChanges(agent, before.shape));
  if (results.state !== "done") return { why: results };
  const { sent } = before;
  const words = sent === null ? null : await ask(() => keeper.edited(agent, sent.spec));
  if (words !== null && words.state !== "done") return { why: words };
  // Those it has beside may be of the newest words, sent before the rest was refused: no call is read by them.
  return {
    found: { before, words: words?.value ?? [], results: results.value.filter(({ after }) => !after) },
  };
}

/** Holds an agent against the words its calls go by, and puts back what is not as it was: the questions first. */
export async function putRightBefore(keeping: Keeping, row: AgentRow, wanted: Wanted): Promise<PutRight> {
  const { agent_id: agent, kind_id: kind } = row;
  const before = agent === null ? null : await carried(keeping, row, wanted);
  if (agent === null || before === null) return { state: "as_it_was" };
  const read = await readBack(keeping, agent, before);
  if ("why" in read) return stopped(read.why);
  const { words, results } = read.found;
  const { sent } = before;
  const edits = [...words, ...asEdits(results)];
  // A call found its version gone: only that was deleted, as the agent itself is there.
  const isVersionGone = row.live_version === null && sent !== null;
  if (edits.length === 0 && !isVersionGone) {
    if (sent !== null) await ourWordsBack(keeping, kind).run();
    return { state: "as_it_was" };
  }
  const job = crypto.randomUUID();
  const held = await hold(keeping, kind, job);
  if (held === null) return stopped({ state: "later" });
  const at = { kind, job };
  try {
    if (!isAsRead(held, row)) return stopped({ state: "later" });
    const kept = { kind, edits, sent: { brief: before.shape.brief, words: sent?.spec.words ?? [] } };
    const isNew = edits.length > 0 && (await keepEdits(keeping, kept, "none waits").run()).meta.changes === 1;
    for (const each of results) await change(keeping, agent, each);
    if (sent !== null && (words.length > 0 || isVersionGone)) await wordsBack(keeping, agent, { at, sent });
    // One kept before may be of words, which are not known to be back where we can't tell what they were.
    if (sent !== null || isNew) await ourWordsBack(keeping, kind).run();
    return { state: edits.length > 0 ? "edited" : "gone" };
  } catch (error) {
    if (!(error instanceof Stopped)) throw error;
    return stopped(error.why, edits.length > 0);
  } finally {
    await write(keeping, at, LET_GO);
  }
}
