// A later day's job still locked, from Schedule (docs/prompts/tech-redesign.md, "Schedule"): read-only, its time and
// length, the area and how it is paid, and when the client's name and address come, by the hour ops set. Back goes to
// its day.

import { Card } from "@maneman/ui/Card";
import { DescriptionList } from "@maneman/ui/DescriptionList";
import { useLoad } from "@maneman/ui/useLoad";
import { weekdayName } from "@maneman/web-kit/dates";
import { plainDate } from "@maneman/web-kit/plain-date";
import { useCallback } from "react";
import { api } from "../api.ts";
import { CardFrame } from "../frame/CardFrame.tsx";
import frame from "../frame/frame.module.css";
import { HowDone, screensFor } from "../guides/index.ts";
import { Failed, Loading } from "../frame/States.tsx";
import { badges, job as jobCopy, schedule } from "../content.ts";
import { kindName } from "../lib/kind.ts";
import { clock } from "../lib/when.ts";
import { lengthOf } from "./ScheduleScreen.tsx";
import { typeLook } from "@maneman/ui/type";
import styles from "./schedule.module.css";

const copy = schedule.preview;

export function PreviewScreen({ date, id }: { readonly date: string; readonly id: string }) {
  const read = useCallback(() => api.jobs(date), [date]);
  const [loaded, retry] = useLoad(read);
  const back = `/week/${date}`;
  const day = schedule.day(weekdayName(date).slice(0, 3), plainDate(date));
  if (loaded.state !== "loaded") {
    return (
      <CardFrame title={schedule.title} sub={day} back={back} ground="page">
        <div className={frame.unread}>
          {loaded.state === "loading" ? (
            <Loading />
          ) : (
            <Failed message={schedule.failed} retry={schedule.retry} onRetry={retry} requestId={loaded.requestId} />
          )}
        </div>
      </CardFrame>
    );
  }
  const job = loaded.value.jobs.find((each) => each.id === id);
  if (job === undefined) {
    return (
      <CardFrame title={schedule.title} sub={day} back={back} ground="page">
        <div className={frame.cards}>
          <Card>{copy.gone}</Card>
        </div>
      </CardFrame>
    );
  }
  const length = lengthOf(job);
  return (
    <CardFrame title={kindName(job)} sub={copy.sub(day, clock(job.starts_at))} back={back} ground="page">
      <div className={frame.cards}>
        <Card>
          <DescriptionList
            items={[
              { term: copy.time, details: copy.when(clock(job.starts_at), jobCopy.minutes(length)) },
              { term: copy.area, details: job.sector ?? "" },
              { term: copy.payment, details: badges[job.badge] },
            ]}
          />
          {!job.unlocked && <p className={typeLook("secondary", styles.note)}>{copy.locked(job.unlocks_at)}</p>}
        </Card>
        {job.type !== null && <HowDone to={`/guides/${job.type}`} steps={screensFor(job.type).length} />}
      </div>
    </CardFrame>
  );
}
