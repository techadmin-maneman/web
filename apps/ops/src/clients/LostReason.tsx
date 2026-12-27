// Why a client is not going ahead after their consultation (docs/decisions/0149-lost-reasons.md): the reason kept with
// a closed consultation, which Care may set, change or clear as the client tells them. The visit's row says it, and
// the choice opens beside the page, so no box stands in the table.

import { VERBS } from "@maneman/brand/action-icons";
import { FormActions } from "@maneman/ui/FormActions";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Field, Select } from "@maneman/ui/Field";
import { RowButton } from "@maneman/ui/Button";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { type ClientRecord } from "../api.ts";
import { clients } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { Drawer } from "@maneman/ui/Drawer";
import { Refused } from "@maneman/ui/Refusal";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { typeLook } from "@maneman/ui/type";
import styles from "./clients.module.css";
import { clientsApi } from "./clients-api.ts";

type ClientVisit = ClientRecord["visits"]["past"][number];
type Reason = NonNullable<ClientVisit["lost_reason"]>;

const copy = clients.visits.lostReason;

/** Whether the client said yes at their consultation, which a row says beside its state. */
export const isGoingAhead = (visit: ClientVisit): boolean => visit.lost_reason === null && visit.going_ahead === true;

/** Beneath a closed consultation's state: the client's yes, or why they are not going ahead. */
export function LostReasonLine({ visit }: { visit: ClientVisit }) {
  if (visit.lost_reason !== null)
    return <span className={typeLook("secondary", styles.closedLine)}>{copy.kept(visit.lost_reason.label)}</span>;
  return isGoingAhead(visit) ? (
    <span className={typeLook("secondary", styles.closedLine)}>{copy.goingAhead}</span>
  ) : null;
}

/** The list to pick from, with the visit's own reason kept on it where ops have since taken that off. */
const choicesFor = (reasons: readonly Reason[], kept: Reason | null): readonly Reason[] =>
  kept === null || reasons.some((reason) => reason.code === kept.code) ? reasons : [...reasons, kept];

/** The way to set or change a closed consultation's reason, for who may. */
export function LostReasonButton({
  visit,
  reasons,
  onOpen,
}: {
  visit: ClientVisit;
  /** The job sheet's list; null where the reason is only shown, as on an erased client's page. */
  reasons: readonly Reason[] | null;
  onOpen: (from: HTMLElement) => void;
}) {
  const mayChange = useAccess().mayCall("POST /api/visits/{id}/lost-reason");
  if (!mayChange || reasons === null || visit.type !== "consultation" || visit.outcome === null) return null;
  return (
    <RowButton
      icon={VERBS.change}
      onClick={(event) => {
        onOpen(event.currentTarget);
      }}
    >
      {visit.lost_reason === null ? copy.label : copy.change}
    </RowButton>
  );
}

/** The panel the reason is chosen in. */
export function LostReason({
  visit,
  reasons,
  onChanged,
  onClose,
}: {
  visit: ClientVisit;
  reasons: readonly Reason[];
  onChanged: () => void;
  onClose: () => void;
}) {
  const [failure, setFailure] = useState<Failure | null>(null);
  const kept = visit.lost_reason;

  const [busy, once] = useOneAtATime();

  const set = (code: string) =>
    once(async () => {
      setFailure(null);
      const answer = await clientsApi.setLostReason(visit.id, { lost_reason: code === "" ? null : code });
      if (answer.ok) {
        say({ words: SAID.saved });
        onChanged();
      } else setFailure({ code: answer.code, fields: answer.fields });
    });
  return (
    <Drawer title={copy.label} busy={busy} onClose={onClose}>
      <Field label={copy.label} labelHidden error={boxError(copy.errors, failure, "lost_reason")}>
        {(control) => (
          <Select
            {...control}
            width="choice"
            value={kept?.code ?? ""}
            onChange={(event) => void set(event.target.value)}
          >
            <option value="">{visit.going_ahead === true ? copy.goingAhead : copy.notSaid}</option>
            {choicesFor(reasons, kept).map((reason) => (
              <option key={reason.code} value={reason.code}>
                {reason.label}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Refused failed={failure} errors={copy.errors} boxes={["lost_reason"]} />
      <FormActions>
        <CancelButton />
      </FormActions>
    </Drawer>
  );
}
