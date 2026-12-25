// How the agent of a kind of call stands, for the kind's page and the list
// (docs/decisions/0457-an-agent-for-each-kind-of-call.md): whether calls go by what was approved, why not, and what
// somebody changed of it at the provider. A refusal is tried again from here too.

import { z } from "zod";
import { DAY_MS } from "../../lib/durations.ts";
import type { Rows } from "../../lib/rows.ts";
import { storedJson } from "../../lib/stored-json.ts";
import type { AgentKeeper } from "../../providers/calling/agents.ts";
import type { Team } from "../../policy/call-kinds.ts";
import { pagesLong } from "../../policy/library.ts";
import { ITS_OWN } from "../flows/drafts.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";
import type { CallKind } from "./call-kinds.ts";
import { agentRows, FAULTS, hashOf, isWaiting, wantedAgents, type AgentRow, type Wanted } from "./keeping-agents.ts";

/** How long what was changed at the provider is told of. */
const TOLD_FOR_MS = 7 * DAY_MS;

export interface AgentStanding {
  /** `not_updated` waits for somebody; every other comes right by itself. */
  readonly state: "up_to_date" | "updating" | "getting_ready" | "not_updated";
  /**
   * Whether its calls wait, as no words are live yet, or a wish not to be called would not be heard on them; else they go
   * by the words before.
   */
  readonly waits: boolean;
  /** When it was last brought in step; null until it was. */
  readonly synced: string | null;
  /**
   * `too_long` is by about how many pages its library files are, and the longest; `again` whether it was refused, sent
   * again and refused.
   */
  readonly fault: {
    readonly why: (typeof FAULTS)[number];
    readonly too_long: {
      readonly pages: number;
      readonly longest: { readonly id: string; readonly name: string };
    } | null;
    readonly again: boolean;
    readonly since: string;
  } | null;
}

/** Whether what a row was last refused is what its agent is still to carry: a change since is another matter. */
function isOfNow(row: AgentRow, made: Wanted["made"], hash: string | null): boolean {
  if (row.fault === "unreachable") return true;
  if (row.fault === "refused") return row.next_hash === hash;
  return made.state === "too_long" && row.fault_detail === String(made.over);
}

interface Asked {
  readonly made: Wanted["made"];
  /** Of what it is to carry now; null where that is too long. */
  readonly hash: string | null;
  /** Whether what somebody changed of it at the provider is not put back yet. */
  readonly isTheirs: boolean;
}

function standingOf(row: AgentRow | undefined, { made, hash, isTheirs }: Asked): AgentStanding {
  if (row === undefined) return { state: "getting_ready", waits: true, synced: null, fault: null };
  const { fault_since: since, synced_at: synced } = row;
  const why = FAULTS.find((each) => each === row.fault);
  const fault =
    why === undefined || since === null || !isOfNow(row, made, hash)
      ? null
      : {
          why,
          too_long: made.state === "too_long" ? { pages: pagesLong(made.over), longest: made.longest } : null,
          again: why === "refused" && row.again_hash === hash,
          since,
        };
  const waits = isWaiting(row);
  if (fault !== null && fault.why !== "unreachable") return { state: "not_updated", waits, synced, fault };
  if (waits) return { state: "getting_ready", waits, synced, fault };
  const isInStep = hash !== null && row.live_hash === hash && row.next_hash === null && !isTheirs;
  return { state: isInStep ? "up_to_date" : "updating", waits, synced, fault };
}

/** How each kind's agent stands, by the kind's ID. One retired or never approved has none to speak of. */
export async function agentStandings(db: D1Database, keeper: AgentKeeper): Promise<ReadonlyMap<string, AgentStanding>> {
  const [rows, wanted] = await Promise.all([agentRows(db, keeper.name), wantedAgents(db)]);
  const { results } = await db
    .prepare(
      `SELECT kind_id FROM call_agent_edits
       WHERE kind_id IN (SELECT value FROM json_each(?1)) AND provider = ?2 AND put_back_at IS NULL`,
    )
    .bind(JSON.stringify(wanted.map(({ kind }) => kind.id)), keeper.name)
    .all<Pick<Rows["call_agent_edits"], "kind_id">>();
  const theirs = new Set(results.map(({ kind_id }) => kind_id));
  return new Map(
    await Promise.all(
      wanted.map(async ({ kind, made }) => {
        const hash = made.state === "made" ? await hashOf(keeper, made.spec) : null;
        return [kind.id, standingOf(rows.get(kind.id), { made, hash, isTheirs: theirs.has(kind.id) })] as const;
      }),
    ),
  );
}

