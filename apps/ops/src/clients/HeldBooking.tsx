// A booking ops made that waits on its payment link (src/domain/booking/held-bookings.ts): its link copied or texted
// again, as the board's payment links are (../tasks/PaymentLinkActions.tsx), and, where it stands in the way of
// booking another of its kind, let go so that one can be booked.

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { classes } from "@maneman/ui/classes";
import { Toast } from "@maneman/ui/Toast";
import { IconButton } from "@maneman/ui/IconButton";
import { Refusal, RefusedPress } from "@maneman/ui/Refusal";
import { useLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { askedIn, DISMISS } from "@maneman/ui/words";
import { indiaDate, clockOf } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { plainDay } from "@maneman/web-kit/plain-date";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { VisitType } from "../api.ts";
import type { components } from "../api-schema.ts";
import { dispatch, tasks } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { clients } from "../content/clients.ts";
import { clientsApi } from "./clients-api.ts";
import styles from "./book-visit.module.css";

type HeldBooking = components["schemas"]["OpsHeldBookings"]["held"][number];

const linkCopy = tasks.link;
const copy = clients.visits.book.inTheWay;
const [title, body] = askedIn(copy.letGoAsk);

/** "Sun 22 Nov, 10:00 am", or the day alone for one held before holds kept their start. */
const whenOf = (date: string, startsAt: string | null) =>
  startsAt === null ? plainDay(date) : `${plainDay(date)}, ${clockOf(startsAt)}`;

/** When a hold ends, written as its visit is: "7:00 am that day" on the visit's own day, else "Sat 21 Nov, 7:00 pm". */
const untilOf = (instant: string, visitDate: string) =>
  indiaDate(instant) === visitDate ? copy.thatDay(clockOf(instant)) : whenOf(indiaDate(instant), instant);

const named = (type: VisitType) => dispatch.typeNames[type].toLowerCase();

/** A link the browser would not copy, on a line of its own to copy by hand from, brought into view as it is said. */
function NotCopied({ said }: { readonly said: string }) {
  const line = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    line.current?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <span ref={line} className={classes(styles.said, styles.link)}>
      <Refusal inline said={said} />
    </span>
  );
}

/**
 * Copy a held booking's link, or have Razorpay text it again. `subject` names the booking to a screen reader where
 * several are listed; `shown` says the link is written out above already; `lead` goes first in the row, as letting
 * the booking go. What a press came to is said at the foot of the window, but for a link to copy by hand, which stays
 * beneath the buttons.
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
  const [said, say] = useSaid();
  /** How many copies were refused since one was not, so another is said as the first was; 0 for none. */
  const [uncopied, setUncopied] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  /** An answer that nothing went, which another press would not change. */
  const [unsent, setUnsent] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const maySend = useAccess().mayCall("POST /api/holds/{id}/send-link");
  const copyLink = async () => {
    setFailed(null);
    setUnsent(null);
    try {
      await navigator.clipboard.writeText(url);
      setUncopied(0);
      say(linkCopy.copied);
    } catch {
      // The browser would not copy it: said so, with the link to copy by hand where it is not written out above.
      setUncopied((times) => times + 1);
    }
  };
  const send = () =>
    once(async () => {
      setFailed(null);
      setUnsent(null);
      const answer = await clientsApi.sendHeldLink(holdId);
      if (!answer.ok) setFailed(errorText({ ...copy.errors, ...linkCopy.errors }, { code: answer.code }));
      else if (answer.body.outcome === "not_texted") setUnsent(linkCopy.outcomes.not_texted);
      else say(linkCopy.outcomes[answer.body.outcome]);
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
      {uncopied > 0 && <NotCopied key={uncopied} said={shown ? copy.notCopied : copy.notCopiedHere(url)} />}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
      <RefusedPress row={subject === "" ? undefined : subject} said={unsent} />
      <RefusedPress row={subject === "" ? undefined : subject} said={failed} again={() => void send()} />
    </div>
  );
}

/**
 * One booking held on its link: paid, it is being booked; unpaid, its link, and letting it go, asked once more since
 * its link stops working.
 */
function HeldRow({ held, onLetGo }: { held: HeldBooking; onLetGo: () => void }) {
  const [asking, setAsking] = useState(false);
  const mayLetGo = useAccess().mayCall("POST /api/holds/{id}/let-go");
  const when = whenOf(held.date, held.starts_at);
  if (held.paid) return <p>{copy.paid(named(held.type), when)}</p>;
  const subject = `${named(held.type)}, ${when}`;
  const letGo = async () => {
    const answer = await clientsApi.letHeldBookingGo(held.hold_id);
    if (!answer.ok) return errorText(copy.errors, { code: answer.code });
    setAsking(false);
    onLetGo();
    return null;
  };
  const letGoButton = mayLetGo ? (
    <Button
      variant="secondary"
      size="small"
      words
      aria-label={`${copy.letGo} · ${subject}`}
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
      {actions}
      {asking && (
        <ConfirmSheet
          act="hold.release"
          title={title}
          body={body}
          yes={copy.letGo}
          sending={copy.lettingGo}
          no={DISMISS.keep}
          tone="danger"
          onYes={letGo}
          onNo={() => {
            setAsking(false);
          }}
        />
      )}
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
