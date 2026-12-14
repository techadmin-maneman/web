// The client's Visits tab: every visit in one table, past its day first, then to come, then done, from the record the
// page holds; where nothing is to come, what falls due next and a way to book it (./BookOne.tsx). From here ops set a
// visit's discount code (VisitCode.tsx) and cancel one (CancelVisit.tsx) or close one by hand (CloseVisit.tsx).
// Beneath, any booking that refunded itself, and why (./AutoRefunds.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Panel } from "@maneman/ui/Panel";
import { NoValue } from "@maneman/ui/NoValue";
import { Badge } from "@maneman/ui/Badge";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { plainDate, plainDay } from "@maneman/web-kit/plain-date";
import { Button, buttonLook, RowButton } from "@maneman/ui/Button";
import {
  ACTIONS,
  CellDetail,
  columnWidth,
  givesWay,
  RowActions,
  rowRule,
  Table,
  TableScroll,
  type ColumnWidth,
  type GivesWay,
} from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { EmptyState } from "@maneman/ui/EmptyState";
import { indiaClock, longDate, shortDate, todayInIndia } from "@maneman/web-kit/dates";
import { useRef, useState } from "react";
import type { ClientRecord, ClientVisit, VisitDiscountCode } from "../api.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { clients } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { useIsPhone } from "../lib/media.ts";
import { whoWords } from "../lib/who.ts";
import { dispatchPath } from "../route.ts";
import styles from "./clients.module.css";
import { AutoRefunds } from "./AutoRefunds.tsx";
import type { Booking } from "./BookOne.tsx";
import { CancelVisit } from "./CancelVisit.tsx";
import { CloseVisit } from "./CloseVisit.tsx";
import { isGoingAhead, LostReason, LostReasonButton, LostReasonLine } from "./LostReason.tsx";
import { CodeLines, codeOf, EnterCode, EnterCodeButton, type CodesSince } from "./VisitCode.tsx";
import { isFittedStage } from "./client-states.ts";
import { apiNow } from "@maneman/web-kit/clock";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";

const copy = clients.visits;

/** As the table narrows its times stand beneath their dates, then its technicians beneath their visits. */
const TIME_GIVES_WAY = "second";
const WHO_GIVES_WAY = "third";

/** Where a visit stands: to come, by its stage; done, by how it was closed; else its status. */
function stateOf(visit: ClientVisit): string {
  if (visit.stage !== null) return copy.stages[visit.stage];
  if (visit.outcome !== null) return copy.outcomes[visit.outcome];
  // Closed with no outcome kept, as a consultation is: done all the same.
  if (visit.status === "completed") return copy.outcomes.done;
  if (visit.status === "cancelled" || visit.status === "terminated") return copy.statuses[visit.status];
  return clients.unknown;
}

const paidAhead = (visit: ClientVisit): boolean => visit.stage !== null && visit.prepaid;

/** Booked or under way is still to happen; done is done; cancelled is quiet; a visit with no standing, a gap. */
function StateBadge({ visit, paid = false }: { visit: ClientVisit; /** Says it is paid ahead too. */ paid?: boolean }) {
  const words = stateOf(visit);
  if (words === clients.unknown) return <NoValue />;
  if (visit.stage !== null) {
    return <Badge tone="attention">{paid && paidAhead(visit) ? `${words} · ${copy.prepaid}` : words}</Badge>;
  }
  const done = visit.outcome !== null || visit.status === "completed";
  return <Badge tone={done ? "done" : "neutral"}>{words}</Badge>;
}

/**
 * The visit's type and service; the service alone where it records no type, or its name says the type already, as
 * "Classic service visit" and "Service, your own patch" do; null where it records neither.
 */
