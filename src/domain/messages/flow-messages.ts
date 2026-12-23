// Which messages ops may give new words (docs/decisions/0442-new-wording-goes-to-whatsapp.md): those a flow sends, the
// locked ones to read alone (docs/decisions/0437-locked-flows.md).

import { isKnownTemplate } from "../../config/message-templates.ts";
import { isAboutVisit } from "../../policy/flow-words.ts";
import type { FlowDefinition, StepLocks } from "../../policy/flows.ts";
import { isOwnMessage, type WordedMessage } from "../../policy/own-messages.ts";

interface Version {
  readonly definition: FlowDefinition | null;
}
/** What is asked of a flow here, as src/domain/flows/flows.ts reads one. */
interface LockedFlow {
  readonly id: string;
  readonly locked: boolean;
  /** Null where they cannot be read. */
  readonly step_locks: StepLocks | null;
  readonly in_force: Version | null;
  readonly draft: Version | null;
}

/** Whether a step's words are locked: in a flow no one may change, or one whose locks cannot be read, or by itself. */
export const isLocked = (
  { locked, step_locks: locks }: Pick<LockedFlow, "locked" | "step_locks">,
  step: string,
): boolean => locked || locks === null || locks[step] === "all";

/** Whether a flow has a lock and steps that cannot be read, so which message it locks is not known. */
export const hidesALock = ({ locked, step_locks: locks, in_force, draft }: LockedFlow): boolean =>
  (locked || locks === null || Object.keys(locks).length > 0) &&
  [in_force, draft].some((version) => version !== null && version.definition === null);

/** The flow and the step that send a message, by their IDs: what the console names it by. */
export interface SentBy {
  readonly flow: string;
  readonly step: string;
}
export interface FlowMessage extends SentBy {
  readonly locked: boolean;
  /** Whether every flow that sends it is about a visit, whose day its words may then say. */
  readonly aboutVisit: boolean;
}

/**
 * Each message the flows send, now or in a draft, by the first step that does, and whether its words are locked: a lock
 * in any flow holds in all, and one that cannot be placed holds every message.
 */
export function flowMessages(flows: readonly LockedFlow[]): ReadonlyMap<WordedMessage, FlowMessage> {
  const messages = new Map<WordedMessage, FlowMessage>();
  const allLocked = flows.some(hidesALock);
  for (const flow of flows) {
    const steps = [flow.in_force, flow.draft].flatMap((version) => {
      const definition = version?.definition ?? null;
      return definition === null ? [] : definition.steps.map((step) => ({ step, about: isAboutVisit(definition) }));
    });
    for (const { step, about } of steps) {
      if (step.kind !== "message" || !(isKnownTemplate(step.template) || isOwnMessage(step.template))) continue;
      const first = messages.get(step.template) ?? {
        flow: flow.id,
        step: step.id,
        locked: allLocked,
        aboutVisit: true,
      };
      messages.set(step.template, {
        ...first,
        locked: first.locked || isLocked(flow, step.id),
        aboutVisit: first.aboutVisit && about,
      });
    }
  }
  return messages;
}
