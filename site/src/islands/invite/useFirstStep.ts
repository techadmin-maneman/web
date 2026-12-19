// What /book's first step does (./AboutYou.tsx, docs/decisions/0363-the-number-proved-and-the-area-first.md), and a
// city page's hero, which runs it one field at a time (../home/HeroForm.tsx): Continue keeps the name and number as a
// lead and sends the WhatsApp code, the code proves the number and opens the pincode, each pincode given is kept with
// the lead, and Book tells the ads of the lead for a pincode we serve.

import { useEffect, useState } from "preact/hooks";
import { AD_NOTICE, LANDING_LINE } from "@rules/config/notices.ts";
import { phoneHash, track } from "../../lib/analytics.ts";
import { keepLeadPincode, leadServed, leaveLead, type PincodeAnswer } from "../../lib/api.ts";
import { provedVisitor } from "../../lib/usage.ts";
import { readAttribution } from "../../lib/visit.ts";
import { useNumberCode } from "../useNumberCode.ts";
import { agreedHere, HERO_START, PERSON_START } from "./person.ts";
import type { PincodeCheck } from "./usePincode.ts";
import { mobileToSend, refusal, useTurnstileForm, type PersonFields } from "./useTurnstileForm.ts";

export interface FirstStepProps {
  turnstileSiteKey: string;
  /** What this step kept before, when the visitor has come back to it. */
  kept: PersonFields | null;
  /** The served pincode Book went on with for them. */
  keptFor: string | null;
  pincode: PincodeCheck;
  /** On to the visit for a pincode we serve, or the list for one we do not. */
  onKept: (fields: PersonFields, answer: PincodeAnswer) => void;
  /**
   * A city page's hero form (docs/decisions/0364-the-form-in-the-city-hero.md): its one line is the agreement, in place
   * of /book's boxes and its line on our ads, and its Lead is the city page's.
   */
  inHero?: boolean;
}

/** Whether the fields hold the name and number kept already, with both boxes ticked. */
const sameAs = (kept: PersonFields, fields: PersonFields): boolean =>
  kept.name.trim() === fields.name.trim() &&
  mobileToSend(kept) === mobileToSend(fields) &&
  fields.consent &&
  fields.terms === true;

/**
 * Focus follows the step: to the code as one is sent; to the pincode, or its answer, as the code opens it, a society
 * link's pincode checked then; to the number as Change brings it back.
 */
function useFocusFollows(pincode: PincodeCheck, element: { readonly current: HTMLFormElement | null }) {
  const [sent, setSent] = useState(0);
  const [opened, setOpened] = useState(0);
  const [changed, setChanged] = useState(0);
  const { field, answerHeading, checkBrought } = pincode;

  useEffect(() => {
    if (sent > 0) element.current?.querySelector<HTMLInputElement>("#book-you-code")?.focus();
  }, [sent, element]);

  useEffect(() => {
    if (opened === 0) return;
    if (answerHeading.current === null) field.current?.focus();
    else answerHeading.current.focus();
    checkBrought();
  }, [opened, field, answerHeading, checkBrought]);

  useEffect(() => {
    if (changed > 0) element.current?.querySelector<HTMLInputElement>("#book-you-mobile")?.focus();
  }, [changed, element]);

  return {
    toCode: () => {
      setSent((count) => count + 1);
    },
    toPincode: () => {
      setOpened((count) => count + 1);
    },
    toNumber: () => {
      setChanged((count) => count + 1);
    },
  };
}

/**
 * On /book, a person a city page's hero handed on agreed under its one line. A name or number changed here makes a new
 * lead, agreed under /book's own boxes: the line goes, and the terms' box clears for the visitor to tick themselves.
 */
function useAgreedHere(form: ReturnType<typeof useTurnstileForm>, left: PersonFields | null, inHero: boolean) {
  const { fields, setFields } = form;
  const changed =
    !inHero &&
    left !== null &&
    fields.notice !== undefined &&
    (left.name.trim() !== fields.name.trim() || mobileToSend(left) !== mobileToSend(fields));
  useEffect(() => {
    if (changed) setFields({ ...agreedHere(fields), terms: false });
  }, [changed, fields, setFields]);
}

/** Book, for a pincode we serve: the ads hear of the lead once, and the page goes on to the visit. */
function useBook(
  props: FirstStepProps,
  fields: PersonFields,
  proof: string | null,
  onNotProved: (event: Event) => void,
) {
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  // Book found the code had run out, and a new one was sent: said beneath the new code's field.
  const [renewed, setRenewed] = useState(false);
  const { answer } = props.pincode;

  async function book(event: Event) {
    event.preventDefault();
    if (sending || answer?.served !== true || proof === null) return;
    if (props.kept !== null && props.keptFor === answer.pincode && sameAs(props.kept, fields)) {
      props.onKept(fields, answer);
      return;
    }
    // One ID for the browser's Lead and the server's, so Meta counts them once (ADR 0288).
    const eventId = crypto.randomUUID();
    const mobile = mobileToSend(fields);
    setSending(true);
    setFailure(null);
    const sent = await leadServed(
      { mobile, number_code_id: proof, pincode: answer.pincode, event_id: eventId },
      eventId,
    );
    setSending(false);
    if (sent.ok) {
      provedVisitor(sent.body.person_key);
      // Only the press that counted the lead is the ads' Lead: not one after a reload, another pincode, or a client's.
      // It is told before the page goes on, which a city page's hero does by leaving for /book.
      if (sent.body.counted) {
        const hash = await phoneHash(mobile);
        const where =
          props.inHero === true ? ({ page: "city", form_location: "hero" } as const) : { page: "book" as const };
        track({ name: "generate_lead", ...where, event_id: eventId, phone_hash: hash });
      }
      props.onKept(fields, answer);
      return;
    }
    // A code entered more than 30 minutes ago no longer proves the number: a new one is sent to it.
    if (sent.code === "number_not_proved") {
      setRenewed(true);
      onNotProved(event);
    } else setFailure(refusal(sent.code));
  }

  return { sending, failure, setFailure, renewed, setRenewed, book };
}

