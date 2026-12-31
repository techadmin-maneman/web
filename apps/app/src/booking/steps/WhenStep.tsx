// The day and the time on it, on one screen, as the design draws them (docs/decisions/0210-booking-by-start-time.md):
// the earliest open time to take at a tap, and the due day's where it is open, the days in a row that scrolls from
// today with the due day marked (docs/decisions/0430-book-from-today.md), and the day's times under its morning,
// afternoon and evening. Who comes is never promised: a technician never takes two of
// a client's visits in a row (docs/decisions/0111-a-technician-never-takes-two-visits-in-a-row.md).

import { CLIENT_ICONS, GLYPHS, ICONS } from "@maneman/brand/icons";
import { cardLook } from "@maneman/ui/Card";
import { classes } from "@maneman/ui/classes";
import { DateStrip, type StripDate } from "@maneman/ui/DateStrip";
import { Icon } from "@maneman/ui/Icon";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { Refusal } from "@maneman/ui/Refusal";
import { useMissing } from "@maneman/ui/useMissing";
import { Marked } from "../../frame/Marked.tsx";
import { TimeChoice } from "@maneman/ui/TimeChoice";
import { apiNow } from "@maneman/web-kit/clock";
import { clockAt, clockOf, fullMonth, todayInIndia, weekdayDate } from "@maneman/web-kit/dates";
import { Button } from "@maneman/ui/Button";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { plainDay } from "@maneman/web-kit/plain-date";
import type { ReactNode, SyntheticEvent } from "react";
import type { Availability, BookingWindow } from "../../api.ts";
import { arrivalHours, BOOKING_WINDOW_ORDER, booking, missing, WINDOW_NAMES } from "../../content.ts";
import { earliestOpen, firstOpenIn, isFull, offeredFullLine, type Day } from "../days.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "../booking.module.css";
import { DAY_NAMES, Frame, type StepAt } from "./shared.tsx";

const copy = booking.when;
const MONTH_ID = "booking-month";

/** Beneath a day's figure: Full, or Due on the day the visit is due on. */
function dayNote(day: Day, offered: string | null): string | undefined {
  if (isFull(day)) return copy.full;
  return day.date === offered ? copy.due : undefined;
}

/** A day as the strip draws it, read with its note: full, which cannot be chosen, or the day the visit is due on. */
function stripDate(day: Day, offered: string | null): StripDate {
  const note = dayNote(day, offered);
  return {
    date: day.date,
    weekday: DAY_NAMES[new Date(`${day.date}T00:00:00Z`).getUTCDay()] ?? "",
    number: String(Number(day.date.slice(8))),
    label: note === undefined ? weekdayDate(day.date) : `${weekdayDate(day.date)}, ${note}`,
    open: !isFull(day),
    note,
  };
}

/** The day's starts under its parts of the day, open or taken; today's from its first open one, the rest gone. */
function periodsOf(day: Day) {
  const firstOpen = day.date === todayInIndia(apiNow()) ? day.starts.find((start) => start.open) : undefined;
  return BOOKING_WINDOW_ORDER.map((window) => {
    const hours = day.windows.find((each) => each.window === window);
    const inside = day.starts.filter(
      (start) =>
        hours !== undefined &&
        start.time >= hours.start &&
        start.time < hours.end &&
        (firstOpen === undefined || start.starts_at >= firstOpen.starts_at),
    );
    return {
      name: WINDOW_NAMES[window],
      // The day's starts that cost least say so (docs/decisions/0293-steering-booking-times.md).
      times: inside.map((start) => ({
        id: start.starts_at,
        label: clockAt(start.time),
        open: start.open,
        note: start.recommended ? copy.recommended : undefined,
      })),
    };
  });
}

/** Later days, up to the last a visit may be booked on: asking for them, and whether that failed. */
export interface LaterDays {
  readonly busy: boolean;
  readonly failed: boolean;
  readonly onShow: () => void;
}

