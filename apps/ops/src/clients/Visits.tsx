// The client's Visits tab: every visit in one table, past its day first, then to come, then done, from the record the
// page holds; where nothing is to come, what falls due next and a way to book it (./BookOne.tsx). From here ops set a
// visit's discount code (VisitCode.tsx) and cancel one (CancelVisit.tsx) or close one by hand (CloseVisit.tsx).
// Beneath, any booking that refunded itself, and why.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { typeLook } from "@maneman/ui/type";
import { Panel } from "@maneman/ui/Panel";
import { NoValue } from "@maneman/ui/NoValue";
import { Note } from "@maneman/ui/Note";
import { Badge } from "@maneman/ui/Badge";
import { plainDate, plainDay } from "@maneman/web-kit/plain-date";
import { Button, buttonLook, RowButton } from "@maneman/ui/Button";
import { ACTIONS, CellDetail, RowActions, rowRule, Table, TableScroll } from "@maneman/ui/Table";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { EmptyState } from "@maneman/ui/EmptyState";
import { indiaClock, longDate, shortDate, todayInIndia } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { type ReactNode, useRef, useState } from "react";
import type { AutoRefund, ClientRecord, ClientVisit } from "../api.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { clients } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { whoWords } from "../lib/who.ts";
import { dispatchPath } from "../route.ts";
import styles from "./clients.module.css";
import type { Booking } from "./BookOne.tsx";
import { CancelVisit } from "./CancelVisit.tsx";
import { CloseVisit } from "./CloseVisit.tsx";
import { LostReason, LostReasonLine } from "./LostReason.tsx";
import { takesACode, VisitCode } from "./VisitCode.tsx";
import { isFittedStage } from "./client-states.ts";
import { apiNow } from "@maneman/web-kit/clock";

const copy = clients.visits;

/** Where a visit stands: to come, by its stage; done, by how it was closed; else its status. */
function stateOf(visit: ClientVisit): string {
  const paid = visit.prepaid ? ` · ${copy.prepaid}` : "";
  if (visit.stage !== null) return `${copy.stages[visit.stage]}${paid}`;
  if (visit.outcome !== null) return copy.outcomes[visit.outcome];
  // Closed with no outcome kept, as a consultation is: done all the same.
  if (visit.status === "completed") return copy.outcomes.done;
  if (visit.status === "cancelled" || visit.status === "terminated") return copy.statuses[visit.status];
  return clients.unknown;
}

/** Booked or under way is still to happen; done is done; cancelled is quiet; a visit with no standing, a gap. */
function StateBadge({ visit }: { visit: ClientVisit }) {
  const words = stateOf(visit);
  if (words === clients.unknown) return <NoValue />;
  if (visit.stage !== null) return <Badge tone="attention">{words}</Badge>;
  const done = visit.outcome !== null || visit.status === "completed";
  return <Badge tone={done ? "done" : "neutral"}>{words}</Badge>;
}

/** The visit's type and service; the service alone where it records no type, and NoValue where it records neither. */
function whatOf(visit: ClientVisit): ReactNode {
  if (visit.type === null) return visit.service ?? <NoValue />;
  return copy.what(copy.types[visit.type], visit.service);
}

/** Ops closing a visit left partly done without a follow-up: who, when and why (docs/decisions/0092-task-owners.md). */
function ClosedWithoutFollowUp({ visit }: { visit: ClientVisit }) {
  const closed = visit.closed_without_follow_up;
  if (closed === null) return null;
  return (
    <span className={styles.closedLine}>
      {copy.closedWithout(whoWords(closed.by), longDate(closed.at))}
      {closed.reason === null ? "" : `: ${closed.reason}`}
    </span>
  );
}

/** A fit closed with "Can't fit today": why the technician said it was not fitted (docs/decisions/0270-the-design-checks-api-side.md). */
function NotFittedLine({ visit }: { visit: ClientVisit }) {
  if (visit.not_fitted_reason === null) return null;
  return <span className={styles.closedLine}>{copy.notFitted(visit.not_fitted_reason.label)}</span>;
}

type Change = "cancel" | "close";

/**
 * What ops may change of a visit to come: cancel it while it is ahead, or close it by hand once its time has come; one
 * nobody arrived at, either.
 */
