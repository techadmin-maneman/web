// A technician's Leave tab: their leave still to end, each period with the jobs still booked on its days, and the
// drawer that records more. Its days are refused to self-serve booking and to the dispatch board alike. Leave moves none
// of the jobs already booked: each waits on the Tasks board until ops move it, and "Show on board" opens the board on
// that job's week, with their row in view and the job's drawer open.

import { VERBS } from "@maneman/brand/action-icons";
import { textLinkLook } from "@maneman/ui/TextLink";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { dayTime, plainDay } from "@maneman/web-kit/plain-date";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Button } from "@maneman/ui/Button";
import { Notice } from "@maneman/ui/Notice";
import { isFocusFree } from "@maneman/ui/arrival";
import { say } from "@maneman/ui/say";
import { failedRequestId, useLoad } from "@maneman/ui/useLoad";
import { indiaDate } from "@maneman/web-kit/dates";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { type JobOnLeave, type StandingLeave, type TechnicianSummary } from "../api.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { technicians } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { dispatchPath } from "../route.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { typeLook } from "@maneman/ui/type";
import shared from "./technicians.module.css";
import styles from "./technician-leave.module.css";
import { RefusedPress } from "@maneman/ui/Refusal";
import { sayKept } from "@maneman/ui/one-undo";
import { SAID } from "@maneman/ui/words";
import { undoOf } from "../lib/put-back.ts";
import { RecordLeave, type Found } from "./RecordLeave.tsx";
import { techniciansApi } from "./technicians-api.ts";
import { useTurns } from "./useTurns.ts";

const copy = technicians.leave;

/** "19 Sep 2026 to 23 Sep 2026", one date on its own, or one date and the hours of it away. */
const periodOf = (leave: StandingLeave) =>
  leave.from_time !== null && leave.to_time !== null
    ? copy.hours(plainDay(leave.from), leave.from_time, leave.to_time)
    : copy.period(leave.from, leave.to);

/** Why it was refused, in the console's words; nothing changed either way. */
function refusal(code: string): string {
  const errors: Readonly<Record<string, string | undefined>> = copy.errors;
  return errors[code] ?? copy.errors.unknown;
}

function StrandedJob({ job, technician }: { job: JobOnLeave; technician: TechnicianSummary }) {
  const words = copy.stranded;
  const when = dayTime(job.starts_at);
  const client = job.client ?? words.noClient;
  const onBoard = dispatchPath({ from: indiaDate(job.starts_at), find: technician.name, visit: job.appointment_id });
  return (
    <li className={typeLook("secondary", styles.jobRow)}>
      <span>{words.job(when, client)}</span>
      <OpsLink
        className={textLinkLook({ className: typeLook("secondary") })}
        to={onBoard}
        label={words.showLabel(when, client)}
      >
        {words.show}
      </OpsLink>
    </li>
  );
}

/** The jobs still booked on a period's days. */
function Stranded({ jobs, technician }: { jobs: readonly JobOnLeave[]; technician: TechnicianSummary }) {
  return (
    <Notice tone="bad" title={copy.stranded.title(jobs.length)}>
      <ul className={shared.leaveList}>
        {jobs.map((job) => (
          <StrandedJob key={job.appointment_id} job={job} technician={technician} />
        ))}
      </ul>
    </Notice>
  );
}

