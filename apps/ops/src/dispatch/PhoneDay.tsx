// The board's day on a phone (./DispatchScreen.tsx), where the hours run off its edge: the visits nobody is on, pinned
// on top, then the chosen technician's (./PhoneTools.tsx, ./PhoneVisits.tsx). Each visit opens the drawer it opens on a
// desk.

import { capsLook } from "@maneman/ui/Caps";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { indiaClock, indiaDate } from "@maneman/web-kit/dates";
import { useMemo } from "react";
import type { Board } from "../api.ts";
import { dispatch, tasks } from "../content.ts";
import { daysOf } from "./days.ts";
import { DayVisits, kindOf, openerOf, titleOf, type TechnicianDay } from "./PhoneVisits.tsx";
import { typeLook } from "@maneman/ui/type";
import styles from "./phone.module.css";

interface Props extends TechnicianDay {
  readonly board: Board;
  /** Whether one kind of visit alone is shown: a technician with none of it says so. */
  readonly narrowed: boolean;
}

export function PhoneDay({ board, narrowed, ...day }: Props) {
  const { row, date, onOpen } = day;
  const days = useMemo(() => daysOf(board), [board]);
  const nobody = board.unassigned.filter((job) => (job.date ?? indiaDate(job.starts_at)) === date);
  const visits = row.days.find((each) => each.date === date)?.blocks.length ?? 0;
  return (
    <div className={styles.visits}>
      {nobody.length > 0 && (
        <section aria-labelledby="phone-nobody" className={styles.section}>
          <h2 id="phone-nobody" className={capsLook(typeLook("body", styles.label))}>
            {tasks.groups.unassigned_visit}
          </h2>
          <ListRows>
            {nobody.map((job) => (
              <ListRow
                key={job.appointment_id}
                title={titleOf(indiaClock(job.starts_at), job.client)}
                meta={kindOf(job)}
                rule="error"
                onClick={() => {
                  onOpen({ kind: "unassigned", job }, openerOf());
                }}
              />
            ))}
          </ListRows>
        </section>
      )}
      <section aria-labelledby="phone-visits" className={styles.section}>
        <h2 id="phone-visits" className={capsLook(typeLook("body", styles.label))}>
          {dispatch.day.phoneHead(row.name, visits)}
        </h2>
        <DayVisits {...day} days={days} narrowed={narrowed} none="panel" />
      </section>
    </div>
  );
}
