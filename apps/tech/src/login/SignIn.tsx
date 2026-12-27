// The technician's sign-in, in the redesign's look (docs/prompts/tech-redesign.md, "Sign in"): the number, then the
// code, the session bound to this phone (docs/decisions/0052-technician-sessions.md). Once a code is out there is always a way on, since an
// installed app has no reload, and the screen says why it is showing: ended, revoked, switched off, or an iPhone's
// second sign-in.

import { useOtpChallenge } from "@maneman/ui/useOtpChallenge";
import { usePressed, type Pressed } from "@maneman/ui/usePressed";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Field } from "@maneman/ui/field-frame";
import { MobileInput } from "@maneman/ui/MobileInput";
import { CodeField } from "@maneman/ui/CodeField";
import { ONE_TIME_CODE } from "@rules/policy/one-time-code.ts";
import { ActionBar } from "@maneman/ui/ActionBar";
import { Button } from "@maneman/ui/Button";
import { TextLink } from "@maneman/ui/TextLink";
import { Mark } from "@maneman/ui/Mark";
import { appSiteKey, useTurnstile } from "@maneman/ui/useTurnstile";
import { LanguageToggle } from "../lang/index.ts";
import { fieldDigits, formatMobileField, mobileDigits } from "@maneman/web-kit/mobile";
import { OPS_NUMBER } from "@maneman/web-kit/whatsapp";
import { apiNow } from "@maneman/web-kit/clock";
import { useEffect, useRef, useState, type Ref } from "react";
import { flushSync } from "react-dom";
import { api, type Challenge } from "../api.ts";
import { session, signIn as copy } from "../content/first.ts";
import type { Out } from "../session.ts";
import { deviceId, enrolled } from "../store/device.ts";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./login.module.css";

/** What the sign-in says before the code is asked for: what ops did, or that work is kept. */
function noteFor(why: Out): string | null {
  if (why === "revoked") return session.revoked;
  if (why === "switched-off") return session.switchedOff;
  if (why === "work-kept") return session.workKept;
  return null;
}

/**
 * The lines beneath the field: why the screen is showing, only before a code is asked for and only in the app that
 * caused it, and the error or the hint for a number that is not one.
 */
function linesFor(at: {
  why: Out;
  asked: boolean;
  error: Refusal | null;
  left: boolean;
  mobile: string;
  digits: string | null;
}): { note: string | null; shown: string | null } {
  const hint = at.left && !at.asked && at.mobile !== "" && at.digits === null ? copy.mobileError : null;
  const quiet = !at.asked && at.error === null && hint === null;
  return { note: quiet ? noteFor(at.why) : null, shown: at.error?.say() ?? hint };
}

/** The API's error code in the app's words, or the line that fits when the code is one we do not know. */
const MESSAGES: Readonly<Record<string, string>> = copy.errors;
const messageFor = (code: string, fallback: string) => MESSAGES[code] ?? fallback;

/** A refusal, worded as it is drawn, so a switch of language rewords one already showing. */
interface Refusal {
  readonly say: () => string;
  /** It is the code typed that is wrong, whose boxes say so too. */
  readonly ofCode?: boolean;
}
const refusal = (say: () => string): Refusal => ({ say });
const refusedWith = (code: string): Refusal => refusal(() => messageFor(code, copy.errors.unknown));

/** What a check of the code came to: signed in, or the line to show, whether a new code is needed, or the code was wrong. */
type Verdict =
  | { readonly signedIn: true }
  | { readonly signedIn: false; readonly error: Refusal; readonly again: boolean; readonly wrong: boolean };

function verdictOf(answer: Awaited<ReturnType<typeof api.verify>> | null): Verdict {
  if (answer === null) {
    return { signedIn: false, error: refusal(() => copy.errors.unknown), again: false, wrong: false };
  }
  if (!answer.ok) {
    // A closed code cannot be tried again: only a new one can, and none signs in a technician ops stopped.
    const closed = answer.status === 410 || answer.code === "sign_in_stopped";
    return { signedIn: false, error: refusedWith(answer.code), again: closed, wrong: false };
  }
  if (answer.body.verified) return { signedIn: true };
  const left = answer.body.attempts_left;
  if (left === 0) return { signedIn: false, error: refusal(() => copy.errors.code_expired), again: true, wrong: false };
  return { signedIn: false, error: refusal(() => copy.attemptsLeft(left)), again: false, wrong: true };
}

/** Once a code is out, the ways on: a number typed wrong, or a code that never came, once WhatsApp has had time. */
function Again(props: { resendIn: number; resend: Pressed; onChangeNumber: () => void }) {
  return (
    <div className={styles.again}>
      <Button variant="secondary" size="small" inRow onClick={props.onChangeNumber}>
        {copy.changeNumber}
      </Button>
      {props.resendIn > 0 ? (
        <p className={typeLook("secondary", styles.countdown)}>{copy.resendIn(props.resendIn)}</p>
      ) : (
        <Button variant="secondary" size="small" inRow {...props.resend}>
          {copy.resend}
        </Button>
      )}
    </div>
  );
}