/** Kinds of call with whether the calls of each wait, as its agent is not ready to place them; none does with no provider. */
export async function withWaits<Kind extends { readonly id: string }>(
  db: D1Database,
  keeper: AgentKeeper | null,
  kinds: readonly Kind[],
): Promise<(Kind & { waits: boolean })[]> {
  const rows = keeper === null ? null : await agentRows(db, keeper.name);
  return kinds.map((kind) => {
    const row = rows?.get(kind.id);
    return { ...kind, waits: rows !== null && (row === undefined || isWaiting(row)) };
  });
}

const Parts = z.array(z.object({ part: z.enum(["opening_en", "opening_hi", "brief", "other"]), now: z.string() }));

export interface ChangedOutside {
  readonly found: string;
  /** When ours was live again; null until then. */
  readonly put_back: string | null;
  readonly parts: z.infer<typeof Parts>;
}

/**
 * What was last changed of each kind's agent at the provider, by the kind's ID: until ours is live again, and then for a
 * week from when it was found, or until somebody changes the kind.
 */
export async function changedOutside(
  db: D1Database,
  { provider, kinds, now }: { readonly provider: string; readonly kinds: readonly CallKind[]; readonly now: Date },
): Promise<ReadonlyMap<string, ChangedOutside>> {
  const { results } = await db
    .prepare(
      `SELECT kind_id, parts, found_at, put_back_at FROM call_agent_edits
       WHERE kind_id IN (SELECT value FROM json_each(?1)) AND (found_at > ?2 OR put_back_at IS NULL) AND provider = ?3 ORDER BY found_at`,
    )
    .bind(JSON.stringify(kinds.map(({ id }) => id)), new Date(now.getTime() - TOLD_FOR_MS).toISOString(), provider)
    .all<Pick<Rows["call_agent_edits"], "kind_id" | "parts" | "found_at" | "put_back_at">>();
  const last = new Map(results.map((row) => [row.kind_id, row]));
  return new Map(
    kinds.flatMap(({ id, draft, live }) => {
      const row = last.get(id);
      if (row === undefined) return [];
      const isSince = [draft?.set?.at, live?.approved?.at].some((at) => at !== undefined && at > row.found_at);
      if (isSince && row.put_back_at !== null) return [];
      const parts = storedJson(Parts, row.parts, "call_agent_edits.parts");
      return [[id, { found: row.found_at, put_back: row.put_back_at, parts }] as const];
    }),
  );
}

/** Whether it has words of ours to read, and to use as a draft, and not only what the console has no words for. */
export const hasOurWords = (changed: ChangedOutside | undefined): boolean =>
  changed?.parts.some(({ part }) => part !== "other") ?? false;

/** Has what the provider refused sent again as it is; `conflict` where nothing is refused any more. */
export async function tryAgentAgain(
  db: D1Database,
  { id, team, provider }: { readonly id: string; readonly team: Team; readonly provider: string },
  written: Written,
): Promise<{ readonly outcome: "done" | "conflict" }> {
  const [cleared] = await db.batch([
    db
      .prepare(
        `UPDATE call_agents SET fault = NULL, fault_detail = NULL, fault_since = NULL, try_at = NULL,
           again_hash = next_hash
         WHERE kind_id = ?1 AND provider = ?2 AND fault = 'refused'
           AND EXISTS (SELECT 1 FROM call_kinds WHERE id = ?1 AND team = ?3 AND retired_at IS NULL)`,
      )
      .bind(id, provider, team),
    auditStatementWhen(db, opsEntry(written, "call_kind.try_again", { kind: "call_kind", id }), written.now, ITS_OWN),
  ]);
  return { outcome: cleared?.meta.changes === 1 ? "done" : "conflict" };
}