function notifyFirstStepLead(digits: string, eventId: string, inHero: boolean): void {
  void phoneHash(digits).then((hash) => {
    const where = inHero ? ({ page: "city", form_location: "hero" } as const) : ({ page: "book" } as const);
    track({ name: "generate_lead", ...where, event_id: eventId, phone_hash: hash });
  });
}

/** What Continue keeps as the lead: the name and number, the agreement the step showed, and where they came from. */
function leadOf(fields: PersonFields, inHero: boolean) {
  const attribution = readAttribution();
  return {
    name: fields.name.trim(),
    mobile: mobileToSend(fields),
    consent: true as const,
    terms: true as const,
    ...(inHero ? { notice: LANDING_LINE.version } : { ad_notice: AD_NOTICE.version }),
    ...(attribution === undefined ? {} : { attribution }),
  };
}

export function useFirstStep(props: FirstStepProps) {
  const inHero = props.inHero === true;
  const start = inHero ? HERO_START : PERSON_START;
  const form = useTurnstileForm(props.turnstileSiteKey, undefined, props.kept ?? start, props.kept === null && !inHero);
  const numberCode = useNumberCode();
  // The name and number Continue kept: the code is for them, and the pincode opens once it proves them.
  const [left, setLeft] = useState<PersonFields | null>(props.kept);
  useAgreedHere(form, left, inHero);
  const focus = useFocusFollows(props.pincode, form.element);
  const { fields } = form;
  const digits = mobileToSend(fields);
  const isLeft = left !== null && sameAs(left, fields);
  const proof = isLeft ? numberCode.proofFor(digits) : null;
  // The code waits for the number it went to, whatever else changes meanwhile.
  const codeWaiting = left !== null && mobileToSend(left) === digits && numberCode.waitingFor(digits);

  function askCode(event: Event) {
    const name = fields.name.trim();
    void form.submit(event, (token) => numberCode.ask(digits, name, token), focus.toCode);
  }

  /** Continue: keeps the name and number as a lead, then sends the code, unless this tab has proved the number. */
  function keepAndAsk(event: Event) {
    // The same name and number again, after Change: kept already, so only a new code.
    if (isLeft) {
      askCode(event);
      return;
    }
    const eventId = crypto.randomUUID();
    const request = { ...leadOf(fields, inHero), event_id: eventId };
    void form.submit(
      event,
      (token, keyFor) => leaveLead({ ...request, turnstile_token: token }, keyFor(request)),
      () => {
        setLeft(fields);
        notifyFirstStepLead(digits, eventId, inHero);
        if (numberCode.proofFor(digits) === null) askCode(event);
        else focus.toPincode();
      },
    );
  }

  /**
   * Confirm my number. A name changed while the code waited goes on with it: the number's lead is kept already, so
   * nothing is sent again. An unticked box stops it there, as Continue would.
   */
  async function confirmCode(event: Event) {
    event.preventDefault();
    form.clearFailure();
    if (!isLeft) {
      if (!form.check()) return;
      setLeft(fields);
    }
    if ((await numberCode.confirm(fields.name.trim())) !== null) focus.toPincode();
  }

  // Focus waits on the number until the new code is sent, and stays there if it cannot be.
  const booking = useBook(props, fields, proof, (event) => {
    numberCode.forget();
    focus.toNumber();
    askCode(event);
  });

  /** Each pincode given, kept with the lead as its answer comes. */
  function pincodeGiven(checked: PincodeAnswer) {
    if (proof !== null) keepLeadPincode({ mobile: digits, number_code_id: proof, pincode: checked.pincode });
  }

  return {
    form,
    numberCode,
    proof,
    codeWaiting,
    askCode,
    booking,
    submit: (event: Event) => {
      booking.setRenewed(false);
      if (proof !== null) event.preventDefault();
      else if (codeWaiting) void confirmCode(event);
      else keepAndAsk(event);
    },
    pincodeGiven,
    /** A pincode we serve waits for Book; one we do not goes on to the list. */
    answered: (checked: PincodeAnswer) => {
      pincodeGiven(checked);
      if (!checked.served) props.onKept(fields, checked);
    },
    /** Change beside the proved number: the form again, both boxes with it, and a new code for the number it sends. */
    changeNumber: () => {
      numberCode.forget();
      booking.setFailure(null);
      booking.setRenewed(false);
      props.pincode.setAnswer(null);
      focus.toNumber();
    },
  };
}
