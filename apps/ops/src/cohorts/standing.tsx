// Where someone in a cohort stands (src/policy/lead-groups.ts's COHORT_STATUSES), drawn one way wherever it is said:
// the parts of a cohort's bar, the key beneath it, the choices over its list, and each person's own mark.

import { CellDetail } from "@maneman/ui/Table";
import { classes } from "@maneman/ui/classes";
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

/** The colour of each, the same on the bar as beside its word. */
const COLOURS: Readonly<Record<CohortStatus, string | undefined>> = {
  booked: styles.booked,
  contacted: styles.contacted,
  not_contacted: styles.notContacted,
  dont_contact: styles.dontContact,
  lost: styles.lost,
};

export const Square = ({ status }: { readonly status: CohortStatus }) => (
  <span className={classes(styles.square, COLOURS[status])} aria-hidden="true" />
);

/** Someone's square and its word, and what the word alone does not say beneath. */
export const Mark = ({ status, step = null }: { readonly status: CohortStatus; readonly step?: string | null }) => (
  <>
    <span className={styles.mark}>
      <Square status={status} />
      {copy.statuses[status]}
    </span>
    {step !== null && (
      <CellDetail>
        <span className={styles.underMark}>{step}</span>
      </CellDetail>
    )}
  </>
);

/** A length on the bar, set from script: the page's policy allows no inline style. */
const asLongAs = (count: number) => (part: HTMLSpanElement | null) => {
  part?.style.setProperty("--people", String(count));
};

/**
 * A cohort's people as a bar, a part for each way they stand. `of`: as long as their share of that many, so rows
 * compare; the bar's whole width otherwise. `lit`: the part its list shows, the rest drawn faint. Read aloud by the key
 * or the choices beside it.
 */
export function StandingBar(props: { readonly standing: Standing; readonly of?: number; readonly lit?: Shown }) {
  const { standing, lit = "all" } = props;
  const all = countOf(standing, "all");
  const rest = Math.max((props.of ?? all) - all, 0);
  return (
    <span className={styles.bar} aria-hidden="true">
      {COHORT_STATUSES.filter((status) => standing[status] > 0).map((status) => (
        <span
          key={status}
          ref={asLongAs(standing[status])}
          className={classes(COLOURS[status], !isShown(lit, status) && styles.faint)}
        />
      ))}
      {rest > 0 && <span ref={asLongAs(rest)} className={styles.rest} />}
    </span>
  );
}
