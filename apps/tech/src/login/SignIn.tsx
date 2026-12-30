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
import { Button, ButtonLink } from "@maneman/ui/Button";
import { Mark } from "@maneman/ui/Mark";
import { useMissing } from "@maneman/ui/useMissing";
import { appSiteKey, useTurnstile } from "@maneman/ui/useTurnstile";
import { LanguageToggle } from "../lang/index.ts";
import { fieldDigits, formatMobileField, mobileDigits } from "@maneman/web-kit/mobile";
import { OPS_NUMBER } from "@maneman/web-kit/whatsapp";
import { apiNow } from "@maneman/web-kit/clock";
import { useEffect, useRef, useState, type Ref, type SyntheticEvent } from "react";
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
    <div className={styles.row}>
      <Button variant="secondary" size="small" onClick={props.onChangeNumber}>
        {copy.changeNumber}
      </Button>
      <Button variant="secondary" size="small" {...props.resend}>
        {props.resendIn > 0 ? copy.resendIn(props.resendIn) : copy.resend}
      </Button>
    </div>
  );
}

/** For a number we do not know: the way to ops, beside the question. */
function NewNumber() {
  return (
    <div className={styles.row}>
      <p className={typeLook("secondary", styles.asks)}>{copy.notRegistered}</p>
      <ButtonLink variant="secondary" size="small" href={`tel:+${OPS_NUMBER}`}>
        {copy.callOps}
      </ButtonLink>
    </div>
  );
}

/** The number's field, until a code is out for it, its digits spaced as the placeholder's: "98110 00000". */
function NumberField(props: {
  number: Ref<HTMLInputElement>;
  mobile: string;
  /** What is wrong with the number itself, which marks its box. */
  wrong: string | null;
  onMobile: (typed: string) => void;
}) {
  return (
    <Field
      label={copy.mobileLabel}
      error={props.wrong}
      look={{ label: typeLook("secondary", classes(strong, styles.label)) }}
    >
      {(control) => (
        <MobileInput
          {...control}
          ref={props.number}
          prefix={copy.prefix}
          value={props.mobile}
          onChange={(event) => {
            props.onMobile(fieldDigits(event.target.value));
          }}
          placeholder={copy.mobilePlaceholder}
        />
      )}
    </Field>
  );
}

/** Beneath the number: why the screen is showing, or what the last try came to. */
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
  /** Pressed with fewer than its six digits. */
  isShort: boolean;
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
          invalid={props.isShort || props.error?.ofCode === true}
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

/** The screen's name, and once a code is out, the number it went to. */
function Title({ sentTo }: { sentTo: string | null }) {
  return (
    <>
      <h1 className={typeLook("page", styles.title)}>{copy.title}</h1>
      {sentTo !== null && (
        <p className={typeLook("body", styles.sent)}>{copy.codeSent(`${copy.prefix} ${formatMobileField(sentTo)}`)}</p>
      )}
    </>
  );
}

/** The one action at the foot: greyed only where there is no network to send on. */
function Foot(props: {
  asked: boolean;
  noNetwork: boolean;
  /** Something of the screen's is on its way: another code asked for, or the number or the code typed. */
  working: boolean;
  resend: Pressed;
}) {
  const sending = props.working && !props.resend.busy;
  return (
    <div className={styles.foot} data-ground="card">
      <ActionBar>
        <Button
          variant="primary"
          size="action"
          type="submit"
          disabled={props.noNetwork && !sending}
          busy={sending}
          settling={props.resend.busy}
        >
          {props.asked ? copy.submit : copy.sendCode}
        </Button>
      </ActionBar>
    </div>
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
    const still = stillHere();
    const asked = await askForCode(digits, turnstile);
    return still() ? asked : null;
  };
  const leave = () => {
    returns.current += 1;
  };
  /** Whether they are where they were when this was called, and have not gone back to the number since. */
  const stillHere = () => {
    const before = returns.current;
    return () => returns.current === before;
  };
  return { ask, leave, stillHere, box: turnstile.box };
}

