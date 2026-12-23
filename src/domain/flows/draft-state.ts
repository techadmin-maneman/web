// The draft of a flow as it is shown before it is published: what it changes of the version in force, what stops it going
// live, and who changed it last (docs/decisions/0436-flows-as-data.md).

import { sha256Hex } from "../../lib/hash.ts";
import { publishFaults, type PublishFault } from "../../policy/flow-checks.ts";
import { flowChanges, type FlowChange } from "../../policy/flow-diff.ts";
import type { SettingLink } from "../../policy/flow-lengths.ts";
import type { FlowDefinition, StepLocks } from "../../policy/flows.ts";
import type { WordingStanding } from "../../policy/wording-standings.ts";
import { wordingStandings } from "../messages/wordings.ts";
import { stepMessages, type StepMessage, type StepMessages } from "./step-messages.ts";

/** Told apart by its text, so that an edit made from another is refused. */
export const markOf = (definition: string): Promise<string> => sha256Hex(definition);

interface Given {
  readonly locks: StepLocks | null;
  readonly valueOf: (link: SettingLink) => number | null;
  /** The version in force; null where it cannot be read. */
  readonly was: FlowDefinition | null;
}

/** What stops a version going live, from what its messages are and say, and where the settings stand. */
export function faultsOf(
  definition: FlowDefinition,
  { messages, times, standings }: StepMessages & { readonly standings: ReadonlyMap<string, WordingStanding> },
  given: Given,
): PublishFault[] {
  const named = (which: (message: StepMessage) => boolean): ReadonlySet<string> =>
    new Set(messages.flatMap((message) => (which(message) ? [message.template] : [])));
  return publishFaults(definition, {
    ...given,
    times,
    standings,
    approved: named(({ approved }) => approved),
    launches: named(({ consent }) => consent === "whatsapp_launches"),
  });
}

/** The same, its messages read for it. */
export async function faultsNow(db: D1Database, definition: FlowDefinition, given: Given): Promise<PublishFault[]> {
  const [said, standings] = await Promise.all([stepMessages(db, [definition]), wordingStandings(db)]);
  return faultsOf(definition, { ...said, standings }, given);
}

export interface DraftState {
  readonly changes: FlowChange[];
  readonly faults: PublishFault[];
  /** Who changed it last, as staff are known by, and when; null where the activity log no longer says. */
  readonly edited_by: string | null;
  readonly edited_at: string | null;
}

/** Where a draft stands against the version in force; null where either cannot be read. */
export async function draftState(
  db: D1Database,
  id: string,
  { was, now, faults }: { was: FlowDefinition | null; now: FlowDefinition | null; faults: PublishFault[] },
): Promise<DraftState | null> {
  if (was === null || now === null) return null;
  const edited = await db
    .prepare(
      `SELECT actor AS edited_by, at AS edited_at FROM audit_log
       WHERE subject_kind = 'flow' AND subject_id = ?1 AND action = 'flow.draft' ORDER BY at DESC LIMIT 1`,
    )
    .bind(id)
    .first<{ edited_by: string; edited_at: string }>();
  return {
    changes: flowChanges(was, now),
    faults,
    edited_by: edited?.edited_by ?? null,
    edited_at: edited?.edited_at ?? null,
  };
}
