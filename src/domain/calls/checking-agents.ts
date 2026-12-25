// The daily look at our agents at the calling provider (docs/decisions/0457-an-agent-for-each-kind-of-call.md): one
// changed there is put back, one deleted is made again, one made twice is deleted, and so is that of a kind retired a
// month. What is to be sent again is only marked here: ./keeping-agents.ts sends it. A look that could not be finished
// says why, and the next goes on with the agents not looked at.

import { DAY_MS } from "../../lib/durations.ts";
import type { Answered, Edited } from "../../providers/calling/agents.ts";
import { asEdits, keepEdits } from "./agent-edits.ts";
import { putRightBefore, waitsForSomebody } from "./agents-before.ts";
import { listCallKinds } from "./call-kinds.ts";
import {
  agentRows,
  hashOf,
  wantedAgents,
  type AgentRow,
  type Failed,
  type Keeping,
  type Wanted,
} from "./keeping-agents.ts";

/** How long a retired kind's agent is kept, for it may come back. */
const RETIRED_KEPT_MS = 30 * DAY_MS;

interface AgentFound {
  readonly kind: string;
  /** `refused` is of a step of the look itself, which the provider would not have: to look again soon is no use. */
  readonly found: "edited" | "gone" | "twice" | "refused";
}
/** Why an agent was not looked at: the provider did not answer, or would not have our key, or its turn is the next run's. */
type Left = "unreachable" | "key_refused" | "later";
export interface Checked {
  readonly found: readonly AgentFound[];
  /** Null where all were looked at. */
  readonly left: Left | null;
}
const leftBy = (answered: Answered<unknown> | Failed | null): Left => {
  if (answered === null || answered.state === "later") return "later";
  return answered.state === "key_refused" ? "key_refused" : "unreachable";
};
/** A step of the look at one kind's agent that did not go well: told of where it was refused, and else for the next look. */
const notLooked = (kind: string, answered: Answered<unknown> | Failed | null): AgentFound | { readonly left: Left } =>
  answered?.state === "refused" ? { kind, found: "refused" } : { left: leftBy(answered) };

/**
 * Marks an agent as not in step, with `kept` written only where it was: not one a job has, or has begun to change since
 * its row was read. `isGone` is whether there is none any more.
 */
async function toSendAgain(
  { db, keeper, now }: Keeping,
  row: AgentRow,
  isGone: boolean,
  kept: readonly D1PreparedStatement[] = [],
): Promise<boolean> {
  const marked = db
    .prepare(
      `UPDATE call_agents SET live_hash = NULL, next_hash = NULL, next_version = NULL, fault = NULL, fault_detail = NULL,
         fault_since = NULL, try_at = NULL, asks_old = iif(?5, 0, asks_old), agent_id = iif(?5, NULL, agent_id),
         live_version = iif(?5, NULL, live_version), synced_at = iif(?5, NULL, synced_at)
       WHERE kind_id = ?1 AND provider = ?2 AND agent_id IS ?3 AND (held_until IS NULL OR held_until <= ?4)
         AND live_hash IS ?6 AND next_hash IS ?7`,
    )
    .bind(row.kind_id, keeper.name, row.agent_id, now.toISOString(), isGone ? 1 : 0, row.live_hash, row.next_hash);
  const [done] = await db.batch([marked, ...kept]);
  return done?.meta.changes === 1;
}

/** What was changed at the provider of an agent that was in step, its words and what its calls are read for. */
async function editsOf(
  { keeper, budget }: Keeping,
  { id, asksOld }: { readonly id: string; readonly asksOld: boolean },
  { made }: Wanted,
): Promise<Answered<readonly Edited[]> | null> {
  if (made.state !== "made" || !budget.spend(2)) return null;
  const words = await keeper.edited(id, made.spec);
  if (words.state !== "done") return words;
  const results = await keeper.resultChanges(id, made.spec);
  if (results.state !== "done") return results;
  // Those of the words before are ours too, until the calls that went on them are over.
  const changed = results.value.filter(({ after }) => !(after && asksOld));
  return { state: "done", value: [...words.value, ...asEdits(changed)] };
}

type Looked = AgentFound | { readonly left: Left } | null;

/** The look at one whose newest words wait for somebody, whose calls go by the words before. */
async function lookAtBefore(keeping: Keeping, row: AgentRow, wanted: Wanted): Promise<readonly Looked[]> {
  const { kind_id: kind } = row;
  const put = await putRightBefore(keeping, row, wanted);
  if (put.state === "as_it_was") return [];
  if (put.state !== "stopped") return [{ kind, found: put.state }];
  return [...(put.isEdited ? [{ kind, found: "edited" } as const] : []), notLooked(kind, put.why)];
}

async function lookAt(keeping: Keeping, row: AgentRow, wanted: Wanted): Promise<Looked> {
  const { keeper } = keeping;
  const { agent_id: id, kind_id: kind } = row;
  if (id === null || wanted.made.state !== "made") return null;
  // One on its way has its questions put right as it is brought in step, and its words are sent again.
  if (row.next_hash !== null || row.live_hash !== (await hashOf(keeper, wanted.made.spec))) return null;
  const marked = async (found: "edited" | "gone", isGone: boolean, kept?: D1PreparedStatement): Promise<Looked> =>
    (await toSendAgain(keeping, row, isGone, kept === undefined ? [] : [kept])) ? { kind, found } : { left: "later" };
  const edits = await editsOf(keeping, { id, asksOld: row.asks_old === 1 }, wanted);
  if (edits?.state === "gone") return marked("gone", true);
  if (edits?.state !== "done") return notLooked(kind, edits);
  // A call found its version gone, and it is there as we sent it: only the version was deleted.
  if (edits.value.length === 0) return row.live_version === null ? marked("gone", false) : null;
  const sent = { brief: wanted.kind.live?.shape.brief ?? "", words: wanted.made.spec.words };
  const kept = keepEdits(keeping, { kind, edits: edits.value, sent }, "it was marked");
  return marked("edited", false, kept);
}

