// A visit still to come, on navy, as Home draws Home's next one (design/client-redesign, Home): its day and how far
// off, when, what and how long, where, its technician, and Change and Add a note. Home shows the next; an upcoming visit's own page shows its own.
// A consultation and fit in one visit says it is paid only if the client goes ahead, and how.
//
// While self-serve booking is on, Reschedule opens the move sheet, from which the visit can be cancelled
// too, and Add a note keeps the note on the visit for the technician (NoteSheet.tsx). Until then, Reschedule and
// Add a note open WhatsApp to ops with a message ready
// (docs/prompts/phase2-backend.md, "Booking"). Offline, rescheduling waits for the connection. Once the
// visit has begun, or its window has passed while it is still open, its card says where it stands, and offers
// nothing more.

import { ChangeSheet, type ChangingVisit, NoteSheet, type VisitChange } from "../booking/index.ts";
import { CLIENT_ICONS, GLYPHS, ICONS } from "@maneman/brand/icons";
import { Button } from "@maneman/ui/Button";
import { Icon } from "@maneman/ui/Icon";
import { useHoldReads } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { dayMonth, shortDate, todayInIndia, weekdayName } from "@maneman/web-kit/dates";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { useCallback, useState, type ReactNode } from "react";
import type { OneVisitPrice, VisitSummary } from "../api.ts";
import { arrivalHours, home, messages, note } from "../content.ts";
import { oneVisitOf, summaryName, visitTitle } from "../lib/visit.ts";
import { whatsappWith } from "../lib/whatsapp.ts";
import { WhatsAppButton } from "../lib/WhatsAppButton.tsx";
import { useSession } from "../session.ts";
import { oneVisitLines } from "./one-visit-words.ts";
import { ProposedMove } from "./ProposedMove.tsx";
import { paidLine } from "./paid-line.ts";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./home.module.css";
import { firstNameOf } from "@rules/lib/names.ts";

/** A visit the client may move or cancel in the app, while self-serve booking is on. */
export function changingOf(visit: VisitSummary, what: string): ChangingVisit | null {
  if (visit.type === null) return null;
  return {
    id: visit.id,
    type: visit.type,
    name: what,
    date: visit.date,
    message: messages.reschedule(what, shortDate(visit.date)),
  };
}

/** A visit, which a note can be kept on, and its technician's first name. */
export const notingOf = (visit: VisitSummary): NotingVisit => ({
  visitId: visit.id,
  technician: visit.technician === null ? null : firstNameOf(visit.technician.name),
  note: visit.client_note,
});

/** Under way, done or being closed: the visit has begun, and there is nothing left to move or add. */
export const hasBegun = (visit: VisitSummary) => visit.stage !== null && visit.stage !== "booked";

/** Where a visit that has begun stands; null for one still to come. */
export function stageText(visit: VisitSummary): string | null {
  if (visit.stage === null || visit.stage === "booked") return null;
  return home.stages[visit.stage];
}

/** When the technician arrives, or where a visit that has begun stands. */
export const whenText = (visit: VisitSummary): string => stageText(visit) ?? arrivalHours(visit);

function Reschedule(props: {
  what: string;
  date: string;
  changing: ChangingVisit | null;
  /** "Pick another time" while a move is proposed; "Reschedule" otherwise. */
  label: string;
  onOpen: () => void;
}) {
  const { me, offline } = useSession();
  if (offline) {
    return (
      <Button variant="onNavy" size="control" className={styles.action} disabled>
        {props.label}
      </Button>
    );
  }
  if (props.changing === null || !me.booking.self_serve_kinds.includes(props.changing.type)) {
    return (
      <WhatsAppButton
        variant="onNavy"
        className={styles.action}
        href={whatsappWith(messages.reschedule(props.what, props.date))}
      >
        {props.label}
      </WhatsAppButton>
    );
  }
  return (
    <Button variant="onNavy" size="control" className={styles.action} onClick={props.onOpen}>
      {props.label}
    </Button>
  );
}

/** A visit a note can be kept on, and who reads it. */
export interface NotingVisit {
  readonly visitId: string;
  /** The technician's first name; null while none is assigned. */
  readonly technician: string | null;
  /** The note the client left on it already; null for none. */
  readonly note: string | null;
}

