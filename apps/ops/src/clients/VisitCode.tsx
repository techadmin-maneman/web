// A discount code on one of the client's visits, beneath the visit in the Visits tab's Visit column, as the redesign has
// no column of its own for it (docs/decisions/0108-discount-codes.md), the way to enter one among the row's buttons. A
// code goes on or comes off only while the visit's price is open (`price_open`), and a consultation takes none. A code
// the client typed on the site shows beneath the visit and starts the box.

import { VERBS } from "@maneman/brand/action-icons";
import { Button, RowButton } from "@maneman/ui/Button";
import { Field, TextInput } from "@maneman/ui/Field";
import { plainDate } from "@maneman/web-kit/plain-date";
import { RefusedPress } from "@maneman/ui/Refusal";
import { CancelButton } from "@maneman/ui/CancelButton";
import { errorText } from "@maneman/web-kit/refusal";
import { IconButton } from "@maneman/ui/IconButton";

import { rupees } from "@maneman/web-kit/money";
import { sayKept } from "@maneman/ui/one-undo";
import { SAID } from "@maneman/ui/words";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useState } from "react";
import { api, type ClientRecord, type ClientVisit, type VisitDiscountCode } from "../api.ts";
import { clients } from "../content.ts";
import { ActionBar } from "@maneman/ui/ActionBar";
import { Drawer } from "@maneman/ui/Drawer";
import { useAccess } from "../lib/access.ts";
import { undoOf } from "../lib/put-back.ts";
import { typeLook } from "@maneman/ui/type";
import { say } from "@maneman/ui/say";
import shared from "./clients.module.css";
import styles from "./visit-code.module.css";
import { clientsApi } from "./clients-api.ts";

const copy = clients.visits.code;

/** A visit's code put on, or taken off as null. */
export type OnCode = (visitId: string, code: VisitDiscountCode | null) => void;

type Visits = ClientRecord["visits"];

/** The visits once one's code is put on or taken off. */
export function withCode({ upcoming, past }: Visits, ...[id, code]: Parameters<OnCode>): Visits {
  const changed = (visit: ClientVisit) => (visit.id === id ? { ...visit, discount_code: code } : visit);
  return { upcoming: upcoming.map(changed), past: past.map(changed) };
}

/** A refusal in the console's words. */
const said = (code: string): string => errorText(copy.errors, { code });

/** Whether a code may go on the visit: one still sold for a price, other than a consultation. */
const takesACode = (visit: ClientVisit): boolean =>
  visit.price_open && visit.type !== null && visit.type !== "consultation";

interface OnVisit {
  readonly visit: ClientVisit;
  readonly onCode: OnCode;
}

/** A visit's code with the way to take it off beside it, or the one the client asked for; nothing where there is none. */
export function CodeLines({ visit, personId, onCode }: OnVisit & { readonly personId: string }) {
  const { discount_code: code } = visit;
  const [failure, setFailure] = useState<string | null>(null);
  const [removing, once] = useOneAtATime();
  const mayRemove = useAccess().mayCall("POST /api/visits/{id}/discount-code/remove") && visit.price_open;
  if (code === null) {
    const requested = visit.requested_code;
    return requested === null ? null : (
      <span className={typeLook("secondary", shared.closedLine)}>{copy.requested(requested)}</span>
    );
  }

  const remove = () =>
    once(async () => {
      setFailure(null);
      const gone = sayKept(code.code, SAID.removed);
      const answer = await clientsApi.removeVisitCode(visit.id);
      if (!answer.ok) {
        setFailure(said(answer.code));
        return;
      }
      onCode(visit.id, null);
      const use = answer.body?.use;
      const isIn = ({ visits }: { readonly visits: Visits }) =>
        [...visits.upcoming, ...visits.past].some(
          (each) => each.id === visit.id && each.discount_code?.code === code.code,
        );
      gone(
        use === undefined
          ? null
          : undoOf(
              () => clientsApi.restoreVisitCode(visit.id, use),
              () => api.client(personId),
              isIn,
            ),
      );
    });
  const off = code.amount_off === null ? null : rupees(code.amount_off);
  return (
    <>
      <span className={typeLook("secondary", styles.codeLine)}>
        <span>
          {copy.applied(code.code, off)} · {copy.givenBy[code.given_by]}
        </span>
        {mayRemove && (
          <IconButton
            size="small"
            d={VERBS.delete}
            label={copy.removeLabel(plainDate(visit.date))}
            busy={removing}
            onClick={() => void remove()}
          />
        )}
      </span>
      <RefusedPress row={code.code} said={failure} again={() => void remove()} />
    </>
  );
}

/** The way to enter a code, where the visit takes one and has none. */
export function EnterCodeButton(props: { readonly visit: ClientVisit; readonly onOpen: (from: HTMLElement) => void }) {
  const mayEnter = useAccess().mayCall("POST /api/visits/{id}/discount-code");
  if (!mayEnter || props.visit.discount_code !== null || !takesACode(props.visit)) return null;
  return (
    <RowButton
      icon={VERBS.enterCode}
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
  const missing = useMissing({ code: typed.trim() === "" ? "" : null }, () => failure);
  const apply = () =>
    once(async () => {
      setFailure(null);
      const answer = await clientsApi.enterVisitCode(visit.id, typed.trim());
      if (answer.ok) {
        onCode(visit.id, answer.body);
        onClose();
        say({ words: SAID.saved });
      } else setFailure(said(answer.code));
    });
  return (
    <Drawer title={copy.drawerTitle(plainDate(visit.date))} busy={busy} onClose={onClose}>
      <form onSubmit={missing.press(apply)}>
        <Field label={copy.label} error={missing.at("code")}>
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
        <ActionBar cancel={<CancelButton disabled={busy} onClick={onClose} />}>
          <Button type="submit" variant="primary" busy={busy} busyLabel={copy.applying}>
            {copy.apply}
          </Button>
        </ActionBar>
      </form>
    </Drawer>
  );
}
