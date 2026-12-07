// A discount code on one of the client's visits, beneath the visit in the Visits tab's Visit column, as the redesign has
// no column of its own for it (docs/decisions/0108-discount-codes.md), the way to enter one among the row's buttons. A
// code goes on or comes off only while the visit's price is open (`price_open`), and a consultation takes none. A code
// the client typed on the site shows beneath the visit and starts the box.

import { SubmitButton } from "@maneman/ui/SubmitButton";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { RowButton } from "@maneman/ui/Button";
import { Field, TextInput } from "@maneman/ui/Field";
import { plainDate } from "@maneman/web-kit/plain-date";
import { Refusal } from "@maneman/ui/Refusal";
import { CancelButton } from "@maneman/ui/CancelButton";
import { errorText } from "@maneman/web-kit/refusal";
import { TextButton } from "@maneman/ui/TextLink";

import { rupees } from "@maneman/web-kit/money";
import { useState, type ReactNode } from "react";
import { type ClientVisit, type VisitDiscountCode } from "../api.ts";
import { clients } from "../content.ts";
import { FormActions } from "@maneman/ui/FormActions";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { useAccess } from "../lib/access.ts";
import shared from "./clients.module.css";
import styles from "./visit-code.module.css";
import { clientsApi } from "./clients-api.ts";

const copy = clients.visits.code;

type Step = "showing" | "entering" | "applying" | "removing";

/** A visit's code with the way to take it off beside it, or the one the client asked for; nothing where there is none. */
function CodeLines(props: {
  code: VisitDiscountCode | null;
  requested: string | null;
  when: string;
  mayRemove: boolean;
  removing: boolean;
  onRemove: () => void;
}) {
  const { code, requested } = props;
  if (code === null)
    return requested === null ? null : <span className={shared.closedLine}>{copy.requested(requested)}</span>;
  const off = code.amount_off === null ? null : rupees(code.amount_off);
  return (
    <span className={styles.codeLine}>
      <span>
        {copy.applied(code.code, off)} · {copy.givenBy[code.given_by]}
      </span>
      {props.mayRemove && (
        <TextButton
          icon={ACTION_ICONS.x}
          compact
          aria-label={copy.removeLabel(props.when)}
          disabled={props.removing}
          onClick={props.onRemove}
        >
          {props.removing ? copy.removing : copy.remove}
        </TextButton>
      )}
    </span>
  );
}

/** A refusal in the console's words. */
const said = (code: string): string => errorText(copy.errors, { code });

/** Whether a code may go on the visit: one still sold for a price, other than a consultation. */
export const takesACode = (visit: ClientVisit): boolean =>
  visit.price_open && visit.type !== null && visit.type !== "consultation";

/** The panel a code is typed in: its box, and the two buttons. */
function EnterCode(props: {
  when: string;
  typed: string;
  failure: string | null;
  busy: boolean;
  onType: (typed: string) => void;
  onApply: () => void;
  onClose: () => void;
}) {
  return (
    <FormDrawer title={copy.drawerTitle(props.when)} onClose={props.onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          props.onApply();
        }}
      >
        <Field label={copy.label} error={props.failure} announce>
          {(control) => (
            <TextInput
              {...control}
              className={styles.codeInput}
              autoCapitalize="characters"
              value={props.typed}
              onChange={(event) => {
                props.onType(event.target.value);
              }}
            />
          )}
        </Field>
        <FormActions>
          <SubmitButton disabled={props.typed.trim() === "" || props.busy}>
            {props.busy ? copy.applying : copy.apply}
          </SubmitButton>
          <CancelButton disabled={props.busy} onClick={props.onClose} />
        </FormActions>
      </form>
    </FormDrawer>
  );
}

/** A visit's code as its row draws it: its lines, and the button that enters one with the panel it opens. */
export function useVisitCode(visit: ClientVisit): { readonly lines: ReactNode; readonly enter: ReactNode } {
  const [code, setCode] = useState<VisitDiscountCode | null>(visit.discount_code);
  const [step, setStep] = useState<Step>("showing");
  const [typed, setTyped] = useState("");
  const [failure, setFailure] = useState<string | null>(null);
  const access = useAccess();
  const when = plainDate(visit.date);
  const mayEnter = takesACode(visit) && access.mayCall("POST /api/visits/{id}/discount-code");
  const mayRemove = visit.price_open && access.mayCall("POST /api/visits/{id}/discount-code/remove");

  const apply = async () => {
    setStep("applying");
    const answer = await clientsApi.enterVisitCode(visit.id, typed.trim());
    if (!answer.ok) {
      setFailure(said(answer.code));
      setStep("entering");
      return;
    }
    setCode(answer.body);
    setTyped("");
    setStep("showing");
  };

  const remove = async () => {
    setStep("removing");
    const answer = await clientsApi.removeVisitCode(visit.id);
    setStep("showing");
    if (!answer.ok) {
      setFailure(said(answer.code));
      return;
    }
    setCode(null);
  };

  const requested = code === null ? visit.requested_code : null;
  return {
    lines: (
      <>
        <CodeLines
          code={code}
          requested={requested}
          when={when}
          mayRemove={mayRemove}
          removing={step === "removing"}
          onRemove={() => void remove()}
        />
        {failure !== null && step === "showing" && <Refusal said={failure} />}
      </>
    ),
    enter: (
      <>
        {mayEnter && code === null && (
          <RowButton
            icon={ACTION_ICONS.ticketPercent}
            aria-label={copy.enterLabel(when)}
            onClick={() => {
              setTyped(requested ?? "");
              setStep("entering");
            }}
          >
            {copy.enter}
          </RowButton>
        )}
        {(step === "entering" || step === "applying") && (
          <EnterCode
            when={when}
            typed={typed}
            failure={failure}
            busy={step === "applying"}
            onType={(next) => {
              setTyped(next);
              setFailure(null);
            }}
            onApply={() => void apply()}
            onClose={() => {
              setStep("showing");
              setFailure(null);
            }}
          />
        )}
      </>
    ),
  };
}
