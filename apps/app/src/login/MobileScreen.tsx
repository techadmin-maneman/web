// The mobile number (design/client-redesign, sign in): the lockup, what to enter and how the code comes, the number,
// and, for a number with no booking yet, the way to book a free consultation.

import { messageLook } from "@maneman/ui/InlineMessage";
import { Field } from "@maneman/ui/Field";
import { MobileInput } from "@maneman/ui/MobileInput";
import { classes } from "@maneman/ui/classes";
import { Button } from "@maneman/ui/Button";
import { Lockup } from "@maneman/ui/Mark";
import { TextLink } from "@maneman/ui/TextLink";
import { formatMobileField, mobileDigits } from "@maneman/web-kit/mobile";
import { useState, type RefCallback } from "react";
import { BOOKING_URL, login } from "../content.ts";
import { typeLook } from "@maneman/ui/type";
import shared from "./login.module.css";
import styles from "./mobile-screen.module.css";
import { MessageUs } from "./MessageUs.tsx";

const ERRORS: Readonly<Record<string, string>> = login.mobile.errors;

interface Props {
  readonly initial: string;
  readonly busy: boolean;
  /** The API's reason no code was sent, as login.mobile.errors names it. */
  readonly error: string | null;
  /** The session ended while the app was open, so the client is told why they are here. */
  readonly ended: boolean;
  /** Where Turnstile renders: invisible unless Cloudflare needs the client to act. */
  readonly turnstileBox: RefCallback<HTMLDivElement>;
  readonly onSubmit: (digits: string) => void;
}

export function MobileScreen({ initial, busy, error, ended, turnstileBox, onSubmit }: Props) {
  const copy = login.mobile;
  const [typed, setTyped] = useState(initial);
  const [invalid, setInvalid] = useState(false);
  const refused = error === null ? null : (ERRORS[error] ?? copy.errors.unknown);
  const shown = invalid ? copy.errors.invalid : refused;

  return (
    <main className={shared.screen}>
      <div className={classes(shared.body, shared.first)}>
        <Lockup className={styles.lockup} label={copy.brand} />
        <h1 className={typeLook("page", shared.title)}>{copy.title}</h1>
        <p className={typeLook("secondary", styles.lede)}>{copy.lede}</p>
        {ended && (
          <p className={typeLook("body", shared.notice)} role="alert">
            {copy.ended}
          </p>
        )}
        <form
          className={shared.form}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const digits = mobileDigits(typed);
            setInvalid(digits === null);
            if (digits !== null) onSubmit(digits);
          }}
        >
          <Field
            announce
            label={copy.label}
            error={shown}
            look={{ error: messageLook({ tone: "error", className: shared.error }) }}
          >
            {(control) => (
              <MobileInput
                {...control}
                className={styles.number}
                prefix={copy.prefix}
                name="mobile"
                value={formatMobileField(typed)}
                onChange={(event) => {
                  setTyped(event.target.value);
                }}
              />
            )}
          </Field>
          {!invalid && error === "rate_limited" && <MessageUs />}
          <div ref={turnstileBox} className={shared.turnstile} />
          <div className={shared.foot}>
            <Button
              variant="primary"
              size="action"
              className={shared.primary}
              type="submit"
              disabled={busy}
              busy={busy}
            >
              {copy.send}
            </Button>
            <p className={typeLook("secondary", styles.hint)}>
              {copy.newHere} <TextLink href={BOOKING_URL[import.meta.env.MM_ENV]}>{copy.book}</TextLink>
            </p>
          </div>
        </form>
      </div>
    </main>
  );
}
