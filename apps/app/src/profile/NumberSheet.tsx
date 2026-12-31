// "Mobile number", the sheet a number is changed in: the new one, then a code to each number. Another window, the client's
// other phone or ops can change what stands meanwhile, so what stands is read after every answer, and drawn: a code typed
// for one change is never sent for another.

import { CodeField } from "@maneman/ui/CodeField";
import { Field } from "@maneman/ui/Field";
import { MobileInput } from "@maneman/ui/MobileInput";
import { typeLook } from "@maneman/ui/type";
import { isRefused } from "@maneman/ui/useLoad";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { mobileDigits } from "@maneman/web-kit/mobile";
import { ONE_TIME_CODE } from "@rules/policy/one-time-code.ts";
import { useId, useRef, useState } from "react";
import { api, pressedBy, type NumberChange, type Profile } from "../api.ts";
import { booking, login, missing, profile } from "../content.ts";
import { EditSheet, SheetForm } from "../frame/EditSheet.tsx";
import styles from "./profile.module.css";

const copy = profile.change;

interface SheetProps {
  /** The number now. */
  readonly mobile: string;
  /** The change under way, as it was last read. */
  readonly change: NumberChange | null;
  /** Reads the profile, and draws it; null where nobody answers. */
  readonly read: () => Promise<Profile | null>;
  readonly onClose: () => void;
}

/** A step drawn in the sheet, whose foot submits its `form` and says that it is busy. */
interface StepProps extends Pick<SheetProps, "read"> {
  readonly form: string;
  readonly busy: boolean;
  /** Why this step did not go, said in the sheet. */
  readonly problem: string | null;
  readonly setProblem: (problem: string | null) => void;
  readonly once: (work: () => Promise<void>) => Promise<void>;
}

/**
 * The new number. The same digits pressed again, after a press whose change was never seen, look first, so no second pair
 * of codes goes out. Others are another ask, which takes the place of the first.
 */
function NewNumber({
  form,
  once,
  change,
  read,
  problem,
  setProblem,
}: Omit<StepProps, "busy"> & Pick<SheetProps, "change">) {
  const [typed, setTyped] = useState("");
  const digits = mobileDigits(typed);
  const needs = useMissing({ number: digits === null ? copy.invalid : null }, () =>
    problem === copy.invalid ? problem : null,
  );
  /** The last such press's digits, and the change that stood before the first: another since is what one of them began. */
  const unseen = useRef<{ readonly digits: string; readonly before: string | undefined } | null>(null);

  /** Whether a change begun since stands, which is then drawn in this step's place; else why not. */
  const lookFor = async (before: string | undefined) => {
    const now = await read();
    if (now === null) return booking.notChecked;
    const standing = now.number_change?.request_id;
    return standing === undefined || standing === before ? copy.failed : null;
  };
  const start = () =>
    once(async () => {
      if (digits === null) return;
      const isTheirs = pressedBy();
      if (unseen.current?.digits === digits) {
        const why = await lookFor(unseen.current.before);
        if (!isTheirs()) return;
        if (why !== copy.failed) {
          setProblem(why);
          return;
        }
      }
      const answer = await api.startNumberChange(digits);
      if (!isTheirs()) return;
      if (!answer.ok && isRefused(answer.status)) {
        if (answer.code === "rate_limited") setProblem(copy.limited);
        else setProblem(answer.status === 400 ? copy.invalid : copy.failed);
        return;
      }
      unseen.current = { digits, before: unseen.current === null ? change?.request_id : unseen.current.before };
      const why = await lookFor(unseen.current.before);
      if (isTheirs()) setProblem(why);
    });
  return (
    <SheetForm
      id={form}
      onSave={(event) => {
        setProblem(null);
        needs.press(start)(event);
      }}
    >
      <Field label={copy.newNumber} error={needs.at("number")}>
        {(control) => (
          <MobileInput
            {...control}
            prefix={copy.prefix}
            placeholder={copy.placeholder}
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
            }}
          />
        )}
      </Field>
    </SheetForm>
  );
}

const BOTH = ["old", "new"] as const;
type Which = (typeof BOTH)[number];
type OfEach = Readonly<Partial<Record<Which, string>>>;

