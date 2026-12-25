// A city page's hero books (docs/decisions/0364-the-form-in-the-city-hero.md): /book's first step in the space the
// hero's two buttons had, one field at a time with its button beside it, in /book's own parts and words. The name; the
// number, whose Continue keeps them as a lead and sends the WhatsApp code; the code, which proves the number; the
// pincode. A pincode we serve gets Book, which tells the ads of the lead and goes on to /book's visit; one we do not,
// the way to /book's list. The form keeps the height of its tallest state, so no step and no error moves the hero.

import "../refs-as-props.ts";
import { ICONS } from "@maneman/brand/icons";
import { Button } from "@maneman/ui/Button";
import { CodeField } from "@maneman/ui/CodeField";
import { Label, TextInput } from "@maneman/ui/Field";
import { Icon } from "@maneman/ui/Icon";
import { InlineMessage, messageLook } from "@maneman/ui/InlineMessage";
import { MobileInput } from "@maneman/ui/MobileInput";
import { TextButton, TextLink } from "@maneman/ui/TextLink";
import { formatMobileField } from "@maneman/web-kit/mobile";
import { isPersonName, MOST_NAME_LENGTH } from "@maneman/web-kit/names";
import { NOT_RECORDED } from "@maneman/web-kit/usage";
import { LANDING_LINE } from "@rules/config/notices.ts";
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { referral } from "../../content/referral.ts";
import { booking, hero, numberCode as codeWords, tryOn } from "../../content/site.ts";
import type { PincodeAnswer } from "../../lib/api.ts";
import { FailureWords } from "../invite/fields.tsx";
import { handToBook } from "../invite/history.ts";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import invite from "../invite/Invite.module.css";
import type { PersonFields } from "../invite/person.ts";
import { PincodeAnswerBlock, PincodeSearch } from "../invite/PincodePanel.tsx";
import { useFirstStep } from "../invite/useFirstStep.ts";
import { usePincode } from "../invite/usePincode.ts";
import codeLook from "../NumberCodeField.module.css";
import { nameProblem } from "../PersonFields.tsx";
import styles from "./HeroForm.module.css";

/** The step showing: the name and the number as the visitor moves between them, then where /book's first step is. */
type Step = "name" | "mobile" | "code" | "pincode" | "answer";

/** The arrow /book's Book button ends with: a phone's step buttons hold it alone, named with their words. */
const ARROW = booking.start.slice(-1);

type FirstStep = ReturnType<typeof useFirstStep>;

/** On to /book, with what its own first step would have kept, at the visit or the list. */
function goToBook(person: PersonFields, answer: PincodeAnswer): void {
  handToBook(person, answer);
  location.assign("/book");
}

/**
 * What a step's button says: its word, or while it sends, /book's sending mark in the word's place, the button named as
 * /book's is then. It keeps the word's width, so nothing beside it moves.
 */
export function Go(props: { label: string; sending: boolean; sendingLabel: string; tall?: boolean }) {
  const words = props.sending ? props.sendingLabel : props.label;
  return (
    <Button
      variant="goldOnNavy"
      size="action"
      type="submit"
      className={props.tall === true ? `${styles.go ?? ""} ${styles.goTall ?? ""}` : styles.go}
      aria-label={words}
      aria-disabled={props.sending}
    >
      <span class={styles.arrow}>{props.sending ? <Icon d={ICONS.sending} size="xs" /> : ARROW}</span>
      <span class={styles.words}>
        <span class={props.sending ? styles.hidden : undefined}>{props.label}</span>
        {props.sending && <Icon d={ICONS.sending} size="xs" />}
      </span>
    </Button>
  );
}

/** What is wrong with the step, beneath its field. */
function Problem(props: { id: string; children: ComponentChildren }) {
  return (
    <div aria-live="polite">
      {props.children !== null && (
        <div id={props.id} class={messageLook({ tone: "error", ground: "ink", className: styles.problem })}>
          {props.children}
        </div>
      )}
    </div>
  );
}

/** The one line the first two steps agree under, each document a link that leaves the form where it is. */
function AgreeLine() {
  return (
    <p class={typeLook("caption", styles.line)}>
      {LANDING_LINE.before}
      <TextLink inline newTab tone="ink" href="/terms">
        {LANDING_LINE.terms}
      </TextLink>
      {LANDING_LINE.between}
      <TextLink inline newTab tone="ink" href="/privacy">
        {LANDING_LINE.privacy}
      </TextLink>
      {LANDING_LINE.after}
    </p>
  );
}

