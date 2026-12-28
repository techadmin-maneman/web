// A patch ending soon or past its service, a new lead and a follow-up are each settled by a call (docs/decisions/0407-the-patch-they-wear.md,
// 0413-leads-for-growth.md): the client's number, as its row's one action and its drawer's main one. "Called" closes the
// patch's, with what came of it (./TaskActions.tsx); a lead's goes once the contact is logged on their page.

import { VERBS } from "@maneman/brand/action-icons";
import { ButtonLink } from "@maneman/ui/Button";
import { hasNumber } from "@rules/lib/has-number.ts";
import type { Task } from "../api.ts";
import { clients, tasks } from "../content.ts";
import { phoneWords } from "../lib/phone.ts";

const CALLS: ReadonlySet<Task["facts"]["group"]> = new Set([
  ...(["patch_ending", "patch_service_due", "lead_to_contact", "lead_follow_up"] as const),
  // What our assistant's calls leave Care (docs/decisions/0441-calls-in-the-flows.md).
  ...(["asked_for_person", "told_problem", "told_booked", "told_moved", "call_not_known"] as const),
]);

/** Whose number to call; null for a task no call settles, and for one whose number is somebody else's now. */
export function callsFrom({ facts, person }: Task): string | null {
  const mobile = person?.mobile;
  return CALLS.has(facts.group) && mobile !== undefined && hasNumber(mobile) ? mobile : null;
}

/** `subject`: who the task heads with, their number where they have given no name. */
export function CallClient({ task, subject, primary = false }: { task: Task; subject: string; primary?: boolean }) {
  const mobile = callsFrom(task);
  if (mobile === null) return null;
  const words = phoneWords(mobile);
  return (
    <ButtonLink
      icon={VERBS.call}
      variant={primary ? "primary" : "secondary"}
      size="small"
      inRow
      href={`tel:${mobile}`}
      aria-label={clients.callLabel(subject, words)}
    >
      {tasks.call.call(words)}
    </ButtonLink>
  );
}
