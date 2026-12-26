// The draft of a flow as it is shown before it is published: what it changes of the version in force, what stops it going
// live, and who changed it last (docs/decisions/0436-flows-as-data.md).

import { sha256Hex } from "../../lib/hash.ts";
import { publishFaults, type PublishFault } from "../../policy/flow-checks.ts";
import { flowChanges, type FlowChange } from "../../policy/flow-diff.ts";
import type { SettingLink } from "../../policy/flow-lengths.ts";
import { withKindsAnswers } from "../../policy/flow-kinds.ts";
import type { FlowDefinition, StepLocks } from "../../policy/flows.ts";
import type { WordingStanding } from "../../policy/wording-standings.ts";
import { wordingStandings } from "../messages/wordings.ts";
import { callsToApprove } from "./call-wordings.ts";
import { kindsNow } from "./kinds-now.ts";
import { publishWordProblems } from "./publish-words.ts";
import { stepMessages, type StepMessage, type StepMessages } from "./step-messages.ts";

/** Told apart by its text, so that an edit made from another is refused. */
export const markOf = (definition: string): Promise<string> => sha256Hex(definition);

interface Given {
  readonly locks: StepLocks | null;
  /** Whether ops made it, rather than a release. */
  readonly made: boolean;
  readonly valueOf: (link: SettingLink) => number | null;
  /** The version in force; null where it cannot be read. */
  readonly was: FlowDefinition | null;
  /** Whether calls are placed at all. */
  readonly callsOn: boolean;
  /** What its messages are and say, and where their new words stand; read where not given. */
  readonly said?: Said;
}

type Said = StepMessages & {
  readonly standings: ReadonlyMap<string, WordingStanding>;
  /** The calls whose new words no one has approved, by step. */
  readonly callsToApprove: ReadonlySet<string>;
};

async function saidIn(db: D1Database, flow: string, definition: FlowDefinition): Promise<Said> {
  const [said, standings, calls] = await Promise.all([
    stepMessages(db, [definition]),
    wordingStandings(db),
    callsToApprove(db),
  ]);
  return { ...said, standings, callsToApprove: calls.get(flow) ?? new Set() };
}

/** What stops a version of a flow going live, from its messages, the words ops wrote and where the settings stand. */
export async function faultsNow(
  db: D1Database,
  flow: string,
  definition: FlowDefinition,
  { said, ...given }: Given,
): Promise<PublishFault[]> {
  const [{ messages, times, standings, callsToApprove: calls }, words, kinds] = await Promise.all([
    said ?? saidIn(db, flow, definition),
    publishWordProblems(db, flow, definition),
    kindsNow(db),
  ]);
  const named = (which: (message: StepMessage) => boolean): ReadonlySet<string> =>
    new Set(messages.flatMap((message) => (which(message) ? [message.template] : [])));
  const faults = publishFaults(withKindsAnswers(definition, kinds), {
    ...given,
    kinds,
    times,
    standings,
    callsToApprove: calls,
    approved: named(({ approved }) => approved),
    launches: named(({ consent }) => consent === "whatsapp_launches"),
  });
  // One whose own words may not go out is told of once, though WhatsApp has not approved them either: by where its new
  // words stand, if it has any, as those are what ops see to.
  const renewed = new Set(faults.flatMap((fault) => (fault.check === "new_words" ? [fault.step] : [])));
  const held = words.filter(({ step }) => !renewed.has(step));
  const told = new Set(words.map(({ step }) => step));
  return [
    ...faults.filter((fault) => fault.check !== "approved" || !told.has(fault.step)),
    ...held.map((problem) => ({ check: "words" as const, ...problem })),
  ];
}

export interface DraftState {
  readonly changes: FlowChange[];
  readonly faults: PublishFault[];
  /** Who changed it last, as staff are known by, and when; null where the activity log no longer says. */
  readonly edited_by: string | null;
  readonly edited_at: string | null;
}

interface Stands {
  /** Undefined for a flow never published, of which nothing is changed. */
  readonly was: FlowDefinition | null | undefined;
  readonly now: FlowDefinition | null;
  readonly faults: PublishFault[];
}

/** Where a draft stands against the version in force; null where either cannot be read. */
export async function draftState(db: D1Database, id: string, { was, now, faults }: Stands): Promise<DraftState | null> {
  if (was === null || now === null) return null;
  const edited = await db
    .prepare(
      `SELECT actor AS edited_by, at AS edited_at FROM audit_log
       WHERE subject_kind = 'flow' AND subject_id = ?1 AND action = 'flow.draft' ORDER BY at DESC LIMIT 1`,
    )
    .bind(id)
    .first<{ edited_by: string; edited_at: string }>();
  return {
    changes: was === undefined ? [] : flowChanges(was, now),
    faults,
    edited_by: edited?.edited_by ?? null,
    edited_at: edited?.edited_at ?? null,
  };
}
