// How a month's pay is counted, person by person, as it is worked out and as it is sent (./payroll-to-send.ts,
// ./payroll-inputs.ts, ./reimbursements.ts): what Frappe would not read is told apart from what it refused, and either
// holds up nobody else.

import { HrRefused } from "../../providers/hr/index.ts";

/** Whether a refusal is staging's guard, which keeps real people out of its sends and refuses nobody's pay. */
export const isStagingsGuard = (error: unknown): boolean => error instanceof HrRefused && error.reason === "not_test";

/** What is read of a person: that Frappe knows them, and each kind of pay. */
type Part = "person" | "visit pay" | "holiday pay" | "expenses";

/**
 * Counts as it goes. `notRead` holds each part that could not be read, and one in it is not read again: a send leaves
 * out what its own check could not add up.
 */
export function tallying(notRead: Set<string>) {
  const unread = new Set<string>();
  let sent = 0;
  let missed = 0;
  let refused = 0;
  return {
    /** What `work` reads for one person; "skipped" where it could not be read, so nothing of it is written. */
    read: async <T>(who: string, part: Part, work: () => Promise<T>): Promise<T | "skipped"> => {
      const each = `${part}:${who}`;
      try {
        if (!notRead.has(each)) return await work();
      } catch (error) {
        if (isStagingsGuard(error)) return "skipped";
        notRead.add(each);
      }
      unread.add(who);
      missed += 1;
      return "skipped";
    },
    /** Counts the lines `work` changed; false where Frappe refused it. */
    write: async (work: () => Promise<number>): Promise<boolean> => {
      try {
        sent += await work();
        return true;
      } catch (error) {
        if (!isStagingsGuard(error)) refused += 1;
        return false;
      }
    },
    /** `refused` as the month's record has it, with what was not read; `refusedOnly` without. */
    counted: () => ({ sent, refused: refused + missed, refusedOnly: refused, unread: unread.size }),
  };
}

export type Tally = ReturnType<typeof tallying>;
