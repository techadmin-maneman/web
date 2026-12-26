// A discount code at the pay step (docs/decisions/0108-discount-codes.md), and on the hair system a client approves
// before their fit (docs/decisions/0358-the-fit-is-paid-before-it-starts.md): a quiet button opens a box, and a code that
// applies prices it again, the code taken off before GST, so Checkout's order is made for what is left. A code that
// does not apply is told only that. The box is shut while busy paying; once Checkout is closed unpaid, the code may
// change again, and the next Pay makes a new order for the new price.

import { Field, TextInput } from "@maneman/ui/Field";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { Button } from "@maneman/ui/Button";
import { useEffect, useState, type ReactNode } from "react";
import { describedBy, Missing } from "@maneman/ui/Missing";
import { booking, missing } from "../content.ts";
import { amountOff } from "../lib/money.ts";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import shared from "./booking.module.css";
import styles from "./code-box.module.css";

const copy = booking.pay.code;

const said = (code: string): string => copy.errors[code] ?? copy.errors.unknown ?? "";

/** An amount as the price lines read it: what is paid, GST included, and before GST where known. */
interface Amount {
  readonly amount: number;
  readonly amount_ex_gst: number | null;
}

/** What a code may go on: the price paid now, and the code on it, with the price before it where known. */
export interface Coded {
  readonly price: Amount;
  readonly code: string | null;
  readonly listPrice: Amount | null;
}

/** A code put on or taken off: done, and what it goes on is read again by the caller; or refused, with why. */
type Done = { readonly ok: true } | { readonly ok: false; readonly code: string };

export interface CodeCalls {
  readonly enter: (code: string) => Promise<Done>;
  readonly remove: () => Promise<Done>;
}

/** A code on the price: what it took off, and the way to take it off again. */
function Applied(props: {
  coded: Coded;
  code: string;
  busy: boolean;
  removing: boolean;
  onRemove: () => void;
  children: ReactNode;
}) {
  const { coded } = props;
  return (
    <div className={styles.code}>
      {coded.listPrice !== null && (
        <p className={typeLook("secondary", styles.codeApplied)}>
          {copy.applied(props.code, amountOff(coded.listPrice, coded.price))}
        </p>
      )}
      <Button
        variant="secondary"
        size="small"
        inRow
        busy={props.removing}
        busyLabel={copy.removing}
        settling={props.busy && !props.removing}
        onClick={props.onRemove}
      >
        {copy.remove}
      </Button>
      {props.children}
    </div>
  );
}

/** The box: the code as typed, and Apply beside it, waiting for a code, with what is missing beneath. */
function CodeForm(props: {
  typed: string;
  problem: string | null;
  held: boolean;
  sending: boolean;
  onTyped: (typed: string) => void;
  onApply: () => void;
}) {
  const empty = props.typed.trim() === "";
  return (
    <form
      className={styles.code}
      onSubmit={(event) => {
        event.preventDefault();
        props.onApply();
      }}
    >
      <Field
        label={copy.label}
        error={props.problem}
        announce
        look={{
          label: typeLook("secondary", classes(strong, shared.label)),
          error: typeLook("secondary", shared.problem),
        }}
      >
        {(control) => (
          <div className={styles.codeRow}>
            <TextInput
              {...control}
              autoFocus
              className={styles.codeInput}
              autoCapitalize="characters"
              autoComplete="off"
              value={props.typed}
              onChange={(event) => {
                props.onTyped(event.target.value);
              }}
            />
            <Button
              type="submit"
              variant="secondary"
              size="control"
              busy={props.sending}
              busyLabel={copy.applying}
              settling={props.held && !props.sending && !empty}
              disabled={empty}
              aria-describedby={describedBy("discount-code", empty)}
            >
              {copy.apply}
            </Button>
          </div>
        )}
      </Field>
      <Missing id="discount-code" what={empty ? missing.discountCode : null} />
    </form>
  );
}

export function CodeBox(props: {
  coded: Coded;
  calls: CodeCalls;
  busy: boolean;
  /** True while a code is being applied or taken off, when the price may change and Pay must wait. */
  onSending: (sending: boolean) => void;
}) {
  const { coded, calls, busy } = props;
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [sending, once] = useOneAtATime();
  const [problem, setProblem] = useState<string | null>(null);
  const applied = coded.code;
  const { onSending } = props;
  useEffect(() => {
    onSending(sending);
  }, [sending, onSending]);

  const apply = () =>
    once(async () => {
      setProblem(null);
      const answer = await calls.enter(typed.trim());
      if (!answer.ok) {
        setProblem(said(answer.code));
        return;
      }
      setTyped("");
      setOpen(false);
    });

  const remove = () =>
    once(async () => {
      setProblem(null);
      const answer = await calls.remove();
      if (!answer.ok) setProblem(said(answer.code));
    });

  const shown = problem !== null && (
    <p className={typeLook("secondary", shared.problem)} role="alert">
      {problem}
    </p>
  );

  if (applied !== null) {
    return (
      <Applied coded={coded} code={applied} busy={busy || sending} removing={sending} onRemove={() => void remove()}>
        {shown}
      </Applied>
    );
  }

  if (!open) {
    return (
      <div className={styles.code}>
        <Button
          variant="secondary"
          size="small"
          inRow
          disabled={busy}
          onClick={() => {
            setOpen(true);
          }}
        >
          {copy.open}
        </Button>
      </div>
    );
  }

  return (
    <CodeForm
      typed={typed}
      problem={problem}
      held={busy || sending}
      sending={sending}
      onTyped={(value) => {
        setTyped(value);
        setProblem(null);
      }}
      onApply={() => void apply()}
    />
  );
}