/** Told a note as it now stands, and the visit it is on. */
export type Noted = (note: string, visitId: string) => void;

/** The visit's note, one just saved on it shown before the visit is read again; and what to tell of one saved. */
export function useNoted(visit: VisitSummary): [string | null, Noted] {
  const [noted, setNoted] = useState<{ readonly note: string; readonly on: string } | null>(null);
  const told = useCallback<Noted>((note, on) => {
    setNoted({ note, on });
  }, []);
  return [noted?.on === visit.id ? noted.note : visit.client_note, told];
}

function NoteOnWhatsApp({ message }: { message: string }) {
  return (
    <WhatsAppButton variant="onNavy" className={styles.action} href={whatsappWith(message)}>
      {home.note}
    </WhatsAppButton>
  );
}

/**
 * Add a note: kept on the visit for the technician's card while self-serve booking is on, else sent to ops
 * on WhatsApp. Tapped offline, it opens WhatsApp, which keeps the note until the phone is back online. A sheet
 * already open stays open when the connection drops, with what the client has written.
 */
export function AddNote(props: { what: string; date: string; noting: NotingVisit | null; onNoted?: Noted }) {
  const { me, offline, refresh } = useSession();
  // The visit its sheet was opened on, whichever the page has come to show since.
  const [open, setOpen] = useState<{ readonly on: NotingVisit; readonly message: string } | null>(null);
  useHoldReads(open !== null);
  const message = messages.note(props.what, props.date);
  const noting = me.booking.self_serve_kinds.length > 0 ? props.noting : null;
  return (
    <>
      {noting === null || (offline && open === null) ? (
        <NoteOnWhatsApp message={message} />
      ) : (
        <Button
          variant="onNavy"
          size="control"
          className={styles.action}
          onClick={() => {
            setOpen({ on: noting, message });
          }}
        >
          {home.note}
        </Button>
      )}
      {open !== null && (
        <NoteSheet
          visitId={open.on.visitId}
          technician={open.on.technician}
          initial={open.on.note}
          message={open.message}
          onSaved={(note) => {
            props.onNoted?.(note, open.on.visitId);
            refresh();
          }}
          onClose={() => {
            setOpen(null);
          }}
        />
      )}
    </>
  );
}

export function Actions(props: {
  what: string;
  date: string;
  changing: ChangingVisit | null;
  noting: NotingVisit | null;
  onNoted?: Noted;
  /** A move to another day is proposed, so Reschedule offers another time instead. */
  proposed?: boolean;
  /** The visit was moved or cancelled, for a page that shows it to read it again. */
  onChanged?: (change: NonNullable<VisitChange>) => void;
}) {
  const { what, date, changing } = props;
  const { refresh } = useSession();
  // The visit its sheet was opened on, whichever the page has come to show since, or none.
  const [open, setOpen] = useState<ChangingVisit | null>(null);
  useHoldReads(open !== null);
  return (
    <div className={styles.actions}>
      <Reschedule
        what={what}
        date={date}
        changing={changing}
        label={props.proposed === true ? home.proposal.pick : home.reschedule}
        onOpen={() => {
          setOpen(changing);
        }}
      />
      <AddNote what={what} date={date} noting={props.noting} onNoted={props.onNoted} />
      {open !== null && (
        <ChangeSheet
          visit={open}
          start="move"
          onClose={(change) => {
            setOpen((now) => (now === open ? null : now));
            if (change === null) return;
            refresh();
            props.onChanged?.(change);
          }}
        />
      )}
    </div>
  );
}

/** A one visit is paid only if the client goes ahead: its code, and how it is paid. */
export function OneVisitTerms({ price }: { price: OneVisitPrice }) {
  const { me } = useSession();
  const [first, ...rest] = oneVisitLines(price, me.booking.pay_before_fit);
  return (
    <div className={typeLook("secondary", styles.terms)}>
      <p>{first}</p>
      {rest.map((line) => (
        <p key={line} className={typeLook("secondary", styles.termsMore)}>
          {line}
        </p>
      ))}
    </div>
  );
}

/** Days from today in India to the visit's day: 0 on the day. */
function daysAway(date: string): number {
  return Math.round((Date.parse(date) - Date.parse(todayInIndia(apiNow()))) / 86_400_000);
}

