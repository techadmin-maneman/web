// What the Closed screen offers beyond the visit's summary (docs/decisions/0246-closed-and-sent-back.md): a one
// visit's payment link and texting it again, finishing a visit left partly done, and the next job. Each call is asked
// straight, with signal; what it came to is said beneath it.

import { GLYPHS } from "@maneman/brand/icons";
import { Card } from "@maneman/ui/Card";
import { Button, ButtonLink } from "@maneman/ui/Button";
import { Icon } from "@maneman/ui/Icon";
import { ErrorRef } from "@maneman/ui/ErrorRef";
import { messageLook } from "@maneman/ui/InlineMessage";
import { Refusal } from "@maneman/ui/Refusal";
import { SectionHead } from "@maneman/ui/SectionHead";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { focusIfLost } from "@maneman/ui/arrival";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useCallback, useState } from "react";
import { api, unreachable, type FinishAsk, type Job, type JobSummary } from "../api.ts";
import { reference, closeOut as copy, job as jobCopy } from "../content.ts";
import { kindName } from "../lib/kind.ts";
import { afterFailure, linkNotSent, NONE_FAILED } from "../lib/link-outcome.ts";
import { wayTo } from "../lib/navigate.ts";
import { sameHands } from "../store/db.ts";
import { dropFinishAsk, keepFinishAsk } from "../store/finish-asks.ts";
import { clock } from "../lib/when.ts";
import { changedAt } from "./own-patch-standing.ts";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./close-out.module.css";

/** Brings what is said into view as it appears: the foot may cover it. */
const intoView = (said: HTMLElement | null) => {
  said?.scrollIntoView({ block: "nearest" });
};

const ASKS: readonly FinishAsk[] = ["tomorrow_morning", "tomorrow_evening", "ops_call"];

/**
 * The link of a one visit, or of a demo changed into a service: paid, or sent and not paid, with Resend and what sending
 * it again came to; a changed demo's not made yet, with Send; one the API said did not go, not sent; one closed, as
 * the job says or as sending it again found, says so and offers neither.
 */
export function PaymentLink({ job, link }: { job: Job; link: NonNullable<Job["payment_link"]> }) {
  const [said, setSaid] = useState<{ readonly words: string; readonly time: number } | null>(null);
  /** What the presses came to, and whether the last one had a link to send, or asked for one not made yet. */
  const [tried, setTried] = useState({ sends: NONE_FAILED, made: false });
  const [foundClosed, setFoundClosed] = useState(false);
  const [madeNow, setMadeNow] = useState(false);
  const [busy, once] = useOneAtATime();
  const closed = link.closed || foundClosed;
  // Paid, or made and sent by the API itself since the press that failed: what that press came to is no matter any more.
  const settled = link.paid || (link.url !== null && !tried.made);
  const sends = settled ? NONE_FAILED : tried.sends;
  const say = (words: string) => {
    setSaid((last) => ({ words, time: (last?.time ?? 0) + 1 }));
  };
  const failed = (code: string, made: boolean) => {
    setTried((was) => ({ sends: afterFailure(made && !was.made ? NONE_FAILED : was.sends, code), made }));
  };
  const resend = () =>
    once(async () => {
      const made = link.url !== null || madeNow;
      const answer = await api.resendLink(job.id);
      // A 429 and a 5xx count as unreachable too: what is said turns on the API's own code.
      if (!answer.ok) {
        failed(answer.code, made);
        say((copy.payment.failed as Partial<Record<string, string>>)[answer.code] ?? copy.payment.failed.unknown);
        return;
      }
      const { outcome } = answer.body;
      // An outcome this build does not know yet says what no outcome does, never nothing.
      const words = (copy.payment.said as Partial<Record<string, string>>)[outcome];
      // Only a link made already is not texted, whether or not this page has read that it was.
      if (linkNotSent(outcome)) failed(words === undefined ? "unknown" : outcome, made || outcome === "not_texted");
      else setTried({ sends: NONE_FAILED, made: true });
      setFoundClosed(outcome === "closed");
      // "resent": the cron made the link after this page read the job, so it was made all the same.
      if (outcome === "sent" || outcome === "resent") setMadeNow(true);
      say(words ?? copy.payment.failed.unknown);
    });
  // Resend goes once sending it again finds the link closed, so the line saying so takes the keyboard it had: a new ref
  // then, which React calls with the line already there.
  const line = useCallback(
    (here: HTMLParagraphElement | null) => {
      if (foundClosed) focusIfLost(here, { preventScroll: true });
    },
    [foundClosed],
  );
  const last = tried.sends.wrong && settled ? null : said;
  // Opened closed already, it says what to do next too.
  const told = last ?? (closed && !link.paid ? { words: copy.payment.said.closed, time: 0 } : null);
  const notMade = job.own_patch !== null && link.url === null && !madeNow;
  // One never sent before that may have gone just now claims neither.
  const notYet = sends.unsure ? null : copy.payment.notMade;
  const made = notMade ? notYet : copy.payment.notPaid;
  const sent = sends.notSent && !(notMade && sends.unsure) ? copy.advance.notSent : made;
  const unpaid = closed ? copy.payment.closed : sent;
  const again = notMade ? copy.payment.send : copy.payment.resend;
  const state = link.paid ? copy.payment.paid : unpaid;
  return (
    <Card as="section" labelledBy="closed-payment">
      <SectionHead id="closed-payment" title={copy.payment.title} stands="plain" />
      <div className={styles.linkLine}>
        <span className={typeLook("secondary", classes(strong, link.paid ? styles.paid : styles.notPaid))}>
          {state}
        </span>
        {!link.paid && !closed && (
          <Button
            variant="secondary"
            size="control"
            busy={busy}
            busyLabel={copy.payment.sending}
            onClick={() => void resend()}
          >
            {again}
          </Button>
        )}
      </div>
      {/* Here before anything is said, so a screen reader hears each answer; its words are new each time, so one the
          same as the last is heard too. */}
      <p
        className={sends.wrong ? messageLook({ tone: "error" }) : typeLook("secondary", styles.said)}
        role="status"
        ref={line}
      >
        {told !== null && <span key={told.time}>{told.words}</span>}
      </p>
    </Card>
  );
}

