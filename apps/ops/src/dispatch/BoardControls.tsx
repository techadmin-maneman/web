// The board's head, at its right (./DispatchScreen.tsx): a step back and on, by the day or the week the view shows,
// with the day or the week between, which brings today back, the three in one box; and Day or Week in one track.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { IconButton } from "@maneman/ui/IconButton";
import { Segmented } from "@maneman/ui/Segmented";
import { addDays } from "@maneman/web-kit/dates";
import { plainDay } from "@maneman/web-kit/plain-date";
import { dispatch, noShows } from "../content.ts";
import { weekOf } from "./board-view.ts";
import type { BoardView } from "./DayBoard.tsx";
import styles from "./dispatch.module.css";

const VIEWS: readonly BoardView[] = ["day", "week"];

interface Props {
  readonly view: BoardView;
  readonly onView: (view: BoardView) => void;
  /** The day the Day view shows. */
  readonly day: string | undefined;
  readonly dates: readonly string[];
  readonly today: string;
  readonly onDay: (day: string) => void;
  /** Reads another week, from its first day; this week for null. */
  readonly onWeek: (from: string | null) => void;
}

export function BoardControls({ view, onView, day, dates, today, onDay, onWeek }: Props) {
  const copy = dispatch.tools;
  const from = dates[0];
  /** A day on, or back, reading the week it falls in where the board does not hold it. */
  const stepDay = (by: 1 | -1) => {
    if (day === undefined || from === undefined) return;
    const next = addDays(day, by);
    if (!dates.includes(next)) onWeek(addDays(from, 7 * by));
    onDay(next);
  };
  const step = (by: 1 | -1) => {
    if (view === "day") stepDay(by);
    else if (from !== undefined) onWeek(addDays(from, 7 * by));
  };
  const shown = view === "day" && day !== undefined ? noShows.money.title(plainDay(day), day === today) : weekOf(dates);
  return (
    <div className={styles.controls}>
      <div className={styles.stepper}>
        <IconButton
          d={ACTION_ICONS.chevronLeft}
          size="md"
          label={view === "day" ? copy.previousDay : copy.previous}
          onClick={() => {
            step(-1);
          }}
        />
        <Button
          variant="quiet"
          size="control"
          onClick={() => {
            onWeek(null);
            onDay(today);
          }}
        >
          {shown}
        </Button>
        <IconButton
          d={ACTION_ICONS.chevronRight}
          size="md"
          label={view === "day" ? copy.nextDay : copy.next}
          onClick={() => {
            step(1);
          }}
        />
      </div>
      <Segmented
        label={dispatch.views.label}
        options={VIEWS.map((each) => [each, dispatch.views[each]] as const)}
        value={view}
        onChange={onView}
      />
    </div>
  );
}