/** The code's boxes, which the keyboard opens on once a code is out: a gloved technician need not tap into them. */
function useCodeBoxes(challenge: Challenge | null) {
  const boxes = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (challenge !== null) boxes.current?.focus();
  }, [challenge]);
  return boxes;
}

/** What a press still needs: a whole number, or the code's six digits. A box typed in since is marked no more. */
function useNeeds(asked: boolean, digits: string | null, code: string) {
  const [typed, setTyped] = useState(false);
  const isShort = code.length < ONE_TIME_CODE.digits;
  const needs = useMissing({
    number: !asked && digits === null ? copy.mobileError : null,
    // No words: the boxes say it.
    code: asked && isShort ? "" : null,
  });
  return {
    at: (box: "number" | "code") => (typed ? null : needs.at(box)),
    press: (act: () => unknown) => (event: SyntheticEvent) => {
      setTyped(false);
      needs.press(act)(event);
    },
    onTyped: () => {
      setTyped(true);
    },
  };
}

export function SignIn({
  why,
  noNetwork,
  onSignedIn,
}: {
  why: Out;
  /** The phone says it has no network: nothing can be sent, and what is typed stays. */
  noNetwork: boolean;
  onSignedIn: () => Promise<void>;
}) {
  const [mobile, setMobile] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<Refusal | null>(null);
  // Signed in, while App reads who: the code is spent, so a second tap on Sign in would only be refused.
  const [through, setThrough] = useState(false);
  // The code sent, and when a new one may be asked for: time enough after the last for WhatsApp to deliver it.
  const otp = useOtpChallenge<Challenge>(apiNow);
  const { challenge, resendIn, busy: working, once } = otp;
  const number = useRef<HTMLInputElement | null>(null);
  const codeBoxes = useCodeBoxes(challenge);
  const { ask, leave, stillHere, box } = useAsk();

  const digits = mobileDigits(mobile);
  const needs = useNeeds(challenge !== null, digits, code);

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
  const resend = usePressed(working)("resend", send, noNetwork || resendIn > 0);

  /** Back to the number, as it was before any code was asked for. */
  function startAgain(): void {
    leave();
    otp.forget();
    setCode("");
  }

  async function verifyOnce(typed: string): Promise<void> {
    if (challenge === null) return;
    const still = stillHere();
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
    // Back at the number since, where a refusal of that code says nothing.
    if (!still()) return;
    if (verdict.again) startAgain();
    else if (verdict.wrong) setCode("");
    setError({ ...verdict.error, ofCode: verdict.wrong });
  }
  /** Sends the number, or the code typed: from the button, or as the sixth digit lands. */
  function submit(typed = code): void {
    if (noNetwork || through || working) return;
    void (challenge === null ? send() : once(() => verifyOnce(typed)));
  }

  const note = challenge === null && error === null && needs.at("number") === null ? noteFor(why) : null;

  return (
    <form
      className={styles.screen}
      noValidate
      onSubmit={needs.press(submit)}
    >
      <Top />
      <Title sentTo={challenge === null ? null : mobile} />
      {challenge === null && (
        <NumberField
          number={number}
          mobile={mobile}
          wrong={needs.at("number")}
          onMobile={(typed) => {
            setMobile(typed);
            setError(null);
            needs.onTyped();
          }}
        />
      )}
      {challenge !== null && (
        <CodeStep
          boxes={codeBoxes}
          code={code}
          error={error}
          isShort={needs.at("code") !== null}
          checking={through || (working && !resend.busy)}
          onCode={(typed) => {
            setCode(typed);
            setError(null);
            needs.onTyped();
          }}
          onComplete={submit}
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
      {challenge === null && <NumberLines note={note} shown={error?.say() ?? null} />}
      <div ref={box} className={styles.turnstile} />
      {challenge === null && <NewNumber />}
      <Foot asked={challenge !== null} noNetwork={noNetwork} resend={resend} working={working || through} />
    </form>
  );
}
