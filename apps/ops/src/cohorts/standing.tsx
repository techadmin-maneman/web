// Where someone in a cohort stands (src/policy/lead-groups.ts's COHORT_STATUSES), drawn one way wherever it is said:
// the parts of a cohort's bar, the key beneath it, the choices over its list, and each person's own mark.

import { LegendMark } from "@maneman/ui/Legend";
import { ShareBar } from "@maneman/ui/ShareBar";
import { CellDetail } from "@maneman/ui/Table";
import type { ChartTone } from "@maneman/ui/chart-tone";
import { COHORT_STATUSES, type CohortStatus } from "@rules/policy/lead-groups.ts";
import { cohorts as copy } from "../content/cohorts.ts";
import styles from "./cohorts.module.css";

/** How many of a cohort stand each way. */
export type Standing = Readonly<Record<CohortStatus, number>>;

/** What a list is narrowed to: one way people stand, everyone, or those not booked and not lost. */
export type Shown = CohortStatus | "open" | "all";

const OPEN: readonly CohortStatus[] = ["contacted", "not_contacted", "dont_contact"];

export const isShown = (shown: Shown, status: CohortStatus): boolean =>
  shown === "all" || (shown === "open" ? OPEN.includes(status) : shown === status);

export const countOf = (standing: Standing, shown: Shown): number =>
  COHORT_STATUSES.reduce((sum, status) => sum + (isShown(shown, status) ? standing[status] : 0), 0);

export function standingOf(people: readonly { readonly status: CohortStatus }[]): Standing {
  const standing = { booked: 0, contacted: 0, not_contacted: 0, dont_contact: 0, lost: 0 };
  for (const { status } of people) standing[status] += 1;
  return standing;
}

/** The tone of each, the same on the bar as beside its word. */
export const TONES: Readonly<Record<CohortStatus, ChartTone>> = {
  booked: "done",
  contacted: "quiet",
  not_contacted: "attention",
  dont_contact: "faint",
  lost: "edge",
};

/** A choice of one way they stand, with its mark. */
export const Square = ({ status }: { readonly status: CohortStatus }) => (
  <span className={styles.square}>
    <LegendMark tone={TONES[status]} />
  </span>
);

/** Someone's mark and its word, and what the word alone does not say beneath. */
export const Mark = ({ status, step = null }: { readonly status: CohortStatus; readonly step?: string | null }) => (
  <>
    <span className={styles.mark}>
      <LegendMark tone={TONES[status]} />
      {copy.statuses[status]}
    </span>
    {step !== null && (
      <CellDetail>
        <span className={styles.underMark}>{step}</span>
      </CellDetail>
    )}
  </>
);

/**
 * A cohort's people as a bar, a part for each way they stand. `of`: as long as their share of that many, so rows
 * compare; the bar's whole width otherwise. `lit`: the part its list shows, the rest drawn faint. Read aloud by the key
 * or the choices beside it.
 */
export function StandingBar(props: { readonly standing: Standing; readonly of?: number; readonly lit?: Shown }) {
  const { standing, of, lit } = props;
  return (
    <ShareBar
      className={styles.bar}
      parts={COHORT_STATUSES.map((status) => ({ key: status, value: standing[status], tone: TONES[status] }))}
      {...(of === undefined ? {} : { of })}
      lit={lit === undefined ? undefined : COHORT_STATUSES.filter((status) => isShown(lit, status))}
    />
  );
}
