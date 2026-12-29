// The code screen (design/phase2/Client App).

import { Button } from "@maneman/ui/Button";
import { IconButton } from "@maneman/ui/IconButton";
import { apiNow } from "@maneman/web-kit/clock";
import { ONE_TIME_CODE } from "@rules/policy/one-time-code.ts";
import { classes } from "@maneman/ui/classes";
import { ICONS } from "@maneman/brand/icons";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { useEffect, useRef, useState, type Ref, type RefCallback } from "react";
import type { LoginChallenge } from "../api.ts";
import { login, missing } from "../content.ts";
import { useSecondsLeft } from "@maneman/ui/useSecondsLeft";
import { CodeField } from "@maneman/ui/CodeField";
import { Field } from "@maneman/ui/Field";
import { typeLook } from "@maneman/ui/type";
import { usePressed, type Pressed } from "@maneman/ui/usePressed";
import styles from "./login.module.css";
import { useMissing } from "@maneman/ui/useMissing";
import { MessageUs } from "./MessageUs.tsx";
import { masked } from "./mobile.ts";

export type CodeProblem =
  | { readonly kind: "mismatch"; readonly left: number }
  | { readonly kind: "closed" }
  | { readonly kind: "failed" }
  | { readonly kind: "limited" };

interface Props {
  readonly mobile: string;
  readonly challenge: LoginChallenge;
  /** When the code was sent, by the API's clock. */
  readonly sentAt: number;
  readonly busy: boolean;
  readonly problem: CodeProblem | null;
  /** Where Turnstile renders while a new code is offered, which needs its check. */
  readonly turnstileBox: RefCallback<HTMLDivElement>;
  readonly onVerify: (code: string) => void;
  readonly onResend: () => void;
  readonly onSms: () => void;
  readonly onFresh: () => void;
  readonly onBack: () => void;
  readonly onHelp: () => void;
}

/** What went wrong with the last code, in the code screen's words; nothing while nothing has. */
function problemLine(problem: CodeProblem | null): string | null {
  if (problem === null) return null;
  if (problem.kind === "mismatch") return login.code.mismatch(problem.left);
  if (problem.kind === "limited") return login.code.limited;
  return problem.kind === "closed" ? login.code.expired : login.code.failed;
}

/** Asks the browser for the code in the SMS, where it can read one (WebOTP; Chrome on Android). */
function useSmsCode(active: boolean, onCode: (code: string) => void): void {
  useEffect(() => {
    if (!active || !("OTPCredential" in window)) return;
    const controller = new AbortController();
    const get = navigator.credentials.get.bind(navigator.credentials) as (
      options: unknown,
    ) => Promise<{ code?: string } | null>;
    get({ otp: { transport: ["sms"] }, signal: controller.signal })
      .then((credential) => {
        if (typeof credential?.code === "string") onCode(credential.code);
      })
      .catch(() => undefined); // declined, aborted or unsupported: the client types it instead
    return () => {
      controller.abort();
    };
  }, [active, onCode]);
}

/** The way to another code: a fresh one once this is closed, else a resend, counted down until it is offered. */
function Another(props: { closed: boolean; resendIn: number; fresh: Pressed; resend: Pressed }) {
  const copy = login.code;
  if (props.closed) {
    return (
      <Button variant="secondary" size="small" inRow className={styles.link} {...props.fresh}>
        {copy.fresh}
      </Button>
    );
  }
  if (props.resendIn > 0) {
    // Shown, not spoken: a screen reader is not told every second.
    return (
      <p className={typeLook("secondary", styles.countdown)} aria-live="off">
        {copy.resendIn} {props.resendIn}s
      </p>
    );
  }
  return (
    <Button variant="secondary" size="small" inRow className={styles.link} {...props.resend}>
      {copy.resend}
    </Button>
  );
}

/** The other ways on from the code: by SMS once it is offered, another code, and help for a number with no booking. */
function Links(props: {
  offerSms: boolean;
  closed: boolean;
  resendIn: number;
  sms: Pressed;
  fresh: Pressed;
  resend: Pressed;
  onHelp: () => void;
}) {
  return (
    <div className={styles.links}>
      {props.offerSms && (
        <Button variant="secondary" size="small" inRow className={styles.link} {...props.sms}>
          {login.code.sms}
        </Button>
      )}
      <Another closed={props.closed} resendIn={props.resendIn} fresh={props.fresh} resend={props.resend} />
      <Button variant="secondary" size="small" inRow className={styles.link} onClick={props.onHelp}>
        {login.code.noBooking}
      </Button>
    </div>
  );
}

