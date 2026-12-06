// What /book's first step does (./AboutYou.tsx, docs/decisions/0363-the-number-proved-and-the-area-first.md): Continue
// keeps the name and number as a lead and sends the WhatsApp code, the code proves the number and opens the pincode,
// and Book tells the ads of the lead for a pincode we serve.

import { useEffect, useState } from "preact/hooks";
import { AD_NOTICE } from "@rules/config/notices.ts";
import { phoneHash, track } from "../../lib/analytics.ts";
import { leadServed, leaveLead, type PincodeAnswer } from "../../lib/api.ts";
import { provedVisitor } from "../../lib/usage.ts";
import { readAttribution } from "../../lib/visit.ts";
import { useNumberCode } from "../useNumberCode.ts";
import { PERSON_START } from "./person.ts";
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
      if (sent.body.counted) {
        void phoneHash(mobile).then((hash) => {
          track({ name: "generate_lead", page: "book", event_id: eventId, phone_hash: hash });
        });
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

export function useFirstStep(props: FirstStepProps) {
  const form = useTurnstileForm(props.turnstileSiteKey, undefined, props.kept ?? PERSON_START, props.kept === null);
  const numberCode = useNumberCode();
  // The name and number Continue kept: the code is for them, and the pincode opens once it proves them.
  const [left, setLeft] = useState<PersonFields | null>(props.kept);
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
    const attribution = readAttribution();
    const request = {
      name: fields.name.trim(),
      mobile: digits,
      consent: true as const,
      terms: true as const,
      ad_notice: AD_NOTICE.version,
      ...(attribution === undefined ? {} : { attribution }),
    };
    void form.submit(
      event,
      (token, keyFor) => leaveLead({ ...request, turnstile_token: token }, keyFor(request)),
      () => {
        setLeft(fields);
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
    /** A pincode we serve waits for Book; one we do not goes on to the list. */
    answered: (checked: PincodeAnswer) => {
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
