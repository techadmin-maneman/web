// /book's first step (docs/decisions/0363-the-number-proved-and-the-area-first.md): the name and number, with the
// agreement the consultation asks for. Continue keeps them as a lead before anything else is asked
// (docs/decisions/0116-book-asks-for-the-name-and-number-first.md), so someone who stops later has left what we need to
// call them, and sends the WhatsApp code. Once the code proves the number, the name and number read as set and the
// pincode opens. A pincode we serve gets Book, which tells the ads of the lead; one we do not goes on to the list
// (./useFirstStep.ts). On a phone, How it works folds above the step's button (ADR 0265).

import { DescriptionList } from "@maneman/ui/DescriptionList";
import { Icon } from "@maneman/ui/Icon";
import { TextButton, TextLink } from "@maneman/ui/TextLink";
import { ICONS } from "@maneman/brand/icons";
import { NOT_RECORDED } from "@maneman/web-kit/usage";
import { AD_NOTICE } from "@rules/config/notices.ts";
import { referral } from "../../content/referral.ts";
import { booking, numberCode as codeWords } from "../../content/site.ts";
import { NumberCodeField, type CodeFieldClasses } from "../NumberCodeField.tsx";
import { PersonFieldset, Send, StepLine } from "./fields.tsx";
import { HowItWorks } from "./HowItWorks.tsx";
import { PincodePanel } from "./PincodePanel.tsx";
import { typeLook } from "@maneman/ui/type";
import styles from "./Invite.module.css";
import { useFirstStep, type FirstStepProps } from "./useFirstStep.ts";
import type { PersonFields } from "./useTurnstileForm.ts";

/** The WhatsApp code's field, on the step's paper, as the board draws it. */
const CODE_FIELD: CodeFieldClasses = { error: styles.error };

type FirstStep = ReturnType<typeof useFirstStep>;

/**
 * The name and number once the code has proved it: as set, with the way back to the form. Theirs, so never in a
 * recording of the page (site/src/lib/usage.ts).
 */
function ProvedPerson(props: { fields: PersonFields; onChange: () => void }) {
  return (
    <DescriptionList
      className={styles.proved}
      items={[
        { term: referral.form.name, details: <span class={NOT_RECORDED}>{props.fields.name.trim()}</span> },
        {
          term: referral.form.mobile,
          details: (
            <>
              <span class={`${NOT_RECORDED} ${styles.number}`}>{`+91 ${props.fields.mobile}`}</span>
              <Icon d={ICONS.tick} size="md" />
              <span class={typeLook("secondary", styles.confirmed)}>{`${booking.confirmed} ·`}</span>
              <TextButton aria-label={booking.changeYouLabel} onClick={props.onChange}>
                {booking.changeYou}
              </TextButton>
            </>
          ),
        },
      ]}
    />
  );
}

/** Before the code proves the number: the name, the number, the code once it is sent, and the boxes. */
function PersonPart(props: { step: FirstStep }) {
  const { form, numberCode, codeWaiting } = props.step;
  return (
    <>
      <PersonFieldset
        fields={form.fields}
        bad={form.personBad}
        idPrefix="book-you"
        consentLabel={referral.consultation.consent}
        consentNote=""
        code={
          codeWaiting && (
            <NumberCodeField
              idPrefix="book-you"
              code={numberCode.code}
              failure={numberCode.failure}
              checking={numberCode.checking}
              onInk={false}
              classes={CODE_FIELD}
              onInput={numberCode.setCode}
              onAgain={props.step.askCode}
              focusOnShow={false}
              note={props.step.booking.renewed ? booking.codeRenewed : null}
            />
          )
        }
        onChange={form.setFields}
      />
      <HowItWorks on="phone" />
    </>
  );
}

/** The button that keeps the name and number and sends the code, then confirms it; and what the details are used for. */
function PersonSend(props: { step: FirstStep }) {
  const { form, numberCode, codeWaiting } = props.step;
  // Book found the code had run out and no new one could be sent: why the form is open again, then why no code came.
  const unsent = props.step.booking.renewed && !codeWaiting && form.failure !== null;
  return (
    <>
      <Send
        failure={form.failure}
        before={unsent ? booking.codeExpired : null}
        marked={form.personBad.length}
        sending={form.sending || numberCode.checking}
        label={codeWaiting ? booking.confirmNumber : booking.next}
        sendingLabel={numberCode.checking ? codeWords.checking : booking.saving}
      />
      <p class={typeLook("caption", styles.adNotice)}>
        {AD_NOTICE.says}{" "}
        <TextLink inline newTab className={styles.adNoticeLink} href="/privacy#measuring-our-advertising">
          {AD_NOTICE.link}
        </TextLink>
      </p>
    </>
  );
}

/** Once the code proves the number: the pincode, and for one we serve, Book. */
function AreaPart(props: { step: FirstStep; pincode: FirstStepProps["pincode"] }) {
  const { booking: press } = props.step;
  return (
    <>
      <PincodePanel check={props.pincode} past={false} first onAnswer={props.step.answered} />
      <form
        class={`${styles.form ?? ""} ${styles.bookForm ?? ""}`}
        onSubmit={(event) => void press.book(event)}
        noValidate
      >
        <HowItWorks on="phone" />
        {props.pincode.answer?.served === true && (
          <Send
            failure={press.failure}
            marked={0}
            sending={press.sending}
            label={booking.start}
            sendingLabel={booking.saving}
          />
        )}
      </form>
    </>
  );
}

export function AboutYou(props: FirstStepProps) {
  const step = useFirstStep(props);
  const { form, proof } = step;
  return (
    <>
      {/* One form throughout, which the Turnstile widget is made in; once proved it holds the name and number alone.
          Until the page has woken, a dialog's method sends it nowhere, so a press does not load the page again. */}
      <form
        ref={form.element}
        method="dialog"
        class={proof === null ? styles.form : `${styles.form ?? ""} ${styles.formProved ?? ""}`}
        onSubmit={step.submit}
        noValidate
      >
        <StepLine at={1} name={booking.steps.you} focus={props.kept !== null} />
        {proof === null ? (
          <PersonPart step={step} />
        ) : (
          <ProvedPerson fields={form.fields} onChange={step.changeNumber} />
        )}
        <div ref={form.box} class={styles.turnstile} />
        {proof === null && <PersonSend step={step} />}
      </form>
      {proof !== null && <AreaPart step={step} pincode={props.pincode} />}
    </>
  );
}
