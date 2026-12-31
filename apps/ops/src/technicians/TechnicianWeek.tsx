// A technician's week on their own page (./TechnicianScreen.tsx): how long a visit takes them, then this week's seven
// days side by side, Sunday to Saturday, each day's hours under its name, or that they are on leave, and each visit in
// its day as the board has it, opening there.

import { cardLook } from "@maneman/ui/Card";
import { Loading, PanelFailed } from "@maneman/ui/States";
import { VisitBlock } from "@maneman/ui/VisitBlock";
import { useLoad } from "@maneman/ui/useLoad";
import { lengthShort } from "@maneman/web-kit/visit-length";
import { addDays, clockOf, todayInIndia } from "@maneman/web-kit/dates";
import { useCallback } from "react";
import type { Block, Board, Technician } from "../api.ts";
import { lookOf } from "../dispatch/index.ts";
import { dispatch, technicians } from "../content.ts";
import { useMayCall } from "../lib/access.ts";
import { dispatchPath, mayFollow } from "../route.ts";
import { classes } from "@maneman/ui/classes";
import { strong, typeLook } from "@maneman/ui/type";
import styles from "./technicians.module.css";
import { techniciansApi } from "./technicians-api.ts";
import { apiNow } from "@maneman/web-kit/clock";
import { plainDay } from "@maneman/web-kit/plain-date";

const copy = technicians.week;

/**
 * How long a visit takes them where the phone timed any, and whether they run over; their jobs and how often they were
 * on time are the page's figures (./TechnicianHead.tsx).
 */
function WorkStrip({ technicianId }: { technicianId: string }) {
  const read = useCallback(() => techniciansApi.technicianWork(null), []);
  const [loaded] = useLoad(read);
  if (loaded.state !== "loaded") return null;
  const work = loaded.value.technicians.find((each) => each.technician_id === technicianId);
  // With no visit timed and none run over, there is nothing to say, and no empty line is left.
  if (work === undefined || (work.average_minutes === null && !work.runs_over)) return null;
  return (
    <p className={typeLook("body", styles.strip)}>
      {work.average_minutes !== null && <span>{copy.average(lengthShort(work.average_minutes))}</span>}
      {work.runs_over && <span className={styles.over}>{copy.runsOver}</span>}
    </p>
  );
}

/**
 * A day's hours as their week has them: their own, off, or their city's where they keep their city's every day; or that
 * they are on leave for the whole of it, as Dispatch draws them away. Part of a day away keeps its hours.
 */
function hoursOf(technician: Technician, date: string, leave: Board["leave"]): string {
  const isAway = leave.some(
    (each) => each.technician_id === technician.id && each.from <= date && date <= each.to && each.from_time === null,
  );
  if (isAway) return copy.onLeave;
  if (technician.hours.length === 0) return copy.cityHours;
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const day = technician.hours.find((each) => each.weekday === weekday);
  return day === undefined ? copy.off : copy.hours(day.starts, day.ends);
}

/** One visit in its day, opening it on the board: when, with whom and what, whole however long. */
function DayVisit({ block, date }: { block: Block; date: string }) {
  const mayCall = useMayCall();
  const kind = block.type === null ? null : dispatch.typeNames[block.type];
  const onBoard = dispatchPath({ from: date, visit: block.appointment_id });
  return (
    <VisitBlock
      look={lookOf(block)}
      size="row"
      to={mayFollow(mayCall, onBoard) ? onBoard : undefined}
      title={<span className={styles.visitWords}>{copy.visit(clockOf(block.starts_at), block.client, kind)}</span>}
    />
  );
}

const DAYS = [0, 1, 2, 3, 4, 5, 6] as const;

/** Seven cards while the board is read, and one where the days stand one beneath another; said to be loading once. */
const WeekLoading = () => (
  <div className={styles.week}>
    {DAYS.map((day) => (
      <div key={day} className={styles.dayLoading} aria-hidden={day > 0}>
        <Loading shape="card" />
      </div>
    ))}
  </div>
);

/** This week's seven days from its Sunday, a card each, its hours and its visits in it, each opening on the board. */
function Visits({ technician }: { technician: Technician }) {
  const today = todayInIndia(apiNow());
  const sunday = addDays(today, -new Date(`${today}T00:00:00Z`).getUTCDay());
  const read = useCallback(() => techniciansApi.board(sunday), [sunday]);
  const [loaded, retry] = useLoad(read);
  if (loaded.state === "loading") return <WeekLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const row = loaded.value.technicians.find((each) => each.technician_id === technician.id);
  // The board's own seven days, read from this week's Sunday, so a day is the board's whether or not they work it.
  const { dates, leave } = loaded.value;
  return (
    <dl className={styles.week}>
      {dates.map((date) => {
        const blocks = row?.days.find((day) => day.date === date)?.blocks ?? [];
        return (
          <div key={date} className={cardLook("paper", styles.weekDay)} data-ground="card">
            <dt
              className={typeLook("secondary", classes(strong, styles.dayName, date === today && styles.today))}
              aria-current={date === today ? "date" : undefined}
            >
              {date === today ? copy.today(plainDay(date)) : plainDay(date)}
              <span className={typeLook("caption", styles.dayHours)}>{hoursOf(technician, date, leave)}</span>
            </dt>
            {blocks.map((block) => (
              <dd key={block.appointment_id}>
                <DayVisit block={block} date={date} />
              </dd>
            ))}
          </div>
        );
      })}
    </dl>
  );
}

export function TechnicianWeek({ technician }: { technician: Technician }) {
  return (
    <section className={styles.weekTab} aria-label={technicians.tabs.week}>
      <div className={styles.weekHead}>
        <WorkStrip technicianId={technician.id} />
      </div>
      <Visits technician={technician} />
    </section>
  );
}
