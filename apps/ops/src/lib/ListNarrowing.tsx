// What stands over a long list: its views and the search at their row's end, over its filters. On a phone the search
// leads, the filters in a drawer behind the button beside it, filled while any of them narrows the list; then the views.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { PeriodRange } from "@maneman/ui/TableTools";
import { Toolbar } from "@maneman/ui/Toolbar";
import type { ComponentProps, ReactNode } from "react";
import { listFilters } from "../content/client-city.ts";
import { useIsPhone } from "./media.ts";
import styles from "./list-narrowing.module.css";

/** How many of a list's filters narrow it: a period is one, whichever of its ends it has. */
export const filtersOn = ({ cursor: _, ...query }: Readonly<Record<string, unknown>>, view: string): number =>
  new Set(
    Object.keys(query)
      .filter((name) => name !== view)
      .map((name) => name.replace(/_(from|to)$/, "")),
  ).size;

/** The days someone reached us, among a list's filters; named where it stands alone, in a phone's drawer. */
export function JoinedPeriod(props: Omit<ComponentProps<typeof PeriodRange>, "label">) {
  const phone = useIsPhone();
  const range = <PeriodRange {...props} label={listFilters.joined} />;
  if (!phone) return range;
  return (
    <div className={styles.named}>
      <span aria-hidden="true">{listFilters.joined}</span>
      {range}
    </div>
  );
}

export function ListNarrowing(props: {
  readonly label: string;
  /** What the row of the search and the views is named at a desk: "Find a lead". */
  readonly findLabel: string;
  readonly search: ReactNode;
  readonly views: ReactNode;
  /** Null while what was searched for is drawn in the list's place. */
  readonly filters: ReactNode;
  /** How many of the filters narrow the list now. */
  readonly on: number;
}) {
  const { label, search, views, filters, on } = props;
  const phone = useIsPhone();
  if (!phone)
    return (
      <>
        <Toolbar label={props.findLabel} end={search}>
          {views}
        </Toolbar>
        {filters !== null && <Toolbar label={label}>{filters}</Toolbar>}
      </>
    );
  return (
    <Toolbar label={label} className={styles.phone}>
      <div className={styles.find}>
        {search}
        {filters !== null && (
          <DrawerButton
            icon={ACTION_ICONS.funnel}
            label={on === 0 ? listFilters.open : listFilters.on(on)}
            title={listFilters.open}
            primary={on > 0}
          >
            {() => <div className={styles.stacked}>{filters}</div>}
          </DrawerButton>
        )}
      </div>
      {views}
    </Toolbar>
  );
}
