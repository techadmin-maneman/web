// A booking ops made that waits on its payment link (src/domain/booking/held-bookings.ts): its link copied or texted
// again, as the board's payment links are (../tasks/PaymentLinkActions.tsx), and, where it stands in the way of
// booking another of its kind, let go so that one can be booked.

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { FormActions } from "@maneman/ui/FormActions";
import { classes } from "@maneman/ui/classes";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { IconButton } from "@maneman/ui/IconButton";
import { Refusal } from "@maneman/ui/Refusal";
import { useAskFocus } from "@maneman/ui/useAskFocus";
import { useLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { indiaDate, clockOf } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { plainDay } from "@maneman/web-kit/plain-date";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { VisitType } from "../api.ts";
import type { components } from "../api-schema.ts";
import { dispatch, tasks } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { clients } from "../content/clients.ts";
import { clientsApi } from "./clients-api.ts";
import styles from "./book-visit.module.css";

type HeldBooking = components["schemas"]["OpsHeldBookings"]["held"][number];

const linkCopy = tasks.link;
const copy = clients.visits.book.inTheWay;

/** "Sun 22 Nov, 10:00 am", or the day alone for one held before holds kept their start. */
const whenOf = (date: string, startsAt: string | null) =>
  startsAt === null ? plainDay(date) : `${plainDay(date)}, ${clockOf(startsAt)}`;

/** When a hold ends, written as its visit is: "7:00 am that day" on the visit's own day, else "Sat 21 Nov, 7:00 pm". */
const untilOf = (instant: string, visitDate: string) =>
  indiaDate(instant) === visitDate ? copy.thatDay(clockOf(instant)) : whenOf(indiaDate(instant), instant);

const named = (type: VisitType) => dispatch.typeNames[type].toLowerCase();

/** What a press came to, counted, so a second press says it again. */
interface Said {
  readonly text: string;
  readonly count: number;
}

/** What copying or sending came to, on a line of its own, brought into view as it is said. */
function CameTo({ said, failed }: { said: Said | null; failed: Said | null }) {
  const line = useRef<HTMLSpanElement>(null);
  const refused = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (said !== null) line.current?.scrollIntoView({ block: "nearest" });
  }, [said]);
  useEffect(() => {
    if (failed !== null) refused.current?.scrollIntoView({ block: "nearest" });
  }, [failed]);
  return (
    <>
      <span role="status" ref={line} className={styles.said}>
        {said !== null && (
          <InlineMessage key={said.count} tone="note" inline className={styles.link}>
            {said.text}
          </InlineMessage>
        )}
      </span>
      {failed !== null && (
        <span key={failed.count} ref={refused} className={classes(styles.said, styles.link)}>
          <Refusal inline said={failed.text} />
        </span>
      )}
    </>
  );
}

/**
 * Copy a held booking's link, or have Razorpay text it again. `subject` names the booking to a screen reader where
 * several are listed; `shown` says the link is written out above already; `lead` goes first in the row, as letting
 * the booking go. What a press came to is said on its own line beneath the buttons, never in a toast, which would
 * cover them at a phone's width; counted, so a second press says it again.
 */
export function HeldLinkActions({
  holdId,
  url,
  subject = "",
  shown = false,
  lead = null,
}: {
  holdId: string;
  url: string;
  subject?: string;
  shown?: boolean;
  lead?: ReactNode;
}) {
  const [said, setSaid] = useState<Said | null>(null);
  const [failed, setFailed] = useState<Said | null>(null);
  const [busy, once] = useOneAtATime();
  const maySend = useAccess().mayCall("POST /api/holds/{id}/send-link");
  const say = (text: string) => {
    setFailed(null);
    setSaid((last) => ({ text, count: (last?.count ?? 0) + 1 }));
  };
  const refuse = (text: string) => {
    setSaid(null);
    setFailed((last) => ({ text, count: (last?.count ?? 0) + 1 }));
  };
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url);
      say(linkCopy.copied);
    } catch {
      // The browser would not copy it: said so, with the link to copy by hand where it is not written out above.
      refuse(shown ? copy.notCopied : copy.notCopiedHere(url));
    }
  };
  const send = () =>
    once(async () => {
      setSaid(null);
      setFailed(null);
      const answer = await clientsApi.sendHeldLink(holdId);
      if (answer.ok) say(linkCopy.outcomes[answer.body.outcome]);
      else refuse(errorText({ ...copy.errors, ...linkCopy.errors }, { code: answer.code }));
    });
  const about = subject === "" ? "" : ` · ${subject}`;
  return (
    <div>
      <span className={styles.heldActions}>
        {lead}
        <IconButton size="small" d={VERBS.copy} label={`${linkCopy.copy}${about}`} onClick={() => void copyLink()} />
        {maySend && (
          <IconButton
            size="small"
            d={VERBS.send}
            label={`${busy ? linkCopy.sending : linkCopy.resend}${about}`}
            busy={busy}
            onClick={() => void send()}
          />
        )}
      </span>
      <CameTo said={said} failed={failed} />
    </div>
  );
}