async function lookAtOne(keeping: Keeping, row: AgentRow, want: Wanted): Promise<readonly Looked[]> {
  const hash = want.made.state === "made" ? await hashOf(keeping.keeper, want.made.spec) : null;
  return waitsForSomebody(row, want.made, hash) ? lookAtBefore(keeping, row, want) : [await lookAt(keeping, row, want)];
}

/** One outside call that deletes a kind's agent; null once it is gone, else why it is not. */
async function removed({ keeper, budget }: Keeping, { id, kind }: { id: string; kind: string }): Promise<Looked> {
  const answered = budget.spend(1) ? await keeper.remove(id) : null;
  return answered?.state === "done" || answered?.state === "gone" ? null : notLooked(kind, answered);
}

/** What is to be done for one agent by the provider's list, whatever its row says of it, and then for its words. */
async function checkOne(
  keeping: Keeping,
  row: AgentRow,
  { listed, isLongRetired, want }: { listed: ReadonlySet<string>; isLongRetired: boolean; want: Wanted | undefined },
): Promise<readonly Looked[]> {
  const { agent_id: id, kind_id: kind } = row;
  if (id === null) return [];
  if (!listed.has(id)) {
    if (!(await toSendAgain(keeping, row, true))) return [{ left: "later" }];
    // Nobody is to be told of a retired kind's: it is made again only if the kind comes back.
    return want === undefined ? [] : [{ kind, found: "gone" }];
  }
  if (isLongRetired) {
    const left = await removed(keeping, { id, kind });
    if (left !== null) return [left];
    return (await toSendAgain(keeping, row, true)) ? [] : [{ left: "later" }];
  }
  const looked = want === undefined ? [] : await lookAtOne(keeping, row, want);
  if (looked.some((one) => one !== null && "left" in one)) return looked;
  // After it was read, so that an address given back is told of first. Whatever state its last change is in.
  const quiet = keeping.budget.spend(1) ? await keeping.keeper.tellNobody(id) : null;
  return quiet?.state === "done" || quiet?.state === "gone" ? looked : [...looked, notLooked(kind, quiet)];
}

/** Deletes each agent in our name that no row of ours has: a second, or one whose answer was lost, of a kind long retired. */
async function removeOthers(
  keeping: Keeping,
  listed: readonly { readonly id: string; readonly kind: string }[],
  { rows, retired }: { rows: ReadonlyMap<string, AgentRow>; retired: ReadonlyMap<string, boolean> },
): Promise<readonly Looked[]> {
  const did: Looked[] = [];
  for (const { id, kind } of listed) {
    const ours = rows.get(kind)?.agent_id ?? null;
    const isLongRetired = retired.get(kind);
    // One of no kind we have is not ours to touch, and one of a kind in use may be found by the job that makes it.
    if (isLongRetired === undefined || ours === id || (ours === null && !isLongRetired)) continue;
    const left = await removed(keeping, { id, kind });
    if (left !== null) did.push(left);
    else if (ours !== null) did.push({ kind, found: "twice" });
  }
  return did;
}

/**
 * Looks at every agent of ours, as far as the run's outside calls go; what it found, for whoever tells of it. One looked
 * at whole `since` is not looked at again.
 */
export async function checkAgents(keeping: Keeping, since: Date | null = null): Promise<Checked> {
  const { db, keeper, budget, now } = keeping;
  // Read before the provider's list, so that one made meanwhile is not taken for a second.
  const rows = await agentRows(db, keeper.name);
  const isLong = (at: string): boolean => now.getTime() - Date.parse(at) >= RETIRED_KEPT_MS;
  const kinds = await listCallKinds(db);
  const retired = new Map(kinds.map(({ id, retired: by }) => [id, by !== null && isLong(by.at)]));
  const listed = budget.spend(1) ? await keeper.list() : null;
  if (listed?.state !== "done") return { found: [], left: leftBy(listed) };
  const looked = [...(await removeOthers(keeping, listed.value, { rows, retired }))];
  const wanted = new Map((await wantedAgents(db)).map((each) => [each.kind.id, each]));
  const ids = new Set(listed.value.map(({ id }) => id));
  for (const row of rows.values()) {
    if (since !== null && row.looked_at !== null && row.looked_at >= since.toISOString()) continue;
    const isLongRetired = retired.get(row.kind_id) === true;
    const all = await checkOne(keeping, row, { listed: ids, isLongRetired, want: wanted.get(row.kind_id) });
    looked.push(...all);
    if (all.every((one) => one === null || "found" in one))
      await db
        .prepare("UPDATE call_agents SET looked_at = ?3 WHERE kind_id = ?1 AND provider = ?2")
        .bind(row.kind_id, keeper.name, now.toISOString())
        .run();
  }
  const lefts = looked.flatMap((one) => (one !== null && "left" in one ? [one.left] : []));
  return {
    found: looked.filter((one) => one !== null && "found" in one),
    left: lefts.find((left) => left !== "later") ?? lefts[0] ?? null,
  };
}
