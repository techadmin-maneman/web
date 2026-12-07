// Technicians' tools (docs/decisions/0374-tools-and-kits.md): where each stands, and the calendar quarter in which its
// technician says they still have it.

import { indiaDate } from "../lib/india-time.ts";

/**
 * Where a tool stands. Not received: its technician marked it so, and ops have not settled it. Missing: its technician
 * could not find it at a check. Both are still theirs until ops say it is lost.
 */
export const TOOL_STATUSES = [
  "spare",
  "in_use",
  "in_repair",
  "on_its_way",
  "not_received",
  "missing",
  "lost",
  "retired",
] as const;
export type ToolStatus = (typeof TOOL_STATUSES)[number];

/** What says where a tool stands: its unit's own state, and where that is. */
export interface ToolStanding {
  readonly state: string;
  readonly inKit: boolean;
  readonly inRepair: boolean;
  /** Its technician could not find it when they last checked. */
  readonly missed: boolean;
  /** It went missing on its way to a technician, and ops have not settled it. */
  readonly notReceived: boolean;
}

export function toolStatusOf(tool: ToolStanding): ToolStatus {
  if (tool.state === "missing") return tool.notReceived ? "not_received" : "lost";
  if (tool.state === "in_transit") return "on_its_way";
  if (tool.state !== "held") return "retired";
  if (tool.missed) return "missing";
  if (tool.inRepair) return "in_repair";
  return tool.inKit ? "in_use" : "spare";
}

/** Where a tool in a technician's kit may stand. */
export const HELD_TOOL_STATUSES = ["in_use", "in_repair", "missing"] as const;

export const isHeldTool = (status: ToolStatus): status is (typeof HELD_TOOL_STATUSES)[number] =>
  (HELD_TOOL_STATUSES as readonly string[]).includes(status);

/** The first and last days of the calendar quarter a day is in. */
function quarterOf(day: string): { readonly from: string; readonly to: string } {
  const year = day.slice(0, 4);
  const quarters = [
    ["01-01", "03-31"],
    ["04-01", "06-30"],
    ["07-01", "09-30"],
    ["10-01", "12-31"],
  ] as const;
  const [from, to] = quarters.find(([, last]) => day.slice(5) <= last) ?? quarters[3];
  return { from: `${year}-${from}`, to: `${year}-${to}` };
}

/**
 * The day by which a technician is to say they still have their tools: the quarter's last, while any in use came to
 * them, and was last checked, before the quarter began. Null where none did.
 */
export function checkBy(
  tools: readonly { readonly status: ToolStatus; readonly movedAt: string; readonly checkedAt: string | null }[],
  today: string,
): string | null {
  const { from, to } = quarterOf(today);
  const before = (at: string | null) => at === null || indiaDate(new Date(at)) < from;
  return tools.some((tool) => tool.status === "in_use" && before(tool.movedAt) && before(tool.checkedAt)) ? to : null;
}
