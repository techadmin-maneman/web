// The account's change of mobile number: both numbers proved by a code each, then ops decide, each state in the
// same card.

import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Field } from "@maneman/ui/Field";
import { MobileInput } from "@maneman/ui/MobileInput";
import { ONE_TIME_CODE } from "@rules/policy/one-time-code.ts";
import { Button } from "@maneman/ui/Button";
import { CodeField } from "@maneman/ui/CodeField";
import { say, type Undo } from "@maneman/ui/say";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { indiaDate } from "@maneman/web-kit/dates";
import { mobileDigits } from "@maneman/web-kit/mobile";
import { plainDay } from "@maneman/web-kit/plain-date";
import { useState, type ReactNode } from "react";
import { api, type Answer, type NumberChange, type Profile } from "../api.ts";
import { login, profile, missing } from "../content.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./profile.module.css";

const copy = profile.change;

type Which = "old" | "new";

/** Why a change of number did not start: too many today, a number the API would not take, or anything else. */
function startProblem(answer: { readonly status: number; readonly code: string }): string {
  if (answer.code === "rate_limited") return copy.limited;
  if (answer.status === 400) return copy.invalid;
  return copy.failed;
}

/** What one number's code came back as: proven, wrong with the tries left, or not checked at all. */
function codeNote(answer: Answer<{ readonly attempts_left: number | null }>): string {
  if (!answer.ok) return copy.failed;
  if (answer.body.attempts_left === null) return copy.proven;
  return login.code.mismatch(answer.body.attempts_left);
}

/** What ops decided about the client's last change of number, with their reason for a rejection. */
function Decided({ decided }: { decided: NonNullable<Profile["number_change_decided"]> }) {
  const date = plainDay(indiaDate(decided.decided_at));
  return (
    <>
      <p className={typeLook("secondary", styles.cardBody)}>
        {decided.state === "confirmed"
          ? copy.confirmed(decided.new_mobile, date)
          : copy.rejected(decided.new_mobile, date)}
      </p>
      {decided.reason !== null && <p className={typeLook("secondary", styles.cardBody)}>{copy.why(decided.reason)}</p>}
    </>
  );
}

/**
 * Puts back the change taken back. One tried again may have landed the first time, and is refused then: it is put back
 * where the change under way now is that same one. With no answer at all, it is tried again.
 */
const putBack =
  (id: string): Undo =>
  async () => {
    const answer = await api.restoreNumberChange(id);
    if (answer.ok) return null;
    if (answer.status === 409) return copy.tooLate;
    const now = await api.profile();
    if (now.ok && now.body.number_change?.request_id === id) return null;
    return now.ok && answer.status === 404 ? copy.tooLate : { words: copy.failed, undo: putBack(id) };
  };

/**
 * Until ops decide it, the client can take the change back; why it could not be is said beside its own button. The device
 * that asked for it takes it back at once, with Undo. On any other it cannot be put back, so it is asked first.
 */
function Withdrawal(props: {
  change: NumberChange;
  busy: boolean;
  /** The codes are on their way, and this waits for them. */
  checking: boolean;
  once: (work: () => Promise<void>) => Promise<void>;
  onChanged: () => void;
}) {
  const { change, busy, checking, once, onChanged } = props;
  const id = change.request_id;
  const [problem, setProblem] = useState<string | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const withdraw = async () => {
    const answer = await api.withdrawNumberChange(id);
    // Ops decided it first: the card says what, once read again.
    const isDecided = !answer.ok && answer.status === 409;
    if (!answer.ok && !isDecided) return copy.failed;
    setIsAsking(false);
    onChanged();
    if (answer.ok) say(change.asked_here ? { words: copy.withdrawn, undo: putBack(id) } : { words: copy.withdrawn });
    return null;
  };
  const press = () => {
    if (change.asked_here)
      void once(async () => {
        setProblem(await withdraw());
      });
    else setIsAsking(true);
  };
  return (
    <>
      {problem !== null && (
        <InlineMessage tone="error" className={styles.error}>
          {problem}
        </InlineMessage>
      )}
      <Button
        variant="secondary"
        size="small"
        inRow
        className={styles.withdraw}
        busy={busy && !checking}
        settling={checking}
        onClick={press}
      >
        {copy.withdraw}
      </Button>
      {isAsking && (
        <ConfirmSheet
          act="number-change.withdraw"
          yes={copy.withdraw}
          no={copy.keep}
          tone="danger"
          onYes={withdraw}
          onNo={() => {
            setIsAsking(false);
          }}
        />
      )}
    </>
  );
}