function changesOf(
  visit: { readonly starts_at: string; readonly stage: ClientVisit["stage"] },
  now: number,
): readonly Change[] {
  if (visit.stage === null || visit.stage === "done") return [];
  if (Date.parse(visit.starts_at) > now) return visit.stage === "booked" ? ["cancel"] : [];
  return visit.stage === "missed" ? ["close", "cancel"] : ["close"];
}

const CALLS = { cancel: "POST /api/visits/{id}/cancel", close: "POST /api/visits/{id}/close" } as const;

/** A visit's own action in its row, and the panel it opens; a visit changed has the page read the record again. */
function ChangeVisit({ visit, name, onChanged }: { visit: ClientVisit; name: string; onChanged: () => void }) {
  const [open, setOpen] = useState<Change | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const access = useAccess();
  const changes = changesOf(visit, apiNow()).filter((change) => access.mayCall(CALLS[change]));
  if (changes.length === 0) return null;

  const when = plainDate(visit.date);
  const closed = (changed: boolean) => {
    setOpen(null);
    if (changed) onChanged();
    else requestAnimationFrame(() => opener.current?.focus());
  };
  return (
    <>
      {changes.map((change) => (
        <RowButton
          key={change}
          ref={change === open ? opener : undefined}
          icon={change === "cancel" ? ACTION_ICONS.calendarX : ACTION_ICONS.circleCheck}
          aria-label={change === "cancel" ? copy.cancel.openLabel(when) : copy.handClose.openLabel(when)}
          onClick={() => {
            setOpen(change);
          }}
        >
          {change === "cancel" ? copy.cancel.open : copy.handClose.open}
        </RowButton>
      ))}
      {open === "cancel" && <CancelVisit visitId={visit.id} name={name} onClose={closed} />}
      {open === "close" && <CloseVisit visitId={visit.id} name={name} date={visit.date} onClose={closed} />}
    </>
  );
}

/** Move, for a visit to come: its week on the dispatch board, with its drawer open on the move. */
function ShowOnBoard({ visit }: { visit: ClientVisit }) {
  const mayOpen = useAccess().mayCall("GET /api/dispatch");
  if (!mayOpen) return null;
  return (
    <OpsLink
      className={buttonLook({ variant: "outline", size: "compact", iconOnly: true })}
      icon={ACTION_ICONS.arrowUpRight}
      to={dispatchPath({ from: visit.date, visit: visit.id })}
      label={copy.onBoardLabel(plainDate(visit.date))}
    >
      {copy.onBoard}
    </OpsLink>
  );
}

/** The client whose visits the table lists, as the panels that change one name them, and what to do once one is. */
interface Changing {
  readonly name: string;
  readonly onChanged: () => void;
}

/** Where a row stands in the one table: past its day and not closed, to come, or done. */
type When = "overdue" | "upcoming" | "past";

interface Listed {
  readonly visit: ClientVisit;
  readonly when: When;
}

function VisitRow({
  listed,
  changing,
  lost,
}: {
  listed: Listed;
  changing: Changing;
  /** The reasons a closed consultation may be given; null where they are only shown. */
  lost: ClientRecord["lost_reasons"] | null;
}) {
  const { visit, when } = listed;
  const ahead = when !== "past";
  return (
    <tr className={rowRule(when === "overdue" ? "error" : undefined)}>
      <td className={styles.visitDate}>{plainDay(visit.date)}</td>
      <td>
        {whatOf(visit)}
        {visit.client_note !== null && <p className={styles.note}>{copy.clientNote(visit.client_note)}</p>}
        <VisitCode visit={visit} />
      </td>
      <td>
        {visit.technician?.name ?? <NoValue />}
        {visit.technician !== null && visit.technician_pending && <CellDetail>{copy.draft}</CellDetail>}
      </td>
      <td className={styles.visitTime}>{copy.time(indiaClock(visit.starts_at), indiaClock(visit.ends_at))}</td>
      <td>
        <StateBadge visit={visit} />
        <ClosedWithoutFollowUp visit={visit} />
        <NotFittedLine visit={visit} />
        <LostReasonLine visit={visit} />
      </td>
      <td className={ACTIONS}>
        <RowActions>
          <LostReason visit={visit} reasons={ahead ? null : lost} onChanged={changing.onChanged} />
          {ahead && <ShowOnBoard visit={visit} />}
          {ahead && <ChangeVisit visit={visit} name={changing.name} onChanged={changing.onChanged} />}
        </RowActions>
      </td>
    </tr>
  );
}

