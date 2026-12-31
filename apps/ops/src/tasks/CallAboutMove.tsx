// A move the client has not heard of: the number to call, and "Told by phone" once ops have called. The task leaves the
// board once the call is recorded, as it does from the dispatch board's drawer.

import { VERBS } from "@maneman/brand/action-icons";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { errorText } from "@maneman/web-kit/refusal";
import { api, type Task } from "../api.ts";
import { tasks } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { phoneWords } from "../lib/phone.ts";
import type { Act } from "./TaskBar.tsx";

const copy = tasks.call;

/** The call, but to a number that is wrong; and that it was made, for one who may say so. */
export function useCallAboutMove(task: Task, onTold: () => void): { calls: readonly Act[]; tells: readonly Act[] } {
  const mayTell = useAccess().mayCall("POST /api/dispatch/moves/{id}/told");
  const mobile = task.person?.mobile;
  if (task.facts.group !== "untold_move" || mobile === undefined) return { calls: [], tells: [] };
  const record = async () => {
    const answer = await api.toldByPhone(task.id);
    // Not found: someone recorded the call meanwhile, or a later move told the client. Either way it is done.
    if (!answer.ok && answer.code !== "not_found") return errorText(copy.errors, answer);
    onTold();
    say({ words: SAID.saved });
    return null;
  };
  const label = copy.call(phoneWords(mobile));
  return {
    calls:
      task.facts.number_wrong === true
        ? []
        : [{ id: "call", label, icon: VERBS.call, isNamed: true, href: `tel:${mobile}` }],
    tells: mayTell
      ? [
          {
            ...{ id: "told", label: copy.told, busyLabel: copy.recording, icon: VERBS.logCall, isNamed: true },
            work: record,
          },
        ]
      : [],
  };
}
