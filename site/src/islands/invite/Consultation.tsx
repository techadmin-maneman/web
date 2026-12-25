import { useState } from "preact/hooks";
import { ONE_VISIT_WINDOWS } from "@rules/policy/one-visit.ts";
import { referral } from "../../content/referral.ts";
import { booking, numberCode as numberCodeWords } from "../../content/site.ts";
import { track } from "../../lib/analytics.ts";
import {
  addressToSend,
  emptyAddress,
  missingParts,
  partsToMark,
  REQUIRED_API_FIELDS,
  type AddressFields,
} from "../../lib/address.ts";
import {
  bookConsultation,
  bookPublicConsultation,
  type Consultation as PublicConsultation,
  type Code,
  type NotBooked,
  type ReferralConsultation,
} from "../../lib/api.ts";
import { dayStrip, indiaTomorrow, type StripDay } from "../../lib/dates.ts";
import { anyOpen, chosenSlot, type Slot } from "../../lib/open-windows.ts";
import { forgetInvite, rememberedInvite } from "../../lib/remembered-invite.ts";
import { fill } from "../../lib/text.ts";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { rupees } from "@maneman/web-kit/money";
import { provedVisitor } from "../../lib/usage.ts";
import { NumberCodeField, type CodeFieldClasses } from "../NumberCodeField.tsx";
import { useNumberCode } from "../useNumberCode.ts";
import { AddressFieldset } from "./AddressFieldset.tsx";
import { type AddOnTicks, DayStarts, DayStrip, DiscountCode, PlanChoice } from "./ConsultationFields.tsx";
import type { Booking } from "./outcomes.ts";
import { ForPincode, PersonFieldset, RememberedInvite, Send, StepLine, type FormProps } from "./fields.tsx";
import { typeLook } from "@maneman/ui/type";
import styles from "./Invite.module.css";
import { codeInPath } from "./page.ts";
import { PERSON_START } from "./person.ts";
import { byDoor, leadSent } from "./submit.ts";
import { useOpenWindows, useTimesFirst } from "./useOpenWindows.ts";
import { usePayLink } from "./usePayLink.ts";
import { mobileToSend, PERSON_FIELDS, useTurnstileForm, type PersonFields } from "./useTurnstileForm.ts";
import { isOneOf } from "@rules/lib/one-of.ts";
import { BOOKING_DAYS } from "@rules/config/scheduling.ts";
import type { Plan } from "./flow.ts";

const TITLE = typeLook("section", styles.formTitle);
const TOLD = typeLook("secondary", styles.told);

type BookingWindow = ReferralConsultation["window"];

interface ConsultationProps extends FormProps {
  /** What the form books, which the page's heading follows. */
  plan: Plan;
  onPlanChange: (plan: Plan) => void;
  onBooked: (booking: Booking) => void;
  /** On /book, the name and number its first step kept; an invite's page asks for them here. */
  person: PersonFields | null;
  /** On /book, which of its steps the form is at; an invite's page asks for everything at once. */
  stage: "all" | "visit" | "address";
  /** On /book, on from the visit to the address. */
  onNext: () => void;
  /**
   * On /book, back from the address to the visit, as the browser's Back is: a start gone, or none chosen, needs one. For
   * the "time", this form moves the focus there; for the "step", the page moves it to what the visit opens with.
   */
  onBackToVisit: (focus: "step" | "time") => void;
}

/** Whether a consultation and fit in one visit can start in a window: the morning or the afternoon. */
const oneVisitStartsIn = (window: BookingWindow): boolean => isOneOf(ONE_VISIT_WINDOWS, window);

/** The WhatsApp code's field, on this form's paper. */
const CODE_FIELD: CodeFieldClasses = { error: styles.error };

/**
 * Counts what the API booked or asked of ops; a number we know that had nothing booked was a lead only. Either way its
 * code proved the number, so the visitor is measured as who they are from here.
 */