/**
 * One booking held on its link: paid, it is being booked; unpaid, its link, and letting it go, asked once more since
 * its link stops working.
 */
function HeldRow({ held, onLetGo }: { held: HeldBooking; onLetGo: () => void }) {
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const mayLetGo = useAccess().mayCall("POST /api/holds/{id}/let-go");
  // The ask opens on its safe answer, Keep, clear of the Book bar; kept, or refused, the focus goes back to Let it go.
  const { opener, question, safe } = useAskFocus(asking);
  const when = whenOf(held.date, held.starts_at);
  if (held.paid) return <p>{copy.paid(named(held.type), when)}</p>;
  const subject = `${named(held.type)}, ${when}`;
  const letGo = () =>
    once(async () => {
      setFailed(null);
      const answer = await clientsApi.letHeldBookingGo(held.hold_id);
      if (answer.ok) {
        onLetGo();
        return;
      }
      setAsking(false);
      setFailed(errorText(copy.errors, { code: answer.code }));
    });
  const letGoButton = mayLetGo ? (
    <Button
      variant="secondary"
      size="small"
      words
      aria-label={`${copy.letGo} · ${subject}`}
      ref={opener}
      onClick={() => {
        setAsking(true);
      }}
    >
      {copy.letGo}
    </Button>
  ) : null;
  // A link still being made has nothing to copy or send yet.
  const actions =
    held.url === null ? (
      <span className={styles.heldActions}>{letGoButton}</span>
    ) : (
      <HeldLinkActions holdId={held.hold_id} url={held.url} subject={subject} lead={letGoButton} />
    );
  return (
    <div className={styles.inTheWay}>
      <p>{copy.held(named(held.type), when, untilOf(held.open_until, held.date))}</p>
      {asking ? (
        <div ref={question} role="group" aria-label={copy.letGoAsk} className={styles.asking}>
          <p>{copy.letGoAsk}</p>
          <FormActions>
            <CancelButton
              ref={safe}
              keep
              disabled={busy}
              onClick={() => {
                setAsking(false);
              }}
            />
            <Button variant="destructive" busy={busy} busyLabel={copy.lettingGo} onClick={() => void letGo()}>
              {copy.letGo}
            </Button>
          </FormActions>
        </div>
      ) : (
        actions
      )}
      {failed !== null && <Refusal inline said={failed} />}
    </div>
  );
}

/**
 * What an "Already booked" refusal is about, read as the refusal reads it: the visit still to come, named by its own
 * kind, or the booking held on its link, which ops may let go so another can be booked while it is unpaid.
 */
export function InTheWay({
  clientId,
  kind,
  oneVisit,
  onLetGo,
}: {
  clientId: string;
  kind: VisitType;
  oneVisit: boolean;
  onLetGo: () => void;
}) {
  const load = useCallback(() => clientsApi.heldBookings(clientId, kind, oneVisit), [clientId, kind, oneVisit]);
  const [loaded] = useLoad(load);
  // It is read once the refusal is said, and stands beneath it, where the panel's foot would cover it.
  const about = useRef<HTMLDivElement>(null);
  useEffect(() => {
    about.current?.scrollIntoView({ block: "nearest" });
  }, [loaded.state]);
  if (loaded.state !== "loaded") return null;
  const { visit, held } = loaded.value;
  return (
    <div ref={about} className={styles.inTheWay}>
      {visit !== null && <p>{copy.visit(named(visit.kind), whenOf(visit.date, visit.starts_at))}</p>}
      {held.map((each) => (
        <HeldRow key={each.hold_id} held={each} onLetGo={onLetGo} />
      ))}
    </div>
  );
}