function NameStep(props: { first: FirstStep; tried: boolean; sending: boolean }) {
  const { form } = props.first;
  const { name } = form.fields;
  const bad = (props.tried && !isPersonName(name)) || form.personBad.includes("name");
  return (
    <>
      <p class={typeLook("secondary", classes(strong, styles.label))}>{hero.book}</p>
      <div class={styles.row}>
        <TextInput
          id="book-you-name"
          className={styles.field}
          value={name}
          placeholder={referral.form.name}
          aria-label={referral.form.name}
          autocomplete="name"
          maxLength={MOST_NAME_LENGTH}
          aria-required="true"
          aria-invalid={bad}
          aria-describedby={bad ? "book-you-name-error" : undefined}
          onInput={(event) => {
            form.setFields({ ...form.fields, name: event.currentTarget.value });
          }}
        />
        <Go label={booking.next} sending={props.sending} sendingLabel={booking.saving} />
      </div>
      <Problem id="book-you-name-error">{bad ? nameProblem(name, referral.form) : null}</Problem>
      <AgreeLine />
    </>
  );
}

function MobileStep(props: { first: FirstStep; onBack: () => void }) {
  const { form, booking: press, codeWaiting } = props.first;
  const bad = form.personBad.includes("mobile");
  const problem = bad ? referral.form.mobileError : form.failure;
  // Book found the code had run out and no new one could be sent: why the number is asked again, then why, as /book.
  const unsent = !bad && press.renewed && !codeWaiting && form.failure !== null;
  return (
    <>
      <div class={styles.labelRow}>
        <Label htmlFor="book-you-mobile" className={typeLook("secondary", classes(strong, styles.label))}>
          {referral.form.mobile}
        </Label>
        <TextButton tone="ink" onClick={props.onBack}>
          {tryOn.back}
        </TextButton>
      </div>
      <div class={styles.row}>
        <MobileInput
          prefix="+91"
          id="book-you-mobile"
          className={`${styles.field ?? ""} ${styles.mobile ?? ""}`}
          value={form.fields.mobile}
          aria-required="true"
          aria-invalid={bad}
          aria-describedby={problem === null ? undefined : "book-you-mobile-error"}
          onInput={(event) => {
            form.setFields({ ...form.fields, mobile: formatMobileField(event.currentTarget.value) });
          }}
        />
        <Go label={booking.next} sending={form.sending} sendingLabel={booking.saving} />
      </div>
      <Problem id="book-you-mobile-error">
        {problem === null ? null : (
          <>
            {unsent && `${booking.codeExpired} `}
            <FailureWords line={problem} onInk />
          </>
        )}
      </Problem>
      <AgreeLine />
    </>
  );
}

function CodeStep(props: { first: FirstStep; onChange: () => void }) {
  const { form, numberCode } = props.first;
  // The latest of what went wrong: a code checked clears the form's, and a new code sent clears the code's.
  const failure = form.failure ?? numberCode.failure;
  const codeWrong = form.failure === null && numberCode.failure !== null;
  // One line beneath the boxes: a new code refused says so in the place of the note that one was sent.
  const note = props.first.booking.renewed && failure === null ? booking.codeRenewed : null;
  const described = [note === null ? null : "book-you-code-note", failure === null ? null : "book-you-code-error"];
  return (
    <>
      <div class={styles.labelRow}>
        <Label htmlFor="book-you-code" className={typeLook("secondary", classes(strong, styles.label))}>
          {codeWords.label}
        </Label>
        <span class={typeLook("secondary", styles.number)}>
          <span class={NOT_RECORDED}>{`+91 ${form.fields.mobile}`}</span>
          {" · "}
          <TextButton tone="ink" aria-label={booking.changeYouLabel} onClick={props.onChange}>
            {booking.changeYou}
          </TextButton>
        </span>
      </div>
      <div class={styles.row}>
        <CodeField
          id="book-you-code"
          className={`${codeLook.field ?? ""} ${styles.boxes ?? ""}`}
          label={codeWords.label}
          value={numberCode.code}
          invalid={codeWrong}
          describedBy={described.filter((id) => id !== null).join(" ") || undefined}
          onChange={numberCode.setCode}
        />
        <Go label={booking.confirmNumber} sending={numberCode.checking} sendingLabel={codeWords.checking} tall />
      </div>
      {note !== null && (
        <InlineMessage tone="note" ground="ink" id="book-you-code-note" className={styles.problem}>
          {note}
        </InlineMessage>
      )}
      <Problem id="book-you-code-error">{failure === null ? null : <FailureWords line={failure} onInk />}</Problem>
      <TextButton tone="ink" className={styles.again} onClick={props.first.askCode}>
        {codeWords.again}
      </TextButton>
    </>
  );
}