function trackBooked(booked: ReferralConsultation | PublicConsultation | NotBooked, page: "invite" | "book"): void {
  provedVisitor(booked.person_key);
  // One still to pay is booked once it is paid, which this page never sees.
  if (booked.state === "not_booked" || booked.state === "to_pay") return;
  track({ name: "booking_confirmed", page, area: booked.area, window: booked.window, state: booked.state });
}

/**
 * The button's words: what the plan books; or, once a code is on its way, confirming it. One paid for now says its price
 * once a time has been seen, as until then the press goes back for one.
 */
function submitLabel(plan: Plan, codeWaiting: boolean, price: number | null): string {
  const { consultation } = referral;
  if (plan === "own_patch") {
    if (codeWaiting) return booking.confirmNumber;
    return price === null ? booking.next : keptWhole(consultation.submitOwnPatch(rupees(price)));
  }
  if (codeWaiting) return consultation.confirm;
  return plan === "one_visit" ? consultation.submitOneVisit : consultation.submit;
}

/** The fields this form marks when a refusal names them, by the API's names; /book's name and number are its first step's. */
const MARKED_HERE: readonly string[] = [...REQUIRED_API_FIELDS, "discount_code"];
const MARKED_WITH_PERSON: readonly string[] = [...PERSON_FIELDS, ...MARKED_HERE];

/** The form's marks and start: the person asked for here when no step before asked, from what the try-on gave. */
function formFor(person: PersonFields | null): [readonly string[], PersonFields, boolean] {
  return person === null
    ? [MARKED_WITH_PERSON, PERSON_START, true]
    : [MARKED_HERE, { ...person, consent: true }, false];
}

/** What a form sent only once both are ticked agrees to: WhatsApp about the visit, and the terms. */
const AGREED = { consent: true, terms: true } as const;

/** On /book, the invite this browser remembers: the form says who is told of the fit before it sends it. */
function useRememberedInvite(invited: boolean) {
  const [remembered, setRemembered] = useState(() => (invited ? null : rememberedInvite()));
  const bookWithoutInvite = () => {
    if (remembered !== null) forgetInvite(remembered);
    setRemembered(null);
  };
  return { remembered, bookWithoutInvite };
}

/** The discount code's box, null where none is taken, and the code as it is sent; null for none. */
function useDiscountCode(taken: boolean, refusedFields: readonly string[]) {
  const [code, setCode] = useState("");
  const sent = taken && code.trim() !== "" ? code.trim() : null;
  return { sent, field: taken ? { code, refused: refusedFields.includes("discount_code"), onCode: setCode } : null };
}

/** Who asks, for which visit, with which add-ons, and what they agree to. */
const requestOf = (fields: PersonFields, plan: Plan, addOns: readonly string[]) => ({
  name: fields.name.trim(),
  mobile: mobileToSend(fields),
  ...(plan === "one_visit" ? { one_visit: true } : {}),
  ...(plan === "own_patch" ? { own_patch: true as const } : {}),
  ...(plan === "own_patch" && addOns.length > 0 ? { add_ons: [...addOns] } : {}),
  ...AGREED,
});

/** What the button says as it works: waiting for the times or for Razorpay's page, confirming the WhatsApp code, or booking. */
function workingLabel(waiting: boolean, checking: boolean): string {
  if (waiting) return booking.saving;
  return checking ? numberCodeWords.checking : referral.consultation.sending;
}

/** What went wrong, above the button: the times that never came, Razorpay's page that never opened, or the form's own. */
function failureOf(
  plan: Plan,
  {
    open,
    payLink,
    form,
  }: {
    open: Pick<ReturnType<typeof useOpenWindows>, "failed">;
    payLink: Pick<ReturnType<typeof usePayLink>, "unopened">;
    form: Pick<ReturnType<typeof useTurnstileForm>, "failure">;
  },
): string | null {
  const { errors } = referral;
  if (open.failed) return errors.network;
  if (payLink.unopened) return errors.other;
  return plan === "own_patch" && form.failure === errors.notProved ? errors.notProvedToPay : form.failure;
}

/** Whether a refusal means the strip is out of date: a start taken, or a day closed, since it was drawn. */
const outOfDate = (code: Code): boolean => code === "taken" || code === "not_bookable";