/** For a number we do not know: the way to ops, one tap in the line beneath the field. */
function NewNumber() {
  return (
    <p className={typeLook("secondary", styles.note)}>
      {copy.notRegistered}{" "}
      <TextLink inline href={`tel:+${OPS_NUMBER}`}>
        {copy.callOps}
      </TextLink>
    </p>
  );
}

/** The number's field, until a code is out for it, its digits spaced as the placeholder's: "98110 00000". */
function NumberField(props: {
  number: Ref<HTMLInputElement>;
  mobile: string;
  onMobile: (typed: string) => void;
  onLeft: () => void;
}) {
  return (
    <Field label={copy.mobileLabel} look={{ label: typeLook("secondary", classes(strong, styles.label)) }}>
      {(control) => (
        <MobileInput
          {...control}
          ref={props.number}
          prefix={copy.prefix}
          value={props.mobile}
          onChange={(event) => {
            props.onMobile(fieldDigits(event.target.value));
          }}
          onBlur={props.onLeft}
          placeholder={copy.mobilePlaceholder}
        />
      )}
    </Field>
  );
}

/** Beneath the number: why the screen is showing, or what is wrong. */
function NumberLines({ note, shown }: { note: string | null; shown: string | null }) {
  return (
    <>
      {note !== null && <p className={typeLook("secondary", styles.note)}>{note}</p>}
      {shown !== null && (
        <InlineMessage tone="error" className={styles.error}>
          {shown}
        </InlineMessage>
      )}
    </>
  );
}

/** The code's six boxes, shown once a code is out; the sixth digit sends it. */
function CodeStep(props: {
  boxes: Ref<HTMLInputElement>;
  code: string;
  /** What went wrong last, with the code or with asking for another; only a wrong code marks the boxes. */
  error: Refusal | null;
  checking: boolean;
  onCode: (code: string) => void;
  onComplete: (code: string) => void;
}) {
  return (
    <Field
      className={styles.codeBlock}
      label={copy.codeLabel}
      look={{ label: styles.label }}
      error={props.error?.say() ?? null}
    >
      {(control) => (
        <CodeField
          id={control.id}
          ref={props.boxes}
          value={props.code}
          label={copy.codeLabel}
          invalid={props.error?.ofCode === true}
          describedBy={control["aria-describedby"]}
          checking={props.checking}
          onChange={props.onCode}
          onComplete={props.onComplete}
        />
      )}
    </Field>
  );
}

/** The mark, and the other language to switch to. */
function Top() {
  return (
    <div className={styles.top}>
      <Mark className={styles.mark} />
      <LanguageToggle />
    </div>
  );
}

/** The one action at the foot, and while it waits, the line that says what it waits for. */
function Foot(props: {
  asked: boolean;
  ready: boolean;
  /** Something of the screen's is on its way: another code asked for, or the number or the code typed. */
  working: boolean;
  resend: Pressed;
}) {
  const waiting = props.asked ? copy.codeHelper : copy.numberHelper;
  const sending = props.working && !props.resend.busy;
  return (
    <ActionBar className={styles.foot} helper={!props.ready && !props.working && waiting}>
      {(helperId) => (
        <Button
          variant="primary"
          size="action"
          type="submit"
          disabled={!props.ready && !sending}
          busy={sending}
          settling={props.resend.busy && props.ready}
          aria-describedby={helperId}
        >
          {props.asked ? copy.submit : copy.sendCode}
        </Button>
      )}
    </ActionBar>
  );
}

/** Asks for a code with Turnstile's token: the challenge, or the refusal to show. */
async function askForCode(
  digits: string,
  turnstile: ReturnType<typeof useTurnstile>,
): Promise<{ readonly ok: true; readonly challenge: Challenge } | { readonly ok: false; readonly error: Refusal }> {
  // Offline, Turnstile cannot load, so the phone says why before waiting on it.
  if (!navigator.onLine) return { ok: false, error: refusedWith("offline") };
  const token = await turnstile.token();
  if (token === null) return { ok: false, error: refusedWith("turnstile_failed") };
  try {
    const answer = await api.sendCode(digits, await deviceId(), token);
    turnstile.renew();
    return answer.ok ? { ok: true, challenge: answer.body } : { ok: false, error: refusedWith(answer.code) };
  } catch {
    // The phone's store would not give the device ID; the next tap asks it again.
    return { ok: false, error: refusal(() => copy.errors.unknown) };
  }
}

/**
 * Asks for a code; null where they went back to the number meanwhile (`leave`), as it is for one they have left.
 * Turnstile is invisible unless Cloudflare needs the technician to act.
 */