/** A code to each number: the one already proven says so, and a wrong one says how many tries are left. */
function Codes({ form, busy, once, change, read, setProblem }: Omit<StepProps, "problem"> & { change: NumberChange }) {
  const [codes, setCodes] = useState<OfEach>({});
  /** What the last check said of each, until it is typed again. */
  const [notes, setNotes] = useState<OfEach>({});
  const isProven = { old: change.old_verified, new: change.new_verified };
  const pending = BOTH.filter((which) => !isProven[which]);
  const whole = pending.filter((which) => codes[which]?.length === ONE_TIME_CODE.digits);
  // One code may be checked before the other has come: a box is missing only while none is whole.
  const isShort = (which: Which) => (whole.length === 0 && !isProven[which] ? missing.codeDigits : null);
  const needs = useMissing({ old: isShort("old"), new: isShort("new") });
  const said = (which: Which) => notes[which] ?? needs.at(which);
  const labels = { old: copy.oldCode, new: copy.newCode(change.new_mobile) };

  const check = () =>
    once(async () => {
      const next: Partial<Record<Which, string>> = {};
      const lost: Which[] = [];
      const isTheirs = pressedBy();
      setProblem(null);
      for (const which of whole) {
        const answer = await api.verifyNumberChange(change.request_id, which, codes[which] ?? "");
        if (!isTheirs()) return;
        if (answer.ok) {
          if (answer.body.attempts_left !== null) next[which] = login.code.mismatch(answer.body.attempts_left);
        } else if (answer.status === 410) next[which] = login.code.expired;
        else if (isRefused(answer.status)) next[which] = copy.failed;
        else lost.push(which);
      }
      const now = await read();
      if (!isTheirs()) return;
      for (const which of lost) next[which] = now === null ? booking.notChecked : copy.failed;
      setNotes(next);
      // Right, or so it seems: only what stands says that both are proven.
      if (now === null && Object.keys(next).length === 0) setProblem(booking.notChecked);
    });
  return (
    <SheetForm id={form} onSave={needs.press(check)}>
      {BOTH.map((which) => (
        <Field key={which} label={labels[which]} error={isProven[which] ? null : said(which)}>
          {(control) =>
            isProven[which] ? (
              <output id={control.id} className={typeLook("secondary", styles.quiet)}>
                {copy.proven}
              </output>
            ) : (
              <CodeField
                id={control.id}
                label={labels[which]}
                value={codes[which] ?? ""}
                invalid={said(which) !== null}
                describedBy={control["aria-describedby"]}
                checking={busy}
                onChange={(digits) => {
                  setCodes((was) => ({ ...was, [which]: digits }));
                  setNotes((was) => ({ ...was, [which]: undefined }));
                }}
              />
            )
          }
        </Field>
      ))}
    </SheetForm>
  );
}

/**
 * One sheet whose step changes. It opens at the codes of a change under way; Back asks for the number again, which sends
 * new ones.
 */
export function NumberSheet({ mobile, change, read, onClose }: SheetProps) {
  const form = useId();
  const [backFrom, setBackFrom] = useState<string | null>(null);
  const further = change === null || change.request_id === backFrom ? null : change;
  const step = further?.request_id;
  /** Why a step did not go, for as long as that one is drawn. */
  const [refused, setRefused] = useState<{ readonly step: string | undefined; readonly why: string } | null>(null);
  const problem = refused?.step === step ? (refused?.why ?? null) : null;
  const setProblem = (why: string | null) => {
    setRefused(why === null ? null : { step, why });
  };
  const [busy, once] = useOneAtATime();
  const sheet = { title: copy.label, form, busy, onClose };
  if (further === null)
    return (
      <EditSheet
        {...sheet}
        now={keptWhole(mobile)}
        saveLabel={copy.start}
        problem={problem === copy.invalid ? null : problem}
      >
        <NewNumber {...{ form, once, change, read, problem, setProblem }} />
      </EditSheet>
    );
  return (
    <EditSheet
      {...{ ...sheet, step, problem }}
      saveLabel={copy.check}
      onBack={() => {
        setBackFrom(further.request_id);
      }}
    >
      <Codes key={step} {...{ form, busy, once, change: further, read, setProblem }} />
    </EditSheet>
  );
}
