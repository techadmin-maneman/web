// The drive before a job in Schedule's day, hatched: "18 min · leave 9:12 am" for one still to make, "18 min drive" for
// one behind the technician (./ScheduleScreen.tsx, ./past-week.ts).

import type { DayBlock } from "@maneman/ui/DayColumn";
import { Icon } from "@maneman/ui/Icon";
import { GLYPHS } from "@maneman/brand/icons";
import { TextLink } from "@maneman/ui/TextLink";
import { schedule as copy, today as todayCopy } from "../content.ts";
import { clock } from "../lib/when.ts";
import styles from "./schedule.module.css";

/** A drive's line: set back for one behind the technician; for one ahead, with the way there where `way` is known. */
function DriveLine({ minutes, leaveBy, way }: Pick<DriveBefore, "minutes" | "leaveBy" | "way">) {
  if (leaveBy === null) return <span className={styles.driveBehind}>{todayCopy.driveTo(minutes)}</span>;
  const line = (
    <>
      <Icon className={styles.driveIcon} d={GLYPHS.navigate} size="sm" />
      <span>{copy.drive(minutes, clock(leaveBy))}</span>
    </>
  );
  if (way === null) return <span className={styles.drive}>{line}</span>;
  // A new tab, so a technician who has taken the route back still has the app open behind it.
  return (
    <TextLink inline className={styles.drive} href={way} newTab>
      {line}
    </TextLink>
  );
}

interface DriveBefore {
  readonly jobId: string;
  /** The minute after midnight the job starts at. */
  readonly start: number;
  readonly minutes: number;
  /** When to leave for it; null for a drive behind the technician. */
  readonly leaveBy: string | null;
  /** The way there in Google Maps; null where the phone has no address, or for a drive behind the technician. */
  readonly way: string | null;
}

export const driveBlock = ({ jobId, start, minutes, leaveBy, way }: DriveBefore): DayBlock => ({
  key: `${jobId}/drive`,
  start: start - minutes,
  minutes,
  look: "drive",
  title: <DriveLine minutes={minutes} leaveBy={leaveBy} way={way} />,
});