/** A code to each number: the one already proven says so, and a wrong one says how many tries are left. */
function ProvingCodes({
  change,
  codes,
  notes,
  checking,
  busy,
  onCode,
  onCheck,
  children,
}: {
  change: NumberChange;
  codes: Record<Which, string>;
  notes: Record<Which, string | null>;
  /** While the codes are on their way: taking the change back holds the form too, and leaves the boxes as they are. */
  checking: boolean;
  busy: boolean;
  onCode: (which: Which, code: string) => void;
  onCheck: (pending: readonly Which[]) => void;
  children: ReactNode;
}) {
  // Said as soon as its code is right, before the change is read again.
  const proven = (which: Which) =>
    notes[which] === copy.proven || (which === "old" ? change.old_verified : change.new_verified);
  const labels = { old: copy.oldCode, new: copy.newCode(change.new_mobile) };
  const pending = (["old", "new"] as const).filter((which) => !proven(which));
  // One code may be checked before the other has come: a box is missing only while none is whole.
  const isShort = pending.every((which) => codes[which].length < ONE_TIME_CODE.digits);
  const needs = useMissing({
    old: isShort && !proven("old") ? missing.codeDigits : null,
    new: isShort && !proven("new") ? missing.codeDigits : null,
  });
  const said = (which: Which) => notes[which] ?? needs.at(which);
  return (
    <form
      noValidate
      aria-busy={busy}
      onSubmit={needs.press(() => {
        onCheck(pending);
      })}
    >
      {(["old", "new"] as const).map((which) => (
        <Field
          key={which}
          className={styles.formField}
          label={labels[which]}
          error={proven(which) ? null : said(which)}
        >
          {(control) =>
            proven(which) ? (
              <output id={control.id} className={typeLook("secondary", styles.muted)}>
                {copy.proven}
              </output>
            ) : (
              <CodeField
                id={control.id}
                label={labels[which]}
                value={codes[which]}
                invalid={said(which) !== null}
                describedBy={control["aria-describedby"]}
                checking={checking}
                onChange={(digits) => {
                  onCode(which, digits);
                }}
              />
            )
          }
        </Field>
      ))}
      <Button
        variant="primary"
        size="control"
        className={styles.primary}
        type="submit"
        busy={checking}
        settling={busy && !checking}
      >
        {copy.check}
      </Button>
      {children}
    </form>
  );
}

/** The code typed for each number, what the last check said of each until it is typed again, and the check itself. */
function useCodes() {
  const [codes, setCodes] = useState<Record<Which, string>>({ old: "", new: "" });
  const [notes, setNotes] = useState<Record<Which, string | null>>({ old: null, new: null });
  const [checking, setChecking] = useState(false);

  const onCode = (which: Which, code: string) => {
    setCodes({ ...codes, [which]: code });
    setNotes({ ...notes, [which]: null });
  };
  const check = async (requestId: string, pending: readonly Which[]) => {
    const next = { ...notes };
    setChecking(true);
    for (const which of pending) {
      if (codes[which].length !== ONE_TIME_CODE.digits) continue;
      next[which] = codeNote(await api.verifyNumberChange(requestId, which, codes[which]));
    }
    setChecking(false);
    setNotes(next);
  };
  const clear = () => {
    setCodes({ old: "", new: "" });
    setNotes({ old: null, new: null });
  };
  return { codes, notes, checking, onCode, check, clear };
}

/** The new number to move to, under what ops decided about the last change, if anything. */
function StartChange({
  decided,
  typed,
  problem,
  busy,
  onTyped,
  onStart,
}: {
  decided: Profile["number_change_decided"];
  typed: string;
  problem: string | null;
  busy: boolean;
  onTyped: (typed: string) => void;
  onStart: () => void;
}) {
  return (
    <form
      noValidate
      aria-busy={busy}
      onSubmit={(event) => {
        event.preventDefault();
        onStart();
      }}
    >
      {decided !== null && <Decided decided={decided} />}
      <Field labelHidden label={copy.newNumber} error={problem}>
        {(control) => (
          <MobileInput
            {...control}
            className={styles.numberField}
            prefix={copy.prefix}
            placeholder={copy.placeholder}
            value={typed}
            onChange={(event) => {
              onTyped(event.target.value);
            }}
          />
        )}
      </Field>
      <Button variant="secondary" size="action" className={styles.primary} type="submit" busy={busy}>
        {copy.start}
      </Button>
    </form>
  );
}

export function NumberChangeCard({
  change,
  decided,
  onChanged,
}: {
  change: NumberChange | null;
  decided: Profile["number_change_decided"];
  onChanged: () => void;
}) {
  const [typed, setTyped] = useState("");
  const { check: checkCodes, clear, ...proving } = useCodes();
  const [problem, setProblem] = useState<string | null>(null);
  // Starting again withdraws the request just made and sends a fresh pair of codes, and each
  // check spends one of a small budget of attempts. Either way, two taps cost twice for one intent.
  const [busy, once] = useOneAtATime();

  const start = () =>
    once(async () => {
      const digits = mobileDigits(typed);
      if (digits === null) {
        setProblem(copy.invalid);
        return;
      }
      const answer = await api.startNumberChange(digits);
      if (answer.ok) {
        setProblem(null);
        clear();
        onChanged();
      } else {
        setProblem(startProblem(answer));
      }
    });

  const check = (requestId: string, pending: readonly Which[]) =>
    once(async () => {
      await checkCodes(requestId, pending);
      onChanged();
    });

  const withdrawal = change !== null && (
    // Another change is another question: Yes to the last one is no answer to it.
    <Withdrawal
      key={change.request_id}
      change={change}
      busy={busy}
      checking={proving.checking}
      once={once}
      onChanged={onChanged}
    />
  );

  return (
    <section className={styles.card} aria-labelledby="change">
      <h2 className={typeLook("card", styles.cardLabel)} id="change">
        {copy.label}
      </h2>
      {change?.state === "awaiting_ops" && (
        <div aria-busy={busy}>
          <p className={typeLook("secondary", styles.cardBody)}>{copy.waiting(change.new_mobile)}</p>
          {withdrawal}
        </div>
      )}
      {change?.state === "verifying" && (
        <ProvingCodes
          change={change}
          {...proving}
          busy={busy}
          onCheck={(pending) => void check(change.request_id, pending)}
        >
          {withdrawal}
        </ProvingCodes>
      )}
      {change === null && (
        <StartChange
          decided={decided}
          typed={typed}
          problem={problem}
          busy={busy}
          onTyped={setTyped}
          onStart={() => void start()}
        />
      )}
    </section>
  );
}