/** The days and starts open for the plan chosen, with the add-ons ticked, and the start the form shows chosen. */
function useVisitTime(pincode: string, plan: Plan) {
  const [picked, pick] = useState<Slot>(() => ({ date: indiaTomorrow(), window: "morning", start: null }));
  const [ticked, tick] = useState<readonly string[]>([]);
  const open = useOpenWindows(pincode, plan, ticked);
  const windows = referral.consultation.windows.filter((option) => plan !== "one_visit" || oneVisitStartsIn(option.id));
  const windowIds = windows.map((option) => option.id);
  // The visitor's pick while it is open; else the nearest open start.
  const slot = chosenSlot(open.days, windowIds, picked);
  return {
    open,
    windows,
    slot,
    /** What the day chosen costs to book, in paise; null for nothing, or before the days load. */
    price: open.days?.find((day) => day.date === slot.date)?.price ?? null,
    pick,
    days: dayStrip(open.days?.[0]?.date ?? indiaTomorrow(), open.days?.length ?? BOOKING_DAYS),
    nothingOpen: !anyOpen(open.days, windowIds),
    /** The add-ons on offer with a service of their own patch, and those ticked; null where none is. */
    addOns:
      plan === "own_patch" && open.addOns.length > 0
        ? {
            offered: open.addOns,
            ticked: ticked.filter((code) => open.addOns.some((addOn) => addOn.code === code)),
            onChange: tick,
          }
        : null,
  };
}

/** The visit's part of the form: what it books, the day and the start. On /book, its second step. */
function VisitPart(
  props: ConsultationProps & {
    days: readonly StripDay[];
    slot: Slot;
    /** The days open, how the plan is paid for, and whether the link they were sent on to still waits. */
    open: Pick<ReturnType<typeof useOpenWindows>, "days" | "paysInApp" | "linkWaits">;
    price: number | null;
    windows: typeof referral.consultation.windows;
    nothingOpen: boolean;
    addOns: AddOnTicks | null;
    onPick: (slot: Slot) => void;
  },
) {
  const { plan, stage, slot } = props;
  const { consultation } = referral;
  const windowIds = props.windows.map((option) => option.id);
  return (
    <>
      <div class={stage === "visit" ? styles.visitHead : undefined}>
        {stage === "visit" && <StepLine at={2} name={booking.steps.visit} focus={false} />}
        {/* The site's own page is already headed and introduced; the invite's is not. */}
        {props.invited && (
          <>
            <h2 class={TITLE}>{plan === "one_visit" ? consultation.titleOneVisit : consultation.title}</h2>
            <p class={typeLook("secondary", styles.formBody)}>{consultation.body}</p>
          </>
        )}
        <ForPincode
          wide
          text={fill(consultation.forPincode, { pincode: props.answer.pincode })}
          onChange={props.onChangePincode}
        />
      </div>

      <PlanChoice
        plan={plan}
        offersOwnPatch={!props.invited && (props.answer.own_patch_sold || plan === "own_patch")}
        paysInApp={props.open.paysInApp}
        price={props.price}
        linkWaits={props.open.days === null ? null : props.open.linkWaits}
        addOns={props.addOns}
        onPlanChange={props.onPlanChange}
      />

      <DayStrip
        days={props.days}
        slot={slot}
        open={props.open.days}
        windowIds={windowIds}
        nothingOpen={props.nothingOpen}
        onDay={(date) => {
          props.onPick({ date, window: slot.window, start: null });
        }}
      />

      <DayStarts
        windows={props.windows}
        slot={slot}
        open={props.open.days}
        onStart={(window, start) => {
          props.onPick({ date: slot.date, window, start });
        }}
      />
    </>
  );
}

