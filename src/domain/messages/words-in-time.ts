// Whether a message's words are true of when the flows in force send it (docs/decisions/0442-new-wording-goes-to-whatsapp.md):
// asked before words are approved or gone back to, as the sender holds back what its words deny.

import type { TemplateForm } from "../../config/approved-templates.ts";
import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import { deniedIn } from "../../policy/flow-timing.ts";
import type { FlowDefinition } from "../../policy/flows.ts";
import { timesNamed, type TimeSaid } from "../../policy/time-words.ts";

type InEach = Readonly<Record<ChatLanguage, TemplateForm | null>>;

/** The times a message's words name, in either language. */
export const timesIn = ({ en, hi }: InEach): TimeSaid[] => [en, hi].flatMap((form) => timesNamed(form?.body ?? ""));

/** A flow as it is in force. */
export interface FlowInForce {
  readonly id: string;
  readonly version: number;
  readonly definition: FlowDefinition;
}

/** The flows that send a message now, a step switched off included. */
export const sendingIn = (
  flows: readonly {
    readonly id: string;
    readonly in_force: { readonly version: number; readonly definition: FlowDefinition | null } | null;
  }[],
  message: string,
): FlowInForce[] =>
  flows.flatMap(({ id, in_force }) => {
    const definition = in_force?.definition ?? null;
    return in_force !== null &&
      definition?.steps.some((step) => step.kind === "message" && step.template === message) === true
      ? [{ id, version: in_force.version, definition }]
      : [];
  });

export const areUntrue = (words: InEach, message: string, flows: readonly FlowInForce[]): boolean =>
  flows.some(({ definition }) => deniedIn(definition, message, timesIn(words)) !== null);
