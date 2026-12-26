// The week shown, and the ones either side: never one to come.

import { keepAddress } from "@maneman/ui/page-address";
import { addDays } from "@maneman/web-kit/dates";
import { useState } from "react";
import { callWeeks as copy } from "../content/call-weeks.ts";
import { Either, Place } from "./Either.tsx";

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
    <Either
      before={{
        label: copy.previous,
        go: () => {
          onWeek(addDays(week, -7));
        },
      }}
      after={{
        label: copy.next,
        go:
          week >= thisWeek
            ? null
            : () => {
                onWeek(addDays(week, 7));
              },
      }}
    >
      <Place>{copy.week(week, week === thisWeek)}</Place>
    </Either>
  );
}
