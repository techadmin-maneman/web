// Rings one of the team by a kind's words before clients' calls go by them (docs/decisions/0467-a-change-is-tried-first.md).
// The version is saved at the provider and never made live, and a kind's row is told of nothing but its agent and the
// questions added: what its calls go by is ./keeping-agents.ts's alone.

import type { AgentSpec } from "../../policy/call-agents.ts";
import type { AgentVersion, CallingProvider, CallToPlace } from "../../providers/calling/index.ts";
import {
  agentFor,
  askOf,
  change,
  hashOf,
  hold,
  LET_GO,
  Stopped,
  write,
  type AgentRow,
  type Changes,
  type Keeping,
} from "./keeping-agents.ts";

/** What a try's hold of a kind is named by, before its ID: another try waits for it, and for no other job's. */
const HELD_AS = "try:";
/** What the provider has a try by. */
export const referenceOfTry = (id: string): string => `${HELD_AS}${id}`;
/** How often, and how long together, a try waits for another's hold. */
const WAIT_MS = 2000;
const WAITS = 15;

interface Ringing extends Keeping {
  readonly provider: CallingProvider;
  readonly pause: (ms: number) => Promise<void>;
}
interface TryToRing {
  /** Its row's, written as `placing` before anything is asked of the provider. */
  readonly id: string;
  readonly spec: AgentSpec;
  readonly call: Omit<CallToPlace, "kind" | "reference">;
  /** Asked once more before the ring, as the hours may end, or the phone be another's, while it waits. */
  readonly mayStill: () => Promise<boolean>;
}

/** Takes the kind for a try; null where the job that keeps the agents has it, or another try has it still. */
async function holdFor(ringing: Ringing, kind: string, job: string): Promise<AgentRow | null> {
  for (let left = WAITS; ; left -= 1) {
    const held = await hold(ringing, kind, job);
    if (held !== null) return held;
    const by = await ringing.db
      .prepare("SELECT held_by FROM call_agents WHERE kind_id = ?1 AND provider = ?2")
      .bind(kind, ringing.keeper.name)
      .first<string | null>("held_by");
    // Let go since, where nobody has it.
    if (left === 0 || (by !== null && !by.startsWith(HELD_AS))) return null;
    await ringing.pause(WAIT_MS);
  }
}

/** The version a try before this one saved, where all that would be sent is the same; null where there is none. */
const savedBefore = ({ db, keeper }: Ringing, kind: string, agent: string, hash: string): Promise<string | null> =>
  db
    .prepare(
      `SELECT agent_version FROM call_tries
       WHERE kind_id = ?1 AND provider = ?2 AND agent_id = ?3 AND sent_hash = ?4 AND agent_version IS NOT NULL
       ORDER BY placed_at DESC LIMIT 1`,
    )
    .bind(kind, keeper.name, agent, hash)
    .first<string>("agent_version");

/** The agent and the version a try is to go by, each step written down as it is done. One not done throws `Stopped`. */
async function readied(ringing: Ringing, { id, spec }: TryToRing, held: AgentRow, job: string): Promise<AgentVersion> {
  const { db, keeper } = ringing;
  const keep = async (changes: Changes): Promise<void> => {
    if (!(await write(ringing, { kind: spec.kind, job }, changes))) throw new Stopped({ state: "later" });
  };
  const agent = await agentFor(ringing, spec, held.agent_id);
  if (held.agent_id === null) await keep({ agent_id: agent });
  const version =
    (await savedBefore(ringing, spec.kind, agent, await hashOf(keeper, spec))) ??
    (await askOf(ringing, agent, () => keeper.save(agent, spec)));
  await db
    .prepare("UPDATE call_tries SET agent_id = ?2, agent_version = ?3 WHERE id = ?1")
    .bind(id, agent, version)
    .run();
  const changes = await askOf(ringing, agent, () => keeper.resultChanges(agent, spec));
  const added = changes.filter(({ after }) => !after);
  // Said first, so that the daily look takes none of them for somebody's own.
  if (added.length > 0) await keep({ asks_old: 1 });
  for (const each of added) await change(ringing, agent, each);
  return { id: agent, version };
}

/** The same with the kind held, and let go before anybody is rung; `held` where another has it, null where it could not be readied. */
async function readiedAlone(ringing: Ringing, given: TryToRing): Promise<AgentVersion | "held" | null> {
  const { kind } = given.spec;
  const job = referenceOfTry(given.id);
  const held = await holdFor(ringing, kind, job);
  if (held === null) {
    ringing.log.warn("call_try_held", { kind });
    return "held";
  }
  try {
    return await readied(ringing, given, held, job);
  } catch (error) {
    if (!(error instanceof Stopped)) throw error;
    ringing.log.warn("call_try_not_ready", { kind, state: error.why.state });
    return null;
  } finally {
    await write(ringing, { kind, job }, LET_GO);
  }
}

export type TryRung = "calling" | "placing" | "not_placed" | "held";
/**
 * Rings a try whose row is `placing`, and says where that stands now. One whose ring was not answered stays `placing`, as
 * the phone may be ringing: it is looked for, and never placed again. `held` is one not placed as its kind is being
 * changed at the provider, which is soon over.
 */
export async function ringTry(ringing: Ringing, given: TryToRing): Promise<TryRung> {
  const { db, provider, now } = ringing;
  const notPlaced = db
    .prepare("UPDATE call_tries SET state = 'not_placed', ended_at = ?2 WHERE id = ?1 AND state = 'placing'")
    .bind(given.id, now.toISOString());
  let readied: AgentVersion | "held" | null;
  let agent: AgentVersion | null;
  try {
    readied = await readiedAlone(ringing, given);
    agent = readied === "held" || !(await given.mayStill()) ? null : readied;
  } catch (error) {
    // Nobody was rung: left as `placing`, it would keep the phone from the next try.
    await notPlaced.run();
    throw error;
  }
  const placed =
    agent === null ? null : await provider.placeTry({ ...given.call, reference: referenceOfTry(given.id) }, agent);
  if (placed?.state === "unknown") return "placing";
  if (placed?.state === "placed") {
    await db
      .prepare("UPDATE call_tries SET state = 'calling', provider_call_id = ?2 WHERE id = ?1 AND state = 'placing'")
      .bind(given.id, placed.id)
      .run();
    return "calling";
  }
  if (placed !== null) ringing.log.warn("call_try_not_placed", placed);
  await db.batch([
    notPlaced,
    // Its version is not there any more: the next try saves it again.
    ...(placed?.state === "gone" && agent !== null
      ? [
          db
            .prepare(
              "UPDATE call_tries SET agent_version = NULL WHERE kind_id = ?1 AND agent_id = ?2 AND agent_version = ?3",
            )
            .bind(given.spec.kind, agent.id, agent.version),
        ]
      : []),
  ]);
  return readied === "held" ? "held" : "not_placed";
}
