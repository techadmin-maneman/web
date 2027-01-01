// Which of the supply plan's lines are open (./supply-plan-lines.ts): a proposal whose own transfer or order is not made,
// and that nobody is approving, may be rejected, or replaced by a new draft. In a file of its own, as the evening's kit
// check replaces its lines too (../inventory/kit-check.ts).

/** Whether a line's own transfer or order is made, whatever became of the answer. */
export const isMade = (line: string) =>
  `(EXISTS (SELECT 1 FROM stock_transfers WHERE id = ${line}.id)
    OR EXISTS (SELECT 1 FROM purchase_orders WHERE id = ${line}.id))`;

/** How long a line being approved is kept from being rejected, or replaced by a new draft. */
const APPROVING_MS = 60_000;

/** Of a proposal, that nobody is approving it, so it may be rejected or replaced; `since` binds `approvingSince`. */
export const isOpen = (since: string) =>
  `(decided_at IS NULL OR decided_at < ${since}) AND NOT ${isMade("plan_lines")}`;

/**
 * Whether one of the lines `same` picks, as `held`, is being approved. A new draft leaves what such a line answers as it
 * is, neither replaced nor proposed again: two lines for one need, each approved, would send its stock twice.
 */
export const isBeingApproved = (same: string, since: string) =>
  `EXISTS (SELECT 1 FROM plan_lines held WHERE held.state = 'proposed' AND held.decided_at >= ${since} AND ${same})`;
export const approvingSince = (now: Date): string => new Date(now.getTime() - APPROVING_MS).toISOString();