function whatOf(visit: ClientVisit): string | null {
  if (visit.type === null) return visit.service;
  const type = copy.types[visit.type];
  const [said = type] = type.toLowerCase().split(" ");
  return visit.service?.toLowerCase().includes(said) === true ? visit.service : copy.what(type, visit.service);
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

/**
 * A visit the technician closed early: why a fit was not fitted (docs/decisions/0270-the-design-checks-api-side.md), or
 * a patch we did not supply too worn to service (docs/decisions/0406-service-your-own-patch.md).
 */
function ClosedEarlyLine({ visit }: { visit: ClientVisit }) {
  if (visit.cannot_service) return <span className={styles.closedLine}>{copy.cannotService}</span>;
  if (visit.not_fitted_reason === null) return null;
  return <span className={styles.closedLine}>{copy.notFitted(visit.not_fitted_reason.label)}</span>;
}

type Change = "cancel" | "close";
/** What a visit's row opens a panel for. */
type Step = Change | "code" | "reason";
type OnOpen = (visit: ClientVisit, step: Step, from: HTMLElement) => void;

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

/** A visit's own actions in its row, each opening its panel. */
function ChangeButtons({ visit, onOpen }: { visit: ClientVisit; onOpen: OnOpen }) {
  const access = useAccess();
  const changes = changesOf(visit, apiNow()).filter((change) => access.mayCall(CALLS[change]));
  const when = plainDate(visit.date);
  return changes.map((change) => (
    <RowButton
      key={change}
      icon={change === "cancel" ? ACTION_ICONS.calendarX : ACTION_ICONS.circleCheck}
      aria-label={change === "cancel" ? copy.cancel.openLabel(when) : copy.handClose.openLabel(when)}
      onClick={(event) => {
        onOpen(visit, change, event.currentTarget);
      }}
    >
      {change === "cancel" ? copy.cancel.open : copy.handClose.open}
    </RowButton>
  ));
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

/** Where a row stands in the one table: past its day and not closed, to come, or done. */
type When = "overdue" | "upcoming" | "past";

interface Listed {
  readonly visit: ClientVisit;
  readonly when: When;
}

interface RowProps {
  readonly listed: Listed;
  readonly codes: CodesSince;
  readonly onCode: (visitId: string, code: VisitDiscountCode | null) => void;
  /** The reasons a closed consultation may be given; null where they are only shown. */
  readonly lost: ClientRecord["lost_reasons"] | null;
  readonly onOpen: OnOpen;
}

/** A visit's parts that act, as a desk's row and a phone's both draw them: its code, and its steps. */
function partsOf({ listed, codes, onCode, lost, onOpen }: RowProps) {
  const { visit, when } = listed;
  const ahead = when !== "past";
  const code = codeOf(visit, codes);
  const opens = (step: Step) => (from: HTMLElement) => {
    onOpen(visit, step, from);
  };
  return {
    reason: <LostReasonButton visit={visit} reasons={ahead ? null : lost} onOpen={opens("reason")} />,
    board: ahead && <ShowOnBoard visit={visit} />,
    enterCode: <EnterCodeButton visit={visit} code={code} onOpen={opens("code")} />,
    changes: ahead && <ChangeButtons visit={visit} onOpen={onOpen} />,
    code: (
      <CodeLines
        visit={visit}
        code={code}
        onCode={(next) => {
          onCode(visit.id, next);
        }}
      />
    ),
  };
}

function VisitRow(props: RowProps) {
  const { visit, when } = props.listed;
  const parts = partsOf(props);
  const time = copy.time(indiaClock(visit.starts_at), indiaClock(visit.ends_at));
  const pending = visit.technician !== null && visit.technician_pending;
  return (
    <tr className={rowRule(when === "overdue" ? "error" : undefined)}>
      <td>
        {plainDay(visit.date)}
        <CellDetail once={TIME_GIVES_WAY}>{time}</CellDetail>
      </td>
      <td>
        {whatOf(visit) ?? <NoValue />}
        {visit.technician !== null && <CellDetail once={WHO_GIVES_WAY}>{visit.technician.name}</CellDetail>}
        {pending && <CellDetail once={WHO_GIVES_WAY}>{copy.draft}</CellDetail>}
        {visit.client_note !== null && <p className={styles.note}>{copy.clientNote(visit.client_note)}</p>}
        {parts.code}
      </td>
      <td className={givesWay(WHO_GIVES_WAY)}>
        {visit.technician?.name ?? <NoValue />}
        {pending && <CellDetail>{copy.draft}</CellDetail>}
      </td>
      <td className={givesWay(TIME_GIVES_WAY)}>{time}</td>
      <td>
        <div className={styles.visitState}>
          <StateBadge visit={visit} />
          {paidAhead(visit) && <CellDetail>{copy.prepaid}</CellDetail>}
          {isGoingAhead(visit) && <CellDetail>{copy.lostReason.goingAhead}</CellDetail>}
        </div>
        <ClosedWithoutFollowUp visit={visit} />
        <ClosedEarlyLine visit={visit} />
        {!isGoingAhead(visit) && <LostReasonLine visit={visit} />}
      </td>
      <td className={ACTIONS}>
        <RowActions>
          {parts.reason}
          {parts.board}
          {parts.enterCode}
          {parts.changes}
        </RowActions>
      </td>
    </tr>
  );
}

/** On a phone, a visit's row: when it is over what it is and who comes, how it stands at its end, its steps beneath. */
function VisitLine(props: RowProps) {
  const { visit, when } = props.listed;
  const parts = partsOf(props);
  const pending = visit.technician !== null && visit.technician_pending;
  const what = dotted(whatOf(visit), visit.technician?.name, pending ? copy.draft : null);
  return (
    <ListRow
      title={keptWhole(dotted(plainDay(visit.date), indiaClock(visit.starts_at)))}
      meta={
        <>
          {what === "" ? <NoValue /> : what}
          {visit.client_note !== null && (
            <span className={styles.closedLine}>{copy.clientNote(visit.client_note)}</span>
          )}
          <ClosedWithoutFollowUp visit={visit} />
          <ClosedEarlyLine visit={visit} />
          <LostReasonLine visit={visit} />
        </>
      }
      end={<StateBadge visit={visit} paid />}
      rule={when === "overdue" ? "error" : undefined}
      action={
        <>
          {parts.reason}
          {parts.board}
          {parts.enterCode}
          {parts.changes}
          {parts.code}
        </>
      }
    />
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

/**
 * The panel a visit's row opened, outside the rows, which are drawn anew as a phone is turned; what was typed in it
 * stays. A visit changed has the page read the record again.
 */
function useVisitPanel(name: string, lost: ClientRecord["lost_reasons"] | null, onChanged: () => void) {
  const [opened, setOpened] = useState<{ visit: ClientVisit; step: Step } | null>(null);
  const [codes, setCodes] = useState<CodesSince>({});
  const opener = useRef<HTMLElement>(null);
  const onCode: RowProps["onCode"] = (visitId, code) => {
    setCodes((before) => ({ ...before, [visitId]: code }));
  };
  const onOpen: OnOpen = (visit, step, from) => {
    opener.current = from;
    setOpened({ visit, step });
  };
  const closed = (changed: boolean) => {
    setOpened(null);
    if (changed) onChanged();
    else requestAnimationFrame(() => opener.current?.focus());
  };
  const panelOf = ({ visit, step }: NonNullable<typeof opened>) => {
    if (step === "cancel") return <CancelVisit visitId={visit.id} name={name} onClose={closed} />;
    if (step === "close") return <CloseVisit visitId={visit.id} name={name} date={visit.date} onClose={closed} />;
    const shut = () => {
      closed(false);
    };
    if (step === "code") {
      return (
        <EnterCode
          visit={visit}
          onCode={(code) => {
            onCode(visit.id, code);
          }}
          onClose={shut}
        />
      );
    }
    return lost === null ? null : (
      <LostReason
        visit={visit}
        reasons={lost}
        onChanged={() => {
          closed(true);
        }}
        onClose={shut}
      />
    );
  };
  return { rows: { codes, onCode, lost, onOpen }, panel: opened === null ? null : panelOf(opened) };
}

/** By what each holds (docs/decisions/0368-console-columns-by-what-they-hold.md): the visit, its technician and its
 * status, free words, share what is left. */
const WIDTHS: readonly (ColumnWidth | undefined)[] = ["amount", undefined, undefined, "amount", undefined];
const GIVES_WAY: readonly (GivesWay | undefined)[] = [undefined, undefined, WHO_GIVES_WAY, TIME_GIVES_WAY];

const COLUMNS: readonly Column<Listed>[] = copy.columns.map((label, at) => ({
  label,
  width: WIDTHS[at],
  givesWay: GIVES_WAY[at],
  ...(at === 0 ? { day: ({ visit }: Listed) => visit.date } : {}),
}));

/** Every visit in one table, or a phone's list: those past their day and not closed, which ops close by hand; those to come; then done. */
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
  const phone = useIsPhone();
  const { rows: opening, panel } = useVisitPanel(name, lostReasons, onChanged);
  const rows: Listed[] = [
    ...visits.upcoming.map((visit) => ({
      visit,
      when: visit.date < today ? ("overdue" as const) : ("upcoming" as const),
    })),
    ...visits.past.map((visit) => ({ visit, when: "past" as const })),
  ].sort((a, b) => Number(b.when === "overdue") - Number(a.when === "overdue"));
  const view = useTableView(rows, COLUMNS);
  if (rows.length === 0) return null;
  return (
    <>
      <Panel titleId="client-visits" title={clients.tabs[0].label}>
        {rows.length > 1 && <Narrowing view={view} label={copy.narrow} />}
        {phone ? (
          <ListRows inPanel>
            {view.shown.map((listed) => (
              <VisitLine key={listed.visit.id} listed={listed} {...opening} />
            ))}
          </ListRows>
        ) : (
          <TableScroll labelledBy="client-visits">
            <Table>
              <thead>
                <tr>
                  <SortHeads view={view} />
                  <th scope="col" className={columnWidth("fit")}>
                    <VisuallyHidden>{copy.actionsColumn}</VisuallyHidden>
                  </th>
                </tr>
              </thead>
              <tbody>
                {view.shown.map((listed) => (
                  <VisitRow key={listed.visit.id} listed={listed} {...opening} />
                ))}
              </tbody>
            </Table>
          </TableScroll>
        )}
        <TableEnd view={view} />
      </Panel>
      {panel}
    </>
  );
}
