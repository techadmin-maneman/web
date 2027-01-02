// How a month's send is counted, person by person (./payroll-inputs.ts, ./reimbursements.ts): the lines payroll took, and
// whoever could not be read, was refused, was not confirmed or was left out. None of them holds up anybody else.

import { HrRefused } from "../../providers/hr/index.ts";

/** Whether a refusal is staging's guard, which keeps real people out of its sends and refuses nobody's pay. */
export const isStagingsGuard = (error: unknown): boolean => error instanceof HrRefused && error.reason === "not_test";

export function tallying() {
  const unsettled = new Set<string>();
  let sent = 0;
  const failed = (who: string, error: unknown): void => {
    if (!isStagingsGuard(error)) unsettled.add(who);
  };
  return {
    leftOut: (who: string): void => void unsettled.add(who),
    /** What `work` reads for one person; "skipped" where it could not be read, so nothing of it is written. */
    async read<T>(who: string, work: () => Promise<T>): Promise<T | "skipped"> {
      try {
        return await work();
      } catch (error) {
        failed(who, error);
        return "skipped";
      }
    },
    /** Counts the lines `work` changed for the person. */
    async write(who: string, work: () => Promise<number>): Promise<void> {
      try {
        sent += await work();
      } catch (error) {
        failed(who, error);
      }
    },
    /** `unsettled` is how many people not all of whose pay is settled, each once. */
    counted: () => ({ sent, unsettled: unsettled.size }),
  };
}

export type Tally = ReturnType<typeof tallying>;
