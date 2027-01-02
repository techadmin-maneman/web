// How a month's pay is counted, person by person, as it is worked out and as it is sent (./payroll-inputs.ts,
// ./reimbursements.ts): who could not be read, whom payroll refused, who it has not confirmed, and who was sent less
// than was agreed. None of them holds up anybody else.

import { HrRefused } from "../../providers/hr/index.ts";

/** Whether a refusal is staging's guard, which keeps real people out of its sends and refuses nobody's pay. */
export const isStagingsGuard = (error: unknown): boolean => error instanceof HrRefused && error.reason === "not_test";

export type PayKind = "visit pay" | "holiday pay" | "Care holiday pay" | "expenses";

/** What the send's own check counted, in paise, for each person and kind it could read. */
export type Agreed = Map<string, number>;
export const agreedKey = (who: string, kind: PayKind): string => `${kind}:${who}`;

type Trouble = "unread" | "refused" | "unconfirmed" | "left_out";

/** `agreed` is null where nobody was asked first, as on the 1st. */
export function tallying(agreed: Agreed | null = null) {
  const people: Record<Trouble, Set<string>> = {
    unread: new Set(),
    refused: new Set(),
    unconfirmed: new Set(),
    left_out: new Set(),
  };
  let sent = 0;
  const note = (who: string, trouble: Trouble): void => void people[trouble].add(who);
  return {
    note,
    /** Whether the check could read it: what it could not is left out of the send too. */
    wasRead(who: string, kind: PayKind): boolean {
      if (agreed === null || agreed.has(agreedKey(who, kind))) return true;
      note(who, "unread");
      return false;
    },
    /** Whether the sum is no more than was agreed; more does not go, and less is said. */
    mayGo(who: string, kind: PayKind, paise: number): boolean {
      const most = agreed === null ? paise : (agreed.get(agreedKey(who, kind)) ?? 0);
      if (paise !== most) note(who, "left_out");
      return paise <= most;
    },
    /** What `work` reads for one person; "skipped" where it could not be read, so nothing of it is written. */
    async read<T>(who: string, work: () => Promise<T>): Promise<T | "skipped"> {
      try {
        return await work();
      } catch (error) {
        if (!isStagingsGuard(error)) people.unread.add(who);
        return "skipped";
      }
    },
    /** Counts the lines `work` changed for the person, or why it did not: anything but a refusal is not confirmed. */
    async write(who: string, work: () => Promise<number>): Promise<void> {
      try {
        sent += await work();
      } catch (error) {
        if (isStagingsGuard(error)) return;
        const isRefusal = error instanceof HrRefused && error.reason !== "unconfirmed";
        people[isRefusal ? "refused" : "unconfirmed"].add(who);
      }
    },
    /** Each person once in `refusedOnly`, `unconfirmed` and `leftOut`, by the worst; `unsettled` is everyone in any. */
    counted() {
      const { unread, refused, unconfirmed, left_out: leftOut } = people;
      const but = (these: Set<string>, ...others: Set<string>[]) =>
        [...these].filter((who) => !others.some((other) => other.has(who))).length;
      return {
        sent,
        unread: unread.size,
        refusedOnly: refused.size,
        unconfirmed: but(unconfirmed, refused),
        leftOut: but(leftOut, refused, unconfirmed),
        unsettled: new Set([...unread, ...refused, ...unconfirmed, ...leftOut]).size,
      };
    },
  };
}

export type Tally = ReturnType<typeof tallying>;