function useAsk() {
  const turnstile = useTurnstile(appSiteKey(import.meta.env.MM_ENV));
  const returns = useRef(0);
  const ask = async (digits: string | null) => {
    if (digits === null) return { ok: false, error: refusal(() => copy.mobileError) } as const;
    const before = returns.current;
    const asked = await askForCode(digits, turnstile);
    return returns.current === before ? asked : null;
  };
  const leave = () => {
    returns.current += 1;
  };
  return { ask, leave, box: turnstile.box };
}

export function SignIn({ why, onSignedIn }: { why: Out; onSignedIn: () => Promise<void> }) {
  const [mobile, setMobile] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<Refusal | null>(null);
  // Signed in, while App reads who: the code is spent, so a second tap on Sign in would only be refused.
  const [through, setThrough] = useState(false);
  // The code sent, and when a new one may be asked for: time enough after the last for WhatsApp to deliver it.
  const otp = useOtpChallenge<Challenge>(apiNow);
  const { challenge, resendIn, busy: working, once } = otp;
  // Left with digits that are not a mobile number: the hint says why Send stays off.
  const [left, setLeft] = useState(false);
  const number = useRef<HTMLInputElement | null>(null);
  const codeBoxes = useRef<HTMLInputElement | null>(null);
  const { ask, leave, box } = useAsk();

  // Once a code is out, the keyboard opens on its boxes: a gloved technician need not tap into them.
  useEffect(() => {
    if (challenge !== null) codeBoxes.current?.focus();
  }, [challenge]);

  const digits = mobileDigits(mobile);

  async function sendOnce(): Promise<void> {
    const asked = await ask(digits);
    if (asked?.ok !== true) {
      if (asked !== null) setError(asked.error);
      return;
    }
    otp.sent(asked.challenge);
    setCode("");
    setError(null);
  }
  const send = () => once(sendOnce);
  const resend = usePressed(working)("resend", send);

  /** Back to the number, as it was before any code was asked for. */
  function startAgain(): void {
    leave();
    otp.forget();
    setCode("");
  }

  async function verifyOnce(typed: string): Promise<void> {
    if (challenge === null) return;
    // A phone store that will not give the device ID is a failure to try again, never a button left busy.
    const answer = await deviceId()
      .then((device) => api.verify(challenge.challenge_id, typed, device))
      .catch(() => null);
    const verdict = verdictOf(answer);
    if (verdict.signedIn) {
      setThrough(true);
      // The session cookie is set; who is signed in comes from GET /tech/me, which App asks next
      // and records the enrolment again, so a phone too full to record it here still signs in.
      await enrolled().catch(() => undefined);
      await onSignedIn();
      // Still here: the app could not read who signed in, and the code is spent. A new one starts again.
      setThrough(false);
      startAgain();
      setError(refusal(() => copy.errors.unknown));
      return;
    }
    if (verdict.again) startAgain();
    else if (verdict.wrong) setCode("");
    setError({ ...verdict.error, ofCode: verdict.wrong });
  }
  const verify = (typed: string = code) => once(() => verifyOnce(typed));

  const ready = !through && (challenge === null ? digits !== null : code.length === ONE_TIME_CODE.digits);
  const { note, shown } = linesFor({ why, asked: challenge !== null, error, left, mobile, digits });

  return (
    <form
      className={styles.screen}
      data-look="light"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !working) void (challenge === null ? send() : verify());
      }}
    >
      <Top />
      <h1 className={typeLook("page", styles.title)}>{copy.title}</h1>
      {challenge !== null && (
        <p className={typeLook("body", styles.sent)}>{copy.codeSent(`${copy.prefix} ${formatMobileField(mobile)}`)}</p>
      )}

      {challenge === null && (
        <NumberField
          number={number}
          mobile={mobile}
          onMobile={(typed) => {
            setMobile(typed);
            setError(null);
            setLeft(false);
          }}
          onLeft={() => {
            setLeft(true);
          }}
        />
      )}

      {challenge !== null && (
        <CodeStep
          boxes={codeBoxes}
          code={code}
          error={error}
          checking={through || (working && !resend.busy)}
          onCode={(typed) => {
            setCode(typed);
            setError(null);
          }}
          onComplete={(typed) => {
            if (!working && !through) void verify(typed);
          }}
        />
      )}

      {challenge !== null && (
        <Again
          resendIn={resendIn}
          resend={resend}
          onChangeNumber={() => {
            // Drawn at once, so the number is editable before it is focused.
            flushSync(() => {
              startAgain();
              setError(null);
            });
            number.current?.focus();
          }}
        />
      )}

      {challenge === null && <NumberLines note={note} shown={shown} />}

      <div ref={box} className={styles.turnstile} />

      {challenge === null && <NewNumber />}

      <Foot asked={challenge !== null} ready={ready} resend={resend} working={working || through} />
    </form>
  );
}
