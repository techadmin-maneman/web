// Where a discount code is typed, from the price's own row (./PriceTable.tsx): a sheet from the foot with one box, Cancel
// and Apply. A code refused stays typed, with why above the two buttons; on its way, nothing closes the sheet.

import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Field, TextInput } from "@maneman/ui/Field";
import { Refusal } from "@maneman/ui/Refusal";
import { Sheet } from "@maneman/ui/Sheet";
import { useMissing } from "@maneman/ui/useMissing";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { booking, missing } from "../content.ts";
import styles from "./booking.module.css";

const copy = booking.pay.code;

/** Why a code did not go on, or come off, in the client's words. */
export const codeRefusal = (code: string): string => copy.errors[code] ?? copy.errors.unknown ?? "";

export function CodeSheet({
  applying,
  refused,
  onChange,
  onApply,
  onClose,
}: {
  readonly applying: boolean;
  /** Why the last one did not go on. */
  readonly refused: string | null;
  /** Something else typed, so what was refused is no longer what stands there. */
  readonly onChange: () => void;
  readonly onApply: (code: string) => void;
  readonly onClose: () => void;
}) {
  const form = useId();
  const box = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState("");
  const needs = useMissing({ code: typed.trim() === "" ? missing.discountCode : null });
  // After the sheet has opened, which takes the keyboard itself.
  useLayoutEffect(() => {
    box.current?.focus();
  }, []);
  return (
    <Sheet
      title={copy.label}
      closeLabel={booking.close}
      held={applying}
      onClose={onClose}
      foot={
        <>
          {refused !== null && <Refusal said={refused} className={styles.overPair} />}
          <CancelButton size="action" inPair onClick={onClose} />
          <Button
            type="submit"
            form={form}
            variant="primary"
            size="action"
            inPair
            busy={applying}
            busyLabel={copy.applying}
          >
            {copy.apply}
          </Button>
        </>
      }
    >
      <form
        id={form}
        noValidate
        onSubmit={needs.press(() => {
          onApply(typed.trim());
        })}
      >
        <Field label={copy.label} error={needs.at("code")}>
          {(control) => (
            <TextInput
              {...control}
              ref={box}
              autoCapitalize="characters"
              autoComplete="off"
              value={typed}
              onChange={(event) => {
                setTyped(event.target.value);
                onChange();
              }}
            />
          )}
        </Field>
      </form>
    </Sheet>
  );
}
