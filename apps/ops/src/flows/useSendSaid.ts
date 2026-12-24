// The step of a new message or call, sent once its words are kept (./AddMessage.tsx, ./AddCall.tsx), as often as Add is
// pressed.

import { textOf } from "@rules/policy/flow-edits.ts";
import type { FlowDefinition, FlowStep } from "@rules/policy/flows.ts";
import { useRef } from "react";
import { sendAdded, type AddTo } from "./adding.ts";
import type { Sent } from "./editing.ts";
import { standsAt } from "./flow-ways.ts";

interface Press {
  /** All that was typed and chosen, to tell a press from one that differs. */
  readonly as: string;
  /** The words of its step, as they were sent to be kept. */
  readonly said: string;
  readonly place: string;
  readonly isIt: (step: FlowStep) => boolean;
}

export function useSendSaid({ flow, editing }: AddTo, reread: () => Promise<void>) {
  // Every press, with its step as it was sent: any of them may have landed, whatever came back.
  const presses = useRef<(Press & { readonly step: FlowStep | null })[]>([]);
  const holds = (step: FlowStep, press: (typeof presses.current)[number]): boolean =>
    press.step !== null && textOf(press.step) === textOf(step) && standsAt(flow, step.id, press.place);
  return {
    /** Where an earlier press landed though no answer came: added, or in the flow otherwise than it reads now. */
    landed: (as: string): Sent | null => {
      const step = flow.definition.steps.find((each) => presses.current.some(({ isIt }) => isIt(each)));
      if (step === undefined) return null;
      const its = presses.current.filter(({ isIt }) => isIt(step));
      // Judged by what the flow holds and the words last kept, as a later press may have changed those alone.
      const isAdded = its.some((press) => press.as === as && press.said === its.at(-1)?.said && holds(step, press));
      return isAdded ? { ok: true, body: null } : { ok: false, code: "in_flow" };
    },
    /** Words that may have been kept though no answer came, their step not sent. */
    unsure: (press: Press) => {
      presses.current.push({ ...press, step: null });
    },
    /**
     * Where someone changed the flow first, or no answer came, the flow is read again under the form, so that the next
     * press adds to it as it is now.
     */
    send: async (press: Press, now: FlowDefinition | null): Promise<Sent> => {
      const step = now === null ? undefined : editing.kept(now).steps.find(press.isIt);
      presses.current.push({ ...press, step: step ?? null });
      const answer: Sent = await sendAdded(editing, now, "held");
      if (answer.ok || (answer.code !== "superseded" && answer.code !== "unconfirmed")) return answer;
      await reread();
      return answer.code === "superseded" ? { ...answer, code: "add_again" } : answer;
    },
  };
}