/** The pincode, checked against the areas we serve: its own form, as on /book, as the person's holds no field now. */
function PincodeStep(props: { first: FirstStep; pincode: ReturnType<typeof usePincode> }) {
  const { pincode } = props;
  const check = async (event: Event) => {
    const checked = await pincode.check(event);
    if (checked !== null) props.first.pincodeGiven(checked);
  };
  return (
    <form class={styles.step} method="dialog" onSubmit={(event) => void check(event)} noValidate>
      <Label htmlFor="invite-pincode" className={typeLook("secondary", classes(strong, styles.label))}>
        {referral.pincode.title}
      </Label>
      <div class={styles.row}>
        <div class={`${invite.pincodeField ?? ""} ${styles.field ?? ""}`}>
          <PincodeSearch check={pincode} />
        </div>
        <Go label={referral.pincode.check} sending={pincode.checking} sendingLabel={referral.pincode.checking} />
      </div>
      <Problem id="invite-pincode-error">{pincode.error}</Problem>
    </form>
  );
}

/** The pincode's answer, in /book's banner: for one we serve, Book; for one we do not, the way to the list. */
function AnswerStep(props: { first: FirstStep; pincode: ReturnType<typeof usePincode>; answer: PincodeAnswer }) {
  const { pincode, answer, first } = props;
  const banner = `${invite.panel ?? ""} ${invite.panelFirst ?? ""} ${invite.answered ?? ""} on-ink`;
  const block = <PincodeAnswerBlock answer={answer} heading={pincode.answerHeading} onChange={pincode.change} />;
  if (!answer.served) {
    return (
      <div class={styles.step}>
        <section class={banner}>
          <div class={styles.answerWords}>{block}</div>
          <TextButton tone="ink" aria-label={referral.pincode.changeLabel} onClick={pincode.change}>
            {referral.pincode.change}
          </TextButton>
        </section>
        <Button
          variant="goldOnNavy"
          size="action"
          className={styles.answerGo}
          onClick={() => {
            goToBook(first.form.fields, answer);
          }}
        >
          {booking.waitlistTitle}
        </Button>
      </div>
    );
  }
  const press = first.booking;
  return (
    <form class={styles.step} onSubmit={(event) => void press.book(event)} noValidate>
      <section class={banner}>{block}</section>
      <Button
        variant="goldOnNavy"
        size="action"
        className={styles.answerGo}
        type="submit"
        aria-disabled={press.sending}
        icon={press.sending ? ICONS.sending : undefined}
      >
        {press.sending ? booking.saving : booking.start}
      </Button>
      <Problem id="book-you-book-error">
        {press.failure === null ? null : <FailureWords line={press.failure} onInk />}
      </Problem>
    </form>
  );
}

/**
 * The room Cloudflare's challenge takes beneath the step, kept on the page as the consent bar keeps its own: the tallest
 * it has been drawn, with the gap above it, from the first time it shows. The hero and the form both grow by it, so
 * the words keep their place; and it stays should Cloudflare hide the challenge again, so no step after moves them.
 */
function useChallengeRoom(box: { readonly current: HTMLDivElement | null }) {
  useEffect(() => {
    const drawn = box.current;
    if (drawn === null) return;
    const root = document.documentElement;
    let tallest = 0;
    const seen = new ResizeObserver(() => {
      if (drawn.offsetHeight <= tallest) return;
      tallest = drawn.offsetHeight;
      root.style.setProperty("--hero-challenge-room", `calc(var(--sp-8) + ${String(tallest)}px)`);
    });
    seen.observe(drawn);
    return () => {
      seen.disconnect();
      root.style.removeProperty("--hero-challenge-room");
    };
  }, [box]);
}

/** Where the form is: the step asked for, unless /book's first step has gone past the number. */
function stepAt(asking: "name" | "mobile" | "past", first: FirstStep, answer: PincodeAnswer | null): Step {
  // A name the API refused is asked again.
  if (asking === "name" || first.form.refusedFields.includes("name")) return "name";
  if (asking === "mobile") return "mobile";
  if (first.proof !== null) return answer === null ? "pincode" : "answer";
  return first.codeWaiting ? "code" : "mobile";
}

