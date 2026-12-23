// A step taken out of a flow's draft, from the foot of its drawer (./StepDrawer.tsx), asked once.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import type { FlowDefinition } from "@rules/policy/flows.ts";
import { useState } from "react";
import { editing as copy } from "../content/flow-drawers.ts";
import { removingWords } from "./drawer-words.ts";
import { removed } from "./flow-edit.ts";
import type { FlowPage } from "./flow-view.ts";

/** The flow without a step; null where it may not be taken out. */
export function withoutStep({ editing, flow }: FlowPage, id: string): FlowDefinition | null {
  const now = removed(flow.definition, id);
  return editing?.allows(now) === true ? now : null;
}

export function RemoveStep({ page, id, now }: { page: FlowPage; id: string; now: FlowDefinition }) {
  const { editing, flow } = page;
  const [isAsked, setAsked] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  if (editing === null) return null;
  const remove = () =>
    once(async () => {
      setAsked(false);
      const why = await editing.keep(now);
      setRefusal(why);
      if (why === null) page.choose(null);
    });
  return (
    <>
      <Button
        variant="outline"
        size="small"
        icon={ACTION_ICONS.trash}
        busy={busy}
        onClick={() => {
          setAsked(true);
        }}
      >
        {copy.remove.step}
      </Button>
      {refusal !== null && <InlineMessage tone="error">{refusal}</InlineMessage>}
      {isAsked && (
        <ConfirmSheet
          title={copy.remove.asks}
          body={removingWords(flow.definition, now, id)}
          yes={copy.remove.step}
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