/** Bookings that refunded their payment by themselves, and why, so ops can answer a client who asks. */
function AutoRefunds({ refunds }: { refunds: readonly AutoRefund[] }) {
  if (refunds.length === 0) return null;
  const words = copy.autoRefunds;
  return (
    <section className={styles.visitList} aria-labelledby="auto-refunds">
      <h3 className={typeLook("title-4", styles.sectionTitle)} id="auto-refunds">
        {words.title}
      </h3>
      <ul className={styles.refundList}>
        {refunds.map((refund) => (
          <li key={refund.hold_id} className={styles.refundItem}>
            <p className={styles.refundWhat}>
              {words.what(
                copy.types[refund.type],
                plainDate(refund.date),
                refund.amount === null ? null : rupees(refund.amount),
              )}
            </p>
            <p className={styles.refundLine}>{words.why(longDate(refund.refunded_at), words.reasons[refund.reason])}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Nothing to come: what falls due next, the free visits a fitted client holds, and a way to book it. */
function NothingBooked({ record, booking }: { record: ClientRecord; booking: Booking }) {
  const next = record.next_visit;
  const kind = next === null ? null : copy.book.kinds[next.type];
  const due = next === null || kind === null ? null : copy.dueOn(kind, shortDate(next.due_on));
  const free = isFittedStage(record.stage) ? copy.freeLeft(record.credits?.visits ?? 0) : null;
  const detail = [due, free].filter((line) => line !== null).join(" ");
  return (
    <EmptyState
      look="next"
      line={copy.nothingBooked}
      detail={detail === "" ? undefined : detail}
      action={
        booking.mayBook && (
          <Button
            icon={ACTION_ICONS.calendarPlus}
            variant="outline"
            size="small"
            onClick={(event) => {
              booking.open(event.currentTarget);
            }}
          >
            {kind === null ? copy.book.open : copy.bookKind(kind)}
          </Button>
        )
      }
    />
  );
}

export function Visits({
  record,
  booking,
  onChanged,
}: {
  record: ClientRecord;
  booking: Booking;
  /** A visit booked, cancelled or closed: the page reads the record again. */
  onChanged: () => void;
}) {
  return (
    <div className={styles.visits}>
      {record.visits.upcoming.length === 0 && <NothingBooked record={record} booking={booking} />}
      <VisitRecords visits={record.visits} name={record.name} onChanged={onChanged} lostReasons={record.lost_reasons} />
      <AutoRefunds refunds={record.auto_refunds} />
    </div>
  );
}

/** Every visit in one table: those past their day and not closed, which ops close by hand; those to come; then done. */
export function VisitRecords({
  visits,
  name,
  onChanged,
  lostReasons = null,
}: {
  visits: ClientRecord["visits"];
  /** Whose visits they are, as the panels that change one name them. */
  name: string;
  onChanged: () => void;
  /** What a closed consultation's reason may be set to; null on a page where it is only shown. */
  lostReasons?: ClientRecord["lost_reasons"] | null;
}) {
  const today = todayInIndia(apiNow());
  const mayEnterCodes = useAccess().mayCall("POST /api/visits/{id}/discount-code");
  const rows: Listed[] = [
    ...visits.upcoming.map((visit) => ({
      visit,
      when: visit.date < today ? ("overdue" as const) : ("upcoming" as const),
    })),
    ...visits.past.map((visit) => ({ visit, when: "past" as const })),
  ].sort((a, b) => Number(b.when === "overdue") - Number(a.when === "overdue"));
  if (rows.length === 0) return null;
  return (
    <Panel titleId="client-visits" title={clients.tabs[0].label}>
      <TableScroll labelledBy="client-visits">
        <Table className={styles.visitTable}>
          <thead>
            <tr>
              {copy.columns.map((column) => (
                <th key={column} scope="col">
                  {column}
                </th>
              ))}
              <th scope="col">
                <VisuallyHidden>{copy.actionsColumn}</VisuallyHidden>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((listed) => (
              <VisitRow key={listed.visit.id} listed={listed} changing={{ name, onChanged }} lost={lostReasons} />
            ))}
          </tbody>
        </Table>
      </TableScroll>
      {mayEnterCodes && rows.some(({ visit }) => takesACode(visit)) && <Note>{copy.codes}</Note>}
    </Panel>
  );
}