/** How far off the visit is and, once it is booked with no move of it asked, that it is confirmed. */
export function Away({ date, confirmed }: { date: string; confirmed: boolean }) {
  return (
    <p className={typeLook("secondary", classes(strong, styles.away))}>
      {home.away(daysAway(date))}
      {confirmed && (
        <span className={styles.confirmed}>
          <Icon d={ICONS.tick} size="sm" />
          {home.confirmed}
        </span>
      )}
    </p>
  );
}

/** One line of the card's facts, with its icon. */
export function Fact({ icon, children }: { icon: string; children: ReactNode }) {
  return (
    <li className={styles.fact}>
      <Icon className={styles.factIcon} d={icon} size="sm" />
      <span>{children}</span>
    </li>
  );
}

/** Who is coming, under a rule. */
export function Technician({ technician }: { technician: NonNullable<VisitSummary["technician"]> }) {
  return (
    <div className={styles.technician}>
      <span className={styles.initials} aria-hidden="true">
        {technician.initials}
      </span>
      <div>
        <p className={styles.who}>{firstNameOf(technician.name)}</p>
        <p className={typeLook("caption", styles.length)}>{home.technicianFor}</p>
      </div>
    </div>
  );
}

/**
 * Home's card on navy: what the visit is, its day and how far off, when the technician comes, what it is and how long,
 * where, what it costs, who is coming, and what can still be done about it. `label` names it, as Home heads its card.
 */
export function VisitCard({
  visit,
  label,
  onChanged,
}: {
  visit: VisitSummary;
  label?: { readonly id: string; readonly text: string };
  onChanged?: (change: NonNullable<VisitChange>) => void;
}) {
  // For the WhatsApp message its buttons write.
  const date = shortDate(visit.date);
  const what = summaryName(visit);
  const oneVisit = oneVisitOf(visit);
  const begun = hasBegun(visit);
  const [clientNote, setNoted] = useNoted(visit);
  return (
    <div className={styles.card} data-ground="ink">
      {label !== undefined && (
        <h2 className={typeLook("caption", styles.eyebrow)} id={label.id}>
          {label.text}
        </h2>
      )}
      <p className={typeLook("page", styles.date)}>{keptWhole(`${weekdayName(visit.date)} ${dayMonth(visit.date)}`)}</p>
      {!begun && <Away date={visit.date} confirmed={visit.stage === "booked" && visit.proposed_move === null} />}
      <ul className={typeLook("secondary", styles.facts)}>
        <Fact icon={GLYPHS.clock}>
          {begun ? whenText(visit) : home.next.arrives(arrivalHours(visit), visit.length_minutes)}
        </Fact>
        {visit.add_ons.length > 0 && <Fact icon={ICONS.plus}>{home.next.withAddOns(visit.add_ons)}</Fact>}
        {(oneVisit !== null || visit.type === "first_fit" || visit.type === "replacement") && (
          <Fact icon={CLIENT_ICONS.layers}>{oneVisit === null ? visitTitle(visit) : what}</Fact>
        )}
        {visit.place !== "" && <Fact icon={GLYPHS.pin}>{visit.place}</Fact>}
        {paidLine(visit) !== null && <Fact icon={CLIENT_ICONS.receipt}>{paidLine(visit)}</Fact>}
        {visit.technician_pending && <Fact icon={CLIENT_ICONS.user}>{home.technicianPending}</Fact>}
      </ul>
      {oneVisit !== null && <OneVisitTerms price={oneVisit} />}
      {clientNote !== null && <p className={typeLook("secondary", styles.place)}>{note.shown(clientNote)}</p>}
      {visit.technician !== null && <Technician technician={visit.technician} />}
      {!begun && visit.proposed_move !== null && <ProposedMove visitId={visit.id} proposal={visit.proposed_move} />}
      {!begun && (
        <Actions
          what={what}
          date={date}
          changing={changingOf(visit, what)}
          noting={{ ...notingOf(visit), note: clientNote }}
          onNoted={setNoted}
          proposed={visit.proposed_move !== null}
          onChanged={onChanged}
        />
      )}
    </div>
  );
}
