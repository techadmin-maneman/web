// Why a client is not going ahead after their consultation (docs/decisions/0149-lost-reasons.md): the reason kept with
// a closed consultation, which Care may set, change or clear as the client tells them. The visit's row says it, and
// the choice opens beside the page, so no box stands in the table.

import { VERBS } from "@maneman/brand/action-icons";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Field, Select } from "@maneman/ui/Field";
import { Button, RowButton } from "@maneman/ui/Button";
import { boxError, errorText, type Failure } from "@maneman/web-kit/refusal";
import { useRef, useState } from "react";
import { type ClientRecord } from "../api.ts";
import { clients } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { Drawer } from "@maneman/ui/Drawer";
import { Refused } from "@maneman/ui/Refusal";
import { savesFresh, sayKept } from "@maneman/ui/one-undo";
import { EDITING } from "@maneman/ui/words";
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

/** A reason sent again after a refusal goes under the key it had, as its answer may be what was lost; any other under a new one. */
function useSentAgain<T>(send: (code: string) => Promise<T>): (code: string) => Promise<T> {
  const tried = useRef<string | null>(null);
  return (code) => {
    const isAgain = tried.current === code;
    tried.current = code;
    return isAgain ? send(code) : savesFresh(() => send(code));
  };
}

/** The reason that stands, "" for none; not sure once an answer was lost, as what was sent may have been kept. */
interface Stands {
  readonly code: string;
  readonly isSure: boolean;
}
/** By what was sent since a visit was read: read again, it is another object, and its own word stands. */
const sentSince = new WeakMap<ClientVisit, Stands>();
const standing = (visit: ClientVisit): Stands =>
  sentSince.get(visit) ?? { code: visit.lost_reason?.code ?? "", isSure: true };

let drawn: readonly ClientVisit[] = [];
/** Told the visits on the page at each read, as an Undo is pressed on what was read after its save. */
export const visitsDrawn = (visits: readonly ClientVisit[]): void => {
  drawn = visits;
};

async function sendReason(visit: ClientVisit, code: string) {
  const answer = await clientsApi.setLostReason(visit.id, { lost_reason: code === "" ? null : code });
  const now = drawn.find(({ id }) => id === visit.id) ?? visit;
  sentSince.set(now, answer.ok ? { code, isSure: true } : { ...standing(now), isSure: false });
  return answer;
}

/** The panel the reason is chosen in, kept on Save. */
export function LostReason({
  visit,
  reasons,
  onUndone,
  onClose,
}: {
  visit: ClientVisit;
  reasons: readonly Reason[];
  /** Reads the visits again, and touches no panel open by then. */
  onUndone: () => Promise<void>;
  onClose: (changed: boolean) => void;
}) {
  const { code: was, isSure } = standing(visit);
  const [chosen, setChosen] = useState(was);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const sendAgain = useSentAgain((code) => sendReason(visit, code));
  const undo = async () => {
    const answer = await sendReason(visit, was);
    if (!answer.ok) return errorText(copy.errors, answer);
    await onUndone();
    return null;
  };
  const save = () =>
    once(async () => {
      if (chosen === was && isSure && failure === null) {
        onClose(false);
        return;
      }
      setFailure(null);
      const kept = sayKept(copy.label);
      const answer = await sendAgain(chosen);
      if (answer.ok) {
        onClose(true);
        kept(undo);
      } else setFailure(answer);
    });
  return (
    <Drawer
      title={copy.label}
      busy={busy}
      onClose={() => {
        onClose(false);
      }}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      foot={
        <>
          <CancelButton />
          <Button variant="primary" type="submit" busy={busy}>
            {EDITING.save}
          </Button>
        </>
      }
    >
      <Field label={copy.label} labelHidden error={boxError(copy.errors, failure, "lost_reason")}>
        {(control) => (
          <Select
            {...control}
            width="area"
            value={chosen}
            onChange={(event) => {
              setChosen(event.target.value);
            }}
          >
            <option value="">{visit.going_ahead === true ? copy.goingAhead : copy.notSaid}</option>
            {choicesFor(reasons, visit.lost_reason).map((reason) => (
              <option key={reason.code} value={reason.code}>
                {reason.label}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Refused failed={failure} errors={copy.errors} boxes={["lost_reason"]} />
    </Drawer>
  );
}
