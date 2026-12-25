// A discount code the client gives the technician on a consultation and fit in one visit, entered on the outcome
// step before the visit closes, since closing it sends the payment link (docs/decisions/0108-discount-codes.md). No
// board draws it. It is asked of the API at once, not queued in the outbox: the technician must hear whether it
// applies while the client is there. No amount is shown: none reaches the phone, and the link carries it.

import { Field, TextInput } from "@maneman/ui/Field";
import { Button } from "@maneman/ui/Button";
import { useState } from "react";
import { api } from "../api.ts";
import { oneVisit } from "../content.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./steps.module.css";

const copy = oneVisit.code;

const said = (code: string): string => copy.errors[code] ?? copy.errors.unknown ?? "";

export function DiscountCode({ jobId, onChecking }: { jobId: string; onChecking: (checking: boolean) => void }) {
  const [typed, setTyped] = useState("");
  const [checking, setChecking] = useState(false);
  const [applied, setApplied] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const apply = async () => {
    setChecking(true);
    onChecking(true);
    setProblem(null);
    const answer = await api.discountCode(jobId, typed.trim());
    setChecking(false);
    onChecking(false);
    if (!answer.ok) {
      setProblem(said(answer.code));
      return;
    }
    setApplied(answer.body.code);
  };

  if (applied !== null) {
    return (
      <p className={typeLook("body", styles.note)} role="status">
        {copy.applied(applied)}
      </p>
    );
  }

  return (
    <div className={styles.field}>
      <Field
        announce
        label={copy.label}
        error={problem}
        look={{ label: styles.fieldLabel, error: typeLook("body", styles.hint) }}
      >
        {(control) => (
          <TextInput
            {...control}
            className={styles.box64}
            value={typed}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              setTyped(event.target.value);
              setProblem(null);
            }}
          />
        )}
      </Field>
      <Button
        variant="secondary"
        size="control"
        className={styles.second}
        disabled={typed.trim() === "" || checking}
        busy={checking}
        busyLabel={copy.applying}
        onClick={() => void apply()}
      >
        {copy.apply}
      </Button>
    </div>
  );
}
