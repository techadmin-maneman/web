// The review, as the design draws it: the time held, what is booked and where, what it costs, what changing it later
// costs, and what the booking agrees to, over Pay. A payment that failed is said at its head, and Pay tries again.

import { CLIENT_ICONS } from "@maneman/brand/icons";
import { Card, cardLook } from "@maneman/ui/Card";
import { classes } from "@maneman/ui/classes";
import { Icon } from "@maneman/ui/Icon";
import { ConsentLine } from "@maneman/ui/ConsentLine";
import { ProgressLine } from "@maneman/ui/Progress";
import { Button } from "@maneman/ui/Button";
import { CLIENT_WORDS } from "@maneman/web-kit/client-words";
import { apiNow } from "@maneman/web-kit/clock";
import { rupees } from "@maneman/web-kit/money";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { dayTime, plainDay } from "@maneman/web-kit/plain-date";
import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import type { Address, Hold, MoveTerms } from "../../api.ts";
import { Refusal } from "@maneman/ui/Refusal";
import { useMissing } from "@maneman/ui/useMissing";
import { arrivalHours, booking, change, missing, ONE_VISIT, withGst } from "../../content.ts";
import { priceFigures } from "../../lib/money.ts";
import { noticeUrl } from "../../lib/notices.ts";
import { CodeSheet } from "../CodeSheet.tsx";
import { photoLine } from "../consents.ts";
import { asHeld, atStake, carriedOver, insideNotice, type AtStake } from "../late-change.ts";
import { paysNothing } from "../pay.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "../booking.module.css";
import { Frame, LastMinute, LateFee, minutesAndSeconds, moveLine, useHoldLeft, type StepAt } from "./shared.tsx";
import { ReviewPrice } from "./ReviewPrice.tsx";
import { isTyping, useHoldCode } from "../useHoldCode.ts";
import type { BookingEvent } from "../flow.ts";
import { Agreement } from "./Agreements.tsx";
import { DescriptionList, Fact } from "@maneman/ui/DescriptionList";

/** What the review names: the service booked, or, for a move, the visit moved or its late fee. */
function itemName(hold: Hold, moving: MoveTerms | undefined): string {
  const what = hold.one_visit ? ONE_VISIT : hold.service.name;
  if (moving?.cost === "free") return change.moveItem(what);
  if (moving?.cost === "late_fee") return change.lateFeeItem(what);
  return hold.add_ons.length === 0
    ? what
    : booking.pay.withAddOns(
        what,
        hold.add_ons.map((addOn) => addOn.name),
      );
}

/** What Pay says: what is paid, or, with nothing to pay, what is confirmed. */
function payLabel(hold: Hold, moving: MoveTerms | undefined): string {
  if (!paysNothing(hold)) return booking.pay.pay(rupees(hold.price.amount));
  return moving === undefined ? booking.pay.confirm : change.confirmMove;
}

/** What a change inside the notice takes, where it takes anything. */
type Charged = Exclude<AtStake, { readonly kind: "nothing" }>;

/** "Under 24 hours away, it costs Rs. 1,180 including GST (Rs. 1,000 + Rs. 180 GST)." */
function InsideNotice({ stake, hours }: { stake: Charged; hours: number }) {
  const copy = booking.pay.insideNotice;
  if (stake.kind === "credit") return copy.credit(hours);
  if (stake.kind === "payment") return copy.payment(hours, rupees(stake.paid));
  const { amount, split } = priceFigures(stake.fee);
  return (
    <>
      {copy.lateFee(hours, withGst(amount))}
      {split !== null && <span className={styles.inclusive}>{booking.lateFee.split(split)}</span>}.
    </>
  );
}

/** "Free until 9:00 am, Fri 2 Oct.", and what a change costs after that. */
function FreeUntil({ hold, stake }: { hold: Hold; stake: Charged }) {
  const copy = booking.pay;
  const when = copy.freeUntil(dayTime(hold.free_until));
  if (stake.kind === "late_fee") {
    return (
      <>
        {`${when} `}
        <LateFee fee={stake.fee} noticeHours={hold.change_notice_hours} />
      </>
    );
  }
  // A credit's own note, beneath Pay, says what a late cancel costs.
  if (stake.kind === "credit") return when;
  return `${when}${copy.afterThat}`;
}

/**
 * What changing the visit later costs, as the booking is sold: free at any time; free until a time, and its cost
 * after; or, for a visit already inside the notice, what a change costs from now.
 */
