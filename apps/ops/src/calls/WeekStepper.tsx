// The week shown, and the ones either side: never one to come.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { IconButton } from "@maneman/ui/IconButton";
import { keepAddress } from "@maneman/ui/page-address";
import { typeLook } from "@maneman/ui/type";
import { addDays } from "@maneman/web-kit/dates";
import { useState } from "react";
import { callWeeks as copy } from "../content/call-weeks.ts";
import styles from "./calls-screen.module.css";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The week the address asks for, "?week=2026-12-14", null for the last one over; and what turns to another. */
export function useWeekAsked() {
  const [week, setWeek] = useState<string | null>(() => {
    const asked = new URLSearchParams(window.location.search).get("week");
    return asked !== null && DAY.test(asked) ? asked : null;
  });
  const turnTo = (monday: string) => {
    keepAddress(`${window.location.pathname}?week=${monday}`);
    setWeek(monday);
  };
  return [week, turnTo] as const;
}

export function WeekStepper(props: {
  readonly week: string;
  readonly thisWeek: string;
  readonly onWeek: (monday: string) => void;
}) {
  const { week, thisWeek, onWeek } = props;
  return (
    <div className={styles.stepper}>
      <IconButton
        d={ACTION_ICONS.chevronLeft}
        size="md"
        label={copy.previous}
        onClick={() => {
          onWeek(addDays(week, -7));
        }}
      />
      <span className={typeLook("secondary", styles.quiet)} aria-live="polite">
        {copy.week(week, week === thisWeek)}
      </span>
      <IconButton
        d={ACTION_ICONS.chevronRight}
        size="md"
        label={copy.next}
        disabled={week >= thisWeek}
        onClick={() => {
          onWeek(addDays(week, 7));
        }}
      />
    </div>
  );
}
