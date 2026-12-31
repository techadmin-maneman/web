// Switching a technician off, which signs them out and hands back their visits still to come, listed once it is done;
// and switching them back on (./TechnicianForms.tsx).

import { VERBS } from "@maneman/brand/action-icons";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Notice } from "@maneman/ui/Notice";
import { useState } from "react";
import { type ReturnedVisit, type TechnicianSummary } from "../api.ts";
import { OpsButtonLink } from "../frame/Shell.tsx";
import { technicians } from "../content.ts";
import { heardOfAdd } from "../lib/may-be-in.ts";
import styles from "./technicians.module.css";
import { RefusedPress } from "@maneman/ui/Refusal";
import { dayTime } from "@maneman/web-kit/plain-date";
import { techniciansApi } from "./technicians-api.ts";
import { refusal } from "./refusal.ts";
import { CollectLine } from "./ToCollect.tsx";

export function SwitchOff({
  technician,
  onSwitchedOff,
}: {
  technician: TechnicianSummary;
  /** Whether they are off, in the roster read again since. */
  onSwitchedOff: (visits: readonly ReturnedVisit[]) => Promise<boolean>;
}) {
  const copy = technicians.switchOff;
  const [asking, setAsking] = useState(false);

  const send = async () => {
    const answer = heardOfAdd(await techniciansApi.switchOff(technician.id));
    if (!answer.ok) return refusal(answer.code);
    // An answer kept from an earlier press may be of a time before they were switched on again.
    return (await onSwitchedOff(answer.body.visits)) ? null : refusal("unconfirmed");
  };

  return (
    <>
      <div className={styles.actions}>
        <Button
          variant="secondary"
          size="small"
          className={styles.quiet}
          icon={VERBS.switchOff}
          aria-label={copy.openLabel(technician.name)}
          onClick={() => {
            setAsking(true);
          }}
        >
          {copy.open}
        </Button>
      </div>
      {asking && (
        <ConfirmSheet
          act="technician.switch-off"
          title={`${copy.openLabel(technician.name)}?`}
          yes={copy.confirm}
          tone="danger"
          body={
            <>
              <p className={styles.warning}>{copy.warning(technician.visits_to_come)}</p>
              <CollectLine technicianId={technician.id} />
            </>
          }
          sending={copy.sending}
          onYes={send}
          onNo={() => {
            setAsking(false);
          }}
        />
      )}
    </>
  );
}

export function SwitchOn({
  technician,
  onSwitchedOn,
}: {
  technician: TechnicianSummary;
  onSwitchedOn: () => Promise<void>;
}) {
  const copy = technicians.switchOn;
  const [sending, once] = useOneAtATime();
  const [failed, setFailed] = useState<string | null>(null);

  const send = () =>
    once(async () => {
      setFailed(null);
      const answer = await techniciansApi.switchOn(technician.id);
      if (!answer.ok) {
        // Their own number taken while they were off: the add form's words would read as if ops had typed it.
        setFailed(answer.code === "number_in_use" ? technicians.errors.number_in_use_now : refusal(answer.code));
        return;
      }
      techniciansApi.letSwitchOffGo(technician.id);
      await onSwitchedOn();
    });

  const isTaken = failed === technicians.errors.number_in_use_now;
  return (
    <>
      <RefusedPress row={technician.name} said={failed} again={isTaken ? undefined : () => void send()} />
      <div className={styles.actions}>
        <Button
          variant="secondary"
          size="small"
          className={styles.quiet}
          icon={VERBS.switchOn}
          aria-label={copy.openLabel(technician.name)}
          busy={sending}
          busyLabel={copy.sending}
          onClick={() => void send()}
        >
          {copy.open}
        </Button>
      </div>
    </>
  );
}

/** The visits a technician just switched off no longer holds, with the way to give them to another. */
export function Returned({ visits }: { visits: readonly ReturnedVisit[] }) {
  const copy = technicians.switchOff;
  if (visits.length === 0) return null;
  return (
    <div role="status">
      <Notice tone="warning" title={copy.returned(visits.length)}>
        <ul className={styles.leaveList}>
          {visits.map((visit) => (
            <li className={styles.leaveRow} key={visit.appointment_id}>
              {copy.visit(dayTime(visit.starts_at), visit.client ?? copy.noClient)}
            </li>
          ))}
        </ul>
        <OpsButtonLink variant="secondary" size="small" className={styles.quiet} icon={VERBS.goTo} to="/dispatch">
          {copy.move}
        </OpsButtonLink>
      </Notice>
    </div>
  );
}
