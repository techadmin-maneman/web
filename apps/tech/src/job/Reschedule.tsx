// Ask ops to reschedule, from the job (docs/prompts/tech-redesign.md, "Job"; docs/decisions/0249-schedule-kit-and-me.md):
// a sheet with why, sent straight with signal; once asked, the card says when and why until ops settle it. A visit
// closed, called off or given away since says so, rather than asking again. The sheet may be left while it sends, since
// Safety is behind it and the card says what came of it.

import { Button } from "@maneman/ui/Button";
import { ErrorRef } from "@maneman/ui/ErrorRef";
import { Sheet, SheetClose, SheetPanel } from "@maneman/ui/Sheet";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useEffect, useId, useState } from "react";
import { api, type Job } from "../api.ts";
import { reference, reschedule as copy } from "../content.ts";
import { stamp } from "../lib/when.ts";
import { useSession } from "../session.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./reschedule.module.css";

type Asked = NonNullable<Job["reschedule_asked"]>;
type Reason = Asked["reason"];

const REASONS = ["client_asked", "running_late", "kit_problem"] as const satisfies readonly Reason[];

/** Why the ask did not go: the visit closed or called off, given away, or any other failure with its reference. */
type Problem = "closed" | "gone" | { readonly requestId: string | null };

function Refused({ problem }: { readonly problem: Problem }) {
  if (problem === "closed") return <p className={typeLook("secondary", styles.failed)}>{copy.closed}</p>;
  if (problem === "gone") return <p className={typeLook("secondary", styles.failed)}>{copy.gone}</p>;
  return (
    <>
      <p className={typeLook("secondary", styles.failed)}>{copy.failed}</p>
      {problem.requestId !== null && <ErrorRef requestId={problem.requestId} words={reference} />}
    </>
  );
}

/** What a refused ask means, by the API's status. */
function problemOf(status: number, requestId: string | null): Problem {
  if (status === 409) return "closed";
  if (status === 404) return "gone";
  return { requestId };
}

function RescheduleSheet(props: {
  readonly reason: Reason | null;
  readonly problem: Problem | null;
  readonly busy: boolean;
  readonly onReason: (reason: Reason) => void;
  readonly onSend: (reason: Reason) => void;
  readonly onClose: () => void;
}) {
  const { reason, problem, busy } = props;
  const { offline } = useSession();
  const titleId = useId();
  return (
    <Sheet labelledBy={titleId} rises={false} onClose={props.onClose}>
      <SheetClose onClose={props.onClose}>{copy.close}</SheetClose>
      <SheetPanel className={styles.panel}>
        <h2 className={typeLook("section", styles.title)} id={titleId}>
          {copy.open}
        </h2>
        <div className={styles.reasons} role="group" aria-label={copy.why}>
          {REASONS.map((each) => (
            <ToggleButton
              key={each}
              filled
              disabled={busy}
              pressed={reason === each}
              onClick={() => {
                props.onReason(each);
              }}
            >
              {copy.reasons[each]}
            </ToggleButton>
          ))}
        </div>
        {problem !== null && (
          <div role="alert">
            <Refused problem={problem} />
          </div>
        )}
        {/* There from the start, as the prototype draws it, and off until a reason is picked. */}
        <Button
          variant="primary"
          size="action"
          busy={busy}
          disabled={offline || reason === null}
          onClick={() => {
            if (reason !== null) props.onSend(reason);
          }}
        >
          {offline ? copy.needsSignal : copy.send}
        </Button>
      </SheetPanel>
    </Sheet>
  );
}

/**
 * The way to ask, on a visit not yet closed; or, once asked, when and why, as the card last said or as just sent. An ask
 * refused once its sheet was left says why beneath the way to ask again.
 */
export function Reschedule({ job }: { readonly job: Job }) {
  const onCard = job.reschedule_asked;
  const [sent, setSent] = useState<Asked | null>(null);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<Reason | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, once] = useOneAtATime();
  const send = (chosen: Reason) =>
    once(async () => {
      setProblem(null);
      const answer = await api.reschedule(job.id, chosen);
      if (answer.ok) {
        setSent(answer.body);
        setOpen(false);
      } else setProblem(problemOf(answer.status, answer.requestId));
    });
  // A fresher card says where the ask stands: open still, or settled by ops.
  useEffect(() => {
    setSent(null);
  }, [onCard?.asked_at]);
  const asked = onCard ?? sent;
  if (asked !== null) {
    return (
      <p className={typeLook("secondary", styles.asked)} role="status">
        {copy.asked(stamp(asked.asked_at), copy.reasonsAfter[asked.reason])}
      </p>
    );
  }
  if (job.progress.outcome !== null) return null;
  return (
    <>
      <Button
        variant="secondary"
        size="small"
        inRow
        className={styles.ask}
        onClick={() => {
          setOpen(true);
        }}
      >
        {copy.open}
      </Button>
      {!open && problem !== null && (
        <div role="alert">
          <Refused problem={problem} />
        </div>
      )}
      {open && (
        <RescheduleSheet
          reason={reason}
          problem={problem}
          busy={busy}
          onReason={setReason}
          onSend={(chosen) => void send(chosen)}
          onClose={() => {
            setOpen(false);
            setProblem(null);
            // Opened again while it sends, it shows what is on its way.
            if (!busy) setReason(null);
          }}
        />
      )}
    </>
  );
}
