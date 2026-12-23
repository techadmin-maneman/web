// What of a flow this person may change on its page (./editing.ts), each edit sent as it is made and the page read again.

import { errorText } from "@maneman/web-kit/refusal";
import { useMemo } from "react";
import { editing as copy } from "../content/flow-drawers.ts";
import { useAccess } from "../lib/access.ts";
import { editingOf, type Editing } from "./editing.ts";
import type { Flow, FlowView } from "./flow-view.ts";
import { flowsApi } from "./flows-api.ts";

/** Null where they may change nothing of it. */
export function useEditing(flow: Flow, view: FlowView | null, reread: () => Promise<void>): Editing | null {
  const may = useAccess().mayCall("POST /api/flows/{id}/draft");
  return useMemo(() => {
    if (!may || view === null) return null;
    return editingOf(flow, view.definition, async (mark, now) => {
      const answer = await flowsApi.keep(flow.id, mark, now);
      if (!answer.ok) return errorText(copy.errors, answer);
      await reread();
      return null;
    });
  }, [may, flow, view, reread]);
}
