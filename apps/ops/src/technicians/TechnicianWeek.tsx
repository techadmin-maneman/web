// A technician's week on their own page (./TechnicianScreen.tsx): how long a visit takes them, then this week's seven
// days side by side, Sunday to Saturday, each day's hours under its name and each visit in its day as the board has
// it, opening there.

import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useLoad } from "@maneman/ui/useLoad";
import { lengthShort } from "@maneman/web-kit/visit-length";
import { addDays, clockOf, todayInIndia } from "@maneman/web-kit/dates";
import { useCallback } from "react";
import type { Technician } from "../api.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { dispatch, technicians } from "../content.ts";
import { dispatchPath } from "../route.ts";
import { typeLook } from "@maneman/ui/type";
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

/** A day's hours as their week has them: their own, off, or their city's where they keep their city's every day. */
function hoursOf(technician: Technician, date: string): string {
  if (technician.hours.length === 0) return copy.cityHours;
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const day = technician.hours.find((each) => each.weekday === weekday);
  return day === undefined ? copy.off : copy.hours(day.starts, day.ends);
}

/** This week's seven days from its Sunday, a card each, its hours and its visits in it, each opening on the board. */
function Visits({ technician }: { technician: Technician }) {
  const today = todayInIndia(apiNow());
  const sunday = addDays(today, -new Date(`${today}T00:00:00Z`).getUTCDay());
  const read = useCallback(() => techniciansApi.board(sunday), [sunday]);
  const [loaded, retry] = useLoad(read);
  if (loaded.state === "loading") return <PanelLoading shape="card" />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const row = loaded.value.technicians.find((each) => each.technician_id === technician.id);
  // The board's own seven days, read from this week's Sunday, so a day is the board's whether or not they work it.
  const { dates } = loaded.value;
  return (
    <dl className={styles.week}>
      {dates.map((date) => {
        const blocks = row?.days.find((day) => day.date === date)?.blocks ?? [];
        return (
          <div key={date} className={styles.weekDay}>
            <dt
              className={date === today ? styles.today : undefined}
              aria-current={date === today ? "date" : undefined}
            >
              {date === today ? copy.today(plainDay(date)) : plainDay(date)}
              <span className={typeLook("secondary", styles.dayHours)}>{hoursOf(technician, date)}</span>
            </dt>
            {blocks.map((block) => (
              <dd key={block.appointment_id}>
                <OpsLink
                  className={typeLook("secondary", styles.weekVisit)}
                  to={dispatchPath({ from: date, visit: block.appointment_id })}
                >
                  {copy.visit(
                    clockOf(block.starts_at),
                    block.client,
                    block.type === null ? null : dispatch.typeNames[block.type],
                  )}
                </OpsLink>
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
