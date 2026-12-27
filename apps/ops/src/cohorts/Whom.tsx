// Whom a cohort's message or its call list is for: those nobody has contacted, those someone has, or both, each with
// how many. Nobody booked, lost or not to be contacted can be chosen.

import { ToggleButton } from "@maneman/ui/ToggleButton";
import { ToggleGroup } from "@maneman/ui/ToggleGroup";
import { useId } from "react";
import { REACHED_STATUSES, type ReachedStatus } from "@rules/policy/lead-groups.ts";
import { cohorts as copy } from "../content/cohorts.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./cohorts.module.css";
import { Square } from "./standing.tsx";

export type WhomChosen = ReachedStatus | "both";

/** How many may be chosen of each. */
export type WhomCounts = Readonly<Record<ReachedStatus, number>>;

export const isFor = (whom: WhomChosen, status: ReachedStatus): boolean => whom === "both" || whom === status;

/** The one asked for, or where it has no one, those nobody has contacted, or the rest where there are none. */
export function whomOf(asked: WhomChosen, counts: WhomCounts): WhomChosen {
  if (asked === "both" || counts[asked] > 0) return asked;
  return counts.not_contacted > 0 ? "not_contacted" : "contacted";
}

export function Whom(props: {
  readonly legend: string;
  readonly counts: WhomCounts;
  readonly whom: WhomChosen;
  readonly busy?: boolean;
  readonly onWhom: (whom: WhomChosen) => void;
}) {
  const { counts, whom, busy = false } = props;
  const legendId = useId();
  return (
    <div className={styles.whom}>
      <span id={legendId} className={typeLook("body", styles.legend)}>
        {props.legend}
      </span>
      <ToggleGroup className={styles.choices} labelledBy={legendId}>
        {([...REACHED_STATUSES, "both"] as const).map((each) => {
          const count = each === "both" ? counts.not_contacted + counts.contacted : counts[each];
          return (
            <ToggleButton
              key={each}
              pressed={each === whom}
              count={count}
              disabled={count === 0 || (busy && each !== whom)}
              onClick={() => {
                props.onWhom(each);
              }}
            >
              {each !== "both" && <Square status={each} />}
              {each === "both" ? copy.whom.both : copy.statuses[each]}
            </ToggleButton>
          );
        })}
      </ToggleGroup>
    </div>
  );
}