/** The ways to another code, and whether what is on its way is the code typed: Continue is busy with that alone. */
function useAnother(props: Props) {
  const pressed = usePressed(props.busy);
  const another = {
    sms: pressed("sms", props.onSms),
    fresh: pressed("fresh", props.onFresh),
    resend: pressed("resend", props.onResend),
  };
  const asked = Object.values(another).some(({ busy }) => busy);
  return { another, submit: { busy: props.busy && !asked, settling: asked } };
}

/**
 * The code's boxes, what is wrong with it beneath them. Its sixth digit sends it: Continue is there for one typed while
 * another was asked for, or for a refused one put right.
 */
function Code(props: {
  boxes: Ref<HTMLInputElement>;
  code: string;
  message: string | null;
  checking: boolean;
  onCode: (typed: string) => void;
  onComplete: (typed: string) => void;
}) {
  const { label } = login.code;
  return (
    <Field labelHidden label={label} error={props.message}>
      {(control) => (
        <CodeField
          id={control.id}
          ref={props.boxes}
          className={styles.codeField}
          value={props.code}
          label={label}
          invalid={props.message !== null}
          describedBy={control["aria-describedby"]}
          checking={props.checking}
          autoFocus
          onChange={props.onCode}
          onComplete={props.onComplete}
        />
      )}
    </Field>
  );
}

export function CodeScreen(props: Props) {
  const copy = login.code;
  const { challenge, problem } = props;
  const [code, setCode] = useState("");
  // The problem the client has typed since: its line goes, unless the code is closed and typing cannot help.
  const [typedSince, setTypedSince] = useState<CodeProblem | null>(null);
  const field = useRef<HTMLInputElement>(null);
  // Counted from when this code was sent, so the help screen and back do not start the count again.
  const resendAt = props.sentAt + challenge.resend_in_s * 1000;
  const smsAt = props.sentAt + (challenge.sms_in_s ?? 0) * 1000;
  const resendIn = useSecondsLeft(resendAt, apiNow);
  const smsIn = useSecondsLeft(smsAt, apiNow);
  const closed = problem?.kind === "closed" || (problem?.kind === "mismatch" && problem.left === 0);
  const { another, submit } = useAnother(props);
  useSmsCode(challenge.channel === "sms", setCode);

  useEffect(() => {
    setCode("");
  }, [challenge]);

  // After a wrong code, focus goes back to the field for the next try.
  useEffect(() => {
    if (problem !== null) field.current?.focus();
  }, [problem]);

  const needs = useMissing({ code: !closed && code.length < ONE_TIME_CODE.digits ? missing.codeDigits : null });
  const refused = problem !== null && problem === typedSince && !closed ? null : problemLine(problem);
  // Why the last code was refused, until it is typed over: only then is it a code too short.
  const message = refused ?? needs.at("code");
  const sent = challenge.channel === "sms" ? copy.sentSms : copy.sentWhatsapp;
  const offerSms = challenge.sms_in_s !== null && smsIn === 0 && challenge.channel !== "sms" && !closed;

  return (
    <main className={styles.screen} data-ground="card">
      <div className={styles.top}>
        <IconButton className={styles.back} d={ICONS.back} label={copy.back} onClick={props.onBack} />
      </div>
      <form
        className={classes(styles.body, styles.form)}
        noValidate
        onSubmit={(event) => {
          needs.press(() => {
            if (!closed) props.onVerify(code);
          })(event);
        }}
      >
        <h1 className={typeLook("page", styles.title)}>{copy.title}</h1>
        <p className={typeLook("body", styles.lead)}>{sent(masked(props.mobile))}</p>
        <Code
          boxes={field}
          code={code}
          message={message}
          checking={submit.busy}
          onCode={(typed) => {
            setCode(typed);
            setTypedSince(problem);
          }}
          onComplete={(typed) => {
            if (!closed && !props.busy) props.onVerify(typed);
          }}
        />
        {refused !== null && problem?.kind === "limited" && <MessageUs />}
        <Links offerSms={offerSms} closed={closed} resendIn={resendIn} {...another} onHelp={props.onHelp} />
        {closed && <div ref={props.turnstileBox} className={styles.turnstile} />}
        {/* Said once, as the countdown runs out; the count itself is shown and not spoken. */}
        <VisuallyHidden as="p" role="status">
          {resendIn === 0 && !closed ? copy.canResend : ""}
        </VisuallyHidden>
        <div className={styles.foot}>
          {/* A code closed takes no more tries: only a new one helps. */}
          <Button
            variant="primary"
            size="action"
            type="submit"
            className={styles.primary}
            disabled={closed}
            {...submit}
          >
            {copy.submit}
          </Button>
        </div>
      </form>
    </main>
  );
}
