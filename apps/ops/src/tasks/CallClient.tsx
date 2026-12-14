// A patch ending soon is settled by a call (docs/decisions/0407-the-patch-they-wear.md): the client's number, as its
// row's one action and its drawer's main one. "Called" closes it, with what came of it (./TaskActions.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { ButtonLink } from "@maneman/ui/Button";
import { hasNumber } from "@rules/lib/has-number.ts";
import type { Task } from "../api.ts";
import { clients, tasks } from "../content.ts";
import { phoneWords } from "../lib/phone.ts";

/** Whose number to call; null for a task no call settles, and for one whose number is somebody else's now. */
export function callsFrom({ facts, person }: Task): string | null {
  const mobile = person?.mobile;
  return facts.group === "patch_ending" && mobile !== undefined && hasNumber(mobile) ? mobile : null;
}

/** `subject`: who the task heads with, their number where they have given no name. */
export function CallClient({ task, subject, primary = false }: { task: Task; subject: string; primary?: boolean }) {
  const mobile = callsFrom(task);
  if (mobile === null) return null;
  const words = phoneWords(mobile);
  return (
    <ButtonLink
      icon={ACTION_ICONS.phone}
      variant={primary ? "primary" : "outline"}
      size="compact"
      href={`tel:${mobile}`}
      aria-label={clients.callLabel(subject, words)}
    >
      {tasks.call.call(words)}
    </ButtonLink>
  );
}