/** The address's part of the form, and who is booking. On /book, its third step. */
function AddressPart(
  props: ConsultationProps & {
    form: ReturnType<typeof useTurnstileForm>;
    address: AddressFields;
    addressBad: ReturnType<typeof partsToMark>;
    onAddress: (address: AddressFields) => void;
    /** The site's own page takes a discount code for the one visit (ADR 0108); null where it takes none. */
    discount: { code: string; refused: boolean; onCode: (code: string) => void } | null;
    remembered: ReturnType<typeof rememberedInvite>;
    onWithout: () => void;
    /** The WhatsApp code the number is waiting for; null when none is. */
    numberCode: ReturnType<typeof useNumberCode> | null;
    onCodeAgain: (event: Event) => void;
  },
) {
  const { form, numberCode, discount } = props;
  const { consultation } = referral;
  return (
    <>
      {props.stage === "address" && <StepLine at={3} name={booking.steps.address} focus />}
      <AddressFieldset
        address={props.address}
        missing={props.addressBad}
        pincode={props.answer.pincode}
        idPrefix="invite-consultation"
        onChange={props.onAddress}
      />

      {discount !== null && <DiscountCode code={discount.code} refused={discount.refused} onCode={discount.onCode} />}

      {props.person === null && (
        <PersonFieldset
          fields={form.fields}
          bad={form.personBad}
          idPrefix="invite-consultation"
          consentLabel={consultation.consent}
          consentNote=""
          onChange={form.setFields}
        />
      )}

      {props.remembered !== null && (
        <RememberedInvite
          line={referral.remembered.consultation(props.reward)}
          without={referral.remembered.bookWithout}
          onWithout={props.onWithout}
        />
      )}

      {numberCode !== null && (
        <NumberCodeField
          idPrefix="invite-number"
          code={numberCode.code}
          failure={numberCode.failure}
          checking={numberCode.checking}
          onInk={false}
          classes={CODE_FIELD}
          onInput={numberCode.setCode}
          onAgain={props.onCodeAgain}
        />
      )}
    </>
  );
}

/**
 * The pincode is served, so the page books a free consultation. The form also takes the address the
 * consultation is at, so nothing is booked without one (ADR 0081). It may book the
 * consultation and fit in one visit instead, in the morning or the
 * afternoon, paid for once the client is fitted (ADR 0105), and, on the site's own page, with a discount code that
 * comes off the hair system's price when they pay. There it may book a service of the visitor's own patch too, which
 * is booked once the payment link it goes on to is paid (docs/decisions/0406-service-your-own-patch.md). Each is asked
 * for only once the WhatsApp code sent to the number has been entered, which the app is then opened signed in by
 * (docs/decisions/0285-every-site-booking-is-a-sign-in.md).
 * Nothing is booked without a start: until the times load, the button waits for them, and says why where they cannot
 * be had (docs/decisions/0370-the-site-books-only-a-start-time.md).
 */
