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
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useState } from "react";
import type { ClientRecord, ClientVisit, VisitDiscountCode } from "../api.ts";
import { clients } from "../content.ts";
import { FormActions } from "@maneman/ui/FormActions";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { useAccess } from "../lib/access.ts";
import shared from "./clients.module.css";
import styles from "./visit-code.module.css";
import { clientsApi } from "./clients-api.ts";

const copy = clients.visits.code;

/** What ops have made of visits' codes since they were last read, by visit. */
export type CodesSince = Readonly<Record<string, VisitDiscountCode | null>>;

/** The codes changed here since `visits` was read, and how a change is kept. */
export function useCodesSince(visits: ClientRecord["visits"]) {
  const [since, setSince] = useState<{ readonly read: typeof visits; readonly codes: CodesSince }>();
  const codesOf = (held: typeof since): CodesSince => (held?.read === visits ? held.codes : {});
  const onCode = (visitId: string, code: VisitDiscountCode | null) => {
    setSince((was) => ({ read: visits, codes: { ...codesOf(was), [visitId]: code } }));
  };
  return [codesOf(since), onCode] as const;
}

/** The code a visit carries now; null where it has none. */
export const codeOf = (visit: ClientVisit, since: CodesSince): VisitDiscountCode | null =>
  visit.id in since ? (since[visit.id] ?? null) : visit.discount_code;

/** A refusal in the console's words. */
const said = (code: string): string => errorText(copy.errors, { code });

/** Whether a code may go on the visit: one still sold for a price, other than a consultation. */
const takesACode = (visit: ClientVisit): boolean =>
  visit.price_open && visit.type !== null && visit.type !== "consultation";

interface OnVisit {
  readonly visit: ClientVisit;
  readonly onCode: (code: VisitDiscountCode | null) => void;
}

/** A visit's code with the way to take it off beside it, or the one the client asked for; nothing where there is none. */
export function CodeLines({ visit, code, onCode }: OnVisit & { readonly code: VisitDiscountCode | null }) {
  const [failure, setFailure] = useState<string | null>(null);
  const [removing, once] = useOneAtATime();
  const mayRemove = useAccess().mayCall("POST /api/visits/{id}/discount-code/remove") && visit.price_open;
  if (code === null) {
    const requested = visit.requested_code;
    return requested === null ? null : <span className={shared.closedLine}>{copy.requested(requested)}</span>;
  }

  const remove = () =>
    once(async () => {
      setFailure(null);
      const answer = await clientsApi.removeVisitCode(visit.id);
      if (answer.ok) onCode(null);
      else setFailure(said(answer.code));
    });
  const off = code.amount_off === null ? null : rupees(code.amount_off);
  return (
    <>
      <span className={styles.codeLine}>
        <span>
          {copy.applied(code.code, off)} · {copy.givenBy[code.given_by]}
        </span>
        {mayRemove && (
          <TextButton
            icon={ACTION_ICONS.x}
            compact
            aria-label={copy.removeLabel(plainDate(visit.date))}
            disabled={removing}
            onClick={() => void remove()}
          >
            {removing ? copy.removing : copy.remove}
          </TextButton>
        )}
      </span>
      {failure !== null && <Refusal said={failure} />}
    </>
  );
}

/** The way to enter a code, where the visit takes one and has none. */
export function EnterCodeButton(props: {
  readonly visit: ClientVisit;
  readonly code: VisitDiscountCode | null;
  readonly onOpen: (from: HTMLElement) => void;
}) {
  const mayEnter = useAccess().mayCall("POST /api/visits/{id}/discount-code");
  if (!mayEnter || props.code !== null || !takesACode(props.visit)) return null;
  return (
    <RowButton
      icon={ACTION_ICONS.ticketPercent}
      aria-label={copy.enterLabel(plainDate(props.visit.date))}
      onClick={(event) => {
        props.onOpen(event.currentTarget);
      }}
    >
      {copy.enter}
    </RowButton>
  );
}

/** The panel a code is typed in, starting from the one the client asked for: its box, and the two buttons. */
export function EnterCode({ visit, onCode, onClose }: OnVisit & { readonly onClose: () => void }) {
  const [typed, setTyped] = useState(visit.requested_code ?? "");
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const apply = () =>
    once(async () => {
      setFailure(null);
      const answer = await clientsApi.enterVisitCode(visit.id, typed.trim());
      if (answer.ok) {
        onCode(answer.body);
        onClose();
      } else setFailure(said(answer.code));
    });
  return (
    <FormDrawer title={copy.drawerTitle(plainDate(visit.date))} busy={busy} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void apply();
        }}
      >
        <Field label={copy.label} error={failure} announce>
          {(control) => (
            <TextInput
              {...control}
              className={styles.codeInput}
              autoCapitalize="characters"
              value={typed}
              onChange={(event) => {
                setTyped(event.target.value);
                setFailure(null);
              }}
            />
          )}
        </Field>
        <FormActions>
          <SubmitButton disabled={typed.trim() === "" || busy}>{busy ? copy.applying : copy.apply}</SubmitButton>
          <CancelButton disabled={busy} onClick={onClose} />
        </FormActions>
      </form>
    </FormDrawer>
  );
}
