// Ask ops to reschedule, from the job (docs/prompts/tech-redesign.md, "Job"; docs/decisions/0249-schedule-kit-and-me.md):
// a sheet with why, sent straight with signal; once asked, the card says when and why until ops settle it. A visit
// closed, called off or given away since says so, rather than asking again. The sheet may be left while it sends, since
// Safety is behind it and the card says what came of it.

import { Button } from "@maneman/ui/Button";
import { ErrorRef } from "@maneman/ui/ErrorRef";
import { Refusal } from "@maneman/ui/Refusal";
import { Sheet } from "@maneman/ui/Sheet";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useEffect, useState } from "react";
import { api, type Job } from "../api.ts";
import { job as jobCopy, reference, reschedule as copy } from "../content.ts";
import { Reasons } from "../frame/Needed.tsx";
import { useHolds } from "../lib/still.ts";
import { stamp } from "../lib/when.ts";
import { useSession } from "../session.ts";
import { typeLook } from "@maneman/ui/type";
import type { SheetNews } from "./useJobPage.ts";
import styles from "./reschedule.module.css";

type Asked = NonNullable<Job["reschedule_asked"]>;
type Reason = Asked["reason"];

const REASONS = ["client_asked", "running_late", "kit_problem"] as const satisfies readonly Reason[];

/** Why the ask did not go: the visit closed or called off, given away, or any other failure with its reference. */
type Problem = "closed" | "gone" | { readonly requestId: string | null };

function Refused({ problem }: { readonly problem: Problem }) {
  if (problem === "closed" || problem === "gone") return <Refusal said={copy[problem]} />;
  return (
    <Refusal said={copy.failed}>
      {problem.requestId !== null && <ErrorRef requestId={problem.requestId} words={reference} />}
    </Refusal>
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
  readonly isChanged: boolean;
  readonly onReason: (reason: Reason) => void;
  readonly onSend: (reason: Reason) => void;
  readonly onClose: () => void;
}) {
  const { reason, problem, busy, isChanged } = props;
  const { noNetwork } = useSession();
  const missing = useMissing({ why: reason === null ? "" : null });
  // What the API said of this very ask, over what the page has heard of the visit since.
  const isAnswered = problem === "closed" || problem === "gone";
  return (
    <Sheet
      title={copy.open}
      closeLabel={copy.close}
      foot={
        <Button
          variant="primary"
          size="action"
          busy={busy}
          disabled={noNetwork || isChanged || isAnswered}
          onClick={missing.press(() => {
            if (reason !== null) props.onSend(reason);
          })}
        >
          {copy.send}
        </Button>
      }
      onClose={props.onClose}
    >
      <div className={styles.panel}>
        <Reasons why={copy.why} isMissed={missing.at("why") !== null}>
          {REASONS.map((each) => (
            <ToggleButton
              key={each}
              disabled={busy}
              pressed={reason === each}
              onClick={() => {
                props.onReason(each);
              }}
            >
              {copy.reasons[each]}
            </ToggleButton>
          ))}
        </Reasons>
        {isChanged && !isAnswered && <Refusal said={jobCopy.changed.title} />}
        {problem !== null && (isAnswered || !isChanged) && <Refused problem={problem} />}
      </div>
    </Sheet>
  );
}

/**
 * The way to ask, on a visit not yet closed; or, once asked, when and why, as the card last said or as just sent. An ask
 * refused once its sheet was left says why beneath the way to ask again. The page stands still beneath the sheet, so a
 * visit given away is said there first.
 */
export function Reschedule({ job, sheets }: { readonly job: Job; readonly sheets: SheetNews }) {
  const onCard = job.reschedule_asked;
  const [sent, setSent] = useState<Asked | null>(null);
  const [open, setOpen] = useState(false);
  const asked = onCard ?? sent;
  const isClosed = job.progress.outcome !== null;
  useHolds(open && asked === null && !isClosed, sheets.onSheet);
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
        return;
      }
      setProblem(problemOf(answer.status, answer.requestId));
      if (answer.status === 409) sheets.readAgain();
    });
  // A fresher card says where the ask stands: open still, or settled by ops.
  useEffect(() => {
    setSent(null);
  }, [onCard?.asked_at]);
  if (asked !== null) {
    return (
      <p className={typeLook("secondary", styles.asked)} role="status">
        {copy.asked(stamp(asked.asked_at), copy.reasonsAfter[asked.reason])}
      </p>
    );
  }
  if (isClosed) return null;
  return (
    <>
      <Button
        variant="secondary"
        size="control"
        className={styles.ask}
        onClick={() => {
          setOpen(true);
        }}
      >
        {copy.open}
      </Button>
      {!open && problem !== null && <Refused problem={problem} />}
      {open && (
        <RescheduleSheet
          reason={reason}
          problem={problem}
          busy={busy}
          isChanged={sheets.change === "changed"}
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