export function Consultation(props: ConsultationProps) {
  const { person, stage, plan } = props;
  const form = useTurnstileForm(props.turnstileSiteKey, ...formFor(person));
  const numberCode = useNumberCode();
  const payLink = usePayLink(`${stage} ${plan}`);
  const [address, setAddress] = useState<AddressFields>(() => emptyAddress(props.answer.city));
  const { remembered, bookWithoutInvite } = useRememberedInvite(props.invited);
  const { pincode } = props.answer;
  const { consultation } = referral;
  const visit = useVisitTime(pincode, plan);
  const { open, slot, price, nothingOpen } = visit;
  const { paysInApp } = open;
  const times = useTimesFirst(visit, plan, form.element, stage === "address" ? props.onBackToVisit : null);
  // The site's own page takes a discount code for the one visit; an invite's page is the invite's offer.
  const discount = useDiscountCode(plan === "one_visit" && !props.invited, form.refusedFields);

  const digits = mobileToSend(form.fields);
  const addressComplete = missingParts(address).length === 0;
  const addressBad = partsToMark(address, form.touched, form.refusedFields);
  const marked = addressBad.length + form.personBad.length + (discount.field?.refused === true ? 1 : 0);
  // Booked only for a number its WhatsApp code proved.
  const codeWaiting = numberCode.waitingFor(digits);

  function submit(event: Event) {
    if (payLink.going) {
      event.preventDefault();
      return;
    }
    payLink.forget();
    if (times.start !== null && stage !== "visit") {
      void bookProved(event, times.start);
      return;
    }
    event.preventDefault();
    form.clearFailure();
    if (times.start === null) times.wait();
    else props.onNext();
  }

  /** A code to the number first, then the booking once the code is entered. */
  async function bookProved(event: Event, start: string) {
    const proved = numberCode.proofFor(digits);
    if (proved !== null) {
      book(event, start, proved);
      return;
    }
    if (!numberCode.waitingFor(digits)) {
      askForCode(event);
      return;
    }
    event.preventDefault();
    const entered = await numberCode.confirm();
    if (entered !== null) book(event, start, entered);
  }

  function askForCode(event: Event) {
    const name = form.fields.name.trim();
    void form.submit(
      event,
      (token) => numberCode.ask(digits, name, token),
      () => undefined,
      addressComplete,
    );
  }

  function book(event: Event, start: string, numberCodeId: string) {
    const { fields } = form;
    const request = {
      ...requestOf(fields, plan, visit.addOns?.ticked ?? []),
      pincode,
      date: slot.date,
      window: slot.window,
      starts_at: start,
      address: addressToSend(address, pincode),
      number_code_id: numberCodeId,
    };
    const door = { invited: props.invited, credits: props.credits, remembered, notice: fields.notice };
    const { onInvite, onBook: onSite } = byDoor(request, door);
    const onBook = { ...onSite, ...(discount.sent === null ? {} : { discount_code: discount.sent }) };
    const send = (token: string, keyFor: (request: unknown) => string) =>
      props.invited
        ? bookConsultation(codeInPath(), { ...onInvite, turnstile_token: token }, keyFor(onInvite))
        : bookPublicConsultation({ ...onBook, turnstile_token: token }, keyFor({ ...onBook, links: payLink.made }));
    void form.submit<ReferralConsultation | PublicConsultation | NotBooked>(
      event,
      async (token, keyFor) => {
        const answer = await send(token, keyFor);
        // A code entered more than 30 minutes ago no longer proves the number: the next press sends a new one.
        if (!answer.ok && answer.code === "number_not_proved") numberCode.forget();
        if (!answer.ok && outOfDate(answer.code)) {
          void open.refresh(answer.code === "taken" ? start : null);
          if (stage === "address") props.onBackToVisit("step");
        }
        return answer;
      },
      (booked) => {
        const page = leadSent(door);
        trackBooked(booked, page);
        if (booked.state === "to_pay") payLink.go(booked);
        else props.onBooked({ plan, result: booked, paysInApp, mobile: fields.mobile, code: discount.sent });
      },
      addressComplete,
    );
  }

  return (
    <form ref={form.element} class={styles.form} onSubmit={submit} noValidate>
      {stage !== "address" && <VisitPart {...props} {...visit} onPick={visit.pick} />}

      {stage !== "visit" && (
        <AddressPart
          {...props}
          form={form}
          address={address}
          addressBad={addressBad}
          onAddress={setAddress}
          discount={discount.field}
          remembered={remembered}
          onWithout={bookWithoutInvite}
          numberCode={codeWaiting ? numberCode : null}
          onCodeAgain={askForCode}
        />
      )}

      <div ref={form.box} class={styles.turnstile} />
      {/* With nothing open in the fortnight, there is no visit to go on from: WhatsApp is offered instead. */}
      {!(stage === "visit" && nothingOpen) && (
        <Send
          failure={failureOf(plan, { open, payLink, form })}
          marked={open.failed ? 0 : marked}
          sending={form.sending || numberCode.checking || times.waiting || payLink.going}
          label={stage === "visit" ? booking.next : submitLabel(plan, codeWaiting, times.start === null ? null : price)}
          sendingLabel={workingLabel(times.waiting || plan === "own_patch", numberCode.checking)}
        />
      )}
      {props.credits && <p class={TOLD}>{keptWhole(consultation.told(props.name, props.reward))}</p>}
    </form>
  );
}
