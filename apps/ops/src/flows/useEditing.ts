// What of a flow this person may change on its page (./editing.ts), each edit sent as it is made and the page read again.

import { useMemo, useState } from "react";
import { useAccess } from "../lib/access.ts";
import { staffName, whoWords } from "../lib/who.ts";
import { editingOf, type Editing, type Sent } from "./editing.ts";
import type { Flow, FlowView } from "./flow-view.ts";
import { flowsApi } from "./flows-api.ts";

/** Who last changed the flow's draft; null where it has none now, or the activity log does not tell. */
async function lastToChange(id: string): Promise<string | null> {
  const answer = await flowsApi.flow(id);
  const who = answer.ok ? (answer.body.flow.draft_state?.edited_by ?? null) : null;
  return who === null ? null : staffName(whoWords(who));
}

/** Null where they may change nothing of it. */
export function useEditing(flow: Flow, view: FlowView | null, reread: () => Promise<void>): Editing | null {
  const may = useAccess().mayCall("POST /api/flows/{id}/draft");
  const [first, setFirst] = useState<string | null>(null);
  return useMemo(() => {
    if (!may || view === null) return null;
    const send = async (mark: string, now: FlowView["definition"]): Promise<Sent> => {
      const answer = await flowsApi.keep(flow.id, mark, now);
      if (answer.ok) await reread();
      if (answer.ok || answer.code !== "superseded") return answer;
      // The page stays as it was read, so that what was typed is not lost: only the name is taken.
      const who = await lastToChange(flow.id);
      setFirst(who);
      return { ...answer, first: who };
    };
    return editingOf(flow, view.definition, send, first);
  }, [may, flow, view, reread, first]);
}
