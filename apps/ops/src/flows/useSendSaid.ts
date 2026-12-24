// The step of a new message or call, sent once its words are kept (./AddMessage.tsx, ./AddCall.tsx), as often as Add is
// pressed.

import { useRef } from "react";
import type { FlowDefinition, FlowStep } from "@rules/policy/flows.ts";
import { sendAdded, type AddTo } from "./adding.ts";
import type { Sent } from "./editing.ts";

interface Press {
  /** All that was typed and chosen, to tell a press from one that differs. */
  readonly as: string;
  readonly isIt: (step: FlowStep) => boolean;
}

export function useSendSaid({ flow, editing }: AddTo, reread: () => Promise<void>) {
  // The presses that may have landed though they were not said to: never one refused for the flow as it stood.
  const unsure = useRef<Press[]>([]);
  return {
    /** Where an earlier press landed though no answer came: added, or in the flow otherwise than it reads now. */
    landed: (as: string): Sent | null => {
      // The last of them: a press is sent only where the flow, read again, had none before it.
      const one = unsure.current.findLast(({ isIt }) => flow.definition.steps.some(isIt));
      if (one === undefined) return null;
      return one.as === as ? { ok: true, body: null } : { ok: false, code: "in_flow" };
    },
    /**
     * Where someone changed the flow first, or no answer came, the flow is read again under the form, so that the next
     * press adds to it as it is now.
     */
    send: async (press: Press, now: FlowDefinition | null): Promise<Sent> => {
      const answer: Sent = await sendAdded(editing, now, "held");
      if (answer.ok) return answer;
      if (answer.code !== "superseded" && answer.code !== "held") unsure.current.push(press);
      if (answer.code !== "superseded" && answer.code !== "unconfirmed") return answer;
      await reread();
      return answer.code === "superseded" ? { ...answer, code: "add_again" } : answer;
    },
  };
}