/**
 * What was done before the form woke, which it does once the page is idle (components/home/Hero.astro): a name typed
 * then is kept rather than cleared, and a Next tapped then, which reloads nothing and which the hero drew as sending, is
 * answered once the name is in, the button sending until it is, then drawn by the form again; all before the first
 * paint, as /r/'s pincode is (../invite/usePincode.ts). `answering` is true while that tap is answered.
 */
function useWaking(form: FirstStep["form"]) {
  const woken = useRef(false);
  const answering = useRef(false);
  const [pressedEarly, setPressedEarly] = useState(false);

  useLayoutEffect(() => {
    if (woken.current) return;
    woken.current = true;
    const typed = form.element.current?.querySelector<HTMLInputElement>("#book-you-name")?.value ?? "";
    if (typed !== "") form.setFields({ ...form.fields, name: typed });
    const hero = document.querySelector<HTMLElement>("[data-hero-books]");
    if (hero?.dataset.pressed === undefined) return;
    delete hero.dataset.pressed;
    setPressedEarly(true);
  }, [form]);

  useLayoutEffect(() => {
    if (!pressedEarly) return;
    answering.current = true;
    form.element.current?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    answering.current = false;
    setPressedEarly(false);
  }, [pressedEarly, form.element]);

  return { pressedEarly, answering };
}

export default function HeroForm(props: { turnstileSiteKey: string }) {
  const pincode = usePincode();
  const first = useFirstStep({
    turnstileSiteKey: props.turnstileSiteKey,
    kept: null,
    keptFor: null,
    pincode,
    onKept: goToBook,
    inHero: true,
  });
  const [asking, setAsking] = useState<"name" | "mobile" | "past">("name");
  const [nameTried, setNameTried] = useState(false);
  // The field a press moved the form to, focused once it is drawn; /book's first step moves focus past the number. A tap
  // answered as the form wakes leaves the page where the visitor has since scrolled it.
  const [focusTo, setFocusTo] = useState<{ id: string; keepScroll: boolean } | null>(null);
  const at = stepAt(asking, first, pincode.answer);
  useChallengeRoom(first.form.box);
  const waking = useWaking(first.form);

  useEffect(() => {
    if (focusTo !== null) document.getElementById(focusTo.id)?.focus({ preventScroll: focusTo.keepScroll });
  }, [focusTo]);

  const moveTo = (step: "name" | "mobile" | "past", id: string) => {
    setAsking(step);
    setFocusTo({ id, keepScroll: waking.answering.current });
  };

  function submit(event: Event) {
    if (at === "name") {
      event.preventDefault();
      setNameTried(true);
      // A name refused keeps the visitor at its field, as /book's marked fields do.
      if (isPersonName(first.form.fields.name)) moveTo("mobile", "book-you-mobile");
      else setFocusTo({ id: "book-you-name", keepScroll: waking.answering.current });
      return;
    }
    // The number its code waits for, again: back to the code, with nothing sent twice.
    if (at === "mobile" && first.codeWaiting) {
      event.preventDefault();
      moveTo("past", "book-you-code");
      return;
    }
    setAsking("past");
    first.submit(event);
  }

  const person = at === "name" || at === "mobile" || at === "code";
  return (
    <div class={styles.form}>
      {/* One form for the name, the number and the code, which the Turnstile widget is made for. */}
      <form
        ref={first.form.element}
        class={person ? styles.step : undefined}
        method="dialog"
        onSubmit={submit}
        noValidate
      >
        {at === "name" && <NameStep first={first} tried={nameTried} sending={waking.pressedEarly} />}
        {at === "mobile" && (
          <MobileStep
            first={first}
            onBack={() => {
              moveTo("name", "book-you-name");
            }}
          />
        )}
        {at === "code" && (
          <CodeStep
            first={first}
            onChange={() => {
              moveTo("mobile", "book-you-mobile");
            }}
          />
        )}
      </form>
      {at === "pincode" && <PincodeStep first={first} pincode={pincode} />}
      {at === "answer" && pincode.answer !== null && (
        <AnswerStep first={first} pincode={pincode} answer={pincode.answer} />
      )}
      {/* Beneath whichever step shows, after its fields: a challenge stays drawn once Cloudflare has shown one. */}
      <div ref={first.form.box} class={styles.turnstile} />
    </div>
  );
}