function LaterChanges({ hold, stake, late }: { hold: Hold; stake: AtStake; late: boolean }) {
  if (stake.kind === "nothing") return booking.pay.freeAnyTime;
  if (late) return <InsideNotice stake={stake} hours={hold.change_notice_hours} />;
  return <FreeUntil hold={hold} stake={stake} />;
}

/** "Now", the time a change starts to cost, and the visit, on a line: drawn alone, the words beneath say it. */
function ChangeLine({ hold }: { hold: Hold }) {
  const copy = booking.pay;
  return (
    <div className={typeLook("caption", styles.changeLine)} aria-hidden="true">
      <ProgressLine className={styles.changeTrack} value={0.75} />
      <span>{copy.now}</span>
      <span className={styles.changeFrom}>{keptWhole(dayTime(hold.free_until))}</span>
      <span>{copy.theVisit}</span>
    </div>
  );
}

/**
 * Moving or cancelling: what a visit moved in place keeps, where the review's facts have not said it, then, on a line,
 * until when a change is free, and what it costs. `late`: the visit is already inside its notice.
 */
function ChangingPlans(props: { hold: Hold; moving: MoveTerms | undefined; stake: AtStake; late: boolean }) {
  // A move that costs nothing says what it keeps among the facts, as its payment.
  const kept = props.moving === undefined || paysNothing(props.hold) ? null : carriedOver(props.moving);
  return (
    <Card as="section" labelledBy="booking-changing">
      <h3 className={typeLook("card", styles.changingTitle)} id="booking-changing">
        {booking.pay.changing}
      </h3>
      {props.stake.kind !== "nothing" && !props.late && <ChangeLine hold={props.hold} />}
      {kept !== null && <p className={typeLook("secondary", styles.changingLine)}>{kept}</p>}
      <p className={typeLook("secondary", styles.changingLine)}>
        <LaterChanges hold={props.hold} stake={props.stake} late={props.late} />
      </p>
    </Card>
  );
}

/** What every visit's photographs are, in one quiet line, with its link to the notice. */
function VisitPhotos() {
  return (
    <p className={typeLook("caption", styles.aside)}>
      <ConsentLine line={{ says: photoLine(), link: null }} href={noticeUrl("photos")} more={CLIENT_WORDS.noticeMore} />
    </p>
  );
}

/** The facts of what is held: the visit, when, who comes and where. */
function HeldFacts(props: {
  hold: Hold;
  moving: MoveTerms | undefined;
  /** Null for a move, which keeps its visit's own address, and where the profile could not be read. */
  address: Address | null;
  onChangeAddress: (() => void) | undefined;
  /** Change waits for its own answer, or beside another. */
  changing: { readonly busy: boolean; readonly settling: boolean };
}) {
  const { hold } = props;
  const copy = booking.pay;
  return (
    <DescriptionList>
      <Fact
        lines
        term={copy.visit}
        details={
          <>
            <span>{itemName(hold, props.moving)}</span>
            {/* A first fit takes the morning, and add-ons make a visit longer: how long, as its service says. */}
            {(hold.type === "first_fit" || hold.add_ons.length > 0) && props.moving === undefined && (
              <span className={typeLook("caption", styles.factNote)}>{booking.length(hold.service.minutes)}</span>
            )}
          </>
        }
      />
      <Fact term={copy.when} details={booking.when.summary(plainDay(hold.date), arrivalHours(hold))} />
      <Fact term={copy.technician} details={copy.assigned} />
      {props.address !== null && (
        <Fact
          term={copy.address}
          details={props.address.line1}
          action={
            props.onChangeAddress && (
              <Button
                variant="secondary"
                size="small"
                inRow
                inPair
                className={styles.changeAddress}
                {...props.changing}
                onClick={props.onChangeAddress}
              >
                {copy.changeAddress}
              </Button>
            )
          }
        />
      )}
    </DescriptionList>
  );
}

/** The time held, counting down, and gone at its end; said once, a minute before it lapses. */
function HoldLine({ left }: { left: number }) {
  return (
    <>
      {left > 0 && (
        <p className={typeLook("caption", styles.holding)}>
          <Icon d={CLIENT_ICONS.lock} size="sm" />
          <span>
            {booking.pay.holding}
            <b>{minutesAndSeconds(left)}</b>
          </span>
        </p>
      )}
      <LastMinute left={left} />
    </>
  );
}

/**
 * The payment that failed, at the review's head: nothing was booked, and Pay tries again. Brought into view, since Pay
 * was tapped at the foot of a review scrolled down to its ticks.
 */