/** A time offered, and Choose, which picks it in the days beneath: "Earliest", over "Tue 18 Nov, 9:30 am". */
function TimeRow(props: {
  icon: string;
  title: string;
  date: string;
  startsAt: string;
  busy: boolean;
  onChoose: (date: string, startsAt: string) => void;
}) {
  const { date, startsAt } = props;
  const time = copy.at(plainDay(date), clockOf(startsAt));
  return (
    <ListRow
      icon={props.icon}
      title={props.title}
      wrap
      meta={time}
      metaWraps
      end={
        <Button
          variant="secondary"
          size="small"
          aria-label={copy.chooseAt(time)}
          settling={props.busy}
          onClick={() => {
            props.onChoose(date, startsAt);
          }}
        >
          {copy.choose}
        </Button>
      }
    />
  );
}

/**
 * The earliest open time, and beneath it the due day's where that day is open: its first in the window offered, else its
 * first. Where the two are the same time, only the due one.
 */
function Earliest(props: {
  days: readonly Day[];
  offered: string | null;
  offeredWindow: BookingWindow | null;
  busy: boolean;
  onChoose: (date: string, startsAt: string) => void;
}) {
  const { days, busy, onChoose } = props;
  const earliest = earliestOpen(days);
  if (earliest === null) return null;
  const due = days.find((day) => day.date === props.offered && !isFull(day));
  const dueStart =
    due === undefined
      ? undefined
      : (firstOpenIn(due, props.offeredWindow) ?? due.starts.find((start) => start.open)?.starts_at);
  const same = due?.date === earliest.date && dueStart === earliest.start.starts_at;
  return (
    <ListRows className={styles.suggest}>
      {!same && (
        <TimeRow
          icon={GLYPHS.clock}
          title={copy.earliest}
          date={earliest.date}
          startsAt={earliest.start.starts_at}
          {...{ busy, onChoose }}
        />
      )}
      {due !== undefined && dueStart !== undefined && (
        <TimeRow
          icon={CLIENT_ICONS.calendar}
          title={copy.due}
          date={due.date}
          startsAt={dueStart}
          {...{ busy, onChoose }}
        />
      )}
    </ListRows>
  );
}

/** The time picked and when the technician arrives, over Continue, with what holding it went wrong with. */
function WhenFooter(props: {
  day: Day | undefined;
  chosen: string | null;
  noticeHours: number;
  busy: boolean;
  problem: string | null;
  onNext: (event: SyntheticEvent) => void;
}) {
  const start = props.day?.starts.find((each) => each.starts_at === props.chosen);
  return (
    <>
      {start !== undefined && props.day !== undefined && (
        <p className={typeLook("secondary", styles.summary)} role="status">
          {copy.chosen(plainDay(props.day.date), arrivalHours(start))}
          {start.change_charged && <span className={styles.late}>{` ${copy.within(props.noticeHours)}`}</span>}
        </p>
      )}
      {props.problem !== null && <Refusal said={props.problem} className={styles.refused} />}
      <Button variant="primary" size="action" className={styles.primary} busy={props.busy} onClick={props.onNext}>
        {copy.continue}
      </Button>
    </>
  );
}

/** What moving the visit costs, over the days: in the error's tone where the move is charged. */
function MoveNotice({ line, charged }: { line: ReactNode; charged: boolean }) {
  return (
    <div className={classes(typeLook("secondary", styles.notice), charged && styles.noticeError)}>
      <Icon
        className={charged ? styles.noticeIcon : styles.noticeTick}
        d={charged ? CLIENT_ICONS.alert : ICONS.tick}
        size="md"
      />
      <p>{line}</p>
    </div>
  );
}

