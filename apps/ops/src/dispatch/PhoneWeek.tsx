// The board's week on a phone (./DispatchScreen.tsx), where seven days across run off its edge: the chosen technician's
// (./PhoneTools.tsx) a day at a time, each day's visits (./PhoneVisits.tsx) beneath it.

import { capsLook } from "@maneman/ui/Caps";
import { TextButton } from "@maneman/ui/TextLink";
import { shortDate } from "@maneman/web-kit/dates";
import { useMemo } from "react";
import type { Board } from "../api.ts";
import { dispatch } from "../content.ts";
import { daysOf, type Days } from "./days.ts";
import { DayVisits, type TechnicianDay } from "./PhoneVisits.tsx";
import { typeLook } from "@maneman/ui/type";
import styles from "./phone.module.css";

interface Props extends Omit<TechnicianDay, "date"> {
  readonly board: Board;
  /** Whether one kind of visit alone is shown: a day with none of it says so. */
  readonly narrowed: boolean;
  /** Opens a day's routes; null where the person's access does not reach them. */
  readonly onRoutes: ((date: string) => void) | null;
}

function WeekDay({ onRoutes, ...day }: Omit<Props, "board"> & { readonly days: Days; readonly date: string }) {
  const name = shortDate(day.date);
  const id = `phone-day-${day.date}`;
  return (
    <section aria-labelledby={id} className={styles.section}>
      <div className={styles.dayHead}>
        <h3 id={id} className={typeLook("card", styles.dayName)}>
          {name}
        </h3>
        {onRoutes !== null && (
          <TextButton
            tone="muted"
            compact
            aria-label={dispatch.routes.openLabel(name)}
            onClick={() => {
              onRoutes(day.date);
            }}
          >
            {dispatch.routes.open}
          </TextButton>
        )}
      </div>
      <DayVisits {...day} none="line" />
    </section>
  );
}

export function PhoneWeek({ board, ...shown }: Props) {
  const days = useMemo(() => daysOf(board), [board]);
  const visits = shown.row.days.reduce((sum, day) => sum + day.blocks.length, 0);
  return (
    <section aria-labelledby="phone-visits" className={styles.visits}>
      <h2 id="phone-visits" className={capsLook(typeLook("body", styles.label))}>
        {dispatch.day.phoneHead(shown.row.name, visits)}
      </h2>
      {board.dates.map((date) => (
        <WeekDay key={date} {...shown} days={days} date={date} />
      ))}
    </section>
  );
}