function Period({
  leave,
  technician,
  onTakenBack,
}: {
  leave: StandingLeave;
  technician: TechnicianSummary;
  onTakenBack: () => Promise<void>;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const mayTakeBack = useAccess().mayCall("POST /api/technicians/{id}/leave/{leave}/cancel");
  const period = periodOf(leave);

  const takeBack = () =>
    once(async () => {
      setFailed(null);
      const gone = sayKept(period, SAID.removed);
      const answer = await techniciansApi.cancelLeave(technician.id, leave.id);
      if (!answer.ok) {
        setFailed(refusal(answer.code));
        return;
      }
      techniciansApi.letLeaveGo(technician.id, leave);
      gone(
        undoOf(
          () => techniciansApi.restoreLeave(technician.id, leave.id),
          () => techniciansApi.standingLeave(technician.id),
          (read) => read.leave.some(({ id }) => id === leave.id),
        ),
      );
      await onTakenBack();
    });

  return (
    <li className={styles.period}>
      <div className={shared.leaveRow}>
        <span className={typeLook("body", styles.leavePeriod)}>{period}</span>
        {leave.note !== null && <span className={typeLook("secondary", styles.leaveNote)}>{leave.note}</span>}
        {mayTakeBack && (
          <Button
            words
            variant="secondary"
            size="small"
            className={shared.quiet}
            busy={busy}
            aria-label={copy.takeLabel(period, technician.name)}
            onClick={() => void takeBack()}
          >
            {copy.take}
          </Button>
        )}
      </div>
      <RefusedPress row={period} said={failed} again={() => void takeBack()} />
      {leave.jobs.length > 0 && <Stranded jobs={leave.jobs} technician={technician} />}
    </li>
  );
}

/** Their leave still to end, or that there is none, with the way to record more. */
function Periods(props: {
  leave: readonly StandingLeave[];
  technician: TechnicianSummary;
  onTakenBack: () => Promise<void>;
  add: ReactNode;
}) {
  if (props.leave.length === 0) return <EmptyState look="panel" line={copy.none} action={props.add} />;
  return (
    <>
      <ul className={shared.leaveList}>
        {props.leave.map((period) => (
          <Period key={period.id} leave={period} technician={props.technician} onTakenBack={props.onTakenBack} />
        ))}
      </ul>
      {props.add !== null && <div className={shared.actions}>{props.add}</div>}
    </>
  );
}

/**
 * The button that opens the drawer, which has the keyboard back as it closes: the first leave recorded moves it from the
 * empty state to beneath the list, where it is another button.
 */
function useOpener(loaded: unknown) {
  const opener = useRef<HTMLButtonElement>(null);
  const hadIt = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (hadIt.current?.isConnected !== false) return;
    hadIt.current = null;
    if (isFocusFree()) opener.current?.focus();
  }, [loaded]);
  const focus = () => {
    requestAnimationFrame(() => {
      hadIt.current = opener.current;
      opener.current?.focus();
    });
  };
  return [opener, focus] as const;
}

/** Read when the tab opens and again after every change, since the dispatch board reads the same rows. */
export function Leave({ technician }: { technician: TechnicianSummary }) {
  const load = useCallback(() => techniciansApi.standingLeave(technician.id), [technician.id]);
  const [loaded, retry, answered, reread] = useLoad(load);
  const [recording, setRecording] = useState(false);
  const [opener, focusOpener] = useOpener(loaded);
  const begin = useTurns();
  const mayRecord = useAccess().mayCall("POST /api/technicians/{id}/leave");
  const close = () => {
    setRecording(false);
    focusOpener();
  };
  const takenBack = () => {
    begin();
    return reread();
  };
  const find: Found = async (id) => {
    const read = await load();
    if (!read.ok) return null;
    answered(read.body);
    return read.body.leave.some((each) => each.id === id);
  };

  const add = mayRecord ? (
    <Button
      ref={opener}
      icon={VERBS.leave}
      variant="secondary"
      size="small"
      className={shared.quiet}
      aria-haspopup="dialog"
      aria-label={copy.addLabel(technician.name)}
      onClick={() => {
        setRecording(true);
      }}
    >
      {copy.add}
    </Button>
  ) : null;
  // The drawer stands apart from the list, so a read that fails behind it leaves what was typed where it is.
  return (
    <>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={failedRequestId(loaded)} />}
      {loaded.state === "loaded" && (
        <Periods leave={loaded.value.leave} technician={technician} onTakenBack={takenBack} add={add} />
      )}
      {recording && (
        <RecordLeave
          technician={technician}
          find={find}
          onRecorded={(late) => {
            const isLast = begin();
            say({ words: copy.recorded });
            close();
            void late?.then((isThere) => {
              if (isThere !== false || !isLast()) return;
              say({ words: `${technician.name}: ${refusal("unconfirmed")}`, tone: "failed" });
            });
          }}
          onClose={close}
        />
      )}
    </>
  );
}