/** The month, the days in a row that scrolls, and the times on the day chosen, on one card: still while Continue holds one. */
function DayAndTimes(props: {
  days: readonly Day[];
  offered: string | null;
  date: string | null;
  chosenStart: string | null;
  later: LaterDays | null;
  /** What a press found missing: a time, or, with no times shown, the day they are on. */
  missed: string | null;
  busy: boolean;
  onChooseDate: (date: string) => void;
  onChooseStart: (startsAt: string) => void;
}) {
  const { days } = props;
  const day = days.find((each) => each.date === props.date);
  const month = day?.date ?? days[0]?.date;
  const hasTimes = day !== undefined && !isFull(day);
  return (
    <div className={cardLook("paper", styles.days)} data-ground="card" inert={props.busy}>
      <div className={styles.monthRow}>
        {month !== undefined && (
          <p className={typeLook("card")} id={MONTH_ID}>
            {fullMonth(month.slice(0, 7))}
          </p>
        )}
        {props.later !== null && (
          <Button variant="secondary" size="small" inRow disabled={props.later.busy} onClick={props.later.onShow}>
            {copy.later}
          </Button>
        )}
      </div>
      <Marked words={hasTimes || props.missed === null ? null : missing.pickDate}>
        <DateStrip
          name="booking-date"
          scrolls
          className={styles.strip}
          labelledBy={MONTH_ID}
          days={days.map((each) => stripDate(each, props.offered))}
          chosen={props.date}
          onChoose={props.onChooseDate}
        />
      </Marked>
      {props.later?.failed === true && <InlineMessage tone="error">{copy.laterFailed}</InlineMessage>}
      {hasTimes && (
        <Marked words={props.missed}>
          <TimeChoice
            name="booking-time"
            className={styles.times}
            labelledBy={MONTH_ID}
            periods={periodsOf(day)}
            chosen={props.chosenStart}
            fullWord={copy.fullyBooked}
            takenWord={copy.taken}
            onChoose={props.onChooseStart}
          />
        </Marked>
      )}
    </div>
  );
}

export function WhenStep(props: {
  title: string;
  step: StepAt;
  onBack: (() => void) | undefined;
  onClose: () => void;
  availability: Availability;
  /** What moving the visit costs, for a move; `charged`: the move costs the client. */
  moveNotice: { readonly line: ReactNode; readonly charged: boolean } | null;
  /** Why the days open later than the visit's own first day: its hair system not in stock in the client's size. */
  stockNote: string | null;
  /** The day the visit is offered on, and the window offered on it. */
  offered: string | null;
  offeredWindow: BookingWindow | null;
  date: string | null;
  chosenStart: string | null;
  /** Null when no later day may be booked. */
  later: LaterDays | null;
  busy: boolean;
  /** Continue is holding the time drawn, so no other may be picked; once refused, one may, as the days are read again. */
  holding: boolean;
  problem: string | null;
  onChooseDate: (date: string) => void;
  onChooseStart: (startsAt: string) => void;
  onEarliest: (date: string, startsAt: string) => void;
  onNext: () => void;
}) {
  const { availability } = props;
  const { days } = availability;
  const needs = useMissing({ time: props.chosenStart === null ? missing.pickTime : null });
  const fullLine = offeredFullLine(days, props.offered, props.date);
  return (
    <Frame
      title={props.title}
      step={props.step}
      onBack={props.onBack}
      backHeld={props.holding}
      onClose={props.onClose}
      footer={
        <WhenFooter
          day={days.find((each) => each.date === props.date)}
          chosen={props.chosenStart}
          noticeHours={availability.change_notice_hours}
          busy={props.busy}
          problem={props.problem}
          onNext={needs.press(props.onNext)}
        />
      }
    >
      <div className={styles.cards}>
        {props.moveNotice !== null && <MoveNotice {...props.moveNotice} />}
        {props.stockNote !== null && (
          <div className={typeLook("secondary", styles.notice)}>
            <Icon className={styles.noticeIcon} d={CLIENT_ICONS.layers} size="md" />
            <p>{props.stockNote}</p>
          </div>
        )}
        {fullLine !== null && <p className={typeLook("body", styles.why)}>{fullLine}</p>}
        <Earliest
          days={days}
          offered={props.offered}
          offeredWindow={props.offeredWindow}
          busy={props.holding}
          onChoose={props.onEarliest}
        />
        <DayAndTimes
          days={days}
          offered={props.offered}
          date={props.date}
          chosenStart={props.chosenStart}
          later={props.later}
          missed={needs.at("time")}
          busy={props.holding}
          onChooseDate={props.onChooseDate}
          onChooseStart={props.onChooseStart}
        />
      </div>
    </Frame>
  );
}
