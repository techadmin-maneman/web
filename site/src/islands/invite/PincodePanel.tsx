import "../refs-as-props.ts";
import { messageLook } from "@maneman/ui/InlineMessage";
import { Label, TextInput } from "@maneman/ui/Field";
import { Button } from "@maneman/ui/Button";
import { ICONS } from "@maneman/brand/icons";
import { referral } from "../../content/referral.ts";
import type { PincodeAnswer } from "../../lib/api.ts";
import { fill } from "../../lib/text.ts";
import { Icon } from "@maneman/ui/Icon";
import { NOT_RECORDED } from "@maneman/web-kit/usage";
import { SuggestionList } from "@maneman/ui/AddressSearch";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { TextButton } from "@maneman/ui/TextLink";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./Invite.module.css";
import type { PincodeCheck } from "./usePincode.ts";

/** The answer names the visitor's area and pincode, which no recording of usage shows. */
const ANSWER = `${typeLook("body", classes(strong, styles.answer))} ${NOT_RECORDED}`;

/** Where we come to: the area once ops have named it, its city until then. */
const placeOf = (answer: PincodeAnswer): string => answer.area ?? answer.city ?? answer.pincode;

/**
 * What the pincode answered, in the field's place, on navy: where we come, a banner, which on a phone also names the
 * pincode and carries its Change; where we do not, why not.
 */
export function PincodeAnswerBlock(props: {
  answer: PincodeAnswer;
  heading: { current: HTMLHeadingElement | null };
  onChange: () => void;
}) {
  const { answer } = props;
  if (answer.served) {
    return (
      <>
        <h2 ref={props.heading} tabIndex={-1} class={ANSWER}>
          <Icon d={ICONS.tick} size="md" />
          <span>
            {fill(referral.consultation.served, { area: placeOf(answer) })}
            <span class={styles.answerPincode}>, {answer.pincode}</span>
          </span>
        </h2>
        <TextButton
          tone="onNavy"
          className={styles.answerChange}
          aria-label={referral.pincode.changeLabel}
          onClick={props.onChange}
        >
          {referral.pincode.change}
        </TextButton>
      </>
    );
  }
  return (
    <>
      <h2 ref={props.heading} tabIndex={-1} class={ANSWER}>
        {answer.area === null ? referral.waitlist.titleUnknown : fill(referral.waitlist.title, { area: answer.area })}
      </h2>
      <p class={typeLook("secondary", styles.answerBody)}>{referral.waitlist.body}</p>
    </>
  );
}

/**
 * The panel's classes: the field's, or the answer's on navy; on a phone, none past the visit. On /book's first page a
 * laptop's banner names the pincode and carries its Change, which past it the form's own line does.
 */
function panelLook(answer: PincodeAnswer | null, past: boolean, first: boolean): string {
  const looks = [styles.panel];
  if (first) looks.push(styles.panelFirst);
  if (answer !== null) looks.push(styles.answered, "on-ink");
  if (answer?.served === false) looks.push(styles.answeredNot);
  if (past) looks.push(styles.panelPast);
  return looks.filter(Boolean).join(" ");
}

/** A name typed keeps its letters, for the neighbourhoods it matches; digits are a pincode's six. */
const typedOf = (typed: string): string =>
  /[^\d\s]/.test(typed) ? typed.slice(0, 40) : typed.replace(/\D/g, "").slice(0, 6);

interface PanelProps {
  check: PincodeCheck;
  /** The address step, where a phone keeps to what it asks. */
  past: boolean;
  /** /book's first step. */
  first?: boolean;
  /** Where the answer leads. */
  onAnswer: (answer: PincodeAnswer) => void;
}

/** Check: the answer, then where the page says it leads. */
const checkThen = (props: PanelProps) => (event: Event) => {
  void props.check.check(event).then((checked) => {
    if (checked !== null) props.onAnswer(checked);
  });
};

/**
 * The box a pincode or an area's name is typed in, with the served areas the name matches beneath it: /book's, and a
 * city page's hero form's (docs/decisions/0364-the-form-in-the-city-hero.md).
 */
export function PincodeSearch(props: { check: PincodeCheck }) {
  const { error } = props.check;
  const { suggestions, active, shown, searchAfterTyping, choose, onKeyDown, close } = props.check.placesFound;
  return (
    <>
      <TextInput
        ref={props.check.field}
        id="invite-pincode"
        role="combobox"
        aria-expanded={shown}
        aria-controls="invite-pincode-places"
        aria-autocomplete="list"
        aria-activedescendant={shown && active >= 0 ? `invite-pincode-place-${String(active)}` : undefined}
        value={props.check.pincode}
        placeholder={referral.pincode.placeholder}
        autocomplete="postal-code"
        aria-required="true"
        aria-invalid={error !== null}
        aria-describedby={error === null ? undefined : "invite-pincode-error"}
        onKeyDown={onKeyDown}
        onBlur={close}
        onInput={(event) => {
          const typed = typedOf(event.currentTarget.value);
          props.check.setPincode(typed);
          searchAfterTyping(typed);
        }}
      />
      {shown && (
        <SuggestionList
          className={styles.places}
          listId="invite-pincode-places"
          optionId="invite-pincode-place"
          label={referral.pincode.places}
          suggestions={suggestions}
          active={active}
          onChoose={choose}
        />
      )}
      <VisuallyHidden as="p" role="status">
        {shown ? referral.pincode.found(suggestions.length) : ""}
      </VisuallyHidden>
    </>
  );
}

/** The pincode field, which the answer replaces in place, with no new page. */
export function PincodePanel(props: PanelProps) {
  const { answer, error } = props.check;
  return (
    <section ref={props.check.panel} class={panelLook(answer, props.past, props.first === true)}>
      {answer !== null ? (
        <PincodeAnswerBlock answer={answer} heading={props.check.answerHeading} onChange={props.check.change} />
      ) : (
        <>
          <h2 class={typeLook("section", styles.panelTitle)}>{referral.pincode.title}</h2>
          {/* The island wakes once the page is idle; until then a dialog's method sends the form nowhere, so a tap on
              Check neither reloads the page nor loses what was typed. */}
          <form class={styles.pincodeForm} method="dialog" onSubmit={checkThen(props)} noValidate>
            <div class={styles.pincodeField}>
              <Label htmlFor="invite-pincode">{referral.pincode.label}</Label>
              <PincodeSearch check={props.check} />
            </div>
            <Button
              variant="primary"
              size="action"
              className={styles.check}
              type="submit"
              aria-disabled={props.check.checking}
            >
              {props.check.checking ? referral.pincode.checking : referral.pincode.check}
            </Button>
          </form>
          <div aria-live="polite">
            {error !== null && (
              <div id="invite-pincode-error" class={messageLook({ tone: "error", className: styles.error })}>
                {error}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