/** The link of a demo changed into a service, while the visit is under way; nothing for any other visit. */
export function ChangedLink({ job }: { job: Job }) {
  if (changedAt(job) === null || job.payment_link === null) return null;
  return <PaymentLink job={job} link={job.payment_link} />;
}

/**
 * A visit left partly done, or not fitted: how the technician suggests finishing it, for ops to book. With no signal,
 * or while the close itself is still on the phone (`closing`), it is kept and goes once the close has reached us.
 */
export function FinishTheWork({ job, closing }: { job: Job; closing: boolean }) {
  const [asked, setAsked] = useState<FinishAsk | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [refused, setRefused] = useState<{ readonly requestId: string | null } | null>(null);
  const [busy, once] = useOneAtATime();
  const ask = (what: FinishAsk) =>
    once(async () => {
      setSaid(null);
      setRefused(null);
      const theirs = sameHands();
      const answer = await api.finishAsk(job.id, what);
      if (answer.ok) {
        // Sent straight: a choice kept from before, with no signal, must not follow it and take its place.
        await dropFinishAsk(job.id).catch(() => undefined);
        setAsked(what);
        setSaid(copy.finish.sent);
      } else if (unreachable(answer) || closing) {
        const kept = await keepFinishAsk(job.id, what, theirs).then(
          () => true,
          () => false,
        );
        if (kept) setAsked(what);
        if (kept) setSaid(copy.finish.saved);
        else setRefused({ requestId: null });
      } else setRefused({ requestId: answer.requestId });
    });
  return (
    <Card as="section" labelledBy="closed-finish">
      <SectionHead id="closed-finish" title={copy.finish.title} stands="plain" />
      <p className={typeLook("caption", styles.finishAsk)} id="closed-finish-ask">
        {copy.finish.ask}
      </p>
      {/* Pressed buttons, not radios: each is sent to ops as it is pressed, so no arrow key may pass over one. */}
      <div className={styles.asks} role="group" aria-labelledby="closed-finish-ask">
        {ASKS.map((each) => (
          <ToggleButton key={each} pressed={asked === each} disabled={busy} onClick={() => void ask(each)}>
            {copy.finish.asks[each]}
          </ToggleButton>
        ))}
      </div>
      {said !== null && (
        <p className={typeLook("secondary", styles.said)} role="status">
          {said}
        </p>
      )}
      {refused !== null && (
        <div className={styles.refused} ref={intoView}>
          <Refusal said={copy.finish.failed}>
            {refused.requestId !== null && <ErrorRef requestId={refused.requestId} words={reference} />}
          </Refusal>
        </div>
      )}
    </Card>
  );
}

/** The next job: when to leave for it, in gold; when it starts and whose it is; its kind, where, and the drive there. */
export function NextUp({ next, name }: { next: JobSummary; name: string }) {
  const meta = [kindName(next), next.sector, next.drive_minutes === null ? null : copy.next.drive(next.drive_minutes)];
  return (
    <Card as="section" labelledBy="closed-next">
      <SectionHead
        id="closed-next"
        title={copy.next.title}
        stands="plain"
        end={
          next.leave_by === null ? undefined : (
            <span className={styles.leaveBy}>{copy.next.leaveBy(clock(next.leave_by))}</span>
          )
        }
      />
      <p className={typeLook("card", styles.nextWho)}>{`${clock(next.starts_at)} · ${name}`}</p>
      <p className={typeLook("secondary", styles.note)}>
        {meta.filter((part) => part !== null && part !== "").join(" · ")}
      </p>
    </Card>
  );
}

/** After the day's last job, as the prototype draws it: done for today, in gold, over tomorrow's first job. */
export function DoneForToday({ first }: { first: JobSummary }) {
  return (
    <Card as="section" labelledBy="closed-next">
      <SectionHead
        id="closed-next"
        title={copy.next.title}
        stands="plain"
        end={<span className={styles.leaveBy}>{copy.next.doneForToday}</span>}
      />
      <p className={typeLook("card", styles.nextWho)}>{copy.next.tomorrow(clock(first.starts_at))}</p>
      <p className={typeLook("secondary", styles.note)}>
        {[kindName(first), first.sector].filter((part) => part !== null && part !== "").join(" · ")}
      </p>
    </Card>
  );
}

/** Navigate to the next job, beside the way back to Today. */
export function NavigateNext({ next }: { next: JobSummary }) {
  if (next.address === null) return null;
  return (
    // A new tab, so a technician who has taken the route back still has the app open behind it.
    <ButtonLink
      variant="primary"
      size="action"
      className={styles.navigate}
      href={wayTo(next.address)}
      target="_blank"
      rel="noopener noreferrer"
    >
      <Icon d={GLYPHS.navigate} size="md" />
      <span>{jobCopy.navigate}</span>
    </ButtonLink>
  );
}
