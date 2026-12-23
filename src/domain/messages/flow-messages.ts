// Which messages ops may give new words (docs/decisions/0441-new-wording-goes-to-whatsapp.md): those a flow sends, the
// locked ones to read alone (docs/decisions/0437-flows-in-the-database.md).

import { isKnownTemplate, type TemplateName } from "../../config/message-templates.ts";
import type { Flow } from "../flows/flows.ts";

/** Whether a step's words are locked: in a flow no one may change, or one whose locks cannot be read, or by itself. */
const isLocked = ({ locked, step_locks: locks }: Flow, step: string): boolean =>
  locked || locks === null || locks[step] === "all";

/** Each message the flows send, now or in a draft, and whether its words are locked: a lock in any flow holds in all. */
export function flowMessages(flows: readonly Flow[]): ReadonlyMap<TemplateName, { readonly locked: boolean }> {
  const messages = new Map<TemplateName, { readonly locked: boolean }>();
  for (const flow of flows) {
    const steps = [flow.in_force, flow.draft].flatMap((version) => version?.definition?.steps ?? []);
    for (const step of steps) {
      if (step.kind !== "message" || !isKnownTemplate(step.template)) continue;
      const locked = isLocked(flow, step.id) || messages.get(step.template)?.locked === true;
      messages.set(step.template, { locked });
    }
  }
  return messages;
}
