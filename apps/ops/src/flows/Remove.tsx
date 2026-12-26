// A step, a path or a fall-off taken out of a flow's draft, from the foot of its drawer (./StepDrawer.tsx), asked once.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Held } from "@maneman/ui/hold-open";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import type { FlowDefinition } from "@rules/policy/flows.ts";
import { useContext, useState } from "react";
import { editing as copy } from "../content/flow-drawers.ts";
import { focusHead } from "../lib/focus-head.ts";
import { removingWords, stepsGone } from "./drawer-words.ts";
import { fallRemoved, pathRemoved, removed } from "./flow-edit.ts";
import type { Chosen, FlowPage } from "./flow-view.ts";

interface Removing {
  /** The flow without it. */
  readonly now: FlowDefinition;
  readonly button: string;
  readonly asks: string;
  readonly body: string;
}

/** A branch's path by its place among those asked; null for the rest, which is there as long as the branch is. */
function withoutPath(flow: FlowDefinition, id: string): FlowDefinition | null {
  const [step = "", key = ""] = id.split(":");
  const branch = flow.steps.find((each) => each.id === step);
  const isOneOfSome = branch?.kind === "branch" && branch.paths.length > 1 && /^\d+$/.test(key);
  return isOneOfSome ? pathRemoved(flow, step, Number(key)) : null;
}

function removingOf({ definition }: FlowPage["flow"], { kind, id }: Exclude<Chosen, { kind: "start" }>) {
  const { remove } = copy;
  if (kind === "step") return { now: removed(definition, id), button: remove.step, asks: remove.asks };
  if (kind === "fall") return { now: fallRemoved(definition, id), button: remove.fall, asks: remove.asksFall };
  return { now: withoutPath(definition, id), button: remove.path, asks: remove.asksPath };
}

/** What was opened, taken out; null where it may not be. */
export function removing({ editing, flow }: FlowPage, chosen: Chosen): Removing | null {
  if (chosen.kind === "start") return null;
  const { now, ...words } = removingOf(flow, chosen);
  if (editing?.allows(now) !== true) return null;
  const others = stepsGone(flow.definition, now);
  const went = others > 0 ? copy.remove.steps(others) : copy.remove.stillThere;
  return { now, ...words, body: chosen.kind === "step" ? removingWords(flow.definition, now, chosen.id) : went };
}

export function Remove({ page, removing: { now, button, asks, body } }: { page: FlowPage; removing: Removing }) {
  const { editing } = page;
  const [isAsked, setAsked] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  // A row being saved in the drawer is answered there first.
  const isHeld = useContext(Held);
  if (editing === null) return null;
  const remove = () =>
    once(async () => {
      setAsked(false);
      const why = await editing.keep(now);
      setRefusal(why);
      if (why !== null) return;
      page.choose(null);
      focusHead();
    });
  return (
    <>
      <Button
        variant="secondary"
        size="small"
        icon={ACTION_ICONS.trash}
        busy={busy}
        disabled={isHeld && !busy}
        onClick={() => {
          setAsked(true);
        }}
      >
        {button}
      </Button>
      {refusal !== null && <InlineMessage tone="error">{refusal}</InlineMessage>}
      {isAsked && (
        <ConfirmSheet
          title={asks}
          body={body}
          yes={button}
          no={copy.remove.keep}
          onYes={() => {
            void remove();
          }}
          onNo={() => {
            setAsked(false);
          }}
        />
      )}
    </>
  );
}