function PaymentFailed() {
  const notice = useRef<HTMLDivElement>(null);
  useEffect(() => {
    notice.current?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <div ref={notice} className={classes(typeLook("secondary", styles.notice), styles.noticeError)} role="alert">
      <Icon className={styles.noticeIcon} d={CLIENT_ICONS.alert} size="md" />
      <p>
        <strong className={styles.noticeTitle}>{booking.failed.title}</strong>
        {` ${booking.failed.line}`}
      </p>
    </div>
  );
}

/** Checkout closed with nothing paid: the time is still held, and Pay opens it again. */
function NotCompleted() {
  return (
    <div className={typeLook("secondary", styles.notice)} role="status">
      <Icon className={styles.noticeIcon} d={CLIENT_ICONS.lock} size="md" />
      <p>{booking.pay.notCompleted}</p>
    </div>
  );
}

/** A move that costs other than it did as the sheet opened: what it costs now, in the first sheet's words. */
function CostsNow({ terms }: { terms: MoveTerms }) {
  return (
    <div className={typeLook("secondary", styles.notice)} role="status">
      <Icon className={styles.noticeIcon} d={CLIENT_ICONS.alert} size="md" />
      <p>{moveLine(terms)}</p>
    </div>
  );
}

/** Pay, with what went wrong starting it, and a credit's late-cancel note beneath. */
function PayFooter(props: {
  hold: Hold;
  moving: MoveTerms | undefined;
  busy: boolean;
  problem: string | null;
  /** The time held has run out. */
  lapsed: boolean;
  settling: boolean;
  creditNote: boolean;
  onPay: (event: SyntheticEvent) => void;
}) {
  return (
    <>
      {props.problem !== null && <Refusal said={props.problem} className={styles.refused} />}
      <Button
        variant="primary"
        size="action"
        className={styles.primary}
        busy={props.busy}
        disabled={props.lapsed}
        settling={props.settling}
        onClick={props.onPay}
      >
        {payLabel(props.hold, props.moving)}
      </Button>
      {props.creditNote && (
        <p className={typeLook("secondary", styles.creditNote)}>
          {booking.pay.credit.note(props.hold.change_notice_hours)}
        </p>
      )}
    </>
  );
}

/**
 * The review's way through: back, out, the address changed, the hold priced again, and Pay. Back and Change are left
 * out once the hold may not be left, an order on it; while anything is on its way they keep their place, and wait.
 */
interface ReviewActions {
  /** Any press begins: what the last one came to is said no more, so its own answer is what is said next. */
  readonly onPress: () => void;
  /** The sheet's one-tap guard (packages/ui/useOneAtATime.ts), which a code shares. */
  readonly once: (work: () => Promise<void>) => Promise<void>;
  /** Why a code did not come off, for the line over Pay. */
  readonly onSay: (why: string) => void;
  readonly onPay: () => void;
  /** The hold priced again, once a discount code is applied or removed. */
  readonly onHold: (hold: Hold) => void;
  readonly onBack: (() => void) | undefined;
  readonly onClose: () => void;
  readonly onChangeAddress: (() => void) | undefined;
}

/** Where every press on the review begins, whatever it then does. */
type Press = <Given extends unknown[]>(act: (...given: Given) => void) => (...given: Given) => void;

/** What it costs, the code's own row in it where one can be used, and the sheet one is typed in. */
function PriceAndCode(props: {
  hold: Hold;
  moving: MoveTerms | undefined;
  code: ReturnType<typeof useHoldCode> | null;
  held: boolean;
  /** The time held has run out, so no code is typed any more. */
  lapsed: boolean;
  press: Press;
}) {
  const { hold, moving, code, press } = props;
  if (code === null) return <ReviewPrice hold={hold} moving={moving} code={undefined} />;
  const { doing } = code;
  const isTyped = isTyping(doing) && !props.lapsed;
  const row = {
    typing: isTyped,
    removing: doing === "removing",
    held: props.held || doing === "removing",
    onAdd: press(code.add),
    onRemove: press(() => void code.remove()),
  };
  return (
    <>
      <ReviewPrice hold={hold} moving={moving} code={row} />
      {isTyped && (
        <CodeSheet
          applying={doing === "applying"}
          refused={code.refused}
          onChange={code.retype}
          onApply={press((typed: string) => void code.apply(typed))}
          onClose={code.leave}
        />
      )}
    </>
  );
}

/**
 * A code is for a visit sold, never a move, nor one a credit pays for, nor a consultation, which costs nothing, nor a
 * one visit, whose code is entered once its hair system is chosen and priced.
 */
const takesACode = (hold: Hold): boolean => hold.credit === null && hold.type !== "consultation" && !hold.one_visit;

/**
 * The review's presses, and its code. `isBeside`: Pay waits, for a way out or for a code, which may change the price, so
 * that the order is for the price shown; it shows only its own wait. `isHeld`: so do Back and Change.
 */
function usePresses(
  props: ReviewActions & { hold: Hold; busy: boolean; asking: boolean; leavingBy: BookingEvent["kind"] | null },
) {
  const code = useHoldCode(props.hold, props.onHold, props.once, props.onSay);
  const press: Press =
    (act) =>
    (...given) => {
      props.onPress();
      act(...given);
    };
  const isBeside = code.doing === "applying" || code.doing === "removing" || props.leavingBy !== null;
  return { code, press, isBeside, isHeld: props.busy || props.asking };
}

/** The review: the held visit, what it costs, what changing it later costs, and Pay. */
export function PayStep(
  props: ReviewActions & {
    hold: Hold;
    moving?: MoveTerms | undefined;
    /** The address the visit is at, from the profile; null where it could not be read. */
    address: Address | null;
    /** The last payment failed: said at the head, and Pay tries again. */
    failed: boolean;
    /** Checkout was closed with nothing paid. */
    unfinished: boolean;
    step: StepAt;
    busy: boolean;
    /** The time is over, and what became of it is being asked. */
    asking: boolean;
    /** The way out that waits for the API's word. */
    leavingBy: BookingEvent["kind"] | null;
    problem: string | null;
  },
) {
  const { hold } = props;
  // What the hold does and charges, not what the move was to cost as the sheet opened.
  const moving = props.moving === undefined ? undefined : asHeld(props.moving, hold);
  const left = useHoldLeft(hold);
  // A move in place keeps the visit as it was booked: only its new time, and what the move costs, are shown.
  const inPlace = moving !== undefined && moving.cost !== "charged";
  const stake = atStake(hold, inPlace ? moving : undefined);
  // Read on every tick of the hold's count, so a visit that passes into its notice while the client decides says so.
  const late = insideNotice(hold, apiNow());
  const { code, press, isBeside, isHeld } = usePresses(props);
  // A new booking agrees to the terms by a tick of the client's own; a move keeps the booking it moves.
  const asksAgreement = moving === undefined;
  const [agreed, setAgreed] = useState(false);
  const onAgree = props.busy ? () => undefined : press(setAgreed);
  const needs = useMissing({ terms: asksAgreement && !agreed ? missing.agreeTerms : null });
  return (
    <Frame
      title={booking.pay.title}
      step={props.step}
      onBack={props.onBack && press(props.onBack)}
      backHeld={isHeld}
      onClose={props.onClose}
      footer={
        <PayFooter
          hold={hold}
          moving={moving}
          busy={props.busy && !isBeside}
          problem={props.problem}
          lapsed={left === 0}
          settling={isBeside}
          creditNote={stake.kind === "credit" && !late}
          onPay={press(needs.press(props.onPay))}
        />
      }
    >
      <div className={styles.cards}>
        <HoldLine left={left} />
        {props.failed && left > 0 && <PaymentFailed />}
        {props.unfinished && left > 0 && <NotCompleted />}
        {moving !== undefined && moving !== props.moving && <CostsNow terms={moving} />}
        <div className={cardLook("paper", styles.bill)} data-ground="card">
          <HeldFacts
            hold={hold}
            moving={inPlace ? moving : undefined}
            address={moving === undefined ? props.address : null}
            onChangeAddress={moving === undefined && props.onChangeAddress ? press(props.onChangeAddress) : undefined}
            changing={{ busy: props.leavingBy === "changeAddress", settling: isHeld }}
          />
          <PriceAndCode
            hold={hold}
            moving={inPlace ? moving : undefined}
            code={moving === undefined && takesACode(hold) ? code : null}
            held={props.busy || left === 0}
            lapsed={left === 0}
            press={press}
          />
        </div>
        {hold.type === "first_fit" && !inPlace && (
          <p className={typeLook("secondary", styles.aside)}>{booking.pay.guarantee}</p>
        )}
        <ChangingPlans hold={hold} moving={inPlace ? moving : undefined} stake={stake} late={late} />
        {asksAgreement && <Agreement agreed={agreed} missing={needs.at("terms")} onAgree={onAgree} />}
        <VisitPhotos />
      </div>
    </Frame>
  );
}
