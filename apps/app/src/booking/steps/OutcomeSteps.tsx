// What came of paying, as the design draws it: a wait while it is confirmed, the time released, and the visit booked,
// on the navy.

import { GLYPHS, ICONS } from "@maneman/brand/icons";
import { Button } from "@maneman/ui/Button";
import { Icon } from "@maneman/ui/Icon";
import { Spinner } from "@maneman/ui/Spinner";
import { shortDate, weekdayDate } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { useState } from "react";
import { keepHomeAnew, type Address, type Hold, type MoveTerms } from "../../api.ts";
import { arrivalHours, booking, home, messages, ONE_VISIT, VISIT_TYPES } from "../../content.ts";
import { AddToCalendar } from "../../visits/index.ts";
import { useStillDrawn } from "../../lib/still-drawn.ts";
import { whatsappWith } from "../../lib/whatsapp.ts";
import { WhatsAppButton } from "../../lib/WhatsAppButton.tsx";
import { useSession } from "../../session.ts";
import { NoteSheet } from "../NoteSheet.tsx";
import { DescriptionList, Fact } from "@maneman/ui/DescriptionList";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import bookingSheet from "../booking.module.css";
import styles from "./outcome-steps.module.css";
import { firstNameOf } from "@rules/lib/names.ts";
import { Frame, TITLE_ID } from "./shared.tsx";
import { keptWhole } from "@maneman/web-kit/kept-whole";

/** The hold lapsed before the payment: nothing was charged, and the client picks again. */
export function ExpiredStep({ onPickAgain, onClose }: { onPickAgain: () => void; onClose: () => void }) {
  const copy = booking.expired;
  return (
    <Frame
      onClose={onClose}
      footer={
        <Button variant="primary" size="action" className={bookingSheet.primary} onClick={onPickAgain}>
          {copy.pickAgain}
        </Button>
      }
    >
      <div className={styles.middle} role="alert">
        <Icon className={styles.released} d={GLYPHS.clock} size="xl" />
        <h2 className={styles.title} id={TITLE_ID}>
          {copy.title}
        </h2>
        <p className={typeLook("secondary", styles.line)}>{copy.line}</p>
      </div>
    </Frame>
  );
}

/**
 * Waiting for Razorpay's word and the booking, turning, with the way out at its head; or what came of it when it was
 * not a booking, with Close at its foot. Its title and line are said as they change.
 */
export function WaitStep(props: { title: string; line?: string; waiting?: boolean; onClose: () => void }) {
  const { waiting = false } = props;
  return (
    <Frame
      onClose={waiting ? props.onClose : undefined}
      footer={
        waiting ? undefined : (
          <Button variant="secondary" size="action" className={bookingSheet.primary} onClick={props.onClose}>
            {booking.close}
          </Button>
        )
      }
    >
      <div className={styles.middle} role="status">
        {waiting && <Spinner className={styles.spinner} />}
        <h2 className={styles.title} id={TITLE_ID}>
          {props.title}
        </h2>
        {props.line !== undefined && <p className={typeLook("secondary", styles.line)}>{props.line}</p>}
      </div>
    </Frame>
  );
}

/** What booking took: a visit credit, the money paid, what a move kept, or, for a free visit, nothing. */
function paymentOf(hold: Hold, moving: MoveTerms | undefined): string {
  const copy = booking.confirmed;
  if (hold.credit !== null) return copy.credit;
  // A one visit has no price before it: paid only once the client goes ahead.
  if (hold.one_visit) return home.oneVisit.unpriced;
  if (hold.price.amount > 0) return copy.paid(rupees(hold.price.amount));
  return moving !== undefined && (moving.paid > 0 || moving.credit !== null) ? copy.carriedOver : copy.free;
}

/**
 * Booked, on the navy: the day, when the technician arrives, who, where and what was paid, the calendars, Done, and a
 * note for the technician.
 */
export function ConfirmedStep(props: {
  hold: Hold;
  moving: MoveTerms | undefined;
  address: Address | null;
  onDone: () => void;
}) {
  const { hold } = props;
  const copy = booking.confirmed;
  const technician = hold.technician === null ? null : firstNameOf(hold.technician.name);
  const label = hold.one_visit ? copy.oneVisit : copy.label[hold.type];
  return (
    <div className={styles.confirmed} data-ground="ink" role="status">
      <div className={styles.confirmedBody}>
        <span className={styles.check}>
          <Icon d={ICONS.tick} size="lg" />
        </span>
        {/* What was booked names the sheet; the day beneath it is drawn the larger, as the design draws it. */}
        <h2 className={typeLook("secondary", classes(strong, styles.confirmedLabel))} id={TITLE_ID}>
          {props.moving === undefined ? label : copy.moved}
        </h2>
        <p className={styles.confirmedDate}>{keptWhole(weekdayDate(hold.date))}</p>
        <p className={styles.arrives}>{copy.arrives(arrivalHours(hold))}</p>
        <DescriptionList className={styles.facts}>
          <Fact term={copy.technician} details={hold.technician === null ? copy.dayBefore : hold.technician.name} />
          {/* A move keeps its visit's own address, which the profile's may no longer be. */}
          {props.address !== null && props.moving === undefined && (
            <Fact term={copy.address} details={props.address.line1} />
          )}
          <Fact term={copy.payment} details={paymentOf(hold, props.moving)} />
        </DescriptionList>
        <div className={styles.calendar}>
          <AddToCalendar
            visit={{
              id: hold.visit_id ?? hold.id,
              starts_at: hold.starts_at,
              ends_at: hold.ends_at,
              arrives_by: hold.arrives_by,
              name: hold.one_visit ? ONE_VISIT : VISIT_TYPES[hold.type],
              technician,
            }}
            onInk
          />
        </div>
      </div>
      <div className={styles.confirmedFooter}>
        <Button variant="gold" size="action" className={bookingSheet.primary} onClick={props.onDone}>
          {copy.close}
        </Button>
        <ConfirmedNote hold={hold} technician={technician} />
      </div>
    </div>
  );
}

/**
 * Add a note, on the visit just booked: kept on it for the technician, as Home's card keeps one. A booking whose visit
 * is not written yet sends it to us on WhatsApp instead.
 */
function ConfirmedNote({ hold, technician }: { hold: Hold; technician: string | null }) {
  const { refresh } = useSession();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const stillDrawn = useStillDrawn();
  const message = messages.note(hold.one_visit ? ONE_VISIT : VISIT_TYPES[hold.type], shortDate(hold.date));
  if (hold.visit_id === null) {
    return (
      <WhatsAppButton variant="onNavy" size="small" inRow className={styles.note} href={whatsappWith(message)}>
        {booking.confirmed.note(technician)}
      </WhatsAppButton>
    );
  }
  return (
    <>
      <Button
        variant="onNavy"
        size="small"
        inRow
        className={styles.note}
        onClick={() => {
          setOpen(true);
        }}
      >
        {booking.confirmed.note(technician)}
      </Button>
      {open && (
        <NoteSheet
          visitId={hold.visit_id}
          technician={technician}
          initial={note}
          message={message}
          onSaved={(kept) => {
            setNote(kept);
            // Home is drawn again as the booking closes; drawn before, it would take this screen away. The phone keeps it now.
            if (stillDrawn.current) void keepHomeAnew();
            else refresh();
          }}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}
