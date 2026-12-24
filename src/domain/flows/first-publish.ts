// What a flow never published waits for before it can be (docs/decisions/0436-flows-as-data.md): the one thing to see to
// next, for the list of flows. Its own page tells each fault by its step (./draft-state.ts).

import type { PublishFault } from "../../policy/flow-checks.ts";
import type { SettingLink } from "../../policy/flow-lengths.ts";
import type { FlowDefinition } from "../../policy/flows.ts";
import type { WordingStanding } from "../../policy/wording-standings.ts";
import { wordingStandings } from "../messages/wordings.ts";
import { callsToApprove } from "./call-wordings.ts";
import { faultsNow } from "./draft-state.ts";
import type { Flow } from "./flows.ts";
import { stepMessages } from "./step-messages.ts";

/** Nothing in it to send; a step to put right; words of ours to see to; words WhatsApp has; nothing. */
export const FIRST_PUBLISH = ["empty", "steps", "words", "whatsapp", "ready"] as const;
export type FirstPublish = (typeof FIRST_PUBLISH)[number];

const isOfWords = ({ check }: PublishFault): boolean =>
  check === "words" || check === "approved" || check === "new_words";
/** Where words need nothing more of us: WhatsApp has them, or they are on their way to it. */
const ON_THEIR_WAY: ReadonlySet<WordingStanding | undefined> = new Set(["approved", "with_whatsapp"]);

/** Whether WhatsApp has the words of every step at fault: a message of the code's, or one ops wrote and sent it. */
function areWithWhatsApp(
  { steps }: FlowDefinition,
  faults: readonly PublishFault[],
  standings: ReadonlyMap<string, WordingStanding>,
): boolean {
  const templates = new Map(steps.flatMap((step) => (step.kind === "message" ? [[step.id, step.template]] : [])));
  return faults.every((fault) => {
    if (fault.check === "approved") return true;
    const template = "step" in fault ? templates.get(fault.step) : undefined;
    return template !== undefined && ON_THEIR_WAY.has(standings.get(template));
  });
}

function nextOf(
  definition: FlowDefinition,
  faults: readonly PublishFault[],
  standings: ReadonlyMap<string, WordingStanding>,
): FirstPublish {
  if (faults.some(({ check }) => check === "empty")) return "empty";
  if (!faults.every(isOfWords)) return "steps";
  if (faults.length === 0) return "ready";
  return areWithWhatsApp(definition, faults, standings) ? "whatsapp" : "words";
}

/**
 * What each flow never published waits for, by its ID; one whose draft cannot be read is left out, as its row says so.
 * `callsOn` is whether calls are placed at all.
 */
export async function firstPublishes(
  db: D1Database,
  flows: readonly Flow[],
  { valueOf, callsOn }: { valueOf: () => Promise<(link: SettingLink) => number | null>; callsOn: boolean },
): Promise<ReadonlyMap<string, FirstPublish>> {
  const waiting = flows.flatMap(({ in_force, draft, ...flow }) =>
    in_force === null && draft?.definition ? [{ ...flow, definition: draft.definition }] : [],
  );
  if (waiting.length === 0) return new Map();
  // Read once for them all, however many there are.
  const [standings, values, calls, messages] = await Promise.all([
    ...([wordingStandings(db), valueOf(), callsToApprove(db)] as const),
    stepMessages(
      db,
      waiting.map(({ definition }) => definition),
    ),
  ]);
  const next = waiting.map(async ({ id, definition, step_locks: locks, made }) => {
    const said = { ...messages, standings, callsToApprove: calls.get(id) ?? new Set<string>() };
    const faults = await faultsNow(db, id, definition, { locks, made, valueOf: values, was: null, callsOn, said });
    return [id, nextOf(definition, faults, standings)] as const;
  });
  return new Map(await Promise.all(next));
}
